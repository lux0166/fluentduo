import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { z } from 'zod';
import { RAG_MODELS, RAG_PROMPT_VERSION, rawRagRatingSchema, type RawRagRating } from './contracts';
import type { ReplayAdapter } from './replay';

export class QaBudgetExceededError extends Error {
  readonly code = 'QA_BUDGET_EXCEEDED';
  constructor(message: string) {
    super(message);
  }
}

export class QaLiveConfigError extends Error {
  readonly code = 'QA_LIVE_CONFIG_ERROR';
  constructor(message: string) {
    super(message);
  }
}

export const RAG_JSON_SCHEMA_INSTRUCTION = [
  'Return ONLY strict valid JSON matching:',
  '{"ratings":[{"task_id":"task1"|"task2","criterion":"task_achievement"|"coherence"|"lexical_resource"|"grammar_accuracy","score":0..100|null,"sentence_ids":[1..n],"chunk_ids":["<uuid from retrieved_reference>"],"evidence_kind":"cited"|"missing_requirement"|"abstain","full_text_checked":true,"reason":"short Vietnamese reason <=180 chars","sufficient_evidence":true|false,"abstain_code":null|"insufficient_source"|"conflicting_rules"}]}',
  'Rules:',
  '1. Emit all 8 (task_id, criterion) pairs. score must be an integer 0..100 or null.',
  '2. When arm is "M3", chunk_ids MUST be [].',
  '3. When arm is "M4a" or "M4b" and retrieved_reference has a rule (and optional example), include the exact rule chunk_id UUID (and example chunk_id UUID when applicable) in chunk_ids.',
  '4. When retrieved_reference for a pair has status "insufficient_source" (rule is null), set score=null, sentence_ids=[], chunk_ids=[], evidence_kind="abstain", sufficient_evidence=false, abstain_code="insufficient_source".',
  '5. Never cite any chunk_id UUID not present in retrieved_reference.',
].join('\n');

export interface QaLiveAdapterConfig {
  baseUrl: string;
  apiKey: string;
  models?: readonly [string, string];
  maxTokens?: number;
  maxCostUsd?: number;
  costPerMillionTokensUsd?: number;
  timeoutMs?: number;
  allowLoopbackHttp?: boolean;
  disableReasoning?: boolean;
}

export interface QaLiveTelemetry {
  requestsSent: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export const chatCompletionResponseSchema = z.object({
  model: z.string().min(1),
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().min(1),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().optional(),
      completion_tokens: z.number().int().nonnegative().optional(),
      total_tokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

export const ratingsEnvelopeSchema = z.object({
  ratings: z.array(rawRagRatingSchema).max(8),
});

function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (
    normalized === '::1' ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd')
  ) {
    return true;
  }
  const v4 = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;
  const parts = v4.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  const [a, b] = parts;
  if (a === undefined || b === undefined) return true;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export async function validateEndpointUrl(
  rawUrl: string,
  allowLoopbackHttp: boolean,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new QaLiveConfigError('ASSESSMENT_RAG_QA_API_BASE_URL must be a valid URL');
  }
  if (parsed.username || parsed.password) {
    throw new QaLiveConfigError('Endpoint URL must not embed credentials');
  }
  const isLoopbackHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol === 'http:') {
    if (!allowLoopbackHttp || !isLoopbackHost) {
      throw new QaLiveConfigError('HTTPS is required for QA AI provider endpoints');
    }
    return parsed;
  }
  if (parsed.protocol !== 'https:') {
    throw new QaLiveConfigError('Only HTTPS endpoints are permitted for QA AI providers');
  }
  if (isIP(parsed.hostname)) {
    if (isPrivateOrBlockedIp(parsed.hostname)) {
      throw new QaLiveConfigError('Private or link-local IP endpoints are blocked');
    }
    return parsed;
  }
  const resolved = await lookup(parsed.hostname, { all: true });
  if (resolved.length === 0 || resolved.some((entry) => isPrivateOrBlockedIp(entry.address))) {
    throw new QaLiveConfigError('Endpoint resolved to a private or blocked IP address');
  }
  return parsed;
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(trimmed);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  return JSON.parse(candidate);
}

export const MAX_RAG_RESPONSE_BYTES = 256 * 1024;

export function readQaLiveConfigFromEnv(env: NodeJS.ProcessEnv): QaLiveAdapterConfig {
  if (env.NODE_ENV === 'production') {
    throw new QaLiveConfigError('Refusing to run QA live benchmark when NODE_ENV=production');
  }
  const baseUrl = env.ASSESSMENT_RAG_QA_API_BASE_URL?.trim();
  const apiKey = env.ASSESSMENT_RAG_QA_API_KEY?.trim();
  if (!baseUrl || !apiKey) {
    throw new QaLiveConfigError(
      'Set dedicated ASSESSMENT_RAG_QA_API_BASE_URL and ASSESSMENT_RAG_QA_API_KEY (never reuse production AI_API_KEY)',
    );
  }
  if (apiKey.startsWith('REPLACE_')) {
    throw new QaLiveConfigError('Replace placeholder ASSESSMENT_RAG_QA_API_KEY');
  }
  const modelA = env.ASSESSMENT_RAG_QA_MODEL_A?.trim() || RAG_MODELS[0];
  const modelB = env.ASSESSMENT_RAG_QA_MODEL_B?.trim() || RAG_MODELS[1];
  const maxTokens = Number.parseInt(env.ASSESSMENT_RAG_QA_MAX_TOKENS ?? '120000', 10);
  const maxCostUsd = Number.parseFloat(env.ASSESSMENT_RAG_QA_MAX_COST_USD ?? '0.5');
  const timeoutMs = Number.parseInt(env.ASSESSMENT_RAG_QA_TIMEOUT_MS ?? '30000', 10);

  const disableReasoning = env.ASSESSMENT_RAG_QA_DISABLE_REASONING?.trim().toLowerCase() === 'true';

  return {
    baseUrl,
    apiKey,
    models: [modelA, modelB],
    maxTokens: Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : 120_000,
    maxCostUsd: Number.isFinite(maxCostUsd) && maxCostUsd > 0 ? maxCostUsd : 0.5,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs >= 1000 ? timeoutMs : 30_000,
    allowLoopbackHttp: false,
    disableReasoning,
  };
}

export function createQaLiveOpenAiAdapter(config: QaLiveAdapterConfig): {
  adapter: ReplayAdapter;
  getTelemetry: () => QaLiveTelemetry;
} {
  const maxTokens = config.maxTokens ?? 120_000;
  const maxCostUsd = config.maxCostUsd ?? 0.5;
  const costPerMillion = config.costPerMillionTokensUsd ?? 0.4;
  const timeoutMs = config.timeoutMs ?? 30_000;
  const allowLoopbackHttp = config.allowLoopbackHttp ?? false;

  const telemetry: QaLiveTelemetry = {
    requestsSent: 0,
    totalTokens: 0,
    estimatedCostUsd: 0,
  };

  const adapter: ReplayAdapter = async ({ model, prompt }) => {
    if (telemetry.totalTokens >= maxTokens || telemetry.estimatedCostUsd >= maxCostUsd) {
      throw new QaBudgetExceededError(
        `QA budget cap reached (${telemetry.totalTokens}/${maxTokens} tokens, $${telemetry.estimatedCostUsd.toFixed(4)}/$${maxCostUsd.toFixed(4)})`,
      );
    }

    const endpoint = await validateEndpointUrl(config.baseUrl, allowLoopbackHttp);
    const targetUrl = endpoint.pathname.endsWith('/chat/completions')
      ? endpoint.toString()
      : `${endpoint.toString().replace(/\/+$/u, '')}/chat/completions`;

    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      telemetry.requestsSent += 1;
      const response = await fetch(targetUrl, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 3000,
          ...(config.disableReasoning ? { reasoning: { enabled: false } } : {}),
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: `${prompt.system}\n${RAG_JSON_SCHEMA_INSTRUCTION}`,
            },
            { role: 'user', content: prompt.user },
          ],
        }),
      });

      if (!response.ok) {
        throw new Error(`QA provider HTTP ${response.status}`);
      }

      const rawBytes = Buffer.from(await response.arrayBuffer());
      if (rawBytes.byteLength > MAX_RAG_RESPONSE_BYTES) {
        throw new Error('QA provider response exceeded 256 KiB cap');
      }

      const parsedResponse = chatCompletionResponseSchema.parse(
        JSON.parse(rawBytes.toString('utf8').trim()),
      );
      const totalTokens =
        parsedResponse.usage?.total_tokens ??
        (parsedResponse.usage?.prompt_tokens ?? 0) + (parsedResponse.usage?.completion_tokens ?? 0);
      telemetry.totalTokens += totalTokens;
      telemetry.estimatedCostUsd = Number(
        ((telemetry.totalTokens / 1_000_000) * costPerMillion).toFixed(8),
      );

      const content = parsedResponse.choices[0]?.message.content ?? '';
      const envelope = ratingsEnvelopeSchema.parse(extractJsonObject(content));
      const ratings: RawRagRating[] = envelope.ratings;

      return {
        model: parsedResponse.model,
        promptVersion: RAG_PROMPT_VERSION,
        ratings,
        latencyMs: Date.now() - started,
        tokens: totalTokens,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    adapter,
    getTelemetry: () => ({ ...telemetry }),
  };
}
