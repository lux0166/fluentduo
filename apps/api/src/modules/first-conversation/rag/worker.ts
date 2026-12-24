import type { Pool, PoolClient } from 'pg';
import type { AppConfig } from '../../../shared/config/app-config';
import type { SqlClient } from '../../../shared/database/database';
import {
  RAG_CRITERIA,
  RAG_MODELS,
  RAG_PROMPT_VERSION,
  type RagArm,
  type RagSourceChunk,
  type RagTaskType,
} from './contracts';
import { rateSubmissionWithRag, RagDeadlineError } from './rater';
import type { ReplayAdapter, ReplaySubmissionInput } from './replay';
import { queryAuthorizedChunks } from './repository';
import { computeRagRunKey } from './run-key';

export interface EnqueueRagRunParams {
  scope_id: string;
  attempt_id: string;
  enrollment_id: string;
  comparison_key: string;
  rubric_version: string;
  arm: RagArm;
  models?: readonly [string, string];
  repeat_index?: number;
  allowStudentIds?: readonly string[];
}

export interface EnqueueRagRunResult {
  enqueued: boolean;
  run_id: string | null;
  request_key: string | null;
  reason?: string;
}

export interface ClaimedRagRun {
  id: string;
  scope_id: string;
  attempt_id: string;
  enrollment_id: string;
  student_id: string;
  input_revision: number;
  consent_version: number;
  comparison_key: string;
  rubric_version: string;
  snapshot_id: string | null;
  prompt_version: string;
  arm: RagArm;
  lease_token: string;
  form_snapshot: Record<string, unknown>;
  writing_drafts: Record<string, unknown>;
}

const ELIGIBLE_ATTEMPT_SQL = `
  FROM placement_submissions s
  JOIN placement_attempts p ON p.id = s.attempt_id
  JOIN first_conversation_assessments a
    ON a.active_attempt_id = p.id AND a.student_id = p.student_id
  JOIN enrollments e ON e.student_id = p.student_id AND e.status = 'active'
  JOIN ai_consents c
    ON c.enrollment_id = e.id
   AND c.student_id = e.student_id
   AND c.allowed = TRUE
   AND c.updated_by = c.student_id
  JOIN users u ON u.id = e.student_id AND u.status = 'active'
`;

const UNAMBIGUOUS_SUBMITTED_SQL = `
  p.state = 'submitted'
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
`;

export async function enqueueAssessmentRagRun(
  sql: SqlClient,
  params: EnqueueRagRunParams,
): Promise<EnqueueRagRunResult> {
  const row = (
    await sql.query<{
      student_id: string;
      input_revision: number;
      consent_version: number;
    }>(
      `SELECT p.student_id, s.input_revision, c.version AS consent_version
       ${ELIGIBLE_ATTEMPT_SQL}
       WHERE p.id = $1 AND e.id = $2 AND ${UNAMBIGUOUS_SUBMITTED_SQL}
         AND ($3::uuid[] IS NULL OR p.student_id = ANY($3::uuid[]))`,
      [
        params.attempt_id,
        params.enrollment_id,
        params.allowStudentIds?.length ? [...params.allowStudentIds] : null,
      ],
    )
  ).rows[0];

  if (!row) {
    return { enqueued: false, run_id: null, request_key: null, reason: 'ineligible_attempt' };
  }

  let snapshotId: string | null = null;
  let snapshotHash = 'none';
  if (params.arm !== 'M3') {
    const snap = (
      await sql.query<{ id: string; manifest_hash: string }>(
        `SELECT id, manifest_hash FROM assessment_snapshots
         WHERE scope_id = $1 AND rubric_version = $2 AND status = 'active'`,
        [params.scope_id, params.rubric_version],
      )
    ).rows[0];
    if (!snap) {
      return { enqueued: false, run_id: null, request_key: null, reason: 'no_active_snapshot' };
    }
    snapshotId = snap.id;
    snapshotHash = snap.manifest_hash;
  }

  const requestKey = computeRagRunKey({
    scope_id: params.scope_id,
    attempt_id: params.attempt_id,
    enrollment_id: params.enrollment_id,
    input_revision: row.input_revision,
    consent_version: row.consent_version,
    comparison_key: params.comparison_key,
    rubric_version: params.rubric_version,
    snapshot_hash: snapshotHash,
    prompt_version: RAG_PROMPT_VERSION,
    arm: params.arm,
    models: params.models ?? RAG_MODELS,
    repeat_index: params.repeat_index ?? 0,
  });

  const inserted = (
    await sql.query<{ id: string }>(
      `INSERT INTO assessment_rag_runs(
         scope_id, attempt_id, enrollment_id, input_revision, consent_version,
         comparison_key, rubric_version, snapshot_id, prompt_version, arm, request_key
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (scope_id, request_key) DO NOTHING
       RETURNING id`,
      [
        params.scope_id,
        params.attempt_id,
        params.enrollment_id,
        row.input_revision,
        row.consent_version,
        params.comparison_key,
        params.rubric_version,
        snapshotId,
        RAG_PROMPT_VERSION,
        params.arm,
        requestKey,
      ],
    )
  ).rows[0];

  if (!inserted) {
    return { enqueued: false, run_id: null, request_key: requestKey, reason: 'duplicate_run' };
  }

  await sql.query(
    `INSERT INTO assessment_rag_events(scope_id, event_type, entity_id, to_version)
     VALUES ($1, 'run_queued', $2, $3)`,
    [params.scope_id, inserted.id, params.arm],
  );

  return { enqueued: true, run_id: inserted.id, request_key: requestKey };
}

export async function claimNextAssessmentRagRun(
  pool: Pool,
  scopeId: string,
  leaseSeconds = 60,
): Promise<ClaimedRagRun | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const claimed = (
      await client.query<ClaimedRagRun>(
        `WITH candidate AS (
           SELECT r.id
           FROM assessment_rag_runs r
           WHERE r.scope_id = $1
             AND (
               r.status = 'queued'
               OR (r.status = 'running' AND r.lease_until <= clock_timestamp() AND r.retry_count < 1)
             )
           ORDER BY r.created_at ASC, r.id ASC
           LIMIT 1
           FOR UPDATE OF r SKIP LOCKED
         ), leased AS (
           UPDATE assessment_rag_runs r
           SET status = 'running',
               lease_token = gen_random_uuid(),
               lease_until = clock_timestamp() + make_interval(secs => $2::int),
               retry_count = CASE WHEN r.status = 'running' THEN r.retry_count + 1 ELSE r.retry_count END,
               started_at = COALESCE(r.started_at, clock_timestamp())
           FROM candidate c
           WHERE r.id = c.id
           RETURNING r.id, r.scope_id, r.attempt_id, r.enrollment_id, r.input_revision,
                     r.consent_version, r.comparison_key, r.rubric_version, r.snapshot_id,
                     r.prompt_version, r.arm, r.lease_token
         )
         SELECT l.*, p.student_id, s.form_snapshot, s.writing_drafts
         FROM leased l
         JOIN placement_attempts p ON p.id = l.attempt_id
         JOIN placement_submissions s ON s.attempt_id = l.attempt_id`,
        [scopeId, leaseSeconds],
      )
    ).rows[0];
    await client.query('COMMIT');
    return claimed ?? null;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function isRunStillValid(
  sql: SqlClient,
  run: ClaimedRagRun,
  citedChunkIds?: readonly string[],
): Promise<boolean> {
  const stillLeaseAndEligible = (
    await sql.query(
      `SELECT 1
       FROM assessment_rag_runs r
       JOIN placement_attempts p ON p.id = r.attempt_id
       JOIN placement_submissions s ON s.attempt_id = p.id
       JOIN first_conversation_assessments a
         ON a.active_attempt_id = p.id AND a.student_id = p.student_id
       JOIN enrollments e ON e.id = r.enrollment_id AND e.student_id = p.student_id AND e.status = 'active'
       JOIN ai_consents c
         ON c.enrollment_id = e.id
        AND c.student_id = e.student_id
        AND c.allowed = TRUE
        AND c.updated_by = c.student_id
        AND c.version = r.consent_version
       JOIN users u ON u.id = e.student_id AND u.status = 'active'
       WHERE r.scope_id = $1
         AND r.id = $2
         AND r.status = 'running'
         AND r.lease_token = $3
         AND r.lease_until > clock_timestamp()
         AND s.input_revision = r.input_revision
         AND ${UNAMBIGUOUS_SUBMITTED_SQL}`,
      [run.scope_id, run.id, run.lease_token],
    )
  ).rowCount;

  if (!stillLeaseAndEligible) return false;

  if (run.snapshot_id) {
    const revokedInSnap = (
      await sql.query<{ bad: number }>(
        `SELECT COUNT(*)::int AS bad
         FROM assessment_snapshot_items si
         JOIN assessment_sources src ON src.scope_id = si.scope_id AND src.id = si.source_id
         WHERE si.scope_id = $1 AND si.snapshot_id = $2
           AND (src.revoked_at IS NOT NULL OR src.status = 'revoked' OR src.allow_external = FALSE)`,
        [run.scope_id, run.snapshot_id],
      )
    ).rows[0];
    if ((revokedInSnap?.bad ?? 0) > 0) return false;
  }

  if (citedChunkIds && citedChunkIds.length > 0 && run.snapshot_id) {
    const validChunks = (
      await sql.query<{ ok_count: number }>(
        `SELECT COUNT(*)::int AS ok_count
         FROM assessment_retrieval_chunks
         WHERE scope_id = $1 AND snapshot_id = $2 AND chunk_id = ANY($3::uuid[])`,
        [run.scope_id, run.snapshot_id, [...citedChunkIds]],
      )
    ).rows[0];
    if ((validChunks?.ok_count ?? 0) !== citedChunkIds.length) return false;
  }

  return true;
}

function buildSubmissionFromClaimed(run: ClaimedRagRun): ReplaySubmissionInput {
  const rawTasks = Array.isArray(run.form_snapshot.writing_tasks)
    ? (run.form_snapshot.writing_tasks as Array<Record<string, unknown>>)
    : [];
  const drafts = run.writing_drafts as Record<string, unknown>;

  const findPrompt = (id: 'task1' | 'task2', fallback: string) => {
    const hit = rawTasks.find((t) => t.id === id);
    return typeof hit?.prompt_en === 'string' && hit.prompt_en.trim().length > 0
      ? hit.prompt_en
      : fallback;
  };

  return {
    attempt_id: run.attempt_id,
    rubric_version: run.rubric_version,
    snapshot_id: run.snapshot_id ?? '00000000-0000-4000-8000-000000000000',
    locale: 'en',
    tasks: [
      {
        id: 'task1',
        task_type: 'email_confirmation',
        prompt_en: findPrompt(
          'task1',
          'Confirm both the meeting day and the exact time in a brief workplace email.',
        ),
        requirement_tags: ['confirm_day', 'confirm_time', 'workplace_email'],
        draft: typeof drafts.task1 === 'string' ? drafts.task1 : '',
      },
      {
        id: 'task2',
        task_type: 'workplace_proposal',
        prompt_en: findPrompt(
          'task2',
          'Propose one workplace adjustment with a clear reason and concrete next step.',
        ),
        requirement_tags: ['state_change', 'give_reason', 'next_step'],
        draft: typeof drafts.task2 === 'string' ? drafts.task2 : '',
      },
    ],
  };
}

async function markRunTerminal(
  client: PoolClient,
  run: ClaimedRagRun,
  status: 'stale' | 'failed',
  errorCode: string,
  latencyMs: number,
): Promise<void> {
  await client.query(
    `UPDATE assessment_rag_runs
     SET status = $3, lease_token = NULL, lease_until = NULL,
         error_code = $4, latency_ms = $5, completed_at = clock_timestamp()
     WHERE scope_id = $1 AND id = $2 AND status = 'running' AND lease_token = $6`,
    [run.scope_id, run.id, status, errorCode, latencyMs, run.lease_token],
  );
  await client.query(
    `INSERT INTO assessment_rag_events(scope_id, event_type, entity_id, reason_code)
     VALUES ($1, $2, $3, $4)`,
    [run.scope_id, status === 'stale' ? 'run_stale' : 'run_failed', run.id, errorCode],
  );
}

export async function processClaimedAssessmentRagRun(
  pool: Pool,
  run: ClaimedRagRun,
  deps: {
    send: ReplayAdapter;
    retrievalTimeoutMs?: number;
    runTimeoutMs?: number;
    models?: readonly [string, string];
    maxTransientRetries?: number;
  },
): Promise<{ run_id: string; status: string; errorCode: string | null; totalTokens: number }> {
  const startedAt = Date.now();
  const retrievalTimeoutMs = deps.retrievalTimeoutMs ?? 300;
  const runTimeoutMs = deps.runTimeoutMs ?? 60_000;
  const submission = buildSubmissionFromClaimed(run);

  // Pre-retrieval eligibility check (short non-transactional query).
  if (!(await isRunStillValid(pool, run))) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await markRunTerminal(client, run, 'stale', 'STALE', Date.now() - startedAt);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    return { run_id: run.id, status: 'stale', errorCode: 'STALE', totalTokens: 0 };
  }

  // Retrieve authorized chunks under the configured retrieval latency budget (300ms default).
  const candidateMap = new Map<string, RagSourceChunk>();
  if (run.arm !== 'M3' && run.snapshot_id) {
    const snapshotId = run.snapshot_id;
    let retrievalTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        (async () => {
          for (const task of submission.tasks) {
            const taskType: RagTaskType = task.task_type;
            for (const criterion of RAG_CRITERIA) {
              const rows = await queryAuthorizedChunks(pool, {
                scope_id: run.scope_id,
                snapshot_id: snapshotId,
                rubric_version: run.rubric_version,
                task_type: taskType,
                criterion,
                locale: 'en',
                requirement_tags: task.requirement_tags,
                keyword_query: task.prompt_en,
                exclude_student_id: run.student_id,
                exclude_attempt_id: run.attempt_id,
                limit: 6,
              });
              for (const chunk of rows) {
                candidateMap.set(chunk.chunk_id, chunk);
              }
            }
          }
        })(),
        new Promise<never>((_, reject) => {
          retrievalTimer = setTimeout(
            () => reject(new RagDeadlineError('Retrieval timeout')),
            retrievalTimeoutMs,
          );
        }),
      ]);
    } catch (err) {
      const code = err instanceof RagDeadlineError ? 'RETRIEVAL_TIMEOUT' : 'RETRIEVAL_FAILED';
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await markRunTerminal(client, run, 'failed', code, Date.now() - startedAt);
        await client.query('COMMIT');
      } finally {
        client.release();
      }
      return { run_id: run.id, status: 'failed', errorCode: code, totalTokens: 0 };
    } finally {
      clearTimeout(retrievalTimer);
    }
  }

  // Execute isolated dual-model rating OUTSIDE any DB transaction.
  const outcome = await rateSubmissionWithRag({
    arm: run.arm,
    submission,
    candidates: [...candidateMap.values()],
    auth: {
      scope_id: run.scope_id,
      now: new Date().toISOString(),
      excluded_source_ids: [],
      excluded_student_ids: [run.student_id],
      excluded_attempt_ids: [run.attempt_id],
      excluded_prompt_families: [],
    },
    models: deps.models ?? RAG_MODELS,
    send: deps.send,
    beforeSend: () => isRunStillValid(pool, run),
    runTimeoutMs,
    ...(deps.maxTransientRetries !== undefined
      ? { maxTransientRetries: deps.maxTransientRetries }
      : {}),
  });

  // Short commit transaction: re-verify lease, consent, decision status, and cited chunk validity BEFORE persisting.
  const allCitedChunkIds = [
    ...new Set(outcome.slots.flatMap((s) => s.ratings.flatMap((r) => r.chunk_ids))),
  ];

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const stillValid =
      outcome.status !== 'stale' && (await isRunStillValid(client, run, allCitedChunkIds));

    if (!stillValid) {
      await markRunTerminal(
        client,
        run,
        'stale',
        outcome.errorCode ?? 'STALE',
        outcome.totalLatencyMs,
      );
      await client.query('COMMIT');
      return { run_id: run.id, status: 'stale', errorCode: 'STALE', totalTokens: 0 };
    }

    for (const slotOutcome of outcome.slots) {
      for (const rating of slotOutcome.ratings) {
        const insertedRating = (
          await client.query<{ id: string }>(
            `INSERT INTO assessment_rag_ratings(
               scope_id, run_id, slot, actual_model, task_id, criterion,
               score, evidence_kind, reason, abstain_code
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             RETURNING id`,
            [
              run.scope_id,
              run.id,
              slotOutcome.slot,
              slotOutcome.actualModel,
              rating.task_id,
              rating.criterion,
              rating.score,
              rating.evidence_kind,
              rating.reason,
              rating.abstain_code,
            ],
          )
        ).rows[0];

        if (insertedRating && run.arm !== 'M3') {
          for (const citation of rating.citations) {
            await client.query(
              `INSERT INTO assessment_rag_citations(scope_id, rating_id, chunk_id, sentence_ids)
               VALUES ($1, $2, $3, $4)`,
              [run.scope_id, insertedRating.id, citation.chunk_id, rating.sentence_ids],
            );
          }
        }
      }
    }

    await client.query(
      `UPDATE assessment_rag_runs
       SET status = $3,
           lease_token = NULL,
           lease_until = NULL,
           latency_ms = $4,
           total_tokens = $5,
           estimated_cost_usd = $6,
           error_code = $7,
           completed_at = clock_timestamp()
       WHERE scope_id = $1 AND id = $2 AND status = 'running' AND lease_token = $8`,
      [
        run.scope_id,
        run.id,
        outcome.status,
        outcome.totalLatencyMs,
        outcome.totalTokens,
        outcome.estimatedCostUsd,
        outcome.errorCode,
        run.lease_token,
      ],
    );

    await client.query(
      `INSERT INTO assessment_rag_events(scope_id, event_type, entity_id, to_version, reason_code)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        run.scope_id,
        outcome.status === 'failed' ? 'run_failed' : 'run_completed',
        run.id,
        run.arm,
        outcome.errorCode,
      ],
    );

    await client.query('COMMIT');
    return {
      run_id: run.id,
      status: outcome.status,
      errorCode: outcome.errorCode,
      totalTokens: outcome.totalTokens,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    // If a DB trigger rejected a late/revoked citation, mark run stale cleanly.
    const fallbackClient = await pool.connect();
    try {
      await fallbackClient.query('BEGIN');
      await markRunTerminal(
        fallbackClient,
        run,
        'stale',
        'CITATION_REJECTED',
        Date.now() - startedAt,
      );
      await fallbackClient.query('COMMIT');
    } finally {
      fallbackClient.release();
    }
    return {
      run_id: run.id,
      status: 'stale',
      errorCode: err instanceof Error ? 'CITATION_REJECTED' : 'STALE',
      totalTokens: 0,
    };
  } finally {
    client.release();
  }
}

export async function drainAssessmentRagBatch(
  pool: Pool,
  env: AppConfig['env'],
  send: ReplayAdapter,
  models?: readonly [string, string],
  options?: { maxTransientRetries?: number },
): Promise<{ processed: number; totalTokens: number; stoppedByBudget: boolean }> {
  if (env.ASSESSMENT_RAG_MODE === 'off') {
    return { processed: 0, totalTokens: 0, stoppedByBudget: false };
  }
  let processed = 0;
  let totalTokens = 0;
  let stoppedByBudget = false;

  while (processed < env.ASSESSMENT_RAG_MAX_RUNS_PER_BATCH) {
    if (totalTokens >= env.ASSESSMENT_RAG_MAX_TOKENS_PER_BATCH) {
      stoppedByBudget = true;
      break;
    }
    // Keep 30s of lease headroom above runTimeoutMs so a run finishing near the deadline
    // can still validate and commit its surviving slot without false STALE rejection.
    const next = await claimNextAssessmentRagRun(
      pool,
      env.ASSESSMENT_RAG_SCOPE_ID,
      Math.ceil(env.ASSESSMENT_RAG_RUN_TIMEOUT_MS / 1000) + 30,
    );
    if (!next) break;
    const res = await processClaimedAssessmentRagRun(pool, next, {
      send,
      retrievalTimeoutMs: env.ASSESSMENT_RAG_RETRIEVAL_TIMEOUT_MS,
      runTimeoutMs: env.ASSESSMENT_RAG_RUN_TIMEOUT_MS,
      ...(models ? { models } : {}),
      ...(options?.maxTransientRetries !== undefined
        ? { maxTransientRetries: options.maxTransientRetries }
        : {}),
    });
    processed += 1;
    totalTokens += res.totalTokens;
  }

  return { processed, totalTokens, stoppedByBudget };
}
