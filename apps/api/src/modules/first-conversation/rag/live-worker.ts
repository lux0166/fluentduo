import type { Pool } from 'pg';
import {
  isNvidiaNimUrl,
  isUnsupportedChatTemplateKwargsError,
  type AppConfig,
} from '../../../shared/config/app-config';
import type { SqlClient } from '../../../shared/database/database';
import { rubric } from '../dual-writing.policy';
import { fallbackEnabled, fallbackModel } from '../placement-fallback';
import { RAG_MODELS, RAG_PROMPT_VERSION, type RagArm } from './contracts';
import {
  chatCompletionResponseSchema,
  extractJsonObject,
  MAX_RAG_RESPONSE_BYTES,
  RAG_JSON_SCHEMA_INSTRUCTION,
  ratingsEnvelopeSchema,
  validateEndpointUrl,
} from './live-qa-adapter';
import type { ReplayAdapter } from './replay';
import { drainAssessmentRagBatch, enqueueAssessmentRagRun } from './worker';

export interface LiveRagSlotConfig {
  url: string;
  apiKey: string;
  model: string;
  fallbackModel?: string;
}

export interface LiveRagRaterConfig {
  slotA: LiveRagSlotConfig;
  slotB: LiveRagSlotConfig;
  models: readonly [string, string];
  arm: RagArm;
  allowStudentIds?: readonly string[];
}

export function isLiveRagWorkerActive(env: AppConfig['env']): boolean {
  return (
    (env.ASSESSMENT_RAG_MODE === 'live' ||
      env.ASSESSMENT_RAG_MODE === 'teacher_preview' ||
      env.ASSESSMENT_RAG_MODE === 'qa_shadow') &&
    env.AI_ENABLED &&
    env.AI_EXECUTION_MODE === 'live'
  );
}

export function resolveLiveRagRaterConfig(env: AppConfig['env']): LiveRagRaterConfig | null {
  if (!isLiveRagWorkerActive(env)) return null;

  const urlA = env.PLACEMENT_RATER_A_URL?.trim() || env.AI_API_URL?.trim();
  const keyA = env.PLACEMENT_RATER_A_KEY?.trim() || env.AI_API_KEY?.trim();
  const modelA =
    env.ASSESSMENT_RAG_MODEL_A?.trim() ||
    env.PLACEMENT_RATER_A_MODEL?.trim() ||
    env.AI_MODEL?.trim() ||
    RAG_MODELS[0];

  const urlB = env.PLACEMENT_RATER_B_URL?.trim() || env.AI_API_URL?.trim();
  const keyB = env.PLACEMENT_RATER_B_KEY?.trim() || env.AI_API_KEY?.trim();
  const modelB =
    env.ASSESSMENT_RAG_MODEL_B?.trim() ||
    env.PLACEMENT_RATER_B_MODEL?.trim() ||
    env.AI_MODEL?.trim() ||
    RAG_MODELS[1];

  if (!urlA || !keyA || !urlB || !keyB) return null;

  const useFallbackB = fallbackEnabled(env) && modelB === RAG_MODELS[1];
  const arm: RagArm = env.ASSESSMENT_RAG_EXAMPLES ? 'M4b' : 'M4a';
  const allowStudentIds =
    env.ASSESSMENT_RAG_MODE === 'live'
      ? undefined
      : env.ASSESSMENT_RAG_QA_STUDENT_IDS.length > 0
        ? env.ASSESSMENT_RAG_QA_STUDENT_IDS
        : undefined;

  return {
    slotA: { url: urlA, apiKey: keyA, model: modelA },
    slotB: {
      url: urlB,
      apiKey: keyB,
      model: modelB,
      ...(useFallbackB ? { fallbackModel } : {}),
    },
    models: [modelA, modelB],
    arm,
    ...(allowStudentIds ? { allowStudentIds } : {}),
  };
}

function buildCompletionsUrl(validated: URL): string {
  return validated.pathname.endsWith('/chat/completions')
    ? validated.toString()
    : `${validated.toString().replace(/\/+$/u, '')}/chat/completions`;
}

export function buildLiveRagRequestBody(params: {
  url: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  includeNvidiaNoThinking?: boolean;
}): Record<string, unknown> {
  const isNvidiaNim = isNvidiaNimUrl(params.url);
  const sendNvidiaNoThinking = isNvidiaNim && params.includeNvidiaNoThinking !== false;
  return {
    model: params.model,
    temperature: 0,
    max_tokens: 3000,
    // NVIDIA NIM models (notably poolside/laguna-xs-2.1) stall on response_format: json_object
    // while cleanly obeying prompt-level strict JSON schema instructions with thinking disabled.
    ...(!isNvidiaNim ? { response_format: { type: 'json_object' } } : {}),
    ...(sendNvidiaNoThinking ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    messages: [
      {
        role: 'system',
        content: `${params.systemPrompt}\n${RAG_JSON_SCHEMA_INSTRUCTION}\nOutput MINIFIED single-line JSON with no line breaks or extra spaces; keep each Vietnamese reason concise (<= 18 words).`,
      },
      { role: 'user', content: params.userPrompt },
    ],
  };
}

async function callOpenAiCompatibleSlot(
  slotCfg: LiveRagSlotConfig,
  modelToCall: string,
  systemPrompt: string,
  userPrompt: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
  allowLoopbackHttp: boolean,
): Promise<{
  model: string;
  ratings: ReturnType<typeof ratingsEnvelopeSchema.parse>['ratings'];
  latencyMs: number;
  tokens: number;
}> {
  const endpoint = await validateEndpointUrl(slotCfg.url, allowLoopbackHttp);
  const targetUrl = buildCompletionsUrl(endpoint);
  const started = Date.now();
  const isNvidiaNim = isNvidiaNimUrl(slotCfg.url);
  let includeNvidiaNoThinking = isNvidiaNim;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remainingMs = timeoutMs - (Date.now() - started);
    if (remainingMs <= 0) {
      throw new Error('RAG live provider timeout');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remainingMs);

    try {
      const response = await fetchImpl(targetUrl, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${slotCfg.apiKey}`,
        },
        body: JSON.stringify(
          buildLiveRagRequestBody({
            url: slotCfg.url,
            model: modelToCall,
            systemPrompt,
            userPrompt,
            includeNvidiaNoThinking,
          }),
        ),
      });

      if (!response.ok) {
        const errorText = (await response.text().catch(() => '')).slice(0, 2048);
        if (
          attempt === 0 &&
          includeNvidiaNoThinking &&
          (response.status === 400 || response.status === 422) &&
          isUnsupportedChatTemplateKwargsError(errorText)
        ) {
          includeNvidiaNoThinking = false;
          continue;
        }
        throw new Error(`RAG live provider HTTP ${response.status}`);
      }

      const rawBytes = Buffer.from(await response.arrayBuffer());
      if (rawBytes.byteLength > MAX_RAG_RESPONSE_BYTES) {
        throw new Error('RAG live provider response exceeded 256 KiB cap');
      }

      const parsedResponse = chatCompletionResponseSchema.parse(
        JSON.parse(rawBytes.toString('utf8').trim()),
      );
      const totalTokens =
        parsedResponse.usage?.total_tokens ??
        (parsedResponse.usage?.prompt_tokens ?? 0) + (parsedResponse.usage?.completion_tokens ?? 0);
      const content = parsedResponse.choices[0]?.message.content ?? '';
      const envelope = ratingsEnvelopeSchema.parse(extractJsonObject(content));

      return {
        model: parsedResponse.model,
        ratings: envelope.ratings,
        latencyMs: Date.now() - started,
        tokens: totalTokens,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('RAG live provider exhausted attempts');
}

const SLOT_B_FALLBACK_COOLDOWN_MS = 5 * 60_000;
const slotBFallbackCooldowns = new Map<string, number>();

export function resetSlotBFallbackCooldowns(): void {
  slotBFallbackCooldowns.clear();
}

export function createProductionRagAdapter(
  cfg: LiveRagRaterConfig,
  options?: {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    allowLoopbackHttp?: boolean;
    now?: () => number;
  },
): ReplayAdapter {
  const timeoutMs = options?.timeoutMs ?? 45_000;
  const fetchImpl = options?.fetchImpl ?? fetch;
  const allowLoopbackHttp = options?.allowLoopbackHttp ?? false;
  const now = options?.now ?? Date.now;

  return async ({ slot, model, prompt }) => {
    const slotCfg = slot === 'A' ? cfg.slotA : cfg.slotB;
    const cooldownKey = `${slotCfg.url}|${slotCfg.model}`;

    if (slot === 'B' && slotCfg.fallbackModel) {
      const cooldownUntil = slotBFallbackCooldowns.get(cooldownKey) ?? 0;
      if (cooldownUntil > now()) {
        const fallbackResult = await callOpenAiCompatibleSlot(
          slotCfg,
          slotCfg.fallbackModel,
          prompt.system,
          prompt.user,
          Math.min(timeoutMs, 35_000),
          fetchImpl,
          allowLoopbackHttp,
        );
        return {
          model: fallbackResult.model,
          promptVersion: RAG_PROMPT_VERSION,
          ratings: fallbackResult.ratings,
          latencyMs: fallbackResult.latencyMs,
          tokens: fallbackResult.tokens,
        };
      }
    }

    const primaryTimeout =
      slot === 'B' && slotCfg.fallbackModel
        ? Math.min(timeoutMs, 12_000)
        : Math.min(timeoutMs, 40_000);

    try {
      const result = await callOpenAiCompatibleSlot(
        slotCfg,
        model || slotCfg.model,
        prompt.system,
        prompt.user,
        primaryTimeout,
        fetchImpl,
        allowLoopbackHttp,
      );
      if (slot === 'B') {
        slotBFallbackCooldowns.delete(cooldownKey);
      }
      return {
        model: result.model,
        promptVersion: RAG_PROMPT_VERSION,
        ratings: result.ratings,
        latencyMs: result.latencyMs,
        tokens: result.tokens,
      };
    } catch (primaryErr) {
      if (slot === 'B' && slotCfg.fallbackModel) {
        slotBFallbackCooldowns.set(cooldownKey, now() + SLOT_B_FALLBACK_COOLDOWN_MS);
        const fallbackResult = await callOpenAiCompatibleSlot(
          slotCfg,
          slotCfg.fallbackModel,
          prompt.system,
          prompt.user,
          Math.min(timeoutMs, 35_000),
          fetchImpl,
          allowLoopbackHttp,
        );
        return {
          model: fallbackResult.model,
          promptVersion: RAG_PROMPT_VERSION,
          ratings: fallbackResult.ratings,
          latencyMs: fallbackResult.latencyMs,
          tokens: fallbackResult.tokens,
        };
      }
      throw primaryErr;
    }
  };
}

export async function enqueuePendingLiveRagRuns(
  sql: SqlClient,
  env: AppConfig['env'],
  cfg: LiveRagRaterConfig,
): Promise<number> {
  const pending = (
    await sql.query<{
      attempt_id: string;
      enrollment_id: string;
      comparison_key: string;
    }>(
      `SELECT w.attempt_id, w.enrollment_id, w.result->>'key' AS comparison_key
       FROM placement_writing_comparisons w
       JOIN placement_attempts p ON p.id = w.attempt_id
       JOIN first_conversation_assessments a
         ON a.active_attempt_id = p.id AND a.student_id = p.student_id
       JOIN enrollments e
         ON e.id = w.enrollment_id AND e.student_id = p.student_id AND e.status = 'active'
       JOIN ai_consents c
         ON c.enrollment_id = e.id
        AND c.student_id = e.student_id
        AND c.allowed = TRUE
        AND c.updated_by = c.student_id
        AND c.version = w.consent_version
       JOIN users u ON u.id = e.student_id AND u.status = 'active'
       WHERE p.state = 'submitted'
         AND w.result->>'key' IS NOT NULL
         AND ($1::uuid[] IS NULL OR p.student_id = ANY($1::uuid[]))
         AND NOT EXISTS (
           SELECT 1 FROM enrollments other
           WHERE other.student_id = e.student_id
             AND other.status = 'active'
             AND other.id <> e.id
         )
         AND NOT EXISTS (
           SELECT 1 FROM placement_decisions d
           WHERE d.attempt_id = p.id AND d.status = 'confirmed'
         )
         AND NOT EXISTS (
           SELECT 1 FROM assessment_rag_runs r
           WHERE r.scope_id = $2
             AND r.attempt_id = w.attempt_id
             AND r.enrollment_id = w.enrollment_id
             AND r.comparison_key = w.result->>'key'
             AND r.status IN ('queued', 'running', 'complete', 'partial')
         )
       ORDER BY w.recorded_at ASC NULLS LAST
       LIMIT $3`,
      [
        cfg.allowStudentIds?.length ? [...cfg.allowStudentIds] : null,
        env.ASSESSMENT_RAG_SCOPE_ID,
        env.ASSESSMENT_RAG_MAX_RUNS_PER_BATCH,
      ],
    )
  ).rows;

  let enqueuedCount = 0;
  for (const row of pending) {
    if (!row.comparison_key) continue;
    const res = await enqueueAssessmentRagRun(sql, {
      scope_id: env.ASSESSMENT_RAG_SCOPE_ID,
      attempt_id: row.attempt_id,
      enrollment_id: row.enrollment_id,
      comparison_key: row.comparison_key,
      rubric_version: rubric,
      arm: cfg.arm,
      models: cfg.models,
      ...(cfg.allowStudentIds ? { allowStudentIds: cfg.allowStudentIds } : {}),
    });
    if (res.enqueued) enqueuedCount += 1;
  }
  return enqueuedCount;
}

export async function drainLiveAssessmentRag(
  pool: Pool,
  env: AppConfig['env'],
  deps?: {
    send?: ReplayAdapter;
    fetchImpl?: typeof fetch;
    allowLoopbackHttp?: boolean;
  },
): Promise<{ enqueued: number; processed: number; totalTokens: number; stoppedByBudget: boolean }> {
  const cfg = resolveLiveRagRaterConfig(env);
  if (!cfg) {
    return { enqueued: 0, processed: 0, totalTokens: 0, stoppedByBudget: false };
  }

  const enqueued = await enqueuePendingLiveRagRuns(pool, env, cfg);
  const send =
    deps?.send ??
    createProductionRagAdapter(cfg, {
      timeoutMs: Math.max(15_000, env.ASSESSMENT_RAG_RUN_TIMEOUT_MS - 5_000),
      ...(deps?.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps?.allowLoopbackHttp !== undefined
        ? { allowLoopbackHttp: deps.allowLoopbackHttp }
        : {}),
    });

  const batch = await drainAssessmentRagBatch(pool, env, send, cfg.models, {
    maxTransientRetries: 0,
  });
  return {
    enqueued,
    processed: batch.processed,
    totalTokens: batch.totalTokens,
    stoppedByBudget: batch.stoppedByBudget,
  };
}
