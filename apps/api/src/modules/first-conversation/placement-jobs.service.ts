import { PceAsyncTriggerService } from '../pce/application/pce-async-trigger.service';
import {
  publicPlacement,
  rosterAllows,
  livePlacementEnabled,
} from '../../shared/config/placement-canary';
import { countEnglishWords } from './ai-assessment.policy';
import { compareNext, currentComparison, primaryRubric } from './writing-comparison';
import { drainLiveAssessmentRag } from './rag/live-worker';
import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { AiProviderException } from '../ai/infrastructure/ai-provider';
import { PlacementQaRelay } from './placement-qa-relay';
import { PlacementRatersService } from './placement-raters.service';
import { gradePlacementWriting, writingChannel, QaWritingInvalid } from './placement-writing';
import { AppConfig } from '../../shared/config/app-config';
import { Database, type SqlClient, type Transaction } from '../../shared/database/database';
import { aiEvaluationResultSchema, type AiEvaluationResult } from './ai-assessment.types';
import { PCE_STAGE1_TRIGGER, type Stage1FrameworkTrigger } from './first-conversation.schemas';
import { combineRatings, type PlacementRating } from './placement-prediction.policy';
import {
  boundCurriculum,
  eligibleEvidence,
  enqueuePlacement,
  workerEnabled,
} from './placement-queue';
import {
  PlacementSimulators,
  readingEvidence,
  readingCondition,
  ratingSchema,
  rubricVersion,
  type ReadingEvidence,
  type WritingInput,
  type Slot,
} from './placement-simulators';
import { snapshotHash } from './placement-start.policy';

type Kind = 'qa_compare_writing' | 'grade_writing' | 'rate_reading_before' | 'stage1_preview';
interface Claimed extends WritingInput {
  consent: string | null;
  attempt_id: string;
  student_id: string;
  kind: Kind;
  input_revision: number;
  rater_slot: Slot | 'system';
  lease_token: string;
  tries: number;
  revision: number;
  snapshot_hash: string;
}
export interface LeasedJob extends Claimed {
  evidence: ReadingEvidence;
  started: number;
}
type Outcome = 'applied' | 'stale';
type JobError =
  | QaWritingInvalid['code']
  | 'QA_PROVIDER_ERROR'
  | 'INVALID_RESULT'
  | 'PROVIDER_UNAVAILABLE'
  | 'TIMEOUT'
  | 'PROCESSING_FAILED'
  | 'STALE';
class StalePreview extends Error {}
class DeadlineExceeded extends Error {}
// An online attempt has no enrollment id. Decline ambiguous consent across courses.
const writingConsent = `SELECT c.enrollment_id::text || ':' || c.version::text
 FROM ai_consents c JOIN enrollments e ON e.id=c.enrollment_id
 JOIN users u ON u.id=e.student_id
 WHERE e.student_id=p.student_id AND c.student_id=e.student_id AND c.allowed AND c.updated_by=c.student_id
 AND e.status='active' AND u.status='active' AND NOT EXISTS(
 SELECT 1 FROM enrollments other WHERE other.student_id=e.student_id AND other.status='active' AND other.id<>e.id)`;
const retryDelay = `CASE tries WHEN 1 THEN interval '1 minute' WHEN 2 THEN interval '5 minutes' ELSE interval '15 minutes' END`;
const leaseIdentity = `attempt_id=$1 AND kind=$2 AND input_revision=$3 AND rater_slot=$4
 AND state='running' AND lease_token=$5 AND lease_until>clock_timestamp()`;
function key(job: LeasedJob) {
  return [job.attempt_id, job.kind, job.input_revision, job.rater_slot, job.lease_token];
}
function digest(job: LeasedJob) {
  return snapshotHash({
    attempt: job.attempt_id,
    rev: job.input_revision,
    phase: 'before',
    condition: readingCondition,
    evidence: job.evidence,
  });
}
async function bounded<T>(fn: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DeadlineExceeded()), 20000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

@Injectable()
export class PlacementJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PlacementJobsService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<void> | undefined;
  private stopping = false;
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(PlacementSimulators) private readonly models: PlacementSimulators,
    @Inject(PCE_STAGE1_TRIGGER) private readonly planner: Stage1FrameworkTrigger,
    @Inject(PlacementRatersService) private readonly raters: PlacementRatersService,
    @Optional() @Inject(PlacementQaRelay) private readonly relay?: PlacementQaRelay,
    @Optional()
    @Inject(PceAsyncTriggerService)
    private readonly curriculum?: PceAsyncTriggerService,
  ) {}

  private enabled() {
    return (
      !this.stopping &&
      (this.relay ? this.relay.active(this.config.env) : workerEnabled(this.config))
    );
  }
  onModuleInit() {
    if (this.relay || !this.enabled() || this.config.env.NODE_ENV === 'test') return;
    const kick = () => {
      this.running ??= this.drain()
        .catch(() => this.log.warn('Placement queue unavailable'))
        .finally(() => {
          this.running = undefined;
        });
    };
    this.timer = setInterval(kick, 5000);
    this.timer.unref();
    kick();
  }
  async onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
    await this.running;
  }
  async schedule(attemptId?: string) {
    if (!this.enabled() || (this.relay && !attemptId)) return;
    await enqueuePlacement(
      this.db,
      attemptId,
      this.config.env.NODE_ENV === 'production' && !publicPlacement(this.config.env)
        ? this.config.env.PLACEMENT_STUDENT_IDS
        : undefined,
    );
    if (this.relay && attemptId)
      await this.db.query(
        `
 INSERT INTO placement_jobs(attempt_id,kind,input_revision,rater_slot)
 SELECT attempt_id,'qa_compare_writing',input_revision,'B' FROM placement_jobs
 WHERE attempt_id=$1 AND kind='grade_writing' AND rater_slot='system' ON CONFLICT DO NOTHING`,
        [attemptId],
      );
  }
  async qaComparison(id: string) {
    if (!this.relay || !this.enabled()) return null;
    const row = (
      await this.db.query<{
        ai_evaluation: AiEvaluationResult;
        secondary: ReturnType<typeof PlacementQaRelay.scores> | null;
      }>(
        `
 SELECT a.ai_evaluation,r.secondary FROM qa_writing_reviews r
 JOIN placement_attempts p ON p.id=r.attempt_id
 JOIN first_conversation_assessments a ON a.active_attempt_id=p.id AND a.student_id=p.student_id
 WHERE p.id=$1 AND p.student_id=ANY($2::uuid[]) AND EXISTS(${writingConsent})`,
        [id, this.config.env.PLACEMENT_STUDENT_IDS],
      )
    ).rows[0];
    return row ? PlacementQaRelay.compare(row.ai_evaluation, row.secondary) : null;
  }
  /** Explicit internal recovery after a provider outage. No new jobs or overrides. */
  async retryFailedRatings(attemptId: string) {
    if (
      !this.enabled() ||
      !this.config.env.AI_ENABLED ||
      this.config.env.AI_EXECUTION_MODE !== 'fixture'
    )
      return;
    await this.db.query(
      `UPDATE placement_jobs j SET state='pending',tries=0,run_after=now(),last_error_code=NULL
      FROM placement_attempts p JOIN placement_submissions s ON p.id=s.attempt_id
      JOIN first_conversation_assessments a ON a.active_attempt_id=p.id
      WHERE j.attempt_id=$1 AND p.id=j.attempt_id AND p.state='submitted' AND p.revision=s.input_revision+1
      AND j.kind='rate_reading_before' AND j.input_revision=s.input_revision AND j.state='failed'
      AND j.last_error_code IS DISTINCT FROM 'STALE'
      AND NOT EXISTS(SELECT 1 FROM placement_decisions d WHERE d.attempt_id=p.id AND d.status='confirmed')
      AND NOT EXISTS(SELECT 1 FROM placement_ratings r WHERE r.attempt_id=p.id AND r.input_revision=j.input_revision
        AND r.rater_slot=j.rater_slot AND r.phase='before' AND r.condition_id=$2)`,
      [attemptId, readingCondition],
    );
  }

  async drain() {
    if (this.relay || !this.enabled()) return;
    await this.schedule();
    await this.raters.drain();
    // Complete the independent reviews before leasing the shorter feedback job.
    if (this.enabled() && livePlacementEnabled(this.config.env)) {
      await compareNext(this.db, this.config.env);
      await drainLiveAssessmentRag(this.db.getPool(), this.config.env).catch(() =>
        this.log.warn('Assessment RAG live drain unavailable'),
      );
    }
    for (let i = 0; i < 10 && this.enabled(); i++) {
      const processed = await Promise.all([
        this.runNext('grade_writing'),
        this.runNext('rate_reading_before'),
        this.runNext('rate_reading_before'),
        this.runNext('stage1_preview'),
      ]);
      if (!processed.some(Boolean)) break;
    }
    const env = this.config.env;
    if (
      this.enabled() &&
      env.PLACEMENT_EVIDENCE_ENABLED &&
      env.PLACEMENT_PILOT_ENABLED &&
      (publicPlacement(env) || env.PLACEMENT_STUDENT_IDS.length)
    )
      await this.curriculum?.refreshVerifiedEnrollment(
        publicPlacement(env) ? null : env.PLACEMENT_STUDENT_IDS,
      );
    if (this.enabled() && !livePlacementEnabled(env)) {
      await compareNext(this.db, env);
      await drainLiveAssessmentRag(this.db.getPool(), env).catch(() =>
        this.log.warn('Assessment RAG live drain unavailable'),
      );
    }
  }

  async claimJob(kind: Kind, attemptId?: string): Promise<LeasedJob | null> {
    if (!this.enabled()) return null;
    const env = this.config.env;
    const secondary = kind === 'qa_compare_writing';
    if (secondary && !this.relay) return null;
    if (this.relay && ((!secondary && kind !== 'grade_writing') || !attemptId)) return null;
    const scoped = !!this.relay || env.AI_EXECUTION_MODE === 'live';
    // Only the dedicated live rater may lease these jobs, even while it is paused.
    if (scoped && kind === 'rate_reading_before') return null;
    const live = secondary || (kind === 'grade_writing' && scoped);
    if (live && !this.relay && !writingChannel(env)) return null;
    const row = (
      await this.db.query<Claimed>(
        `
 -- Exhaust abandoned final attempts without issuing a fifth token.
 WITH exhausted AS (
   SELECT attempt_id, kind, input_revision, rater_slot FROM placement_jobs
   WHERE kind=$1 AND ($2::uuid IS NULL OR attempt_id=$2)
     AND state='running' AND lease_until<=now() AND tries>=4
   LIMIT 50 FOR UPDATE SKIP LOCKED
 ), retired AS (
   UPDATE placement_jobs j SET state='failed',last_error_code='TIMEOUT',lease_until=NULL,lease_token=NULL
   FROM exhausted e WHERE (j.attempt_id,j.kind,j.input_revision,j.rater_slot)=(e.attempt_id,e.kind,e.input_revision,e.rater_slot)
 ), candidate AS (
 SELECT j.attempt_id,j.kind,j.input_revision,j.rater_slot FROM placement_jobs j
 JOIN placement_attempts p ON p.id=j.attempt_id
 JOIN placement_submissions s ON s.attempt_id=p.id
 JOIN first_conversation_assessments a ON a.active_attempt_id=p.id AND a.student_id=p.student_id
 WHERE j.kind=$1 AND ($2::uuid IS NULL OR p.id=$2)
 AND (NOT $5::boolean OR p.student_id=ANY($4::uuid[]))
 AND (NOT $3::boolean OR EXISTS(${writingConsent}))
 AND p.state='submitted' AND ${eligibleEvidence('j.kind')}
 AND a.submitted_at IS NOT NULL AND a.ai_exam_snapshot=s.form_snapshot
 AND j.input_revision=CASE WHEN j.kind='stage1_preview' THEN a.evidence_revision ELSE s.input_revision END
 AND ((j.kind='rate_reading_before' AND j.rater_slot IN ('A','B')) OR (j.kind='qa_compare_writing' AND j.rater_slot='B') OR (j.kind NOT IN ('rate_reading_before','qa_compare_writing') AND j.rater_slot='system'))
 AND (j.kind<>'grade_writing' OR a.ai_evaluation#>>'{writing,status}'='pending_ai_retry')
 AND j.tries<4 AND ((j.state IN ('pending','retryable') AND j.run_after<=now())
      OR (j.state='running' AND j.lease_until+${retryDelay}<=now()))
 ORDER BY j.run_after,j.attempt_id,j.rater_slot LIMIT 1 FOR UPDATE OF j SKIP LOCKED
 ), claimed AS (
 UPDATE placement_jobs j SET state='running',lease_token=gen_random_uuid(),
 lease_until=clock_timestamp()+CASE WHEN $6::boolean THEN interval '120 seconds' ELSE interval '45 seconds' END,tries=j.tries+1,last_error_code=NULL
 FROM candidate c WHERE (j.attempt_id,j.kind,j.input_revision,j.rater_slot)=(c.attempt_id,c.kind,c.input_revision,c.rater_slot)
 RETURNING j.*
 )
 SELECT j.*,p.student_id,p.revision,p.snapshot_hash,s.form_snapshot,s.objective_result,s.writing_drafts,
 CASE WHEN $3::boolean THEN (${writingConsent}) END AS consent,
 (a.ai_evaluation->>'elapsed_seconds')::int AS elapsed_seconds
 FROM claimed j JOIN placement_attempts p ON p.id=j.attempt_id
 JOIN placement_submissions s ON s.attempt_id=p.id
 JOIN first_conversation_assessments a ON a.active_attempt_id=p.id`,
        [
          kind,
          attemptId ?? null,
          live,
          env.PLACEMENT_STUDENT_IDS,
          scoped && !publicPlacement(env),
          !!this.relay,
        ],
      )
    ).rows[0];
    if (!row) return null;
    const job = { ...row, started: Date.now(), evidence: readingEvidence(row.objective_result) };
    if (snapshotHash(row.form_snapshot) !== row.snapshot_hash) {
      await this.fail(this.db, job, 'STALE');
      return null;
    }
    return job;
  }

  private async fail(sql: SqlClient, job: LeasedJob, code: JobError) {
    const result = await sql.query(
      `UPDATE placement_jobs SET
 state=CASE WHEN $6='STALE' AND kind IN ('stage1_preview','rate_reading_before') THEN 'superseded' WHEN tries>=4 OR $6='STALE' THEN 'failed' ELSE 'retryable' END,
 run_after=clock_timestamp()+CASE WHEN $7::boolean AND tries=1 THEN interval '5 seconds' ELSE ${retryDelay} END,
 lease_until=NULL,lease_token=NULL,last_error_code=$6 WHERE ${leaseIdentity}`,
      [...key(job), code, !!this.relay || (Boolean(job.consent) && code === 'INVALID_RESULT')],
    );
    return result.rowCount === 1;
  }

  async runNext(kind: Kind, attemptId?: string): Promise<boolean> {
    if (kind === 'rate_reading_before' && this.raters.enabled()) return false;
    const job = await this.claimJob(kind, attemptId);
    if (!job) return false;
    try {
      if (kind === 'stage1_preview') {
        const alreadyBound = await this.db.query(
          `SELECT 1 FROM placement_attempts p WHERE p.id=$1 AND EXISTS(${boundCurriculum})`,
          [job.attempt_id],
        );
        if (alreadyBound.rowCount) throw new StalePreview();
        await bounded(() =>
          this.planner.generateStage1Framework(job.student_id, {
            trigger: 'placement_preview',
            placementCommit: async (tx) => {
              if (!this.enabled() || !(await this.current(tx, job))) throw new StalePreview();
              const blocked = await tx.query(
                `SELECT 1 FROM curriculum_frameworks WHERE student_id=$1
 AND status<>'superseded' AND (status<>'draft_preview' OR enrollment_id IS NOT NULL OR approved_at IS NOT NULL) LIMIT 1 FOR UPDATE`,
                [job.student_id],
              );
              if (blocked.rowCount || !(await this.complete(tx, job))) throw new StalePreview();
            },
          }),
        );
      } else if (job.consent && this.relay) {
        if (!this.enabled() || !rosterAllows(this.config.env, job.student_id)) return false;
        // Pin the exact consent and immutable submission across both leases and retries.
        const fingerprint = snapshotHash({
          consent: job.consent,
          input: job.input_revision,
          revision: job.revision,
          form: job.snapshot_hash,
          drafts: job.writing_drafts,
        });
        await this.db.query(
          'INSERT INTO qa_writing_reviews(attempt_id,fingerprint) VALUES($1,$2) ON CONFLICT DO NOTHING',
          [job.attempt_id, fingerprint],
        );
        const valid = await this.db.query(
          `SELECT 1 FROM qa_writing_reviews r JOIN placement_attempts p ON p.id=r.attempt_id
 WHERE r.attempt_id=$1 AND r.fingerprint=$2 AND p.revision=$3 AND $4=(${writingConsent})`,
          [job.attempt_id, fingerprint, job.revision, job.consent],
        );
        if (!valid.rowCount) {
          await this.fail(this.db, job, 'STALE');
          return true;
        }
        const secondary = job.kind === 'qa_compare_writing';
        const result = await gradePlacementWriting(job, this.relay.channel(secondary ? 'B' : 'A'));
        if (!secondary) await this.finishJob(job, result);
        else if (!result || result.writing.status !== 'scored' || result.writing.score == null)
          await this.fail(this.db, job, 'INVALID_RESULT');
        else
          await this.db.transaction(async (tx) => {
            if (!this.enabled() || !(await this.current(tx, job))) {
              await this.fail(tx, job, 'STALE');
              return;
            }
            const saved = await tx.query(
              'UPDATE qa_writing_reviews SET secondary=$3,recorded_at=now() WHERE attempt_id=$1 AND fingerprint=$2 AND secondary IS NULL',
              [job.attempt_id, fingerprint, JSON.stringify(PlacementQaRelay.scores(result))],
            );
            if (!saved.rowCount || !(await this.complete(tx, job))) throw new StalePreview();
          });
      } else if (job.consent) {
        const channel = writingChannel(this.config.env);
        if (!channel || !rosterAllows(this.config.env, job.student_id)) {
          await this.fail(this.db, job, 'PROVIDER_UNAVAILABLE');
        } else {
          const dual =
            livePlacementEnabled(this.config.env) &&
            Object.values(job.writing_drafts).every((t) => countEnglishWords(t) >= 15);
          const report = dual
            ? await currentComparison(this.db, job.attempt_id, job.consent.split(':')[0] ?? '')
            : undefined;
          const primary = report?.rubric === primaryRubric ? report.models[0] : undefined;
          if (dual && !primary?.writing) {
            await this.fail(this.db, job, 'PROVIDER_UNAVAILABLE');
            return true;
          }
          const result = await gradePlacementWriting(job, channel, primary);
          await this.finishJob(job, result);
        }
      } else if (!this.config.env.AI_ENABLED || this.config.env.AI_EXECUTION_MODE !== 'fixture') {
        await this.fail(this.db, job, 'PROVIDER_UNAVAILABLE');
      } else {
        // Only the isolated, text-free reading evidence goes to each independent slot.
        const result = await bounded(async () =>
          job.rater_slot === 'system'
            ? this.models.grade({
                form_snapshot: job.form_snapshot,
                objective_result: job.objective_result,
                writing_drafts: job.writing_drafts,
                elapsed_seconds: job.elapsed_seconds,
              })
            : this.models.rate(job.rater_slot, structuredClone(job.evidence)),
        );
        await this.finishJob(job, result);
      }
    } catch (error) {
      if (this.enabled() && this.relay && error instanceof QaWritingInvalid) {
        await this.fail(this.db, job, error.code);
      } else if (this.enabled() && job.consent && error instanceof AiProviderException) {
        const code =
          error.code === 'AI_PROVIDER_TIMEOUT'
            ? 'TIMEOUT'
            : error.code === 'AI_INVALID_OUTPUT'
              ? 'INVALID_RESULT'
              : this.relay && error.code === 'AI_PROVIDER_ERROR'
                ? 'QA_PROVIDER_ERROR'
                : 'PROVIDER_UNAVAILABLE';
        await this.fail(this.db, job, code);
      } else if (this.enabled())
        await this.fail(
          this.db,
          job,
          error instanceof StalePreview
            ? 'STALE'
            : error instanceof DeadlineExceeded
              ? 'TIMEOUT'
              : 'PROCESSING_FAILED',
        );
    }
    return true;
  }

  // Recheck the active assessment and lease *after* provider I/O. Serializing
  // finishes on this row also makes the second rater see the first committed rating.
  private async current(tx: Transaction, job: LeasedJob) {
    const env = this.config.env;
    if ((this.relay || env.AI_EXECUTION_MODE === 'live') && !rosterAllows(env, job.student_id))
      return null;
    const row = (
      await tx.query<{ ai_evaluation: AiEvaluationResult }>(
        `
 SELECT a.ai_evaluation FROM first_conversation_assessments a
 JOIN placement_attempts p ON p.id=a.active_attempt_id AND p.student_id=a.student_id
 JOIN placement_submissions s ON s.attempt_id=p.id
 WHERE p.id=$1 AND p.student_id=$2 AND p.state='submitted' AND (p.revision=$3 OR ($5='grade_writing' AND p.revision>$3)) AND ${eligibleEvidence('$5')}
 AND ($7::text IS NULL OR $7=(${writingConsent} FOR SHARE OF e,c,u))
 AND p.snapshot_hash=$4 AND a.ai_exam_snapshot=s.form_snapshot
 AND CASE WHEN $5='stage1_preview' THEN a.evidence_revision ELSE s.input_revision END=$6
 AND ($5<>'grade_writing' OR a.ai_evaluation#>>'{writing,status}'='pending_ai_retry')
 FOR UPDATE OF a,p`,
        [
          job.attempt_id,
          job.student_id,
          job.revision,
          job.snapshot_hash,
          job.kind,
          job.input_revision,
          job.consent,
        ],
      )
    ).rows[0];
    if (!row) return null;
    const lease = await tx.query(
      `SELECT 1 FROM placement_jobs WHERE ${leaseIdentity}
 AND NOT EXISTS(SELECT 1 FROM placement_decisions d WHERE d.attempt_id=$1 AND d.status='confirmed'
   AND (kind<>'grade_writing' OR d.recommendation->>'scope' IS DISTINCT FROM 'reading_speaking'))
 FOR UPDATE`,
      key(job),
    );
    return lease.rowCount ? row.ai_evaluation : null;
  }
  private async complete(tx: Transaction, job: LeasedJob) {
    return (
      (
        await tx.query(
          `UPDATE placement_jobs SET state='done',lease_token=NULL,lease_until=NULL,last_error_code=NULL WHERE ${leaseIdentity}`,
          key(job),
        )
      ).rowCount === 1
    );
  }

  async finishJob(job: LeasedJob, result: unknown): Promise<Outcome> {
    if (!this.enabled() || job.kind === 'stage1_preview' || job.kind === 'qa_compare_writing')
      return 'stale';
    try {
      return await this.db.transaction(async (tx): Promise<Outcome> => {
        const current = await this.current(tx, job);
        if (!current || !this.enabled()) {
          if (this.enabled()) await this.fail(tx, job, 'STALE');
          return 'stale';
        }
        const env = this.config.env;
        const writer = job.consent ? (this.relay?.channel('A') ?? writingChannel(env)) : null;
        if (
          (!env.AI_ENABLED && !this.relay) ||
          (job.consent
            ? !writer || !rosterAllows(env, job.student_id)
            : env.AI_EXECUTION_MODE !== 'fixture')
        ) {
          await this.fail(tx, job, 'PROVIDER_UNAVAILABLE');
          return 'stale';
        }
        if (job.kind === 'grade_writing') {
          const parsed = aiEvaluationResultSchema.safeParse(
            writer && result && typeof result === 'object' ? { ...current, ...result } : result,
          );
          if (
            !parsed.success ||
            parsed.data.generation_id !== current.generation_id ||
            (writer
              ? parsed.data.provenance !== 'ai_live' ||
                parsed.data.model !== writer.model ||
                parsed.data.provider !== 'openai_compatible'
              : parsed.data.provenance !== 'fixture') ||
            parsed.data.writing.status !== 'scored' ||
            parsed.data.writing.score === null ||
            !current.writing.tasks?.every((old) =>
              parsed.data.writing.tasks?.some(
                (updated) =>
                  updated.task_id === old.task_id &&
                  updated.word_count === old.word_count &&
                  (old.status === 'pending_ai_retry'
                    ? updated.score !== null && updated.criteria !== null
                    : updated.score === null) &&
                  updated.status === (old.status === 'pending_ai_retry' ? 'scored' : old.status),
              ),
            )
          ) {
            await this.fail(tx, job, 'INVALID_RESULT');
            return 'stale';
          }
          const { writing, provider, model, graded_at, provenance } = parsed.data;
          const merged = {
            ...current,
            writing,
            provider,
            model,
            graded_at,
            provenance,
            skill_scores: { ...current.skill_scores, writing: writing.score },
          };
          await tx.query(
            `UPDATE first_conversation_assessments SET writing_status='scored',writing_result=$2,
 ai_evaluation=$3,version=version+1,evidence_revision=evidence_revision+1 WHERE active_attempt_id=$1`,
            [job.attempt_id, JSON.stringify(writing), JSON.stringify(merged)],
          );
          await enqueuePlacement(tx, job.attempt_id);
        } else if (!(await this.recordRating(tx, job, result))) {
          await this.fail(tx, job, 'INVALID_RESULT');
          return 'stale';
        }
        if (!this.enabled() || !(await this.complete(tx, job))) throw new StalePreview();
        return 'applied';
      });
    } catch (error) {
      if (error instanceof StalePreview) return 'stale';
      throw error;
    }
  }

  private async recordRating(tx: Transaction, job: LeasedJob, result: unknown) {
    const parsed = ratingSchema.safeParse(result);
    const slot = job.rater_slot;
    if (!parsed.success || slot === 'system') return false;
    const r = parsed.data;
    const allowed = new Set(job.evidence.fields.map((x) => x.id));
    if (
      r.model_version !== this.models.identity(slot) ||
      r.model_version === this.models.identity(slot === 'A' ? 'B' : 'A') ||
      new Set(r.evidence_ids).size !== r.evidence_ids.length ||
      r.evidence_ids.some((id) => !allowed.has(id))
    )
      return false;
    const saved = await tx.query(
      `INSERT INTO placement_ratings(attempt_id,input_revision,phase,condition_id,rater_slot,
 model_version,rubric_version,evidence_hash,prediction,priority,reason_vi,latency_ms,status)
 VALUES ($1,$2,'before',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING`,
      [
        job.attempt_id,
        job.input_revision,
        readingCondition,
        slot,
        r.model_version,
        rubricVersion,
        digest(job),
        r.prediction,
        r.priority,
        r.reason_vi,
        Math.max(0, Date.now() - job.started),
        r.prediction === 'insufficient' ? 'insufficient' : 'scored',
      ],
    );
    if (!saved.rowCount) return false;
    const comparison = await this.crossCheck(job.attempt_id, tx);
    if (comparison.status !== 'unavailable') {
      await tx.query(
        `INSERT INTO placement_decisions(attempt_id,evidence_version,status,skill_profile,recommendation)
 VALUES($1,$2,'review_required',$3,$4) ON CONFLICT DO NOTHING`,
        [
          job.attempt_id,
          job.revision,
          JSON.stringify({
            reading: { source: 'objective_quiz', simulation: true, ...comparison },
          }),
          JSON.stringify({ next_task_id: r.next_task_id, requires_teacher: true }),
        ],
      );
    }
    return true;
  }

  async crossCheck(attemptId: string, sql: SqlClient = this.db) {
    const rows = await sql.query<PlacementRating>(
      `SELECT r.rater_slot AS slot,r.model_version AS model,
 'reading' AS skill,'objective_quiz' AS "evidenceKind",r.evidence_hash AS "evidenceHash",
 r.input_revision AS revision,r.prediction,r.priority FROM placement_ratings r
 JOIN placement_submissions s USING(attempt_id,input_revision)
 WHERE r.attempt_id=$1 AND r.phase='before' AND r.condition_id=$2 AND r.rubric_version=$3`,
      [attemptId, readingCondition, rubricVersion],
    );
    return combineRatings(
      rows.rows.find((r) => r.slot === 'A') ?? null,
      rows.rows.find((r) => r.slot === 'B') ?? null,
    );
  }
}
