import { fallbackEnabled, fallbackModel, withRaterFallback } from './placement-fallback';
import { publicPlacement, livePlacementEnabled } from '../../shared/config/placement-canary';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AppConfig } from '../../shared/config/app-config';
import type { SqlClient } from '../../shared/database/database';
import { LiveOpenAiCompatibleAdapter } from '../ai/infrastructure/ai-provider';
import { models, prepareSubmitted, rubric, writing, type Send } from './dual-writing.policy';

export const primaryRubric = 'office-dual-v2-primary';
const score = z.int().min(0).max(100);
export const comparisonSchema = z.strictObject({
  key: z.string().regex(/^[a-f0-9]{64}$/),
  rubric: z.string(),
  gap: score.nullable(),
  maxCriterionGap: score.nullable(),
  missingSources: z.int().nullable(),
  models: z
    .array(
      z.strictObject({
        model: z.string(),
        writing: z
          .strictObject({
            score,
            tasks: z
              .array(
                z.strictObject({
                  id: z.enum(['task1', 'task2']),
                  score,
                  points: z
                    .array(
                      z.strictObject({
                        criterion: z.enum([
                          'task_achievement',
                          'coherence',
                          'lexical_resource',
                          'grammar_accuracy',
                        ]),
                        score,
                        source: z.int().positive().nullable(),
                        quote: z.string().nullable(),
                      }),
                    )
                    .length(4),
                }),
              )
              .length(2),
          })
          .nullable(),
      }),
    )
    .length(2),
});

const eligible = `FROM placement_submissions s JOIN placement_attempts p ON p.id=s.attempt_id
 JOIN first_conversation_assessments a ON a.active_attempt_id=p.id AND a.student_id=p.student_id
 JOIN enrollments e ON e.student_id=p.student_id AND e.status='active'
 JOIN ai_consents c ON c.enrollment_id=e.id AND c.student_id=e.student_id AND c.allowed AND c.updated_by=c.student_id
 JOIN users u ON u.id=e.student_id AND u.status='active'`;
const unambiguous = `p.state='submitted' AND NOT EXISTS(SELECT 1 FROM enrollments other
  WHERE other.student_id=e.student_id AND other.status='active' AND other.id<>e.id)`;

export async function currentComparison(sql: SqlClient, attempt: string, enrollment: string) {
  const row = (
    await sql.query<{ result: unknown }>(
      `SELECT w.result ${eligible}
 JOIN placement_writing_comparisons w ON w.attempt_id=p.id AND w.enrollment_id=e.id AND w.consent_version=c.version
 WHERE p.id=$1 AND e.id=$2 AND ${unambiguous}`,
      [attempt, enrollment],
    )
  ).rows[0];
  return comparisonSchema.safeParse(row?.result).data;
}

type Writer = (model: string, prompt: Parameters<Send>[1]) => ReturnType<Send>;
export async function reviewWriting(
  data: ReturnType<typeof prepareSubmitted>,
  requested: string,
  enabled: boolean,
  send: Writer,
  current: () => Promise<boolean>,
  scope?: object,
) {
  if (data.tasks.some((t) => t.words < 15)) return { model: requested, writing: null };
  try {
    const { model, value: mark } = await withRaterFallback(
      requested,
      enabled,
      (name) => writing(data, name, send),
      current,
      scope,
    );
    return {
      model,
      writing: {
        score: mark.score,
        tasks: mark.tasks.map((t) => ({
          ...t,
          points: t.points.map((point) => ({
            ...point,
            quote: point.source
              ? (data.tasks.find((task) => task.id === t.id)?.sentences[point.source - 1]?.text ??
                null)
              : null,
          })),
        })),
      },
    };
  } catch {
    return { model: requested, writing: null };
  }
}

export async function compareNext(sql: SqlClient, env: AppConfig['env']) {
  if (
    (env.NODE_ENV !== 'development' && !livePlacementEnabled(env)) ||
    !env.PLACEMENT_DUAL_WRITING_ENABLED ||
    !env.PLACEMENT_PILOT_ENABLED ||
    !env.AI_ENABLED ||
    env.AI_EXECUTION_MODE !== 'live' ||
    !env.PLACEMENT_RATERS_LIVE ||
    !env.PLACEMENT_WRITING_LIVE ||
    (!publicPlacement(env) && !env.PLACEMENT_STUDENT_IDS.length)
  )
    return;
  const [a, b] = models;
  const url = 'https://integrate.api.nvidia.com/v1/chat/completions';
  const ka = env.PLACEMENT_RATER_A_KEY,
    kb = env.PLACEMENT_RATER_B_KEY;
  if (
    !ka ||
    !kb ||
    env.PLACEMENT_RATER_A_URL !== url ||
    env.PLACEMENT_RATER_B_URL !== url ||
    env.PLACEMENT_RATER_A_MODEL !== a ||
    env.PLACEMENT_RATER_B_MODEL !== b
  )
    return;
  // Claim a single immutable submission. Concurrent workers cannot send duplicates.
  const job = (
    await sql.query<{
      attempt_id: string;
      student: string;
      enrollment_id: string;
      tries: number;
      previous: unknown;
      payload: unknown;
    }>(
      `
 WITH candidate AS (
 SELECT p.id,p.student_id,e.id AS enrollment,c.version,s.input_revision,
 s.form_snapshot AS form,s.responses,s.writing_drafts
 ${eligible}
 WHERE ${unambiguous} AND ($1::uuid[] IS NULL OR p.student_id=ANY($1))
 AND s.form_snapshot->>'version'='ai-placement-v2'
 AND NOT EXISTS(SELECT 1 FROM placement_writing_comparisons w WHERE w.attempt_id=p.id
 AND (w.tries>=2 OR w.started_at>now()-interval '2 minutes' OR w.result->>'gap' IS NOT NULL
 OR w.enrollment_id<>e.id OR w.consent_version<>c.version))
 AND NOT EXISTS(SELECT 1 FROM placement_decisions d WHERE d.attempt_id=p.id AND d.status='confirmed')
 ORDER BY s.submitted_at LIMIT 1 FOR SHARE OF c,e,u
 ), claim AS (
 INSERT INTO placement_writing_comparisons(attempt_id,enrollment_id,consent_version)
 SELECT id,enrollment,version FROM candidate
 ON CONFLICT (attempt_id) DO UPDATE SET tries=placement_writing_comparisons.tries+1,started_at=now()
 WHERE placement_writing_comparisons.tries=1 AND placement_writing_comparisons.started_at<=now()-interval '2 minutes'
 AND placement_writing_comparisons.result->>'gap' IS NULL
 AND placement_writing_comparisons.enrollment_id=excluded.enrollment_id
 AND placement_writing_comparisons.consent_version=excluded.consent_version
 RETURNING attempt_id,enrollment_id,tries,result AS previous
 )
 SELECT claim.*,v.student_id AS student,jsonb_build_object('student',v.student_id,'attempt',v.form->>'generation_id',
 'revision',v.input_revision+1,'drafts',v.writing_drafts,'tasks',v.form->'writing_tasks',
 'reading',(SELECT jsonb_agg(jsonb_build_object('id',q->>'id','section',q->>'section',
 'correct_answer',q->>'correct_answer','selected',v.responses->>(q->>'id')) ORDER BY ord)
 FROM jsonb_array_elements(v.form->'questions') WITH ORDINALITY AS x(q,ord)
 WHERE q->>'section' IN ('reading_single','reading_double'))) AS payload
 FROM claim JOIN candidate v ON v.id=claim.attempt_id`,
      [publicPlacement(env) ? null : env.PLACEMENT_STUDENT_IDS],
    )
  ).rows[0];
  if (!job) return;
  const data = prepareSubmitted(
    job.payload,
    new Set(publicPlacement(env) ? [job.student] : env.PLACEMENT_STUDENT_IDS),
  );
  const deadline = Date.now() + 98000;
  const signal = AbortSignal.timeout(98000);
  const enabled = fallbackEnabled(env);
  const current = async () =>
    Boolean(
      (
        await sql.query(
          `SELECT 1 ${eligible}
 JOIN placement_writing_comparisons w ON w.attempt_id=p.id AND w.enrollment_id=e.id AND w.consent_version=c.version
 WHERE p.id=$1 AND e.id=$2 AND w.tries=$3 AND ${unambiguous}
 AND NOT EXISTS(SELECT 1 FROM placement_decisions d WHERE d.attempt_id=p.id AND d.status='confirmed')`,
          [job.attempt_id, job.enrollment_id, job.tries],
        )
      ).rowCount,
    );
  const send: Writer = async (model, prompt) => {
    // Bound each secondary call (including evidence repairs) inside the original 98s lease budget.
    const ms = Math.min(
      deadline - Date.now(),
      enabled && model !== a ? (model === b ? 18000 : 20000) : 98000,
    );
    if (ms <= 0) throw Error('Review expired');
    if (prompt.schemaName === 'placement_sources_v1' && !(await current()))
      throw Error('Review withdrawn');
    const adapter = new LiveOpenAiCompatibleAdapter(
      url,
      model === a ? ka : kb,
      model,
      ms,
      (target, init) =>
        fetch(target, {
          ...init,
          signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
        }),
      undefined,
      { maxRetries: 0, requireExactModel: true, stream: model === b },
    );
    return adapter.generateStructuredJson(prompt);
  };
  const version = livePlacementEnabled(env) ? primaryRubric : rubric;
  const prior = comparisonSchema.safeParse(job.previous).data;
  const pair = await Promise.all(
    models.map(async (model, i) => {
      const previous = prior?.models[i];
      if (
        previous?.writing &&
        prior?.rubric === version &&
        (previous.model === model || (i === 1 && previous.model === fallbackModel))
      )
        return previous;
      return reviewWriting(data, model, enabled, send, current, env);
    }),
  );
  const [left, right] = pair.map((r) => r.writing);
  const first = left?.tasks.flatMap((t) => t.points) ?? [];
  const second = right?.tasks.flatMap((t) => t.points) ?? [];
  const key = createHash('sha256')
    .update(JSON.stringify([data.key, pair]))
    .digest('hex');
  const payload = comparisonSchema.parse({
    key,
    rubric: version,
    models: pair,
    gap: left && right ? Math.abs(left.score - right.score) : null,
    maxCriterionGap:
      left && right
        ? Math.max(...first.map((c, i) => Math.abs(c.score - (second[i]?.score ?? 0))))
        : null,
    missingSources: left && right ? [...first, ...second].filter((c) => !c.source).length : null,
  });
  // A withdrawal or changed enrollment invalidates even an in-flight comparison.
  await sql.query(
    `UPDATE placement_writing_comparisons w SET result=$2, recorded_at=now()
 WHERE w.attempt_id=$1 AND w.tries=$3 AND EXISTS(SELECT 1 ${eligible} WHERE p.id=w.attempt_id
 AND e.id=w.enrollment_id AND c.version=w.consent_version AND ${unambiguous}
 AND NOT EXISTS(SELECT 1 FROM placement_decisions d WHERE d.attempt_id=p.id AND d.status='confirmed')
 FOR SHARE OF c,e,u,p)`,
    [job.attempt_id, JSON.stringify(payload), job.tries],
  );
}
