import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppConfig } from '../../../shared/config/app-config';
import type { SqlClient } from '../../../shared/database/database';
import type {
  AiJobOutputPayload,
  AiProviderName,
  SanitizedAiContext,
  WritingTaskType,
} from '../ai.dto';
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

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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
}): Promise<Response> {
  // Dispatch hooks acquire a single-use audio/quota lock; do not retry blindly when dispatch is attached.
  const maxRetries = params.dispatch ? 0 : Math.max(0, params.maxRetries ?? DEFAULT_AI_MAX_RETRIES);
  const baseDelayMs = Math.max(0, params.retryDelayMs ?? DEFAULT_AI_RETRY_DELAY_MS);

  for (let attempt = 0; ; attempt += 1) {
    let mappedError: AiProviderException | null = null;
    try {
      const response = await performSafeRuntimeFetch(params.url, params.init, {
        fetchFn: params.fetchFn,
        dnsLookup: params.dnsLookup,
        timeoutMs: params.timeoutMs,
        dispatch: params.dispatch,
      });
      if (response.ok) {
        return response;
      }
      mappedError = new AiProviderException(
        'AI_PROVIDER_ERROR',
        `${params.httpStatusLabel} returned HTTP ${response.status}`,
        isRetryableHttpStatus(response.status),
      );
    } catch (error) {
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

    if (!mappedError.retryable || attempt >= maxRetries) {
      throw mappedError;
    }
    if (baseDelayMs > 0) {
      await sleepMs(baseDelayMs * (attempt + 1));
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
    const buf = Buffer.from(await response.arrayBuffer());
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
  audioInput?: AiAudioInput;
}

export interface ListeningAudioSynthesisResult {
  buffer: Buffer;
  mimeType: 'audio/wav';
  durationSeconds: number;
  provider: AiProviderName;
  model: string;
}

export interface StructuredJsonRequest<TOutput> extends StructuredJsonTransportParams {
  modelTier?: 'deep' | 'fast' | undefined;
  maxRetries?: number | undefined;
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
}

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

export async function executeOpenAiStructuredJson(params: {
  apiUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
  dispatch?: OutboundDispatch | undefined;
  maxRetries?: number | undefined;
  retryDelayMs?: number | undefined;
  prompt: StructuredJsonTransportParams;
}): Promise<{ parsedContent: unknown; usage: AiUsageMetrics }> {
  const startedAt = Date.now();

  let userContent: unknown = params.prompt.user;
  if (params.prompt.audioInput) {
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

  const response = await performAiProviderFetchWithRetry({
    providerLabel: 'Live AI provider',
    httpStatusLabel: 'Live AI provider',
    url: params.apiUrl,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        temperature: params.prompt.temperature ?? 0.2,
        messages: [
          { role: 'system', content: params.prompt.system },
          { role: 'user', content: userContent },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: params.prompt.schemaName,
            strict: true,
            schema: params.prompt.jsonSchema,
          },
        },
      }),
    },
    fetchFn: params.fetchFn,
    dnsLookup: params.dnsLookup,
    timeoutMs: params.timeoutMs,
    dispatch: params.dispatch,
    maxRetries: params.maxRetries,
    retryDelayMs: params.retryDelayMs,
  });

  const body = await readJsonResponseWithLimit(
    response,
    MAX_JSON_RESPONSE_BYTES,
    'Live AI provider returned invalid JSON',
  );

  const latencyMs = Math.max(0, Date.now() - startedAt);
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const choices = Array.isArray(record['choices']) ? record['choices'] : [];
  const firstChoice =
    choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : null;
  const message =
    firstChoice && typeof firstChoice['message'] === 'object' && firstChoice['message'] !== null
      ? (firstChoice['message'] as Record<string, unknown>)
      : null;
  const rawContent = message?.['content'];
  if (typeof rawContent !== 'string' || rawContent.trim().length === 0) {
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Live AI provider response lacked content');
  }

  let parsedContent: unknown;
  try {
    parsedContent = JSON.parse(rawContent);
  } catch {
    throw new AiProviderException(
      'AI_INVALID_OUTPUT',
      'Live AI provider content is not valid JSON',
    );
  }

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

  return {
    parsedContent,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      latency_ms: latencyMs,
    },
  };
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
  signal?: AbortSignal | undefined;
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
}): Promise<Buffer> {
  let response: Response;
  try {
    response = await performSafeRuntimeFetch(
      params.ttsApiUrl,
      {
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
    if (isAbortOrTimeoutError(error)) {
      throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'Live OpenAI TTS request timed out');
    }
    if (isRedirectError(error)) {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'Live OpenAI TTS redirect rejected');
    }
    throw new AiProviderException('AI_PROVIDER_ERROR', 'Live OpenAI TTS network request failed');
  }

  if (!response.ok) {
    throw new AiProviderException(
      'AI_PROVIDER_ERROR',
      `Live OpenAI TTS returned HTTP ${response.status}`,
    );
  }

  try {
    return await readResponseBytesWithLimit(response, MAX_OPENAI_TTS_AUDIO_BYTES);
  } catch (error) {
    if (error instanceof AiProviderException) throw error;
    throw new AiProviderException('AI_INVALID_OUTPUT', 'Live OpenAI TTS failed reading audio body');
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
  fetchFn: FetchLike;
  dnsLookup?: DnsLookupLike | undefined;
}): Promise<{ buffer: Buffer; durationSeconds: number }> {
  const speakers = uniqueSpeakerLabels(params.segments);

  let wavBuffer: Buffer;
  if (params.segments && params.segments.length > 1 && speakers.length >= 2) {
    const segments = params.segments;
    const normalizedPrimary = params.voice.trim().toLowerCase();
    const primaryIdx = OPENAI_TTS_VOICES.findIndex((v) => v.toLowerCase() === normalizedPrimary);
    const secondaryPool = OPENAI_TTS_VOICES.filter((v) => v.toLowerCase() !== normalizedPrimary);
    const baseOffset = primaryIdx >= 0 ? primaryIdx : 0;
    const voiceBySpeaker = new Map<string, string>();
    speakers.forEach((speaker, idx) => {
      const assigned =
        idx === 0
          ? params.voice
          : (secondaryPool[(baseOffset + idx - 1) % secondaryPool.length] ?? 'nova');
      voiceBySpeaker.set(speaker, assigned);
    });

    const deadlineMs = Date.now() + params.timeoutMs;
    const segmentWavs = new Array<Buffer>(segments.length);
    const concurrency = Math.min(3, segments.length);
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

export class LiveOpenAiCompatibleAdapter implements AiProviderAdapter {
  readonly provider: AiProviderName = 'openai_compatible';
  constructor(
    private readonly apiUrl: string,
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
    const { parsedContent, usage } = await executeOpenAiStructuredJson({
      apiUrl: this.apiUrl,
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
  return new LiveOpenAiCompatibleAdapter(
    resolved.api_url ?? 'https://api.openai.com/v1/chat/completions',
    apiKey,
    resolved.model,
    resolved.timeout_ms,
    fetchFn,
    dnsLookup,
  );
}

@Injectable()
export class AiProviderRegistry {
  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Optional() @Inject(AI_FETCH_IMPL) private readonly fetchFn?: FetchLike,
    @Optional() @Inject(AiSettingsService) private readonly settings?: AiSettingsService,
    @Optional() @Inject(AI_DNS_LOOKUP) private readonly dnsLookup?: DnsLookupLike,
  ) {}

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

  supportedAudioUploadMimes(): CanonicalAudioMime[] {
    const cfg = this.currentConfig();
    if (cfg.execution_mode === 'live' && cfg.provider === 'openai_compatible') {
      return ['audio/wav', 'audio/mpeg'];
    }
    return ['audio/wav', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4'];
  }

  resolveAdapter(): AiProviderAdapter | null {
    return selectAiAdapter(this.currentConfig(), this.fetchFn ?? fetch, this.dnsLookup);
  }

  private providerAudioDispatch(
    prepared: ResolvedAiConfig,
    authorize: StructuredJsonRequest<unknown>['authorizeAudioDispatch'],
  ): OutboundDispatch {
    const checkSettings = (current: ResolvedAiConfig) => {
      if (
        !current.ai_enabled ||
        current.execution_mode !== 'live' ||
        current.audio_mode !== 'provider_audio' ||
        current.version !== prepared.version ||
        current.provider !== prepared.provider ||
        current.api_url !== prepared.api_url ||
        current.api_key !== prepared.api_key ||
        current.model !== prepared.model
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
    const baseModel = request.modelTier === 'fast' ? (cfg.fast_model ?? cfg.model) : cfg.model;
    const model = request.audioInput ? (cfg.audio_model ?? baseModel) : baseModel;
    if (mode === 'fixture') {
      const usage: AiUsageMetrics = {
        input_tokens: Math.max(20, Math.ceil((request.system.length + request.user.length) / 4)),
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
      };
    }

    const provider = cfg.provider;
    if (request.audioInput && cfg.audio_mode !== 'provider_audio') {
      throw new AiProviderException('AI_DISABLED', 'Provider audio is disabled');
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

    const fetchImpl = this.fetchFn ?? fetch;
    const dispatch = request.audioInput
      ? this.providerAudioDispatch(cfg, request.authorizeAudioDispatch)
      : undefined;
    const { parsedContent, usage } =
      provider === 'gemini_rest'
        ? await executeGeminiStructuredJson({
            baseUrl: cfg.api_url ?? 'https://generativelanguage.googleapis.com',
            apiKey,
            model,
            timeoutMs: cfg.timeout_ms,
            fetchFn: fetchImpl,
            dnsLookup: this.dnsLookup,
            dispatch,
            maxRetries: request.maxRetries,
            prompt: request,
          })
        : await executeOpenAiStructuredJson({
            apiUrl: cfg.api_url ?? 'https://api.openai.com/v1/chat/completions',
            apiKey,
            model,
            timeoutMs: cfg.timeout_ms,
            fetchFn: fetchImpl,
            dnsLookup: this.dnsLookup,
            dispatch,
            maxRetries: request.maxRetries,
            prompt: request,
          });

    const checked = request.validate(attachUsage(parsedContent, usage));
    if (!checked.ok) {
      throw new AiProviderException(checked.errorCode, checked.reason);
    }
    return {
      data: checked.data,
      provider,
      model,
      usage,
    };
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

    const provider = cfg.provider;
    if (provider === 'deterministic_fixture') {
      throw new AiProviderException(
        'AI_PROVIDER_ERROR',
        'Live AI execution mode cannot use deterministic_fixture provider for TTS',
      );
    }
    const apiKey = cfg.api_key;
    if (!apiKey) {
      throw new AiProviderException('AI_PROVIDER_ERROR', 'Missing AI_API_KEY for live TTS');
    }

    const scriptText = formatListeningScriptForTts(params.segments, params.audioScript);
    const fetchImpl = this.fetchFn ?? fetch;

    if (provider === 'gemini_rest') {
      const ttsModel = cfg.tts_model ?? 'gemini-2.5-flash-preview-tts';
      const voiceName = cfg.tts_voice ?? 'Kore';
      const synthesized = await executeGeminiTtsAudio({
        baseUrl: cfg.tts_api_url ?? cfg.api_url ?? 'https://generativelanguage.googleapis.com',
        apiKey,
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
        provider,
        model: ttsModel,
      };
    }

    const ttsModel = cfg.tts_model ?? 'gpt-4o-mini-tts';
    const voice = cfg.tts_voice ?? 'alloy';
    const defaultOpenAiTtsUrl = cfg.api_url
      ? new URL('/v1/audio/speech', new URL(cfg.api_url).origin).href
      : 'https://api.openai.com/v1/audio/speech';
    const ttsApiUrl = cfg.tts_api_url ?? defaultOpenAiTtsUrl;

    const synthesized = await executeOpenAiTtsAudio({
      ttsApiUrl,
      apiKey,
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
      provider,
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
