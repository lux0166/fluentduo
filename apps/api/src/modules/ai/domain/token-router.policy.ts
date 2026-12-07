export type AiRoutingHint =
  | 'coach_chat'
  | 'rubric_grading'
  | 'exam_generation'
  | 'pre_lesson_brief'
  | 'practice_light'
  | 'general';

export type AiRouteDecisionReason =
  | 'fast_local'
  | 'cloud_deep_tier'
  | 'cloud_no_fast_channel'
  | 'cloud_audio_required'
  | 'cloud_bypass_tokens'
  | 'cloud_bypass_complexity'
  | 'cloud_bypass_busy'
  | 'cloud_bypass_circuit'
  | 'cloud_fallback_after_fast_error'
  | 'fixture';

export interface AiRouteDecision {
  channel: 'fast_local' | 'cloud_primary' | 'fixture';
  reason: AiRouteDecisionReason;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  schemaComplexity: number;
}

export interface AiFastRoutingConfig {
  maxInputTokens: number;
  maxOutputTokens: number;
  circuitCooldownMs: number;
}

export const DEFAULT_FAST_MAX_INPUT_TOKENS = 900;
export const DEFAULT_FAST_MAX_OUTPUT_TOKENS = 450;
export const DEFAULT_FAST_CIRCUIT_COOLDOWN_MS = 120_000;
export const DEFAULT_FAST_MAX_SCHEMA_COMPLEXITY = 16;

const HEAVY_ROUTING_HINTS = new Set<AiRoutingHint>([
  'rubric_grading',
  'exam_generation',
  'pre_lesson_brief',
]);

function estimateSegmentTokens(text: string): number {
  if (!text) return 0;
  // Split into whitespace-delimited tokens so Vietnamese/diacritic words (which mix ASCII
  // consonants with accented vowels and split aggressively in BPE tokenizers) are weighted at
  // ~1.5 chars/token while pure ASCII English words remain at ~4 chars/token.
  let tokens = 0;
  const parts = text.match(/\S+|\s+/g);
  if (!parts) return 0;
  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      tokens += part.length / 4;
      continue;
    }
    let nonAsciiCount = 0;
    for (let i = 0; i < part.length; i += 1) {
      if (part.charCodeAt(i) > 0x7f) {
        nonAsciiCount += 1;
      }
    }
    if (nonAsciiCount === 0) {
      tokens += part.length / 4;
    } else {
      tokens += part.length / 1.5;
    }
  }
  return Math.ceil(tokens);
}

export function estimatePromptTokens(system: string, user: string): number {
  const sysTokens = estimateSegmentTokens(system);
  const userTokens = estimateSegmentTokens(user);
  const framingOverhead = (system.length > 0 ? 4 : 0) + (user.length > 0 ? 4 : 0);
  return sysTokens + userTokens + framingOverhead;
}

export function estimateSchemaComplexity(
  jsonSchema: Record<string, unknown> | null | undefined,
): number {
  if (!jsonSchema || typeof jsonSchema !== 'object') return 0;

  let fieldCount = 0;
  let maxDepth = 0;
  let arrayCount = 0;

  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    if (depth > maxDepth) maxDepth = depth;
    if (depth > 8) return;

    const record = node as Record<string, unknown>;
    const rawType = record['type'];
    if (
      rawType === 'array' ||
      (Array.isArray(rawType) && rawType.includes('array')) ||
      record['items'] !== undefined
    ) {
      arrayCount += 1;
    }

    const properties = record['properties'];
    if (properties && typeof properties === 'object' && !Array.isArray(properties)) {
      const entries = Object.entries(properties as Record<string, unknown>);
      fieldCount += entries.length;
      for (const [, propSchema] of entries) {
        visit(propSchema, depth + 1);
      }
    }

    if (record['items'] && typeof record['items'] === 'object') {
      visit(record['items'], depth + 1);
    }

    for (const combinator of ['anyOf', 'oneOf', 'allOf'] as const) {
      const list = record[combinator];
      if (Array.isArray(list)) {
        for (const item of list) {
          visit(item, depth + 1);
        }
      }
    }
  };

  visit(jsonSchema, 1);
  return fieldCount + maxDepth * 3 + arrayCount * 2;
}

export interface HybridRouteInput {
  modelTier?: 'deep' | 'fast' | undefined;
  routingHint?: AiRoutingHint | undefined;
  hasFastChannel: boolean;
  hasAudioInput?: boolean | undefined;
  system: string;
  user: string;
  jsonSchema?: Record<string, unknown> | null | undefined;
  maxOutputTokens?: number | undefined;
  fastChannelInFlight: number;
  fastCircuitOpenUntilMs: number;
  nowMs: number;
  fastRouting: AiFastRoutingConfig;
  maxSchemaComplexity?: number | undefined;
}

export function decideHybridRoute(input: HybridRouteInput): AiRouteDecision {
  const estimatedInputTokens = estimatePromptTokens(input.system, input.user);
  const estimatedOutputTokens = input.maxOutputTokens ?? 256;
  const schemaComplexity = estimateSchemaComplexity(input.jsonSchema);
  const base = {
    estimatedInputTokens,
    estimatedOutputTokens,
    schemaComplexity,
  };

  if (input.hasAudioInput) {
    return { ...base, channel: 'cloud_primary', reason: 'cloud_audio_required' };
  }
  if (input.modelTier !== 'fast') {
    return { ...base, channel: 'cloud_primary', reason: 'cloud_deep_tier' };
  }
  if (!input.hasFastChannel) {
    return { ...base, channel: 'cloud_primary', reason: 'cloud_no_fast_channel' };
  }
  if (input.routingHint && HEAVY_ROUTING_HINTS.has(input.routingHint)) {
    return { ...base, channel: 'cloud_primary', reason: 'cloud_bypass_complexity' };
  }
  if (input.fastCircuitOpenUntilMs > input.nowMs) {
    return { ...base, channel: 'cloud_primary', reason: 'cloud_bypass_circuit' };
  }
  if (input.fastChannelInFlight > 0) {
    return { ...base, channel: 'cloud_primary', reason: 'cloud_bypass_busy' };
  }
  if (
    estimatedInputTokens > input.fastRouting.maxInputTokens ||
    (input.maxOutputTokens !== undefined &&
      input.maxOutputTokens > input.fastRouting.maxOutputTokens)
  ) {
    return { ...base, channel: 'cloud_primary', reason: 'cloud_bypass_tokens' };
  }
  const complexityLimit = input.maxSchemaComplexity ?? DEFAULT_FAST_MAX_SCHEMA_COMPLEXITY;
  if (schemaComplexity > complexityLimit) {
    return { ...base, channel: 'cloud_primary', reason: 'cloud_bypass_complexity' };
  }
  return { ...base, channel: 'fast_local', reason: 'fast_local' };
}
