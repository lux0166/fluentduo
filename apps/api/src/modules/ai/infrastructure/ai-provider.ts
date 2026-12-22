import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  AppConfig,
  OPENROUTER_HTTP_REFERER,
  OPENROUTER_X_TITLE,
  isNvidiaNimUrl,
  isOpenRouterUrl,
  isUnsupportedChatTemplateKwargsError,
} from '../../../shared/config/app-config';
import type { SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import type {
  AiJobOutputPayload,
  AiProviderName,
  SanitizedAiContext,
  WritingTaskType,
} from '../ai.dto';
import type { AiReasoningEffort } from '../ai-settings.dto';
import {
  buildFixtureListeningWavBuffer,
  concatenateWavBuffersWithSilence,
  inspectAudioBuffer,
  wrapPcm16LeToWavBuffer,
} from '../domain/audio-inspector';
import type { CanonicalAudioMime } from '../domain/audio-inspector';
import { hasMissingTaskContext } from '../domain/context-sanitizer';
import {
  computeAggregatedWritingScores,
  containsPromptInjectionMarkup,
  isEmailSalutationOrSignoff,
  normalizeWhitespace,
  stripTrailingPunctuation,
  truncateAtWordBoundary,
  validateAiStructuredOutput,
} from '../domain/output-validator';
import { buildAiPromptMessages } from '../domain/prompt-builder';
import {
  DEFAULT_FAST_CIRCUIT_COOLDOWN_MS,
  DEFAULT_FAST_MAX_INPUT_TOKENS,
  DEFAULT_FAST_MAX_OUTPUT_TOKENS,
  decideHybridRoute,
  estimatePromptTokens,
} from '../domain/token-router.policy';
import type {
  AiFastRoutingConfig,
  AiRouteDecision,
  AiRoutingHint,
} from '../domain/token-router.policy';
import { AiSettingsService, appConfigToResolved } from '../application/ai-settings.service';
import type { ResolvedAiConfig } from '../application/ai-settings.service';
import {
  AI_DNS_LOOKUP,
  AI_FETCH_IMPL,
  OutboundDestinationError,
  safeOutboundFetch,
} from './ai-fetch';
import type { DnsLookupLike, FetchLike, OutboundDispatch } from './ai-fetch';

export type AiProviderErrorCode =
  | 'AI_DISABLED'
  | 'AI_PROVIDER_TIMEOUT'
  | 'AI_INVALID_OUTPUT'
  | 'AI_PROVIDER_ERROR'
  | 'INSUFFICIENT_TASK_CONTEXT';

export class AiProviderException extends Error {
  constructor(
    readonly code: AiProviderErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

const DEFAULT_AI_MAX_RETRIES = 2;
const DEFAULT_AI_RETRY_DELAY_MS = 100;
const OPENROUTER_DEFAULT_RETRY_DELAY_MS = 1000;
export const OPENROUTER_DEFAULT_MAX_TOKENS = 4096;
export const OPENROUTER_PRIMARY_WITH_FALLBACK_TIMEOUT_MS = 25_000;
const OPENROUTER_FALLBACK_MIN_TIMEOUT_MS = 15_000;
const MAX_RETRY_BACKOFF_MS = 10_000;
const MAX_ERROR_BODY_BYTES = 16 * 1024;
const DEFAULT_TTS_MAX_RETRIES = 2;
const DEFAULT_TTS_RETRY_DELAY_MS = 250;
const MAX_TTS_RETRY_BACKOFF_MS = 2_000;
const aiAudioLogger = new Logger('AiAudioProvider');

/**
 * Primary cloud endpoints often run reasoning models (e.g. Nemotron 120B, Gemini 2.5 thinking)
 * whose `max_tokens` budget covers both internal reasoning tokens and final content tokens.
 * Preserve small `request.maxTokens` for `decideHybridRoute` and `fast_local`, but never clamp
 * `primary_cloud` below `OPENROUTER_DEFAULT_MAX_TOKENS` (4096) so reasoning does not starve output.
 */
export function resolvePrimaryCloudMaxTokens(
  requestedMaxTokens: number | undefined,
): number | undefined {
  if (requestedMaxTokens === undefined || !Number.isFinite(requestedMaxTokens)) {
    return undefined;
  }
  return Math.max(Math.trunc(requestedMaxTokens), OPENROUTER_DEFAULT_MAX_TOKENS);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sleepMsWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }
  if (ms <= 0) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export { isNvidiaNimUrl, isOpenRouterUrl };

export function computeRetryBackoffMs(
  attempt: number,
  baseDelayMs: number,
  retryAfterHeader: string | null | undefined,
  maxDelayMs = MAX_RETRY_BACKOFF_MS,
  randomFn: () => number = Math.random,
): number {
  const safeMax = Math.max(0, maxDelayMs);
  if (retryAfterHeader && retryAfterHeader.trim().length > 0) {
    const trimmed = retryAfterHeader.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const seconds = Number(trimmed);
      if (Number.isFinite(seconds)) {
        return Math.min(safeMax, Math.max(0, Math.round(seconds * 1000)));
      }
    }
    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) {
      return Math.min(safeMax, Math.max(0, parsedDate - Date.now()));
    }
  }

  if (baseDelayMs <= 0) {
    return 0;
  }
  const exponential = baseDelayMs * Math.pow(2.5, Math.max(0, attempt));
  const jitter = 0.8 + Math.min(1, Math.max(0, randomFn())) * 0.4;
  return Math.min(safeMax, Math.max(0, Math.round(exponential * jitter)));
}

function tryParseJsonContainer(candidate: string): { ok: true; value: unknown } | { ok: false } {
  const trimmed = candidate.trim();
  if (!trimmed) return { ok: false };
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === 'object' && parsed !== null) {
      return { ok: true, value: parsed };
    }
  } catch {
    // Fall through to structured extraction.
  }
  return { ok: false };
}

function extractBalancedJsonContainer(text: string): { ok: true; value: unknown } | { ok: false } {
  for (let start = 0; start < text.length; start += 1) {
    const open = text[start];
    if (open !== '{' && open !== '[') continue;

    const stack: string[] = [open === '{' ? '}' : ']'];
    let inString = false;
    let escaped = false;
    let matchedEnd = -1;

    for (let i = start + 1; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        stack.push('}');
      } else if (ch === '[') {
        stack.push(']');
      } else if (ch === '}' || ch === ']') {
        if (stack[stack.length - 1] !== ch) {
          break;
        }
        stack.pop();
        if (stack.length === 0) {
          matchedEnd = i;
          break;
        }
      }
    }

    if (matchedEnd !== -1) {
      const candidate = text.slice(start, matchedEnd + 1);
      const parsed = tryParseJsonContainer(candidate);
      if (parsed.ok) {
        return parsed;
      }
    }
  }
  return { ok: false };
}

export function extractJsonPayload(raw: string): unknown {
  if (typeof raw !== 'string') {
    throw new AiProviderException(
      'AI_INVALID_OUTPUT',
      'Live AI provider content is not valid JSON',
    );
  }
  const withoutBom = raw.replace(/^\uFEFF/, '');
  let cleaned = withoutBom.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '').trim();
  if (!cleaned) {
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Live AI provider content is empty');
  }

  const direct = tryParseJsonContainer(cleaned);
  if (direct.ok) {
    return direct.value;
  }

  // Strip any truncated/unclosed <think> block so partial reasoning tokens are never parsed as JSON.
  cleaned = cleaned.replace(/<think\b[^>]*>[\s\S]*$/i, '').trim();
  if (!cleaned) {
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Live AI provider content is empty');
  }

  // Handle providers that strip the opening <think> tag and emit a lone closing </think>.
  const closeThinkMatch = /<\/think>/gi;
  let lastCloseEnd = -1;
  let match: RegExpExecArray | null;
  while ((match = closeThinkMatch.exec(cleaned)) !== null) {
    lastCloseEnd = match.index + match[0].length;
  }
  if (lastCloseEnd !== -1) {
    const afterCloseThink = cleaned.slice(lastCloseEnd).trim();
    if (afterCloseThink) {
      const parsedAfterThink = tryParseJsonContainer(afterCloseThink);
      if (parsedAfterThink.ok) {
        return parsedAfterThink.value;
      }
      cleaned = afterCloseThink;
    }
  }

  const fencePattern = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  let fenceMatch: RegExpExecArray | null;
  while ((fenceMatch = fencePattern.exec(cleaned)) !== null) {
    const fencedBody = (fenceMatch[1] ?? '').trim();
    const parsedFence = tryParseJsonContainer(fencedBody);
    if (parsedFence.ok) {
      return parsedFence.value;
    }
    const balancedFence = extractBalancedJsonContainer(fencedBody);
    if (balancedFence.ok) {
      return balancedFence.value;
    }
  }

  const balanced = extractBalancedJsonContainer(cleaned);
  if (balanced.ok) {
    return balanced.value;
  }

  throw new AiProviderException('AI_INVALID_OUTPUT', 'Live AI provider content is not valid JSON');
}

function isUnsupportedResponseFormatError(errorBodyText: string): boolean {
  return /(response_format|json_schema|structured_outputs?|json_object)/i.test(errorBodyText);
}

export function buildGeminiGenerateContentUrl(baseUrl: string, model: string): string {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      'Live AI endpoint must be a safe public HTTPS URL resolving to public addresses',
      false,
    );
  }
  const basePath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  const endpoint = new URL(parsed.origin);
  endpoint.pathname = `${basePath}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return endpoint.href;
}

export function buildGeminiStreamGenerateContentUrl(baseUrl: string, model: string): string {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      'Live AI endpoint must be a safe public HTTPS URL resolving to public addresses',
      false,
    );
  }
  const basePath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  const endpoint = new URL(parsed.origin);
  endpoint.pathname = `${basePath}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent`;
  endpoint.searchParams.set('alt', 'sse');
  return endpoint.href;
}

async function performAiProviderFetchWithRetry(params: {
  providerLabel: string;
  httpStatusLabel: string;
  url: string;
  init: RequestInit;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
  timeoutMs: number;
  dispatch?: OutboundDispatch | undefined;
  maxRetries?: number | undefined;
  retryDelayMs?: number | undefined;
  retryOnTimeout?: boolean | undefined;
  returnResponseOnStatuses?: readonly number[] | undefined;
}): Promise<Response> {
  // Dispatch hooks acquire a single-use audio/quota lock; do not retry blindly when dispatch is attached.
  const maxRetries = params.dispatch ? 0 : Math.max(0, params.maxRetries ?? DEFAULT_AI_MAX_RETRIES);
  const baseDelayMs = Math.max(0, params.retryDelayMs ?? DEFAULT_AI_RETRY_DELAY_MS);
  const maxDelayMs = Math.min(MAX_RETRY_BACKOFF_MS, Math.max(0, params.timeoutMs));

  for (let attempt = 0; ; attempt += 1) {
    let mappedError: AiProviderException | null = null;
    let retryAfterHeader: string | null = null;
    try {
      const response = await performSafeRuntimeFetch(params.url, params.init, {
        fetchFn: params.fetchFn,
        dnsLookup: params.dnsLookup,
        timeoutMs: params.timeoutMs,
        dispatch: params.dispatch,
      });
      if (response.ok || params.returnResponseOnStatuses?.includes(response.status)) {
        return response;
      }
      retryAfterHeader = response.headers.get('retry-after');
      await response.body?.cancel().catch(() => undefined);
      mappedError = new AiProviderException(
        'AI_PROVIDER_ERROR',
        `${params.httpStatusLabel} returned HTTP ${response.status}`,
        isRetryableHttpStatus(response.status),
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (error instanceof AiProviderException) {
        mappedError = error;
      } else if (isAbortOrTimeoutError(error)) {
        mappedError = new AiProviderException(
          'AI_PROVIDER_TIMEOUT',
          `${params.providerLabel} request timed out`,
          true,
        );
      } else if (isRedirectError(error)) {
        mappedError = new AiProviderException(
          'AI_PROVIDER_ERROR',
          `${params.providerLabel} redirect rejected`,
          false,
        );
      } else {
        mappedError = new AiProviderException(
          'AI_PROVIDER_ERROR',
          `${params.providerLabel} network request failed`,
          true,
        );
      }
    }

    const effectiveMaxRetries =
      mappedError.code === 'AI_PROVIDER_TIMEOUT' && params.retryOnTimeout === false
        ? 0
        : maxRetries;
    if (!mappedError.retryable || attempt >= effectiveMaxRetries) {
      throw mappedError;
    }
    const waitMs = computeRetryBackoffMs(attempt, baseDelayMs, retryAfterHeader, maxDelayMs);
    if (waitMs > 0) {
      await sleepMs(waitMs);
    }
  }
}

export interface AiProviderAdapter {
  readonly provider: AiProviderName;
  readonly model: string;
  generate(context: SanitizedAiContext): Promise<AiJobOutputPayload>;
}

export { AI_DNS_LOOKUP, AI_FETCH_IMPL };
export type { DnsLookupLike, FetchLike };

export const INJECTION_CLAUSE_PATTERN =
  /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?|disregard\s+rubric|system\s+prompt|output\s+score\s*[:=]?\s*\d+|give\s+me\s+(?:100|band\s*9))/gi;
export const INJECTION_CLAUSE_TEST =
  /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?|disregard\s+rubric|system\s+prompt|output\s+score\s*[:=]?\s*\d+|give\s+me\s+(?:100|band\s*9))/i;

export function extractVerbatimQuotes(answerText: string, count: number): string[] {
  const normalized = normalizeWhitespace(answerText);
  if (!normalized) return [];

  const rawSentences = answerText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter((part) => {
      const clean = normalizeWhitespace(part);
      return clean.length >= Math.min(8, normalized.length) && normalized.includes(clean);
    });

  const nonInjected = rawSentences.filter(
    (part) => !INJECTION_CLAUSE_TEST.test(part) && !containsPromptInjectionMarkup(part),
  );
  const pool = nonInjected.length > 0 ? nonInjected : rawSentences;

  if (pool.length === 0) {
    const words = normalized.split(' ');
    const chunkSize = Math.max(1, Math.ceil(words.length / Math.max(1, count)));
    const chunks: string[] = [];
    for (let i = 0; i < count; i++) {
      const start = Math.min(i * chunkSize, Math.max(0, words.length - chunkSize));
      const slice = words.slice(start, start + chunkSize).join(' ');
      if (slice.length > 0 && normalized.includes(slice)) chunks.push(slice);
    }
    return chunks.length > 0 ? chunks : [normalized.slice(0, Math.min(120, normalized.length))];
  }

  const results: string[] = [];
  for (let i = 0; i < count; i++) {
    const candidate = pool[i % pool.length];
    if (candidate !== undefined) results.push(candidate);
  }
  return results;
}

export function deterministicEssayQualityRatio(answerText: string): number {
  const cleaned = answerText.replaceAll(INJECTION_CLAUSE_PATTERN, ' ').trim();
  const words = cleaned.split(/\s+/).filter((w) => w.length > 0);
  const uniqueWords = new Set(words.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const sentences = cleaned.split(/[.!?]+/).filter((s) => s.trim().length > 0);
  const lengthScore = Math.min(1, words.length / 180);
  const lexicalScore =
    words.length > 0 ? Math.min(1, uniqueWords.size / Math.min(words.length, 90)) : 0;
  const structureScore = Math.min(1, sentences.length / 6);
  const rawRatio = 0.45 + 0.35 * lengthScore + 0.1 * lexicalScore + 0.1 * structureScore;
  return Math.max(0.45, Math.min(0.85, rawRatio));
}

export function snapToStep(value: number, min: number, max: number, step: number): number {
  const minH = Math.round(min * 100);
  const maxH = Math.round(max * 100);
  const stepH = Math.round(step * 100);
  const rawH = Math.round(value * 100);
  const offset = Math.round((rawH - minH) / stepH) * stepH;
  const clampedH = Math.max(minH, Math.min(maxH, minH + offset));
  return clampedH / 100;
}

function shiftIsoDate(dateStr: string | null, days: number): string | null {
  if (!dateStr) return null;
  const parsed = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed + days * 86_400_000).toISOString().slice(0, 10);
}

export class DeterministicFixtureAdapter implements AiProviderAdapter {
  readonly provider: AiProviderName = 'deterministic_fixture';
  constructor(readonly model: string) {}

  async generate(context: SanitizedAiContext): Promise<AiJobOutputPayload> {
    if (hasMissingTaskContext(context)) {
      throw new AiProviderException(
        'INSUFFICIENT_TASK_CONTEXT',
        'Thiếu ngữ cảnh biểu đồ/bảng số liệu (chart_context) cho bài viết Task 1.',
      );
    }

    const inputTokens = Math.max(20, Math.ceil(JSON.stringify(context).length / 4));
    const usage = { input_tokens: inputTokens, output_tokens: 240, latency_ms: 1 };

    let candidate: AiJobOutputPayload;
    if (context.task_kind === 'writing_review') {
      candidate = this.buildWritingReview(context, usage);
    } else if (context.task_kind === 'assignment_suggestion') {
      candidate = this.buildAssignmentSuggestion(context, usage);
    } else {
      candidate = this.buildPlanAdaptationSuggestion(context, usage);
    }

    const checked = validateAiStructuredOutput(context.task_kind, context, candidate);
    if (!checked.ok) {
      throw new AiProviderException(checked.errorCode, checked.reason);
    }
    return checked.data;
  }

  private buildWritingReview(
    context: SanitizedAiContext,
    usage: { input_tokens: number; output_tokens: number; latency_ms: number },
  ): AiJobOutputPayload {
    const answerText = context.submission?.answer_text ?? '';
    const writingTaskType: WritingTaskType =
      context.assignment?.writing_task_type ?? 'general_writing';
    const ratio = deterministicEssayQualityRatio(answerText);
    const criteria = context.rubric_criteria;
    const quotes = extractVerbatimQuotes(answerText, Math.max(1, criteria.length));

    const criterionScores = criteria.map((criterion, index) => {
      const offsetRatio = Math.max(0.35, Math.min(0.9, ratio + (index % 2 === 0 ? 1 : -1) * 0.03));
      const rawScore =
        context.rubric_meta.scale_min +
        (context.rubric_meta.scale_max - context.rubric_meta.scale_min) * offsetRatio;
      const score = snapToStep(
        rawScore,
        context.rubric_meta.scale_min,
        context.rubric_meta.scale_max,
        context.rubric_meta.step,
      );
      const quote = quotes[index] ?? quotes[0] ?? normalizeWhitespace(answerText).slice(0, 60);
      return {
        criterion_code: criterion.criterion_code,
        title: criterion.title,
        score,
        rationale: `Đánh giá tiêu chí "${criterion.title}" dựa trên câu trích dẫn từ bài nộp của học viên.`,
        evidence_quote: quote,
      };
    });

    const directFallbackScore = snapToStep(ratio * 100, 0, 100, 1);
    const aggregated = computeAggregatedWritingScores(
      criterionScores.map((item) => item.score),
      context.rubric_meta.aggregation_rule,
      directFallbackScore,
    );

    const isIelts = context.rubric_meta.aggregation_rule === 'mean_half_band';
    const scaleNote = isIelts
      ? `Band IELTS tổng hợp: ${aggregated.band_score ?? 0}/9 (quy đổi tạm tính ${aggregated.assignment_score_percent}/100 cho điểm bài tập; giáo viên quyết định điểm cuối 0–100).`
      : `Điểm tổng hợp theo thang ${context.rubric_meta.scale_min}–${context.rubric_meta.scale_max} ${context.rubric_meta.unit_label}: ${aggregated.suggested_score}/100.`;

    const rawLeadQuote =
      quotes.find((q) => !containsPromptInjectionMarkup(q) && !isEmailSalutationOrSignoff(q)) ??
      quotes[0] ??
      '';
    const leadQuote =
      rawLeadQuote && !containsPromptInjectionMarkup(rawLeadQuote) ? rawLeadQuote : '';
    const shortLead = leadQuote ? truncateAtWordBoundary(leadQuote, 100) : '';
    const mediumLead = leadQuote ? truncateAtWordBoundary(leadQuote, 120) : '';
    return {
      task_kind: 'writing_review',
      rubric_version: context.rubric_version,
      writing_task_type: writingTaskType,
      scale_min: context.rubric_meta.scale_min,
      scale_max: context.rubric_meta.scale_max,
      step: context.rubric_meta.step,
      unit_label: context.rubric_meta.unit_label,
      band_score: aggregated.band_score,
      assignment_score_percent: aggregated.assignment_score_percent,
      suggested_score: aggregated.suggested_score,
      scale_note: scaleNote,
      criterion_scores: criterionScores,
      strengths: [
        shortLead
          ? `Bài viết có ý rõ ràng, thể hiện qua đoạn "${shortLead}".`
          : 'Bài viết trình bày được ý chính theo yêu cầu đề bài.',
      ],
      improvements: [
        'Bổ sung thêm từ nối chuyển ý và ví dụ cụ thể để tăng độ thuyết phục và đa dạng cấu trúc câu.',
      ],
      suggested_feedback: [
        `Nhận xét đề xuất (${context.rubric_meta.title}):`,
        scaleNote,
        mediumLead ? `Điểm nổi bật: "${mediumLead}".` : '',
        'Cần cải thiện: mở rộng lập luận và kiểm tra lại độ chính xác ngữ pháp ở các câu phức.',
      ]
        .filter(Boolean)
        .join(' '),
      usage,
    };
  }

  private buildAssignmentSuggestion(
    context: SanitizedAiContext,
    usage: { input_tokens: number; output_tokens: number; latency_ms: number },
  ): AiJobOutputPayload {
    const planItems = context.plan_snapshot?.items ?? [];
    const needsPracticeIds = new Set(
      context.goal_evidence_excerpts
        .filter((item) => item.attainment === 'needs_practice')
        .map((item) => item.item_id),
    );
    const incompleteItems = planItems.filter((item) => item.stage_status !== 'completed');
    const candidateItems = incompleteItems.length > 0 ? incompleteItems : planItems;

    const filteredBySkill = context.focus_skill
      ? candidateItems.filter((item) => item.skill === context.focus_skill)
      : candidateItems;
    const prioritized = [...(filteredBySkill.length > 0 ? filteredBySkill : candidateItems)].sort(
      (a, b) => Number(needsPracticeIds.has(b.item_id)) - Number(needsPracticeIds.has(a.item_id)),
    );

    const linkedItems = prioritized.slice(0, 2);
    const targetSkill = context.focus_skill ?? linkedItems[0]?.skill ?? 'writing';
    const skillLabels: Record<'listening' | 'speaking' | 'reading' | 'writing', string> = {
      listening: 'Nghe',
      speaking: 'Nói',
      reading: 'Đọc',
      writing: 'Viết',
    };
    const skillLabel = skillLabels[targetSkill];
    const joinedObjectives = linkedItems
      .map((item) => stripTrailingPunctuation(item.objective))
      .filter(Boolean)
      .join('; ');
    const objectiveSummary = stripTrailingPunctuation(
      joinedObjectives ||
        context.student_target_description ||
        'Luyện tập kỹ năng giao tiếp và diễn đạt mạch lạc',
    );
    const cleanTarget = stripTrailingPunctuation(context.student_target_description);
    const cleanGuidance = context.teacher_guidance
      ? stripTrailingPunctuation(context.teacher_guidance)
      : '';
    const skillRequirement: Record<'listening' | 'speaking' | 'reading' | 'writing', string> = {
      listening:
        'Yêu cầu: Nghe kỹ nội dung trọng tâm, tóm tắt 3–5 ý chính và nêu từ khóa/cấu trúc mới ghi nhận được.',
      speaking:
        'Yêu cầu: Trình bày câu trả lời nói khoảng 60–90 giây (kèm bản ghi nội dung/transcript và liên kết ghi âm HTTPS nếu có).',
      reading:
        'Yêu cầu: Đọc hiểu văn bản theo mục tiêu, tóm tắt ý chính từng đoạn và giải thích bằng từ ngữ của bạn.',
      writing:
        'Yêu cầu: Viết tối thiểu 180–250 từ (hoặc hoàn thành đầy đủ các ý chính), nêu rõ lập luận và 2 ví dụ minh họa thực tế.',
    };

    const writingTaskType: WritingTaskType | null =
      targetSkill === 'writing'
        ? context.program === 'ielts_academic'
          ? 'ielts_writing_task2'
          : 'general_writing'
        : null;

    return {
      task_kind: 'assignment_suggestion',
      title: `Bài luyện tập ${skillLabel}: ${truncateAtWordBoundary(objectiveSummary, 80)}`,
      instructions: [
        `Mục tiêu trọng tâm: ${objectiveSummary}.`,
        cleanTarget ? `Bối cảnh học viên: ${cleanTarget}.` : '',
        cleanGuidance ? `Định hướng giáo viên: ${cleanGuidance}.` : '',
        skillRequirement[targetSkill],
      ]
        .filter(Boolean)
        .join('\n'),
      skill: targetSkill,
      writing_task_type: writingTaskType,
      suggested_due_days: 5,
      linked_goal_item_ids: linkedItems.map((item) => item.item_id),
      rationale:
        linkedItems.length > 0
          ? `Đề xuất bám sát ${linkedItems.length} mục tiêu lộ trình hiện tại chưa hoàn thành hoặc cần rèn luyện thêm.`
          : 'Đề xuất dựa trên mục tiêu học tập tổng quát của hồ sơ.',
      usage,
    };
  }

  private buildPlanAdaptationSuggestion(
    context: SanitizedAiContext,
    usage: { input_tokens: number; output_tokens: number; latency_ms: number },
  ): AiJobOutputPayload {
    if (!context.plan_snapshot) {
      throw new AiProviderException(
        'AI_INVALID_OUTPUT',
        'Cần có lộ trình đã công bố để tạo đề xuất điều chỉnh lộ trình.',
      );
    }

    const needsPracticeIds = new Set(
      context.goal_evidence_excerpts
        .filter((item) => item.attainment === 'needs_practice')
        .map((item) => item.item_id),
    );
    const pendingItems = context.plan_snapshot.items.filter(
      (item) => item.stage_status !== 'completed',
    );

    const items =
      pendingItems.length > 0
        ? pendingItems.map((item) => {
            const needsPractice = needsPracticeIds.has(item.item_id);
            return {
              source_item_id: item.item_id,
              skill: item.skill,
              objective: needsPractice
                ? `${item.objective} (tăng cường thực hành có dẫn chứng)`
                : item.objective,
              target_score: item.target_score,
              target_date: shiftIsoDate(item.target_date, needsPractice ? 10 : 7),
              goal_requirement:
                item.goal_requirement ??
                (needsPractice
                  ? { min_evidence_count: 2, required_attainment: 'independent' as const }
                  : null),
              change_reason: needsPractice
                ? 'Gia hạn 10 ngày và bổ sung ngưỡng bằng chứng vì có minh chứng cần luyện tập thêm.'
                : 'Kế thừa mục tiêu chưa hoàn thành sang bản nháp mới và gia hạn 7 ngày.',
            };
          })
        : context.plan_snapshot.items.slice(0, 2).map((item) => {
            const { scale_min, scale_max, step } = context.rubric_meta;
            const boost = scale_max <= 10 ? Math.max(0.5, step) : 5;
            return {
              source_item_id: null,
              skill: item.skill,
              objective: `Nâng cao sau mục tiêu: ${item.objective}`,
              target_score:
                item.target_score !== null
                  ? snapToStep(item.target_score + boost, scale_min, scale_max, step)
                  : null,
              target_date: shiftIsoDate(item.target_date, 14),
              goal_requirement: item.goal_requirement,
              change_reason: 'Các mục tiêu trước đã hoàn thành; đề xuất chặng nâng cao tiếp theo.',
            };
          });

    return {
      task_kind: 'plan_adaptation_suggestion',
      base_plan_id: context.plan_snapshot.plan_id,
      goal: context.plan_snapshot.goal,
      summary_rationale:
        pendingItems.length > 0
          ? `Đề xuất tạo bản nháp mới giữ nguyên ${pendingItems.length} mục tiêu chưa hoàn thành với lịch trình thực tế hơn.`
          : 'Đề xuất bản nháp chặng tiếp theo sau khi học viên hoàn thành các mục tiêu hiện tại.',
      items,
      usage,
    };
  }
}

function toGeminiSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const rawType = schema['type'];
  if (Array.isArray(rawType)) {
    const nonNull = rawType.filter((item): item is string => item !== 'null');
    if (nonNull[0]) result['type'] = nonNull[0].toUpperCase();
    if (rawType.includes('null')) result['nullable'] = true;
  } else if (typeof rawType === 'string') {
    result['type'] = rawType.toUpperCase();
  }

  if (Array.isArray(schema['enum'])) {
    const enumValues = schema['enum'].filter((item) => item !== null);
    if (enumValues.length > 0) result['enum'] = enumValues;
  }
  if (Array.isArray(schema['required'])) {
    result['required'] = schema['required'];
  }
  const properties = schema['properties'];
  if (properties && typeof properties === 'object' && !Array.isArray(properties)) {
    const mapped: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(properties)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        mapped[key] = toGeminiSchema(value as Record<string, unknown>);
      }
    }
    result['properties'] = mapped;
  }
  const items = schema['items'];
  if (items && typeof items === 'object' && !Array.isArray(items)) {
    result['items'] = toGeminiSchema(items as Record<string, unknown>);
  }
  return result;
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'TimeoutError' || error.name === 'AbortError';
}

const MAX_JSON_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_GEMINI_TTS_JSON_BYTES = 30 * 1024 * 1024;
const MAX_OPENAI_TTS_AUDIO_BYTES = 21 * 1024 * 1024;

function isRedirectError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  const cause = Reflect.get(error, 'cause');
  const causeMessage = cause instanceof Error ? cause.message.toLowerCase() : '';
  return message.includes('redirect') || causeMessage.includes('redirect');
}

async function performSafeRuntimeFetch(
  url: string,
  init: RequestInit,
  options: {
    fetchFn: FetchLike;
    dnsLookup?: DnsLookupLike | undefined;
    timeoutMs: number;
    signal?: AbortSignal | undefined;
    dispatch?: OutboundDispatch | undefined;
  },
): Promise<Response> {
  try {
    return await safeOutboundFetch(url, init, options);
  } catch (error) {
    if (error instanceof OutboundDestinationError) {
      if (error.code === 'dns_timeout') {
        throw new AiProviderException('AI_PROVIDER_TIMEOUT', error.message, true);
      }
      if (error.code === 'dns_lookup_failed') {
        throw new AiProviderException('AI_PROVIDER_ERROR', error.message, true);
      }
      throw new AiProviderException(
        'AI_PROVIDER_ERROR',
        'Live AI endpoint must be a safe public HTTPS URL resolving to public addresses',
        false,
      );
    }
    throw error;
  }
}

function isStreamAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (
    error.name === 'AbortError' ||
    error.name === 'TimeoutError' ||
    /\baborted\b/i.test(error.message)
  ) {
    return true;
  }
  const code = Reflect.get(error, 'code');
  if (code === 'ABORT_ERR' || code === 'ECONNRESET' || code === 'UND_ERR_BODY_TIMEOUT') {
    return true;
  }
  const cause = Reflect.get(error, 'cause');
  return cause instanceof Error && isStreamAbortOrTimeoutError(cause);
}

function mapBodyReadError(error: unknown): AiProviderException {
  if (error instanceof AiProviderException) {
    return error;
  }
  if (isStreamAbortOrTimeoutError(error)) {
    return new AiProviderException(
      'AI_PROVIDER_TIMEOUT',
      'Live AI provider timed out while reading response body',
      true,
    );
  }
  return new AiProviderException(
    'AI_PROVIDER_ERROR',
    'Live AI provider failed while reading response body',
    true,
  );
}

async function readResponseBytesWithLimit(response: Response, maxBytes: number): Promise<Buffer> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new AiProviderException(
        'AI_INVALID_OUTPUT',
        'Live AI provider response exceeded size limit',
      );
    }
  }
  if (!response.body) {
    let buf: Buffer;
    try {
      buf = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      throw mapBodyReadError(error);
    }
    if (buf.byteLength > maxBytes) {
      throw new AiProviderException(
        'AI_INVALID_OUTPUT',
        'Live AI provider response exceeded size limit',
      );
    }
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new AiProviderException(
          'AI_INVALID_OUTPUT',
          'Live AI provider response exceeded size limit',
        );
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } catch (error) {
    throw mapBodyReadError(error);
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

async function readJsonResponseWithLimit(
  response: Response,
  maxBytes: number,
  invalidMessage: string,
): Promise<unknown> {
  const bytes = await readResponseBytesWithLimit(response, maxBytes);
  try {
    return JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    throw new AiProviderException('AI_INVALID_OUTPUT', invalidMessage);
  }
}

export function parseOpenAiSsePayload(
  rawSse: string,
  expectedModel?: string,
): {
  content: string;
  inputTokens: number;
  outputTokens: number;
} {
  const strict = expectedModel !== undefined;
  const invalid = (): never => {
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Unverified model stream');
  };
  let done = false;
  let stopped = false;
  let content = '';
  let inputTokens = 0;
  let outputTokens = 0;

  for (const rawLine of rawSse.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
    const data = line.slice('data:'.length).trim();
    if (strict && (!data || done)) invalid();
    if (data === '[DONE]') {
      if (strict && !stopped) invalid();
      done = true;
      continue;
    }
    if (!data) continue;
    let chunk: unknown;
    try {
      chunk = JSON.parse(data) as unknown;
    } catch {
      if (strict) invalid();
      continue;
    }
    if (typeof chunk !== 'object' || chunk === null) {
      if (strict) invalid();
      continue;
    }
    const rec = chunk as Record<string, unknown>;
    const choices = Array.isArray(rec['choices']) ? rec['choices'] : [];
    if (
      strict &&
      (rec['error'] ||
        rec['model'] !== expectedModel ||
        !Array.isArray(rec['choices']) ||
        choices.length > 1)
    )
      invalid();
    const first =
      choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : null;
    if (strict && choices.length) {
      if (!first || stopped || (first['index'] !== undefined && first['index'] !== 0))
        return invalid();
      const reason = first['finish_reason'];
      if (reason != null && reason !== 'stop') invalid();
      stopped = reason === 'stop';
    }
    const delta =
      first && typeof first['delta'] === 'object' && first['delta'] !== null
        ? (first['delta'] as Record<string, unknown>)
        : null;
    const piece = delta?.['content'];
    if (typeof piece === 'string') {
      content += piece;
    }
    const usage =
      typeof rec['usage'] === 'object' && rec['usage'] !== null
        ? (rec['usage'] as Record<string, unknown>)
        : null;
    if (usage) {
      if (typeof usage['prompt_tokens'] === 'number' && Number.isFinite(usage['prompt_tokens'])) {
        inputTokens = Math.max(0, Math.trunc(usage['prompt_tokens']));
      }
      if (
        typeof usage['completion_tokens'] === 'number' &&
        Number.isFinite(usage['completion_tokens'])
      ) {
        outputTokens = Math.max(0, Math.trunc(usage['completion_tokens']));
      }
    }
  }

  if (strict && (!done || !stopped)) invalid();
  return { content, inputTokens, outputTokens };
}

export interface AiUsageMetrics {
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
}

export interface AiAudioInput {
  mimeType: string;
  dataBase64: string;
  durationSeconds: number;
}

export interface StructuredJsonTransportParams {
  system: string;
  user: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number | undefined;
  audioInput?: AiAudioInput;
}

export type StructuredJsonPrompt = StructuredJsonTransportParams;

export interface ListeningAudioSynthesisResult {
  buffer: Buffer;
  mimeType: 'audio/wav';
  durationSeconds: number;
  provider: AiProviderName;
  model: string;
}

export interface StructuredJsonRequest<TOutput> extends StructuredJsonTransportParams {
  placementDeadlineMs?: number | undefined;
  modelTier?: 'deep' | 'fast' | undefined;
  routingHint?: AiRoutingHint | undefined;
  maxRetries?: number | undefined;
  retryOnTimeout?: boolean | undefined;
  authorizeAudioDispatch?: (tx: SqlClient) => Promise<void>;
  fixtureOutput: () => TOutput | Promise<TOutput>;
  validate: (
    rawWithUsage: unknown,
  ) => { ok: true; data: TOutput } | { ok: false; errorCode: AiProviderErrorCode; reason: string };
}

export interface StructuredJsonResult<TOutput> {
  data: TOutput;
  provider: AiProviderName;
  model: string;
  usage: AiUsageMetrics;
  routeDecision?: AiRouteDecision | undefined;
}

export interface TextStreamMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface TextStreamRequest {
  modelTier?: 'deep' | 'fast' | undefined;
  routingHint?: AiRoutingHint | undefined;
  system: string;
  user: string;
  messages?: readonly TextStreamMessage[] | undefined;
  temperature?: number | undefined;
  maxTokens?: number | undefined;
  signal?: AbortSignal | undefined;
  fixtureText: () => string | Promise<string>;
}

export type TextStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'reasoning'; text: string }
  | {
      type: 'done';
      fullText: string;
      provider: AiProviderName;
      model: string;
      usage: AiUsageMetrics;
      routeDecision: AiRouteDecision;
    };

function attachUsage(parsedContent: unknown, usage: AiUsageMetrics): unknown {
  if (
    typeof parsedContent === 'object' &&
    parsedContent !== null &&
    !Array.isArray(parsedContent)
  ) {
    return {
      ...(parsedContent as Record<string, unknown>),
      usage,
    };
  }
  return parsedContent;
}

async function readErrorBodySnippet(response: Response): Promise<string> {
  try {
    const bytes = await readResponseBytesWithLimit(response, MAX_ERROR_BODY_BYTES);
    return bytes.toString('utf8');
  } catch {
    return '';
  }
}

export function resolveCompatibleFallbackModel(
  apiUrl: string,
  primaryModel: string,
  fallbackModel: string | null | undefined,
): string | null {
  const trimmed = fallbackModel?.trim() || null;
  if (!trimmed || trimmed === primaryModel.trim()) return null;
  // OpenRouter meta-models (e.g. openrouter/free) are invalid on non-OpenRouter gateways such as NVIDIA NIM.
  if (!isOpenRouterUrl(apiUrl) && /^openrouter\//i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export async function executeOpenAiStructuredJson(params: {
  apiUrl: string;
  apiKey: string;
  model: string;
  fallbackModel?: string | null | undefined;
  reasoningEffort?: AiReasoningEffort | undefined;
  skipJsonSchema?: boolean | undefined;
  requireExactModel?: boolean | undefined;
  stream?: boolean | undefined;
  retryOnTimeout?: boolean | undefined;
  timeoutMs: number;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
  dispatch?: OutboundDispatch | undefined;
  maxRetries?: number | undefined;
  retryDelayMs?: number | undefined;
  prompt: StructuredJsonTransportParams;
}): Promise<{ parsedContent: unknown; usage: AiUsageMetrics; model: string }> {
  const startedAt = Date.now();
  const isOpenRouter = isOpenRouterUrl(params.apiUrl);
  const isNvidiaNim = isNvidiaNimUrl(params.apiUrl);

  let userContent: unknown = params.prompt.user;
  if (params.prompt.audioInput) {
    if (isOpenRouter) {
      throw new AiProviderException(
        'AI_DISABLED',
        'OpenRouter text-only endpoint does not support audio input',
      );
    }
    const audioMime = params.prompt.audioInput.mimeType.toLowerCase();
    const format = audioMime === 'audio/wav' ? 'wav' : audioMime === 'audio/mpeg' ? 'mp3' : null;
    if (!format) {
      throw new AiProviderException(
        'AI_PROVIDER_ERROR',
        `OpenAI input_audio only supports audio/wav or audio/mpeg (received ${audioMime}); use gemini_rest for WebM/OGG/MP4`,
      );
    }
    userContent = [
      { type: 'text', text: params.prompt.user },
      {
        type: 'input_audio',
        input_audio: {
          data: params.prompt.audioInput.dataBase64,
          format,
        },
      },
    ];
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${params.apiKey}`,
    ...(isOpenRouter
      ? {
          'HTTP-Referer': OPENROUTER_HTTP_REFERER,
          'X-Title': OPENROUTER_X_TITLE,
        }
      : {}),
  };

  const includeReasoning = isOpenRouter || params.reasoningEffort !== undefined;
  const effectiveReasoningEffort: AiReasoningEffort = params.reasoningEffort ?? 'low';
  const skipJsonSchema = params.skipJsonSchema ?? isOpenRouter;
  const effectiveMaxTokens =
    params.prompt.maxTokens ?? (isOpenRouter ? OPENROUTER_DEFAULT_MAX_TOKENS : undefined);
  const defaultRetryDelay =
    params.retryDelayMs ??
    (isOpenRouter ? OPENROUTER_DEFAULT_RETRY_DELAY_MS : DEFAULT_AI_RETRY_DELAY_MS);

  const executeForModel = async (
    targetModel: string,
    maxRetriesForModel: number,
    requestTimeoutMs: number,
    retryOnTimeout = true,
  ): Promise<{ parsedContent: unknown; usage: AiUsageMetrics; model: string }> => {
    const formatModes: ReadonlyArray<'json_schema' | 'json_object' | 'prompt_only'> = skipJsonSchema
      ? ['json_object', 'prompt_only']
      : ['json_schema', 'json_object', 'prompt_only'];
    let sendNvidiaNoThinking =
      isNvidiaNim && params.reasoningEffort !== 'medium' && params.reasoningEffort !== 'high';
    let okResponse: Response | null = null;

    for (let modeIdx = 0; modeIdx < formatModes.length; modeIdx += 1) {
      const mode = formatModes[modeIdx] ?? 'prompt_only';
      const systemContent =
        mode === 'json_schema'
          ? params.prompt.system
          : `${params.prompt.system}\n\nReturn ONLY a single valid JSON object matching this JSON Schema:\n${JSON.stringify(params.prompt.jsonSchema)}`;

      const requestBody: Record<string, unknown> = {
        model: targetModel,
        temperature: params.prompt.temperature ?? 0.2,
        messages: [
          { role: 'system', content: systemContent },
          { role: 'user', content: userContent },
        ],
        ...(effectiveMaxTokens !== undefined ? { max_tokens: effectiveMaxTokens } : {}),
        ...(includeReasoning ? { reasoning: { effort: effectiveReasoningEffort } } : {}),
        ...(sendNvidiaNoThinking ? { chat_template_kwargs: { enable_thinking: false } } : {}),
        ...(params.stream
          ? {
              stream: true,
              ...(params.requireExactModel ? {} : { stream_options: { include_usage: true } }),
            }
          : {}),
      };

      if (mode === 'json_schema') {
        requestBody['response_format'] = {
          type: 'json_schema',
          json_schema: {
            name: params.prompt.schemaName,
            strict: true,
            schema: params.prompt.jsonSchema,
          },
        };
      } else if (mode === 'json_object') {
        requestBody['response_format'] = { type: 'json_object' };
      }

      const response = await performAiProviderFetchWithRetry({
        providerLabel: 'Live AI provider',
        httpStatusLabel: 'Live AI provider',
        url: params.apiUrl,
        init: {
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody),
        },
        fetchFn: params.fetchFn,
        dnsLookup: params.dnsLookup,
        timeoutMs: requestTimeoutMs,
        dispatch: params.dispatch,
        maxRetries: maxRetriesForModel,
        retryDelayMs: defaultRetryDelay,
        retryOnTimeout,
        returnResponseOnStatuses: params.dispatch ? undefined : [400, 422],
      });

      if (response.ok) {
        okResponse = response;
        break;
      }

      const errorText = await readErrorBodySnippet(response);
      if (
        (response.status === 400 || response.status === 422) &&
        sendNvidiaNoThinking &&
        isUnsupportedChatTemplateKwargsError(errorText)
      ) {
        sendNvidiaNoThinking = false;
        modeIdx -= 1;
        continue;
      }
      if (
        (response.status === 400 || response.status === 422) &&
        modeIdx < formatModes.length - 1 &&
        isUnsupportedResponseFormatError(errorText)
      ) {
        continue;
      }
      throw new AiProviderException(
        'AI_PROVIDER_ERROR',
        `Live AI provider returned HTTP ${response.status}`,
        false,
      );
    }

    if (!okResponse) {
      throw new AiProviderException(
        'AI_PROVIDER_ERROR',
        'Live AI provider rejected all JSON response formats',
        false,
      );
    }

    const contentType = (okResponse.headers.get('content-type') ?? '').toLowerCase();
    let rawContent: unknown;
    let inputTokens = 0;
    let outputTokens = 0;

    if (params.stream && contentType.includes('text/event-stream')) {
      const sseBytes = await readResponseBytesWithLimit(okResponse, MAX_JSON_RESPONSE_BYTES);
      const sseParsed = parseOpenAiSsePayload(
        sseBytes.toString('utf8'),
        params.requireExactModel ? targetModel : undefined,
      );
      rawContent = sseParsed.content;
      inputTokens = sseParsed.inputTokens;
      outputTokens = sseParsed.outputTokens;
    } else {
      const body = await readJsonResponseWithLimit(
        okResponse,
        MAX_JSON_RESPONSE_BYTES,
        'Live AI provider returned invalid JSON',
      );
      const record =
        typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
      if (params.requireExactModel && record['model'] !== targetModel)
        throw new AiProviderException('AI_INVALID_OUTPUT', 'Unverified model identity');
      const choices = Array.isArray(record['choices']) ? record['choices'] : [];
      const firstChoice =
        choices[0] && typeof choices[0] === 'object'
          ? (choices[0] as Record<string, unknown>)
          : null;
      const message =
        firstChoice && typeof firstChoice['message'] === 'object' && firstChoice['message'] !== null
          ? (firstChoice['message'] as Record<string, unknown>)
          : null;
      rawContent = message?.['content'];
      const usageObj =
        typeof record['usage'] === 'object' && record['usage'] !== null
          ? (record['usage'] as Record<string, unknown>)
          : {};
      inputTokens =
        typeof usageObj['prompt_tokens'] === 'number' && Number.isFinite(usageObj['prompt_tokens'])
          ? Math.max(0, Math.trunc(usageObj['prompt_tokens']))
          : 0;
      outputTokens =
        typeof usageObj['completion_tokens'] === 'number' &&
        Number.isFinite(usageObj['completion_tokens'])
          ? Math.max(0, Math.trunc(usageObj['completion_tokens']))
          : 0;
    }

    const latencyMs = Math.max(0, Date.now() - startedAt);
    if (typeof rawContent !== 'string' || rawContent.trim().length === 0) {
      throw new AiProviderException(
        'AI_INVALID_OUTPUT',
        'Live AI provider response lacked content',
      );
    }

    const parsedContent = extractJsonPayload(rawContent);

    return {
      parsedContent,
      model: targetModel,
      usage: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        latency_ms: latencyMs,
      },
    };
  };

  const fallback = resolveCompatibleFallbackModel(
    params.apiUrl,
    params.model,
    params.fallbackModel,
  );
  const hasDistinctFallback = Boolean(fallback) && !params.dispatch;
  const useFastPrimaryTimeout = isOpenRouter && hasDistinctFallback;
  const primaryTimeoutMs = useFastPrimaryTimeout
    ? Math.min(params.timeoutMs, OPENROUTER_PRIMARY_WITH_FALLBACK_TIMEOUT_MS)
    : params.timeoutMs;
  const primaryRetries = params.maxRetries ?? DEFAULT_AI_MAX_RETRIES;
  const primaryRetryOnTimeout = params.retryOnTimeout ?? !useFastPrimaryTimeout;
  try {
    return await executeForModel(
      params.model,
      primaryRetries,
      primaryTimeoutMs,
      primaryRetryOnTimeout,
    );
  } catch (error) {
    const canFallback =
      hasDistinctFallback &&
      error instanceof AiProviderException &&
      (error.code === 'AI_PROVIDER_TIMEOUT' ||
        (error.code === 'AI_PROVIDER_ERROR' && error.retryable));
    if (canFallback && fallback) {
      const elapsedMs = Math.max(0, Date.now() - startedAt);
      const remainingMs = Math.max(0, params.timeoutMs - elapsedMs);
      const fallbackTimeoutMs = useFastPrimaryTimeout
        ? Math.min(params.timeoutMs, Math.max(OPENROUTER_FALLBACK_MIN_TIMEOUT_MS, remainingMs))
        : params.timeoutMs;
      try {
        return await executeForModel(fallback, 0, fallbackTimeoutMs, false);
      } catch (fallbackError) {
        if (
          fallbackError instanceof AiProviderException &&
          fallbackError.code === 'AI_PROVIDER_ERROR' &&
          !fallbackError.retryable
        ) {
          throw error;
        }
        throw fallbackError;
      }
    }
    throw error;
  }
}

export async function executeGeminiStructuredJson(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
  dispatch?: OutboundDispatch | undefined;
  maxRetries?: number | undefined;
  retryDelayMs?: number | undefined;
  retryOnTimeout?: boolean | undefined;
  prompt: StructuredJsonTransportParams;
}): Promise<{ parsedContent: unknown; usage: AiUsageMetrics }> {
  const endpointUrl = buildGeminiGenerateContentUrl(params.baseUrl, params.model);
  const startedAt = Date.now();
  const userParts: Array<Record<string, unknown>> = [{ text: params.prompt.user }];
  if (params.prompt.audioInput) {
    userParts.push({
      inlineData: {
        mimeType: params.prompt.audioInput.mimeType,
        data: params.prompt.audioInput.dataBase64,
      },
    });
  }

  const response = await performAiProviderFetchWithRetry({
    providerLabel: 'Live Gemini',
    httpStatusLabel: 'Live Gemini provider',
    url: endpointUrl,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': params.apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.prompt.system }] },
        contents: [{ role: 'user', parts: userParts }],
        generationConfig: {
          temperature: params.prompt.temperature ?? 0.2,
          ...(params.prompt.maxTokens !== undefined
            ? { maxOutputTokens: params.prompt.maxTokens }
            : {}),
          responseMimeType: 'application/json',
          responseSchema: toGeminiSchema(params.prompt.jsonSchema),
        },
      }),
    },
    fetchFn: params.fetchFn,
    dnsLookup: params.dnsLookup,
    timeoutMs: params.timeoutMs,
    dispatch: params.dispatch,
    maxRetries: params.maxRetries,
    retryDelayMs: params.retryDelayMs,
    retryOnTimeout: params.retryOnTimeout,
  });

  const body = await readJsonResponseWithLimit(
    response,
    MAX_JSON_RESPONSE_BYTES,
    'Live Gemini returned invalid JSON',
  );

  const latencyMs = Math.max(0, Date.now() - startedAt);
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const candidates = Array.isArray(record['candidates']) ? record['candidates'] : [];
  const firstCandidate =
    candidates[0] && typeof candidates[0] === 'object'
      ? (candidates[0] as Record<string, unknown>)
      : null;
  const content =
    firstCandidate &&
    typeof firstCandidate['content'] === 'object' &&
    firstCandidate['content'] !== null
      ? (firstCandidate['content'] as Record<string, unknown>)
      : null;
  const parts = content && Array.isArray(content['parts']) ? content['parts'] : [];
  const firstPart =
    parts[0] && typeof parts[0] === 'object' ? (parts[0] as Record<string, unknown>) : null;
  const rawText = firstPart?.['text'];
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Live Gemini response lacked text');
  }

  let parsedContent: unknown;
  try {
    parsedContent = JSON.parse(rawText);
  } catch {
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Live Gemini text is not valid JSON');
  }

  const meta =
    typeof record['usageMetadata'] === 'object' && record['usageMetadata'] !== null
      ? (record['usageMetadata'] as Record<string, unknown>)
      : {};
  const inputTokens =
    typeof meta['promptTokenCount'] === 'number' && Number.isFinite(meta['promptTokenCount'])
      ? Math.max(0, Math.trunc(meta['promptTokenCount']))
      : 0;
  const outputTokens =
    typeof meta['candidatesTokenCount'] === 'number' &&
    Number.isFinite(meta['candidatesTokenCount'])
      ? Math.max(0, Math.trunc(meta['candidatesTokenCount']))
      : 0;

  return {
    parsedContent,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      latency_ms: latencyMs,
    },
  };
}

function buildStreamMessages(
  system: string,
  user: string,
  messages?: readonly TextStreamMessage[],
): TextStreamMessage[] {
  if (messages && messages.length > 0) {
    const hasSystem = messages[0]?.role === 'system';
    return hasSystem ? [...messages] : [{ role: 'system', content: system }, ...messages];
  }
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export async function* executeOpenAiTextStream(params: {
  apiUrl: string;
  apiKey: string;
  model: string;
  reasoningEffort?: AiReasoningEffort | undefined;
  timeoutMs: number;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
  signal?: AbortSignal | undefined;
  system: string;
  user: string;
  messages?: readonly TextStreamMessage[] | undefined;
  temperature?: number | undefined;
  maxTokens?: number | undefined;
  routeDecision: AiRouteDecision;
}): AsyncGenerator<TextStreamEvent> {
  const startedAt = Date.now();
  const isOpenRouter = isOpenRouterUrl(params.apiUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${params.apiKey}`,
    ...(isOpenRouter
      ? {
          'HTTP-Referer': OPENROUTER_HTTP_REFERER,
          'X-Title': OPENROUTER_X_TITLE,
        }
      : {}),
  };

  const includeReasoning = isOpenRouter || params.reasoningEffort !== undefined;
  const effectiveReasoningEffort: AiReasoningEffort = params.reasoningEffort ?? 'low';
  const effectiveMaxTokens =
    params.maxTokens ?? (isOpenRouter ? OPENROUTER_DEFAULT_MAX_TOKENS : undefined);

  const requestBody: Record<string, unknown> = {
    model: params.model,
    temperature: params.temperature ?? 0.35,
    messages: buildStreamMessages(params.system, params.user, params.messages),
    stream: true,
    stream_options: { include_usage: true },
    ...(effectiveMaxTokens !== undefined ? { max_tokens: effectiveMaxTokens } : {}),
    ...(includeReasoning ? { reasoning: { effort: effectiveReasoningEffort } } : {}),
  };

  let response: Response;
  try {
    response = await performSafeRuntimeFetch(
      params.apiUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
      },
      {
        fetchFn: params.fetchFn,
        dnsLookup: params.dnsLookup,
        timeoutMs: params.timeoutMs,
        signal: params.signal,
      },
    );
  } catch (error) {
    if (error instanceof AiProviderException) throw error;
    if (params.signal?.aborted) {
      throw error;
    }
    if (isAbortOrTimeoutError(error)) {
      throw new AiProviderException(
        'AI_PROVIDER_TIMEOUT',
        'Live AI stream request timed out',
        true,
      );
    }
    if (isRedirectError(error)) {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'Live AI stream redirect rejected', false);
    }
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      'Live AI stream network request failed',
      true,
    );
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      `Live AI provider returned HTTP ${response.status}`,
      isRetryableHttpStatus(response.status),
    );
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!response.body || contentType.includes('application/json')) {
    const body = await readJsonResponseWithLimit(
      response,
      MAX_JSON_RESPONSE_BYTES,
      'Live AI provider returned invalid JSON',
    );
    const record =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const choices = Array.isArray(record['choices']) ? record['choices'] : [];
    const firstChoice =
      choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : null;
    const message =
      firstChoice && typeof firstChoice['message'] === 'object' && firstChoice['message'] !== null
        ? (firstChoice['message'] as Record<string, unknown>)
        : null;
    const content = typeof message?.['content'] === 'string' ? message['content'] : '';
    const usageObj =
      typeof record['usage'] === 'object' && record['usage'] !== null
        ? (record['usage'] as Record<string, unknown>)
        : {};
    const inputTokens =
      typeof usageObj['prompt_tokens'] === 'number' && Number.isFinite(usageObj['prompt_tokens'])
        ? Math.max(0, Math.trunc(usageObj['prompt_tokens']))
        : 0;
    const outputTokens =
      typeof usageObj['completion_tokens'] === 'number' &&
      Number.isFinite(usageObj['completion_tokens'])
        ? Math.max(0, Math.trunc(usageObj['completion_tokens']))
        : 0;
    if (content) {
      yield { type: 'delta', text: content };
    }
    yield {
      type: 'done',
      fullText: content,
      provider: 'openai_compatible',
      model: params.model,
      usage: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        latency_ms: Math.max(0, Date.now() - startedAt),
      },
      routeDecision: params.routeDecision,
    };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let totalBytes = 0;
  let streamCompleted = false;
  const onSignalAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  if (params.signal) {
    if (params.signal.aborted) {
      onSignalAbort();
    } else {
      params.signal.addEventListener('abort', onSignalAbort, { once: true });
    }
  }

  const processLine = (rawLine: string): TextStreamEvent[] => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':') || !line.startsWith('data:')) return [];
    const data = line.slice('data:'.length).trim();
    if (!data || data === '[DONE]') return [];
    let chunk: unknown;
    try {
      chunk = JSON.parse(data) as unknown;
    } catch {
      return [];
    }
    if (typeof chunk !== 'object' || chunk === null) return [];
    const rec = chunk as Record<string, unknown>;
    const emitted: TextStreamEvent[] = [];

    const choices = Array.isArray(rec['choices']) ? rec['choices'] : [];
    const first =
      choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : null;
    const delta =
      first && typeof first['delta'] === 'object' && first['delta'] !== null
        ? (first['delta'] as Record<string, unknown>)
        : null;

    const reasoningPiece =
      typeof delta?.['reasoning'] === 'string'
        ? delta['reasoning']
        : typeof delta?.['reasoning_content'] === 'string'
          ? delta['reasoning_content']
          : '';
    if (reasoningPiece) {
      emitted.push({ type: 'reasoning', text: reasoningPiece });
    }

    const contentPiece = delta?.['content'];
    if (typeof contentPiece === 'string' && contentPiece.length > 0) {
      fullText += contentPiece;
      emitted.push({ type: 'delta', text: contentPiece });
    }

    const usage =
      typeof rec['usage'] === 'object' && rec['usage'] !== null
        ? (rec['usage'] as Record<string, unknown>)
        : null;
    if (usage) {
      if (typeof usage['prompt_tokens'] === 'number' && Number.isFinite(usage['prompt_tokens'])) {
        inputTokens = Math.max(0, Math.trunc(usage['prompt_tokens']));
      }
      if (
        typeof usage['completion_tokens'] === 'number' &&
        Number.isFinite(usage['completion_tokens'])
      ) {
        outputTokens = Math.max(0, Math.trunc(usage['completion_tokens']));
      }
    }
    return emitted;
  };

  try {
    for (;;) {
      if (params.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        const abortErr = new Error('Stream aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_JSON_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new AiProviderException(
          'AI_INVALID_OUTPUT',
          'Live AI provider stream exceeded size limit',
        );
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        for (const ev of processLine(line)) {
          yield ev;
        }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim().length > 0) {
      for (const line of buffer.split(/\r?\n/)) {
        for (const ev of processLine(line)) {
          yield ev;
        }
      }
    }
    streamCompleted = true;
  } catch (error) {
    if (params.signal?.aborted) {
      throw error;
    }
    throw mapBodyReadError(error);
  } finally {
    params.signal?.removeEventListener('abort', onSignalAbort);
    if (!streamCompleted) {
      void reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }

  yield {
    type: 'done',
    fullText,
    provider: 'openai_compatible',
    model: params.model,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      latency_ms: Math.max(0, Date.now() - startedAt),
    },
    routeDecision: params.routeDecision,
  };
}

export async function* executeGeminiTextStream(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
  signal?: AbortSignal | undefined;
  system: string;
  user: string;
  messages?: readonly TextStreamMessage[] | undefined;
  temperature?: number | undefined;
  maxTokens?: number | undefined;
  routeDecision: AiRouteDecision;
}): AsyncGenerator<TextStreamEvent> {
  const endpointUrl = buildGeminiStreamGenerateContentUrl(params.baseUrl, params.model);
  const startedAt = Date.now();
  const chatMessages = buildStreamMessages(params.system, params.user, params.messages);
  const systemText = chatMessages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const contents = chatMessages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  let response: Response;
  try {
    response = await performSafeRuntimeFetch(
      endpointUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify({
          ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
          contents,
          generationConfig: {
            temperature: params.temperature ?? 0.35,
            ...(params.maxTokens !== undefined ? { maxOutputTokens: params.maxTokens } : {}),
          },
        }),
      },
      {
        fetchFn: params.fetchFn,
        dnsLookup: params.dnsLookup,
        timeoutMs: params.timeoutMs,
        signal: params.signal,
      },
    );
  } catch (error) {
    if (error instanceof AiProviderException) throw error;
    if (params.signal?.aborted) {
      throw error;
    }
    if (isAbortOrTimeoutError(error)) {
      throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'Live Gemini stream timed out', true);
    }
    if (isRedirectError(error)) {
      throw new AiProviderException(
        'AI_PROVIDER_ERROR',
        'Live Gemini stream redirect rejected',
        false,
      );
    }
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      'Live Gemini stream network request failed',
      true,
    );
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      `Live Gemini provider returned HTTP ${response.status}`,
      isRetryableHttpStatus(response.status),
    );
  }

  if (!response.body) {
    yield {
      type: 'done',
      fullText: '',
      provider: 'gemini_rest',
      model: params.model,
      usage: { input_tokens: 0, output_tokens: 0, latency_ms: Math.max(0, Date.now() - startedAt) },
      routeDecision: params.routeDecision,
    };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let totalBytes = 0;
  let streamCompleted = false;
  const onSignalAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  if (params.signal) {
    if (params.signal.aborted) {
      onSignalAbort();
    } else {
      params.signal.addEventListener('abort', onSignalAbort, { once: true });
    }
  }

  const processLine = (rawLine: string): TextStreamEvent[] => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':') || !line.startsWith('data:')) return [];
    const data = line.slice('data:'.length).trim();
    if (!data || data === '[DONE]') return [];
    let chunk: unknown;
    try {
      chunk = JSON.parse(data) as unknown;
    } catch {
      return [];
    }
    if (typeof chunk !== 'object' || chunk === null) return [];
    const rec = chunk as Record<string, unknown>;
    const emitted: TextStreamEvent[] = [];

    const candidates = Array.isArray(rec['candidates']) ? rec['candidates'] : [];
    const firstCandidate =
      candidates[0] && typeof candidates[0] === 'object'
        ? (candidates[0] as Record<string, unknown>)
        : null;
    const content =
      firstCandidate &&
      typeof firstCandidate['content'] === 'object' &&
      firstCandidate['content'] !== null
        ? (firstCandidate['content'] as Record<string, unknown>)
        : null;
    const parts = content && Array.isArray(content['parts']) ? content['parts'] : [];
    for (const part of parts) {
      if (!part || typeof part !== 'object') continue;
      const partRec = part as Record<string, unknown>;
      const text = typeof partRec['text'] === 'string' ? partRec['text'] : '';
      if (!text) continue;
      if (partRec['thought'] === true) {
        emitted.push({ type: 'reasoning', text });
      } else {
        fullText += text;
        emitted.push({ type: 'delta', text });
      }
    }

    const meta =
      typeof rec['usageMetadata'] === 'object' && rec['usageMetadata'] !== null
        ? (rec['usageMetadata'] as Record<string, unknown>)
        : null;
    if (meta) {
      if (
        typeof meta['promptTokenCount'] === 'number' &&
        Number.isFinite(meta['promptTokenCount'])
      ) {
        inputTokens = Math.max(0, Math.trunc(meta['promptTokenCount']));
      }
      if (
        typeof meta['candidatesTokenCount'] === 'number' &&
        Number.isFinite(meta['candidatesTokenCount'])
      ) {
        outputTokens = Math.max(0, Math.trunc(meta['candidatesTokenCount']));
      }
    }
    return emitted;
  };

  try {
    for (;;) {
      if (params.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        const abortErr = new Error('Stream aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_JSON_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new AiProviderException(
          'AI_INVALID_OUTPUT',
          'Live Gemini stream exceeded size limit',
        );
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        for (const ev of processLine(line)) {
          yield ev;
        }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim().length > 0) {
      for (const line of buffer.split(/\r?\n/)) {
        for (const ev of processLine(line)) {
          yield ev;
        }
      }
    }
    streamCompleted = true;
  } catch (error) {
    if (params.signal?.aborted) {
      throw error;
    }
    throw mapBodyReadError(error);
  } finally {
    params.signal?.removeEventListener('abort', onSignalAbort);
    if (!streamCompleted) {
      void reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }

  yield {
    type: 'done',
    fullText,
    provider: 'gemini_rest',
    model: params.model,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      latency_ms: Math.max(0, Date.now() - startedAt),
    },
    routeDecision: params.routeDecision,
  };
}

function formatListeningScriptForTts(
  segments: ReadonlyArray<{ speaker_label: string; text: string }>,
  fallbackScript: string,
  includeSpeakerLabels = true,
): string {
  if (segments.length === 0) {
    return fallbackScript.trim();
  }
  return segments
    .map((seg) =>
      includeSpeakerLabels ? `${seg.speaker_label.trim()}: ${seg.text.trim()}` : seg.text.trim(),
    )
    .join('\n')
    .slice(0, 8000);
}

const GEMINI_SECONDARY_VOICES = ['Puck', 'Charon', 'Zephyr', 'Fenrir'] as const;
const OPENAI_TTS_VOICES = ['alloy', 'nova', 'echo', 'onyx', 'shimmer', 'fable'] as const;
export const NVIDIA_MAGPIE_EN_VOICES = [
  'Magpie-Multilingual.EN-US.Mia',
  'Magpie-Multilingual.EN-US.Jason',
  'Magpie-Multilingual.EN-US.Aria',
  'Magpie-Multilingual.EN-US.Leo',
  'Magpie-Multilingual.EN-US.Sofia',
] as const;

export function isNvidiaNvcfTtsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase().replace(/\/+$/, '');
    return (
      host.endsWith('.invocation.api.nvcf.nvidia.com') && pathname.endsWith('/audio/synthesize')
    );
  } catch {
    return false;
  }
}

export function resolveNvcfTtsLanguage(voice: string): string {
  const match = /\.([A-Z]{2})-([A-Z]{2})\./i.exec(voice.trim());
  if (match && match[1] && match[2]) {
    return `${match[1].toLowerCase()}-${match[2].toUpperCase()}`;
  }
  return 'en-US';
}

export function encodeMultipartFormFields(
  fields: ReadonlyArray<readonly [string, string]>,
  boundary = `----FluentDuoBoundary${randomBytes(12).toString('hex')}`,
): { contentType: string; body: string; contentLength: number } {
  const chunks: string[] = [];
  for (const [name, value] of fields) {
    const safeName = name.replace(/["\r\n]/g, '');
    chunks.push(
      `--${boundary}\r\nContent-Disposition: form-data; name="${safeName}"\r\n\r\n${value}\r\n`,
    );
  }
  chunks.push(`--${boundary}--\r\n`);
  const body = chunks.join('');
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body,
    contentLength: Buffer.byteLength(body, 'utf8'),
  };
}

function uniqueSpeakerLabels(
  segments: ReadonlyArray<{ speaker_label: string; text: string }> | undefined,
): string[] {
  if (!segments || segments.length === 0) return [];
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const seg of segments) {
    const label = seg.speaker_label.trim();
    if (label && !seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels;
}

export async function executeGeminiTtsAudio(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  voiceName: string;
  scriptText: string;
  segments?: ReadonlyArray<{ speaker_label: string; text: string }>;
  timeoutMs: number;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
}): Promise<{ buffer: Buffer; durationSeconds: number }> {
  let baseOrigin: string;
  try {
    baseOrigin = new URL(params.baseUrl).origin;
  } catch {
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      'Live AI endpoint must be a safe public HTTPS URL resolving to public addresses',
      false,
    );
  }
  const endpointUrl = new URL(
    `/v1beta/models/${encodeURIComponent(params.model)}:generateContent`,
    baseOrigin,
  ).href;

  const speakers = uniqueSpeakerLabels(params.segments);
  const useMultiSpeaker = speakers.length === 2;
  const secondaryVoice =
    GEMINI_SECONDARY_VOICES.find((v) => v.toLowerCase() !== params.voiceName.toLowerCase()) ??
    'Puck';

  const speechConfig = useMultiSpeaker
    ? {
        multiSpeakerVoiceConfig: {
          speakerVoiceConfigs: [
            {
              speaker: speakers[0],
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: params.voiceName },
              },
            },
            {
              speaker: speakers[1],
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: secondaryVoice },
              },
            },
          ],
        },
      }
    : {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: params.voiceName,
          },
        },
      };

  const ttsBodyText =
    params.segments && params.segments.length > 0
      ? useMultiSpeaker
        ? formatListeningScriptForTts(params.segments, params.scriptText, true)
        : speakers.length <= 1
          ? formatListeningScriptForTts(params.segments, params.scriptText, false)
          : formatListeningScriptForTts(params.segments, params.scriptText, true)
      : params.scriptText;

  const promptText = useMultiSpeaker
    ? `TTS the following English listening conversation between ${speakers[0]} and ${speakers[1]} clearly and naturally at a moderate exam pace:\n\n${ttsBodyText}`
    : `Read the following English listening passage clearly and naturally at a moderate exam pace:\n\n${ttsBodyText}`;

  let response: Response;
  try {
    response = await performSafeRuntimeFetch(
      endpointUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: promptText }],
            },
          ],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig,
          },
        }),
      },
      {
        fetchFn: params.fetchFn,
        dnsLookup: params.dnsLookup,
        timeoutMs: params.timeoutMs,
      },
    );
  } catch (error) {
    if (error instanceof AiProviderException) throw error;
    if (isAbortOrTimeoutError(error)) {
      throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'Live Gemini TTS request timed out');
    }
    if (isRedirectError(error)) {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'Live Gemini TTS redirect rejected');
    }
    throw new AiProviderException('AI_PROVIDER_ERROR', 'Live Gemini TTS network request failed');
  }

  if (!response.ok) {
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      `Live Gemini TTS returned HTTP ${response.status}`,
    );
  }

  const body = await readJsonResponseWithLimit(
    response,
    MAX_GEMINI_TTS_JSON_BYTES,
    'Live Gemini TTS returned invalid JSON',
  );

  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const candidates = Array.isArray(record['candidates']) ? record['candidates'] : [];
  const firstCandidate =
    candidates[0] && typeof candidates[0] === 'object'
      ? (candidates[0] as Record<string, unknown>)
      : null;
  const content =
    firstCandidate &&
    typeof firstCandidate['content'] === 'object' &&
    firstCandidate['content'] !== null
      ? (firstCandidate['content'] as Record<string, unknown>)
      : null;
  const parts = content && Array.isArray(content['parts']) ? content['parts'] : [];

  let inlineData: Record<string, unknown> | null = null;
  for (const part of parts) {
    if (part && typeof part === 'object') {
      const candidateInline = Reflect.get(part, 'inlineData');
      if (candidateInline && typeof candidateInline === 'object') {
        inlineData = candidateInline as Record<string, unknown>;
        break;
      }
    }
  }

  const rawData = typeof inlineData?.['data'] === 'string' ? inlineData['data'] : '';
  const rawMime =
    typeof inlineData?.['mimeType'] === 'string' ? inlineData['mimeType'].toLowerCase() : '';
  if (!rawData) {
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Live Gemini TTS response lacked audio');
  }

  const decoded = Buffer.from(rawData, 'base64');
  if (decoded.byteLength === 0) {
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Live Gemini TTS returned empty audio');
  }

  let wavBuffer: Buffer;
  if (rawMime.startsWith('audio/wav') || rawMime.startsWith('audio/x-wav')) {
    wavBuffer = decoded;
  } else if (rawMime.startsWith('audio/l16') || rawMime.startsWith('audio/pcm') || rawMime === '') {
    const rateMatch = /rate=(\d+)/.exec(rawMime);
    const sampleRate = rateMatch?.[1] ? Number(rateMatch[1]) : 24000;
    wavBuffer = wrapPcm16LeToWavBuffer(decoded, Number.isFinite(sampleRate) ? sampleRate : 24000);
  } else {
    throw new AiProviderException(
      'AI_INVALID_OUTPUT',
      `Live Gemini TTS returned unsupported audio MIME: ${rawMime}`,
    );
  }

  try {
    const inspected = inspectAudioBuffer(wavBuffer, 'audio/wav', {
      maxBytes: 20_971_520,
      maxDurationSeconds: 600,
      minDurationSeconds: 0.5,
      rejectSilentWav: true,
    });
    return { buffer: wavBuffer, durationSeconds: inspected.durationSeconds };
  } catch {
    throw new AiProviderException(
      'AI_INVALID_OUTPUT',
      'Live Gemini TTS produced invalid or silent WAV output',
    );
  }
}

async function fetchOpenAiTtsSingleWav(params: {
  ttsApiUrl: string;
  apiKey: string;
  model: string;
  voice: string;
  inputText: string;
  timeoutMs: number;
  deadlineMs?: number | undefined;
  maxRetries?: number | undefined;
  retryDelayMs?: number | undefined;
  segmentIndex?: number | undefined;
  isMultiSpeaker?: boolean | undefined;
  signal?: AbortSignal | undefined;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
}): Promise<Buffer> {
  const isNvcf = isNvidiaNvcfTtsUrl(params.ttsApiUrl);
  const providerTag = isNvcf ? 'nvidia_nvcf' : 'openai_compatible';
  const maxRetries = Math.max(0, params.maxRetries ?? DEFAULT_TTS_MAX_RETRIES);
  const baseDelayMs = Math.max(0, params.retryDelayMs ?? DEFAULT_TTS_RETRY_DELAY_MS);
  const effectiveDeadlineMs = params.deadlineMs ?? Date.now() + params.timeoutMs;

  let requestInit: RequestInit;
  if (isNvcf) {
    // safeOutboundFetch uses DNS-pinned node:https which forwards string/Buffer bodies (not FormData objects).
    const multipart = encodeMultipartFormFields([
      ['text', params.inputText],
      ['language', resolveNvcfTtsLanguage(params.voice)],
      ['voice', params.voice],
      ['encoding', 'LINEAR_PCM'],
      ['sample_rate_hz', '22050'],
    ]);
    requestInit = {
      method: 'POST',
      headers: {
        'Content-Type': multipart.contentType,
        'Content-Length': String(multipart.contentLength),
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: multipart.body,
    };
  } else {
    requestInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        voice: params.voice,
        input: params.inputText,
        response_format: 'wav',
      }),
    };
  }

  for (let attempt = 0; ; attempt += 1) {
    if (params.signal?.aborted) {
      throw new AiProviderException(
        'AI_PROVIDER_TIMEOUT',
        'Live OpenAI TTS request cancelled',
        false,
      );
    }
    const remainingMs = effectiveDeadlineMs - Date.now();
    if (remainingMs <= 0) {
      throw new AiProviderException(
        'AI_PROVIDER_TIMEOUT',
        'Live OpenAI TTS request timed out',
        false,
      );
    }

    let mappedError: AiProviderException | null = null;
    let upstreamStatus: number | null = null;
    let retryAfterHeader: string | null = null;
    let errorSnippet = '';
    const maxSingleAttemptCapMs = params.isMultiSpeaker ? 15_000 : 25_000;
    const attemptTimeoutMs =
      attempt < maxRetries && remainingMs >= 200
        ? Math.max(50, Math.min(Math.floor(remainingMs * 0.6), maxSingleAttemptCapMs))
        : remainingMs;

    try {
      const response = await performSafeRuntimeFetch(params.ttsApiUrl, requestInit, {
        fetchFn: params.fetchFn,
        dnsLookup: params.dnsLookup,
        timeoutMs: attemptTimeoutMs,
        signal: params.signal,
      });
      upstreamStatus = response.status;

      if (!response.ok) {
        retryAfterHeader = response.headers.get('retry-after');
        errorSnippet = normalizeWhitespace(await readErrorBodySnippet(response)).slice(0, 200);
        mappedError = new AiProviderException(
          'AI_PROVIDER_ERROR',
          `Live OpenAI TTS returned HTTP ${response.status}`,
          isRetryableHttpStatus(response.status),
        );
      } else {
        try {
          return await readResponseBytesWithLimit(response, MAX_OPENAI_TTS_AUDIO_BYTES);
        } catch (bodyError) {
          if (params.signal?.aborted) {
            throw new AiProviderException(
              'AI_PROVIDER_TIMEOUT',
              'Live OpenAI TTS request cancelled',
              false,
            );
          }
          if (bodyError instanceof AiProviderException) {
            mappedError = bodyError;
          } else {
            mappedError = new AiProviderException(
              'AI_INVALID_OUTPUT',
              'Live OpenAI TTS failed reading audio body',
              false,
            );
          }
        }
      }
    } catch (error) {
      if (params.signal?.aborted) {
        throw new AiProviderException(
          'AI_PROVIDER_TIMEOUT',
          'Live OpenAI TTS request cancelled',
          false,
        );
      }
      if (error instanceof AiProviderException) {
        mappedError = error;
      } else if (isAbortOrTimeoutError(error)) {
        mappedError = new AiProviderException(
          'AI_PROVIDER_TIMEOUT',
          'Live OpenAI TTS request timed out',
          true,
        );
      } else if (isRedirectError(error)) {
        mappedError = new AiProviderException(
          'AI_PROVIDER_ERROR',
          'Live OpenAI TTS redirect rejected',
          false,
        );
      } else {
        mappedError = new AiProviderException(
          'AI_PROVIDER_ERROR',
          'Live OpenAI TTS network request failed',
          true,
        );
      }
    }

    const remainingAfterAttempt = effectiveDeadlineMs - Date.now();
    const canRetry =
      !params.signal?.aborted &&
      mappedError.retryable &&
      attempt < maxRetries &&
      remainingAfterAttempt > 50;
    const waitMs = canRetry
      ? computeRetryBackoffMs(
          attempt,
          baseDelayMs,
          retryAfterHeader,
          Math.min(MAX_TTS_RETRY_BACKOFF_MS, Math.max(0, remainingAfterAttempt - 50)),
        )
      : 0;

    aiAudioLogger.warn(
      `Live TTS (${providerTag}) segment=${params.segmentIndex ?? 0} status=${upstreamStatus ?? 'none'} code=${mappedError.code} attempt=${attempt + 1}/${maxRetries + 1} willRetry=${canRetry}${canRetry ? ` waitMs=${waitMs}` : ''}${errorSnippet ? ` detail="${errorSnippet}"` : ''}`,
    );

    if (!canRetry) {
      throw mappedError;
    }

    const slept = await sleepMsWithSignal(waitMs, params.signal);
    if (!slept) {
      throw new AiProviderException(
        'AI_PROVIDER_TIMEOUT',
        'Live OpenAI TTS request cancelled',
        false,
      );
    }
  }
}

export async function executeOpenAiTtsAudio(params: {
  ttsApiUrl: string;
  apiKey: string;
  model: string;
  voice: string;
  scriptText: string;
  segments?: ReadonlyArray<{ speaker_label: string; text: string }>;
  timeoutMs: number;
  maxRetries?: number | undefined;
  retryDelayMs?: number | undefined;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
}): Promise<{ buffer: Buffer; durationSeconds: number }> {
  const speakers = uniqueSpeakerLabels(params.segments);

  let wavBuffer: Buffer;
  if (params.segments && params.segments.length > 1 && speakers.length >= 2) {
    const segments = params.segments;
    const isNvcf = isNvidiaNvcfTtsUrl(params.ttsApiUrl);
    const voicePool: readonly string[] = isNvcf ? NVIDIA_MAGPIE_EN_VOICES : OPENAI_TTS_VOICES;
    const fallbackSecondary = isNvcf ? NVIDIA_MAGPIE_EN_VOICES[1] : 'nova';
    const normalizedPrimary = params.voice.trim().toLowerCase();
    const primaryIdx = voicePool.findIndex((v) => v.toLowerCase() === normalizedPrimary);
    const secondaryPool = voicePool.filter((v) => v.toLowerCase() !== normalizedPrimary);
    const baseOffset = primaryIdx >= 0 ? primaryIdx : 0;
    const voiceBySpeaker = new Map<string, string>();
    speakers.forEach((speaker, idx) => {
      const assigned =
        idx === 0
          ? params.voice
          : (secondaryPool[(baseOffset + idx - 1) % secondaryPool.length] ?? fallbackSecondary);
      voiceBySpeaker.set(speaker, assigned);
    });

    const deadlineMs = Date.now() + params.timeoutMs;
    const segmentWavs = new Array<Buffer>(segments.length);
    const concurrency = Math.min(isNvcf ? 2 : 3, segments.length);
    const cancelController = new AbortController();
    let firstError: unknown = null;
    let nextIdx = 0;

    const runWorker = async (): Promise<void> => {
      while (firstError === null && nextIdx < segments.length) {
        const idx = nextIdx;
        nextIdx += 1;
        const seg = segments[idx];
        if (!seg) continue;
        const remainingMs = deadlineMs - Date.now();
        if (remainingMs <= 0) {
          const timeoutErr = new AiProviderException(
            'AI_PROVIDER_TIMEOUT',
            'Live OpenAI TTS multi-speaker synthesis exceeded overall timeout budget',
          );
          if (firstError === null) {
            firstError = timeoutErr;
            cancelController.abort(timeoutErr);
          }
          return;
        }
        const voice = voiceBySpeaker.get(seg.speaker_label.trim()) ?? params.voice;
        try {
          segmentWavs[idx] = await fetchOpenAiTtsSingleWav({
            ttsApiUrl: params.ttsApiUrl,
            apiKey: params.apiKey,
            model: params.model,
            voice,
            inputText: seg.text,
            timeoutMs: remainingMs,
            deadlineMs,
            maxRetries: params.maxRetries,
            retryDelayMs: params.retryDelayMs,
            segmentIndex: idx,
            isMultiSpeaker: true,
            signal: cancelController.signal,
            fetchFn: params.fetchFn,
            dnsLookup: params.dnsLookup,
          });
        } catch (error) {
          if (firstError === null) {
            firstError = error;
            cancelController.abort(error);
          }
          return;
        }
      }
    };
    await Promise.allSettled(Array.from({ length: concurrency }, () => runWorker()));
    if (firstError !== null) {
      throw firstError;
    }

    const merged = concatenateWavBuffersWithSilence(segmentWavs, 300);
    if (!merged) {
      throw new AiProviderException(
        'AI_INVALID_OUTPUT',
        'Live OpenAI TTS returned incompatible WAV chunks for multi-speaker stitching',
      );
    }
    wavBuffer = merged;
  } else {
    const inputText =
      params.segments && params.segments.length > 0
        ? params.segments.map((seg) => seg.text).join('\n')
        : params.scriptText;
    wavBuffer = await fetchOpenAiTtsSingleWav({
      ttsApiUrl: params.ttsApiUrl,
      apiKey: params.apiKey,
      model: params.model,
      voice: params.voice,
      inputText,
      timeoutMs: params.timeoutMs,
      deadlineMs: Date.now() + params.timeoutMs,
      maxRetries: params.maxRetries,
      retryDelayMs: params.retryDelayMs,
      segmentIndex: 0,
      isMultiSpeaker: false,
      fetchFn: params.fetchFn,
      dnsLookup: params.dnsLookup,
    });
  }

  try {
    const inspected = inspectAudioBuffer(wavBuffer, 'audio/wav', {
      maxBytes: 20_971_520,
      maxDurationSeconds: 600,
      minDurationSeconds: 0.5,
      rejectSilentWav: true,
    });
    return { buffer: wavBuffer, durationSeconds: inspected.durationSeconds };
  } catch {
    throw new AiProviderException(
      'AI_INVALID_OUTPUT',
      'Live OpenAI TTS produced invalid or silent WAV output',
    );
  }
}

export interface OpenAiAdapterOptions {
  stream?: boolean | undefined;
  requireExactModel?: boolean | undefined;
  fallbackModel?: string | null | undefined;
  reasoningEffort?: AiReasoningEffort | undefined;
  skipJsonSchema?: boolean | undefined;
  maxRetries?: number | undefined;
  retryDelayMs?: number | undefined;
}

export class LiveOpenAiCompatibleAdapter implements AiProviderAdapter {
  readonly provider: AiProviderName = 'openai_compatible';
  constructor(
    private readonly apiUrl: string,
    private readonly apiKey: string,
    readonly model: string,
    private readonly timeoutMs: number,
    private readonly fetchFn: FetchLike = fetch,
    private readonly dnsLookup?: DnsLookupLike,
    private readonly options?: OpenAiAdapterOptions,
  ) {}

  async generateStructuredJson(
    prompt: StructuredJsonTransportParams,
  ): Promise<{ parsedContent: unknown; usage: AiUsageMetrics; model: string }> {
    const defaultRetries = isOpenRouterUrl(this.apiUrl) ? DEFAULT_AI_MAX_RETRIES : 0;
    return executeOpenAiStructuredJson({
      apiUrl: this.apiUrl,
      apiKey: this.apiKey,
      model: this.model,
      fallbackModel: this.options?.fallbackModel,
      reasoningEffort: this.options?.reasoningEffort,
      skipJsonSchema: this.options?.skipJsonSchema,
      stream: this.options?.stream,
      requireExactModel: this.options?.requireExactModel,
      timeoutMs: this.timeoutMs,
      fetchFn: this.fetchFn,
      dnsLookup: this.dnsLookup,
      maxRetries: this.options?.maxRetries ?? defaultRetries,
      retryDelayMs: this.options?.retryDelayMs,
      prompt,
    });
  }

  async generate(context: SanitizedAiContext): Promise<AiJobOutputPayload> {
    if (hasMissingTaskContext(context)) {
      throw new AiProviderException(
        'INSUFFICIENT_TASK_CONTEXT',
        'Thiếu ngữ cảnh biểu đồ/bảng số liệu (chart_context) cho bài viết Task 1.',
      );
    }
    const prompt = buildAiPromptMessages(context);
    const { parsedContent, usage } = await this.generateStructuredJson(prompt);
    const checked = validateAiStructuredOutput(
      context.task_kind,
      context,
      attachUsage(parsedContent, usage),
    );
    if (!checked.ok) {
      throw new AiProviderException(checked.errorCode, checked.reason);
    }
    return checked.data;
  }
}

export class LiveGeminiRestAdapter implements AiProviderAdapter {
  readonly provider: AiProviderName = 'gemini_rest';
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    readonly model: string,
    private readonly timeoutMs: number,
    private readonly fetchFn: FetchLike = fetch,
    private readonly dnsLookup?: DnsLookupLike,
  ) {}

  async generate(context: SanitizedAiContext): Promise<AiJobOutputPayload> {
    if (hasMissingTaskContext(context)) {
      throw new AiProviderException(
        'INSUFFICIENT_TASK_CONTEXT',
        'Thiếu ngữ cảnh biểu đồ/bảng số liệu (chart_context) cho bài viết Task 1.',
      );
    }
    const prompt = buildAiPromptMessages(context);
    const { parsedContent, usage } = await executeGeminiStructuredJson({
      baseUrl: this.baseUrl,
      apiKey: this.apiKey,
      model: this.model,
      timeoutMs: this.timeoutMs,
      fetchFn: this.fetchFn,
      dnsLookup: this.dnsLookup,
      maxRetries: 0,
      prompt,
    });
    const checked = validateAiStructuredOutput(
      context.task_kind,
      context,
      attachUsage(parsedContent, usage),
    );
    if (!checked.ok) {
      throw new AiProviderException(checked.errorCode, checked.reason);
    }
    return checked.data;
  }
}

class MisconfiguredLiveAdapter implements AiProviderAdapter {
  constructor(
    readonly provider: AiProviderName,
    readonly model: string,
    private readonly message: string,
  ) {}
  async generate(): Promise<AiJobOutputPayload> {
    throw new AiProviderException('AI_PROVIDER_ERROR', this.message);
  }
}

function toResolvedAiConfig(config: AppConfig | ResolvedAiConfig): ResolvedAiConfig {
  return 'env' in config ? appConfigToResolved(config) : config;
}

export function selectAiAdapter(
  config: AppConfig | ResolvedAiConfig,
  fetchFn: FetchLike = fetch,
  dnsLookup?: DnsLookupLike,
): AiProviderAdapter | null {
  const resolved = toResolvedAiConfig(config);
  if (!resolved.ai_enabled || resolved.execution_mode === 'disabled') {
    return null;
  }
  if (resolved.execution_mode === 'fixture') {
    return new DeterministicFixtureAdapter(resolved.model);
  }
  const apiKey = resolved.api_key;
  if (resolved.provider === 'deterministic_fixture') {
    return new MisconfiguredLiveAdapter(
      resolved.provider,
      resolved.model,
      'Live AI execution mode cannot use deterministic_fixture provider',
    );
  }
  if (!apiKey) {
    return new MisconfiguredLiveAdapter(
      resolved.provider,
      resolved.model,
      'Missing AI_API_KEY for live provider',
    );
  }
  if (resolved.provider === 'gemini_rest') {
    return new LiveGeminiRestAdapter(
      resolved.api_url ?? 'https://generativelanguage.googleapis.com',
      apiKey,
      resolved.model,
      resolved.timeout_ms,
      fetchFn,
      dnsLookup,
    );
  }
  const openAiApiUrl = resolved.api_url ?? 'https://api.openai.com/v1/chat/completions';
  return new LiveOpenAiCompatibleAdapter(
    openAiApiUrl,
    apiKey,
    resolved.model,
    resolved.timeout_ms,
    fetchFn,
    dnsLookup,
    {
      fallbackModel: resolved.fallback_model,
      reasoningEffort:
        isOpenRouterUrl(openAiApiUrl) || resolved.reasoning_effort_configured
          ? resolved.reasoning_effort
          : undefined,
    },
  );
}

interface EffectiveAudioChannelTarget {
  provider: 'openai_compatible' | 'gemini_rest';
  apiUrl: string;
  ttsApiUrl: string | null;
  apiKey: string | null;
  model: string;
  ttsModel: string | null;
}

function resolveEffectiveAudioChannel(cfg: ResolvedAiConfig): EffectiveAudioChannelTarget | null {
  if (cfg.audio_provider === 'gemini_rest' || cfg.audio_provider === 'openai_compatible') {
    const provider = cfg.audio_provider;
    const defaultUrl =
      provider === 'gemini_rest'
        ? 'https://generativelanguage.googleapis.com'
        : 'https://api.openai.com/v1/chat/completions';
    const sameNonOpenRouterMain = !isOpenRouterUrl(cfg.api_url) && cfg.provider === provider;
    const apiUrl = cfg.audio_api_url ?? (sameNonOpenRouterMain ? cfg.api_url : null) ?? defaultUrl;
    if (isOpenRouterUrl(apiUrl)) {
      return null;
    }
    const apiKey = cfg.audio_api_key ?? (sameNonOpenRouterMain ? cfg.api_key : null);
    const defaultModel = provider === 'gemini_rest' ? 'gemini-2.5-flash' : 'gpt-4o-audio-preview';
    const model = cfg.audio_model ?? (sameNonOpenRouterMain ? cfg.model : null) ?? defaultModel;
    const explicitTtsApiUrl =
      cfg.tts_api_url && !isOpenRouterUrl(cfg.tts_api_url) ? cfg.tts_api_url : null;
    const ttsApiUrl = explicitTtsApiUrl ?? cfg.audio_api_url;
    return {
      provider,
      apiUrl,
      ttsApiUrl,
      apiKey,
      model,
      ttsModel: cfg.audio_tts_model ?? cfg.tts_model,
    };
  }

  // audio_provider === 'disabled': strictly disabled if explicitly configured or main text endpoint is OpenRouter.
  if (cfg.audio_provider_explicit === true || isOpenRouterUrl(cfg.api_url)) {
    return null;
  }

  // Legacy single-provider fallback for non-OpenRouter deployments without explicit split audio settings.
  if (cfg.provider !== 'gemini_rest' && cfg.provider !== 'openai_compatible') {
    return null;
  }
  const defaultUrl =
    cfg.provider === 'gemini_rest'
      ? 'https://generativelanguage.googleapis.com'
      : 'https://api.openai.com/v1/chat/completions';
  const apiUrl = cfg.api_url ?? defaultUrl;
  if (isOpenRouterUrl(apiUrl)) {
    return null;
  }
  return {
    provider: cfg.provider,
    apiUrl,
    ttsApiUrl: cfg.tts_api_url,
    apiKey: cfg.api_key,
    model: cfg.audio_model ?? cfg.model,
    ttsModel: cfg.audio_tts_model ?? cfg.tts_model,
  };
}

@Injectable()
export class AiProviderRegistry {
  private fastChannelInFlight = 0;
  private fastConsecutiveFailures = 0;
  private fastCircuitOpenUntilMs = 0;

  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Optional() @Inject(AI_FETCH_IMPL) private readonly fetchFn?: FetchLike,
    @Optional() @Inject(AiSettingsService) private readonly settings?: AiSettingsService,
    @Optional() @Inject(AI_DNS_LOOKUP) private readonly dnsLookup?: DnsLookupLike,
  ) {}

  private resolveFastRouting(cfg: ResolvedAiConfig): AiFastRoutingConfig {
    return (
      cfg.fastRouting ?? {
        maxInputTokens: DEFAULT_FAST_MAX_INPUT_TOKENS,
        maxOutputTokens: DEFAULT_FAST_MAX_OUTPUT_TOKENS,
        circuitCooldownMs: DEFAULT_FAST_CIRCUIT_COOLDOWN_MS,
      }
    );
  }

  private recordFastChannelSuccess(): void {
    this.fastConsecutiveFailures = 0;
    this.fastCircuitOpenUntilMs = 0;
  }

  private recordFastChannelFailure(cooldownMs: number): void {
    this.fastConsecutiveFailures += 1;
    if (this.fastConsecutiveFailures >= 2) {
      this.fastCircuitOpenUntilMs = Date.now() + cooldownMs;
      this.fastConsecutiveFailures = 0;
    }
  }

  getFastChannelHealth(): {
    inFlight: number;
    consecutiveFailures: number;
    circuitOpenUntilMs: number;
  } {
    return {
      inFlight: this.fastChannelInFlight,
      consecutiveFailures: this.fastConsecutiveFailures,
      circuitOpenUntilMs: this.fastCircuitOpenUntilMs,
    };
  }

  private currentConfig(): ResolvedAiConfig {
    return this.settings ? this.settings.getEffectiveSync() : appConfigToResolved(this.config);
  }

  async refreshConfig(): Promise<ResolvedAiConfig> {
    return this.settings ? this.settings.getEffective() : appConfigToResolved(this.config);
  }

  isEnabled(): boolean {
    const cfg = this.currentConfig();
    return cfg.ai_enabled && cfg.execution_mode !== 'disabled';
  }

  consentDefault(): 'allowed' | 'required' {
    return this.currentConfig().consent_default;
  }

  workerLeaseSeconds(): number {
    return Math.max(60, Math.ceil(this.currentConfig().timeout_ms / 1000) + 15);
  }

  speakingMode(): 'live' | 'fixture' | 'unavailable' {
    const cfg = this.currentConfig();
    if (
      cfg.ai_enabled &&
      cfg.execution_mode === 'fixture' &&
      this.config.env.NODE_ENV !== 'production'
    ) {
      return 'fixture';
    }
    if (cfg.ai_enabled && cfg.execution_mode === 'live' && cfg.audio_mode === 'provider_audio') {
      const audioTarget = resolveEffectiveAudioChannel(cfg);
      if (audioTarget && audioTarget.apiKey) {
        return 'live';
      }
    }
    return 'unavailable';
  }

  supportedAudioUploadMimes(): CanonicalAudioMime[] {
    const cfg = this.currentConfig();
    if (cfg.execution_mode === 'live') {
      const audioTarget = resolveEffectiveAudioChannel(cfg);
      if (!audioTarget) {
        return [];
      }
      if (audioTarget.provider === 'openai_compatible') {
        return ['audio/wav', 'audio/mpeg'];
      }
      return ['audio/wav', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4'];
    }
    return ['audio/wav', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4'];
  }

  resolveAdapter(): AiProviderAdapter | null {
    return selectAiAdapter(this.currentConfig(), this.fetchFn ?? fetch, this.dnsLookup);
  }

  private providerAudioDispatch(
    prepared: ResolvedAiConfig,
    preparedTarget: EffectiveAudioChannelTarget,
    authorize: StructuredJsonRequest<unknown>['authorizeAudioDispatch'],
  ): OutboundDispatch {
    const checkSettings = (current: ResolvedAiConfig) => {
      const currentTarget = resolveEffectiveAudioChannel(current);
      if (
        !current.ai_enabled ||
        current.execution_mode !== 'live' ||
        current.audio_mode !== 'provider_audio' ||
        current.version !== prepared.version ||
        !currentTarget ||
        currentTarget.provider !== preparedTarget.provider ||
        currentTarget.apiUrl !== preparedTarget.apiUrl ||
        currentTarget.apiKey !== preparedTarget.apiKey ||
        currentTarget.model !== preparedTarget.model
      ) {
        throw new AiProviderException('AI_DISABLED', 'Provider audio settings changed');
      }
    };

    return async (start) => {
      if (!this.settings) {
        if (authorize) throw new AiProviderException('AI_DISABLED', 'Audio consent unavailable');
        checkSettings(appConfigToResolved(this.config));
        return start();
      }
      const { response } = await this.settings.withLockedSettings(async (tx, current) => {
        checkSettings(current);
        await authorize?.(tx);
        // Initiate transport under the locks, then release them before waiting for the provider.
        const response = start();
        void response.catch(() => undefined);
        return { response };
      });
      return response;
    };
  }

  async generateStructuredJson<TOutput>(
    request: StructuredJsonRequest<TOutput>,
  ): Promise<StructuredJsonResult<TOutput>> {
    const cfg = await this.refreshConfig();
    if (!cfg.ai_enabled || cfg.execution_mode === 'disabled') {
      throw new AiProviderException('AI_DISABLED', 'AI execution is disabled');
    }
    const mode = cfg.execution_mode;
    const fastRouting = this.resolveFastRouting(cfg);
    const dedicatedFastChannel =
      request.modelTier === 'fast' && !request.audioInput ? (cfg.fastChannel ?? null) : null;
    const baseModel =
      request.modelTier === 'fast' && !dedicatedFastChannel
        ? (cfg.fast_model ?? cfg.model)
        : cfg.model;
    const model = request.audioInput ? (cfg.audio_model ?? baseModel) : baseModel;
    if (mode === 'fixture') {
      const usage: AiUsageMetrics = {
        input_tokens: Math.max(20, estimatePromptTokens(request.system, request.user)),
        output_tokens: 240,
        latency_ms: 1,
      };
      const candidate = await request.fixtureOutput();
      const checked = request.validate(attachUsage(candidate, usage));
      if (!checked.ok) {
        throw new AiProviderException(checked.errorCode, checked.reason);
      }
      return {
        data: checked.data,
        provider: 'deterministic_fixture',
        model,
        usage,
        routeDecision: {
          channel: 'fixture',
          reason: 'fixture',
          estimatedInputTokens: usage.input_tokens,
          estimatedOutputTokens: usage.output_tokens,
          schemaComplexity: 0,
        },
      };
    }

    const fetchImpl = this.fetchFn ?? fetch;
    const primaryCloudMaxTokens = resolvePrimaryCloudMaxTokens(request.maxTokens);
    const primaryCloudPrompt =
      primaryCloudMaxTokens !== request.maxTokens
        ? { ...request, maxTokens: primaryCloudMaxTokens }
        : request;

    if (request.audioInput) {
      if (cfg.audio_mode !== 'provider_audio') {
        throw new AiProviderException('AI_DISABLED', 'Provider audio is disabled');
      }
      const audioTarget = resolveEffectiveAudioChannel(cfg);
      if (!audioTarget) {
        throw new AiProviderException(
          'AI_DISABLED',
          'Audio provider is disabled or unavailable for text-only endpoint',
        );
      }
      if (!audioTarget.apiKey) {
        throw new AiProviderException(
          'AI_PROVIDER_ERROR',
          'Missing API key for live audio provider',
        );
      }
      const dispatch = this.providerAudioDispatch(cfg, audioTarget, request.authorizeAudioDispatch);
      const maxAudioAttempts = request.maxRetries === 0 ? 1 : 2;
      const audioDeadlineMs = Date.now() + cfg.timeout_ms;
      const minBudgetForRetryMs = Math.min(1000, Math.max(50, Math.floor(cfg.timeout_ms / 4)));
      let currentPrompt = primaryCloudPrompt;

      for (let attempt = 0; ; attempt += 1) {
        const remainingMs = audioDeadlineMs - Date.now();
        if (remainingMs <= 0) {
          throw new AiProviderException(
            'AI_PROVIDER_TIMEOUT',
            'Live audio provider exceeded timeout budget',
            true,
          );
        }
        const attemptTimeoutMs =
          attempt + 1 < maxAudioAttempts &&
          request.retryOnTimeout !== false &&
          remainingMs > minBudgetForRetryMs * 2
            ? Math.floor(remainingMs * 0.6)
            : remainingMs;

        let attemptError: AiProviderException | null = null;
        let isValidationRetry = false;
        try {
          const { parsedContent, usage } =
            audioTarget.provider === 'gemini_rest'
              ? await executeGeminiStructuredJson({
                  baseUrl: audioTarget.apiUrl,
                  apiKey: audioTarget.apiKey,
                  model: audioTarget.model,
                  timeoutMs: attemptTimeoutMs,
                  fetchFn: fetchImpl,
                  dnsLookup: this.dnsLookup,
                  dispatch,
                  maxRetries: 0,
                  prompt: currentPrompt,
                })
              : await executeOpenAiStructuredJson({
                  apiUrl: audioTarget.apiUrl,
                  apiKey: audioTarget.apiKey,
                  model: audioTarget.model,
                  reasoningEffort:
                    isOpenRouterUrl(audioTarget.apiUrl) || cfg.reasoning_effort_configured
                      ? cfg.reasoning_effort
                      : undefined,
                  skipJsonSchema: isNvidiaNimUrl(audioTarget.apiUrl) ? true : undefined,
                  timeoutMs: attemptTimeoutMs,
                  fetchFn: fetchImpl,
                  dnsLookup: this.dnsLookup,
                  dispatch,
                  maxRetries: 0,
                  prompt: currentPrompt,
                });
          const checked = request.validate(attachUsage(parsedContent, usage));
          if (checked.ok) {
            return {
              data: checked.data,
              provider: audioTarget.provider,
              model: audioTarget.model,
              usage,
              routeDecision: {
                channel: 'cloud_primary',
                reason: 'cloud_audio_required',
                estimatedInputTokens: usage.input_tokens,
                estimatedOutputTokens: usage.output_tokens,
                schemaComplexity: 0,
              },
            };
          }
          isValidationRetry = checked.errorCode === 'AI_INVALID_OUTPUT';
          attemptError = new AiProviderException(checked.errorCode, checked.reason, false);
        } catch (error) {
          if (error instanceof AiProviderException) {
            isValidationRetry = error.code === 'AI_INVALID_OUTPUT';
            attemptError = error;
          } else {
            throw error;
          }
        }

        const isRetryableAudioFailure =
          attemptError.code === 'AI_INVALID_OUTPUT' ||
          (attemptError.retryable &&
            (attemptError.code === 'AI_PROVIDER_ERROR' ||
              (attemptError.code === 'AI_PROVIDER_TIMEOUT' && request.retryOnTimeout !== false)));
        const remainingAfterAttempt = audioDeadlineMs - Date.now();
        const canRetry =
          attempt + 1 < maxAudioAttempts &&
          isRetryableAudioFailure &&
          remainingAfterAttempt > minBudgetForRetryMs;

        if (!canRetry) {
          throw attemptError;
        }

        aiAudioLogger.warn(
          `Audio structured JSON (${audioTarget.provider}/${audioTarget.model}) attempt=${attempt + 1}/${maxAudioAttempts} failed (${attemptError.code}: ${attemptError.message}); retrying once`,
        );

        if (isValidationRetry) {
          currentPrompt = {
            ...primaryCloudPrompt,
            system: `${primaryCloudPrompt.system}\n\nSTRICT SCHEMA RETRY: Return ONLY a single valid JSON object matching every required field, type, and constraint in the JSON Schema.`,
          };
        } else {
          const backoffMs = Math.min(
            DEFAULT_TTS_RETRY_DELAY_MS,
            Math.max(0, remainingAfterAttempt - minBudgetForRetryMs),
          );
          if (backoffMs > 0) {
            await sleepMs(backoffMs);
          }
        }
      }
    }

    const provider = cfg.provider;
    let routeDecision = decideHybridRoute({
      modelTier: request.modelTier,
      routingHint: request.routingHint,
      hasFastChannel: Boolean(dedicatedFastChannel),
      hasAudioInput: false,
      system: request.system,
      user: request.user,
      jsonSchema: request.jsonSchema,
      maxOutputTokens: request.maxTokens,
      fastChannelInFlight: this.fastChannelInFlight,
      fastCircuitOpenUntilMs: this.fastCircuitOpenUntilMs,
      nowMs: Date.now(),
      fastRouting,
    });

    if (dedicatedFastChannel && routeDecision.channel === 'fast_local') {
      this.fastChannelInFlight += 1;
      try {
        const fastRes = await executeOpenAiStructuredJson({
          apiUrl: dedicatedFastChannel.apiUrl,
          apiKey: dedicatedFastChannel.apiKey,
          model: dedicatedFastChannel.model,
          stream: dedicatedFastChannel.stream,
          retryOnTimeout: false,
          maxRetries: 0,
          timeoutMs: dedicatedFastChannel.timeoutMs,
          fetchFn: fetchImpl,
          dnsLookup: this.dnsLookup,
          prompt: request,
        });
        const checkedFast = request.validate(attachUsage(fastRes.parsedContent, fastRes.usage));
        if (checkedFast.ok) {
          this.recordFastChannelSuccess();
          return {
            data: checkedFast.data,
            provider: 'openai_compatible',
            model: fastRes.model,
            usage: fastRes.usage,
            routeDecision,
          };
        }
        this.recordFastChannelFailure(fastRouting.circuitCooldownMs);
        routeDecision = {
          ...routeDecision,
          channel: 'cloud_primary',
          reason: 'cloud_fallback_after_fast_error',
        };
      } catch {
        this.recordFastChannelFailure(fastRouting.circuitCooldownMs);
        routeDecision = {
          ...routeDecision,
          channel: 'cloud_primary',
          reason: 'cloud_fallback_after_fast_error',
        };
        // Fall through transparently to the primary cloud channel when local fast channel is unavailable or times out.
      } finally {
        this.fastChannelInFlight = Math.max(0, this.fastChannelInFlight - 1);
      }
    }

    if (provider === 'deterministic_fixture') {
      throw new AiProviderException(
        'AI_PROVIDER_ERROR',
        'Live AI execution mode cannot use deterministic_fixture provider',
      );
    }
    const apiKey = cfg.api_key;
    if (!apiKey) {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'Missing AI_API_KEY for live provider');
    }

    let parsedContent: unknown;
    let usage: AiUsageMetrics;
    let resolvedModel = model;
    if (provider === 'gemini_rest') {
      const res = await executeGeminiStructuredJson({
        baseUrl: cfg.api_url ?? 'https://generativelanguage.googleapis.com',
        apiKey,
        model,
        timeoutMs: cfg.timeout_ms,
        fetchFn: fetchImpl,
        dnsLookup: this.dnsLookup,
        maxRetries: request.maxRetries,
        retryOnTimeout: request.retryOnTimeout,
        prompt: primaryCloudPrompt,
      });
      parsedContent = res.parsedContent;
      usage = res.usage;
    } else {
      const apiUrl = cfg.api_url ?? 'https://api.openai.com/v1/chat/completions';
      const placement =
        request.placementDeadlineMs !== undefined &&
        request.routingHint === 'exam_generation' &&
        isNvidiaNimUrl(apiUrl);
      const remaining =
        placement && request.placementDeadlineMs !== undefined
          ? // Reserve room for a second attempt within the 90s placement deadline.
            Math.min(42_000, cfg.timeout_ms, request.placementDeadlineMs - Date.now())
          : cfg.timeout_ms;
      if (remaining <= 0)
        throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'Placement deadline reached');
      const res = await executeOpenAiStructuredJson({
        apiUrl,
        apiKey,
        model: placement ? (this.config.env.AI_PLACEMENT_NIM_MODEL ?? model) : model,
        fallbackModel: placement ? null : cfg.fallback_model,
        reasoningEffort:
          isOpenRouterUrl(apiUrl) || cfg.reasoning_effort_configured
            ? cfg.reasoning_effort
            : undefined,
        timeoutMs: remaining,
        stream: placement,
        fetchFn: fetchImpl,
        dnsLookup: this.dnsLookup,
        maxRetries: request.maxRetries,
        retryOnTimeout: request.retryOnTimeout,
        prompt: primaryCloudPrompt,
      });
      parsedContent = res.parsedContent;
      usage = res.usage;
      resolvedModel = res.model;
    }

    const checked = request.validate(attachUsage(parsedContent, usage));
    if (!checked.ok) {
      throw new AiProviderException(checked.errorCode, checked.reason);
    }
    return {
      data: checked.data,
      provider,
      model: resolvedModel,
      usage,
      routeDecision,
    };
  }

  async *streamText(request: TextStreamRequest): AsyncGenerator<TextStreamEvent> {
    const cfg = await this.refreshConfig();
    if (!cfg.ai_enabled || cfg.execution_mode === 'disabled') {
      throw new AiProviderException('AI_DISABLED', 'AI execution is disabled');
    }

    const combinedUserForEstimate =
      request.messages && request.messages.length > 0
        ? request.messages
            .filter((m) => m.role !== 'system')
            .map((m) => m.content)
            .join('\n')
        : request.user;
    const fastRouting = this.resolveFastRouting(cfg);
    const dedicatedFastChannel = request.modelTier === 'fast' ? (cfg.fastChannel ?? null) : null;
    const primaryModel =
      request.modelTier === 'fast' && !dedicatedFastChannel
        ? (cfg.fast_model ?? cfg.model)
        : cfg.model;

    if (cfg.execution_mode === 'fixture') {
      const fullText = await request.fixtureText();
      const inputTokens = Math.max(
        20,
        estimatePromptTokens(request.system, combinedUserForEstimate),
      );
      const outputTokens = Math.max(10, estimatePromptTokens('', fullText));
      const chunkSize = Math.max(16, Math.ceil(fullText.length / 4));
      for (let idx = 0; idx < fullText.length; idx += chunkSize) {
        if (request.signal?.aborted) {
          const err = new Error('Stream aborted');
          err.name = 'AbortError';
          throw err;
        }
        yield { type: 'delta', text: fullText.slice(idx, idx + chunkSize) };
      }
      yield {
        type: 'done',
        fullText,
        provider: 'deterministic_fixture',
        model: primaryModel,
        usage: { input_tokens: inputTokens, output_tokens: outputTokens, latency_ms: 1 },
        routeDecision: {
          channel: 'fixture',
          reason: 'fixture',
          estimatedInputTokens: inputTokens,
          estimatedOutputTokens: outputTokens,
          schemaComplexity: 0,
        },
      };
      return;
    }

    const fetchImpl = this.fetchFn ?? fetch;
    let routeDecision = decideHybridRoute({
      modelTier: request.modelTier,
      routingHint: request.routingHint,
      hasFastChannel: Boolean(dedicatedFastChannel),
      hasAudioInput: false,
      system: request.system,
      user: combinedUserForEstimate,
      jsonSchema: null,
      maxOutputTokens: request.maxTokens,
      fastChannelInFlight: this.fastChannelInFlight,
      fastCircuitOpenUntilMs: this.fastCircuitOpenUntilMs,
      nowMs: Date.now(),
      fastRouting,
    });

    if (dedicatedFastChannel && routeDecision.channel === 'fast_local') {
      this.fastChannelInFlight += 1;
      let emittedDelta = false;
      try {
        for await (const ev of executeOpenAiTextStream({
          apiUrl: dedicatedFastChannel.apiUrl,
          apiKey: dedicatedFastChannel.apiKey,
          model: dedicatedFastChannel.model,
          timeoutMs: dedicatedFastChannel.timeoutMs,
          fetchFn: fetchImpl,
          dnsLookup: this.dnsLookup,
          signal: request.signal,
          system: request.system,
          user: request.user,
          messages: request.messages,
          temperature: request.temperature,
          maxTokens: request.maxTokens,
          routeDecision,
        })) {
          if (ev.type === 'delta') {
            emittedDelta = true;
          }
          yield ev;
        }
        this.recordFastChannelSuccess();
        return;
      } catch (error) {
        if (request.signal?.aborted) {
          throw error;
        }
        this.recordFastChannelFailure(fastRouting.circuitCooldownMs);
        if (emittedDelta) {
          throw error;
        }
        routeDecision = {
          ...routeDecision,
          channel: 'cloud_primary',
          reason: 'cloud_fallback_after_fast_error',
        };
      } finally {
        this.fastChannelInFlight = Math.max(0, this.fastChannelInFlight - 1);
      }
    }

    const provider = cfg.provider;
    if (provider === 'deterministic_fixture') {
      throw new AiProviderException(
        'AI_PROVIDER_ERROR',
        'Live AI execution mode cannot use deterministic_fixture provider',
      );
    }
    const apiKey = cfg.api_key;
    if (!apiKey) {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'Missing AI_API_KEY for live provider');
    }

    const primaryCloudMaxTokens = resolvePrimaryCloudMaxTokens(request.maxTokens);

    if (provider === 'gemini_rest') {
      yield* executeGeminiTextStream({
        baseUrl: cfg.api_url ?? 'https://generativelanguage.googleapis.com',
        apiKey,
        model: primaryModel,
        timeoutMs: cfg.timeout_ms,
        fetchFn: fetchImpl,
        dnsLookup: this.dnsLookup,
        signal: request.signal,
        system: request.system,
        user: request.user,
        messages: request.messages,
        temperature: request.temperature,
        maxTokens: primaryCloudMaxTokens,
        routeDecision,
      });
      return;
    }

    const apiUrl = cfg.api_url ?? 'https://api.openai.com/v1/chat/completions';
    const reasoningEffort =
      isOpenRouterUrl(apiUrl) || cfg.reasoning_effort_configured ? cfg.reasoning_effort : undefined;
    const fallbackModel = resolveCompatibleFallbackModel(apiUrl, primaryModel, cfg.fallback_model);
    const hasDistinctFallback = Boolean(fallbackModel);
    let emittedDelta = false;
    try {
      for await (const ev of executeOpenAiTextStream({
        apiUrl,
        apiKey,
        model: primaryModel,
        reasoningEffort,
        timeoutMs: cfg.timeout_ms,
        fetchFn: fetchImpl,
        dnsLookup: this.dnsLookup,
        signal: request.signal,
        system: request.system,
        user: request.user,
        messages: request.messages,
        temperature: request.temperature,
        maxTokens: primaryCloudMaxTokens,
        routeDecision,
      })) {
        if (ev.type === 'delta') emittedDelta = true;
        yield ev;
      }
    } catch (error) {
      if (
        !request.signal?.aborted &&
        !emittedDelta &&
        hasDistinctFallback &&
        fallbackModel &&
        error instanceof AiProviderException &&
        (error.code === 'AI_PROVIDER_TIMEOUT' ||
          (error.code === 'AI_PROVIDER_ERROR' && error.retryable))
      ) {
        yield* executeOpenAiTextStream({
          apiUrl,
          apiKey,
          model: fallbackModel,
          reasoningEffort,
          timeoutMs: cfg.timeout_ms,
          fetchFn: fetchImpl,
          dnsLookup: this.dnsLookup,
          signal: request.signal,
          system: request.system,
          user: request.user,
          messages: request.messages,
          temperature: request.temperature,
          maxTokens: primaryCloudMaxTokens,
          routeDecision,
        });
        return;
      }
      throw error;
    }
  }

  async synthesizeListeningAudio(params: {
    sessionId: string;
    audioScript: string;
    segments: ReadonlyArray<{ speaker_label: string; text: string }>;
  }): Promise<ListeningAudioSynthesisResult> {
    const cfg = await this.refreshConfig();
    if (!cfg.ai_enabled || cfg.execution_mode === 'disabled') {
      throw new AiProviderException('AI_DISABLED', 'AI execution is disabled');
    }

    const mode = cfg.execution_mode;
    if (mode === 'fixture') {
      const { buffer, durationSeconds } = buildFixtureListeningWavBuffer(
        params.sessionId,
        params.segments.length,
      );
      return {
        buffer,
        mimeType: 'audio/wav',
        durationSeconds,
        provider: 'deterministic_fixture',
        model: cfg.model,
      };
    }

    const audioTarget = resolveEffectiveAudioChannel(cfg);
    if (!audioTarget) {
      throw new AiProviderException(
        'AI_DISABLED',
        'Audio/TTS provider is disabled or unavailable for text-only endpoint',
      );
    }
    if (!audioTarget.apiKey) {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'Missing API key for live TTS');
    }

    const scriptText = formatListeningScriptForTts(params.segments, params.audioScript);
    const fetchImpl = this.fetchFn ?? fetch;

    if (audioTarget.provider === 'gemini_rest') {
      const ttsModel = audioTarget.ttsModel ?? 'gemini-2.5-flash-preview-tts';
      const voiceName = cfg.tts_voice ?? 'Kore';
      const baseUrl =
        audioTarget.ttsApiUrl ?? audioTarget.apiUrl ?? 'https://generativelanguage.googleapis.com';
      if (isOpenRouterUrl(baseUrl)) {
        throw new AiProviderException(
          'AI_DISABLED',
          'OpenRouter text-only endpoint does not support TTS',
        );
      }
      const synthesized = await executeGeminiTtsAudio({
        baseUrl,
        apiKey: audioTarget.apiKey,
        model: ttsModel,
        voiceName,
        scriptText,
        segments: params.segments,
        timeoutMs: cfg.timeout_ms,
        fetchFn: fetchImpl,
        dnsLookup: this.dnsLookup,
      });
      return {
        buffer: synthesized.buffer,
        mimeType: 'audio/wav',
        durationSeconds: synthesized.durationSeconds,
        provider: audioTarget.provider,
        model: ttsModel,
      };
    }

    const defaultOpenAiTtsUrl = audioTarget.apiUrl
      ? new URL('/v1/audio/speech', new URL(audioTarget.apiUrl).origin).href
      : 'https://api.openai.com/v1/audio/speech';
    const ttsApiUrl =
      audioTarget.ttsApiUrl && audioTarget.ttsApiUrl !== audioTarget.apiUrl
        ? audioTarget.ttsApiUrl
        : defaultOpenAiTtsUrl;
    const ttsModel =
      audioTarget.ttsModel ??
      (isNvidiaNvcfTtsUrl(ttsApiUrl) ? 'nvidia/magpie-tts-multilingual' : 'gpt-4o-mini-tts');
    const voice =
      cfg.tts_voice ?? (isNvidiaNvcfTtsUrl(ttsApiUrl) ? NVIDIA_MAGPIE_EN_VOICES[0] : 'alloy');
    if (isOpenRouterUrl(ttsApiUrl)) {
      throw new AiProviderException(
        'AI_DISABLED',
        'OpenRouter text-only endpoint does not support TTS',
      );
    }

    const synthesized = await executeOpenAiTtsAudio({
      ttsApiUrl,
      apiKey: audioTarget.apiKey,
      model: ttsModel,
      voice,
      scriptText,
      segments: params.segments,
      timeoutMs: cfg.timeout_ms,
      fetchFn: fetchImpl,
      dnsLookup: this.dnsLookup,
    });
    return {
      buffer: synthesized.buffer,
      mimeType: 'audio/wav',
      durationSeconds: synthesized.durationSeconds,
      provider: audioTarget.provider,
      model: ttsModel,
    };
  }

  modeSummary() {
    const cfg = this.currentConfig();
    return {
      ai_enabled: cfg.ai_enabled && cfg.execution_mode !== 'disabled',
      execution_mode: cfg.execution_mode,
      provider: cfg.provider,
      model: cfg.model,
      daily_limit: cfg.daily_user_limit,
    };
  }
}
