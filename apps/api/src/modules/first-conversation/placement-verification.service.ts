import { retireReviews } from './placement-queue';
import {
  livePlacementEnabled,
  livePlacementCanary,
  invitedPlacement,
} from '../../shared/config/placement-canary';
import { currentComparison } from './writing-comparison';
import { admitsPlacement, challengeEnabled, isolatedPlacementQa } from './placement-start.policy';
import { PlacementRatersService, liveRubric } from './placement-raters.service';
import { PlacementRecommendationService } from './placement-recommendation.service';
import { Inject, Injectable } from '@nestjs/common';
import { requireRole, type Actor } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database, type Transaction } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { appendObservation } from './placement.repository';
import { readingCondition, rubricVersion } from './placement-simulators';
import type { TaskScore } from './placement-task.policy';
import {
  decisionOutput,
  observationOutput,
  profileSchema,
  verificationOutput,
  type ObservationInput,
  type DecisionInput,
  type Profile,
  type ObservationView,
  type DecisionView,
} from './placement-verification.schemas';
import { evaluate, requirements, tasksFor } from './placement-verification.tasks';

interface Lesson {
  student_id: string;
  enrollment_id: string;
  teacher_id: string;
  kind: string;
  starts_at: Date;
  active: boolean;
}
interface Attempt {
  id: string;
  revision: number;
  source: 'direct' | 'bank' | 'ai';
  state: 'open' | 'submitted' | 'closed';
}
type Evidence = Pick<
  ObservationInput,
  'skill' | 'phase' | 'task_version' | 'support' | 'fields'
> & {
  id: string;
  lesson_id: string;
  teacher_id: string;
  attempt_id: string;
  revision: number;
  result: TaskScore;
  replaces_id: string | null;
};

function conflict(): never {
  throw new AppError(409, 'VERSION_CONFLICT');
}
function invalid(): never {
  throw new AppError(409, 'INVALID_STATE');
}

@Injectable()
export class PlacementVerificationService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PlacementRatersService) private readonly raters: PlacementRatersService,
    @Inject(PlacementRecommendationService)
    private readonly placement: PlacementRecommendationService,
  ) {}

  private async access(tx: Transaction, actor: Actor, id: string, write: boolean) {
    const env = this.config.env;
    if (
      !env.PLACEMENT_PILOT_ENABLED ||
      (env.NODE_ENV === 'production' && !isolatedPlacementQa(env) && !livePlacementEnabled(env)) ||
      !env.FIRST_CONVERSATION_ENABLED ||
      !env.FIRST_CONVERSATION_ASSESSMENT_ENABLED
    )
      throw new AppError(404, 'NOT_FOUND');
    if (write) requireRole(actor, 'teacher');
    const lesson = required(
      (
        await tx.query<Lesson>(
          `SELECT e.student_id,e.id AS enrollment_id,COALESCE(l.substitute_teacher_id,a.teacher_id) teacher_id,
           l.starts_at,e.status='active' AS active,
           COALESCE((SELECT r.request_kind FROM enrollment_requests r WHERE r.enrollment_id=e.id
           AND r.status='approved' AND r.student_id=e.student_id LIMIT 1),'standard') kind
           FROM lessons l JOIN enrollments e ON e.id=l.enrollment_id
           JOIN teacher_availabilities a ON a.id=l.availability_id
           WHERE l.id=$1 AND l.status IN ('scheduled','completed')
           AND NOT EXISTS(SELECT 1 FROM lessons earlier WHERE earlier.enrollment_id=l.enrollment_id
           AND earlier.status IN ('scheduled','completed') AND (earlier.starts_at,earlier.id)<(l.starts_at,l.id))
           FOR SHARE OF l,e,a`,
          [id],
        )
      ).rows[0],
    );
    if (env.NODE_ENV === 'production' && !admitsPlacement(env, lesson.student_id))
      throw new AppError(404, 'NOT_FOUND');
    if (
      (livePlacementCanary(env) && lesson.teacher_id !== env.PLACEMENT_CANARY_TEACHER_ID) ||
      (invitedPlacement(env) && !env.PLACEMENT_TEACHER_IDS.includes(lesson.teacher_id))
    )
      throw new AppError(404, 'NOT_FOUND');
    const teacher =
      actor.roles.includes('teacher') &&
      actor.id === lesson.teacher_id &&
      actor.id !== lesson.student_id;
    if (!teacher && (write || !actor.roles.includes('student') || actor.id !== lesson.student_id))
      throw new AppError(404, 'NOT_FOUND');
    if (write && (!lesson.active || lesson.starts_at > this.clock.now())) invalid();
    return { ...lesson, teacher };
  }

  // Prefer a lesson's own history. Only a paid upgrade can inherit a completed trial.
  // Serialize with the submission/worker before locking the evidence version.
  private async load(tx: Transaction, lessonId: string, lesson: Lesson, write: boolean) {
    const active = (
      await tx.query<{ active_attempt_id: string | null }>(
        `SELECT active_attempt_id FROM first_conversation_assessments WHERE student_id=$1 FOR SHARE`,
        [lesson.student_id],
      )
    ).rows[0]?.active_attempt_id;
    const history = (
      await tx.query<{ attempt_id: string; lesson_id: string }>(
        `SELECT o.attempt_id,o.lesson_id FROM placement_observations o
         JOIN lessons l ON l.id=o.lesson_id JOIN enrollments e ON e.id=l.enrollment_id
         WHERE e.student_id=$1 AND (l.id=$2 OR ($3 AND l.status='completed' AND l.starts_at<$4
         AND EXISTS(SELECT 1 FROM enrollment_requests r WHERE r.enrollment_id=e.id
         AND r.student_id=e.student_id AND r.status='approved' AND r.request_kind='trial')))
         ORDER BY (l.id=$2) DESC,l.starts_at DESC FOR SHARE OF l,e`,
        [lesson.student_id, lessonId, lesson.kind === 'upgrade', lesson.starts_at],
      )
    ).rows;
    const own = history.find((row) => row.lesson_id === lessonId);
    const target = own?.attempt_id ?? active ?? history[0]?.attempt_id;
    const attempt = (
      await tx.query<Attempt>(
        `SELECT id,source,state,revision FROM placement_attempts
         WHERE student_id=$1 AND (id=$2 OR ($2 IS NULL AND state='open' AND source='direct'))
         ${write ? 'FOR UPDATE' : 'FOR SHARE'}`,
        [lesson.student_id, target ?? null],
      )
    ).rows[0];
    if (target && !attempt) conflict();
    if (!attempt && !admitsPlacement(this.config.env, lesson.student_id))
      throw new AppError(404, 'NOT_FOUND');
    const allowed = new Set([
      lessonId,
      ...history.filter((row) => row.attempt_id === attempt?.id).map((row) => row.lesson_id),
    ]);
    const allObservations = attempt
      ? (
          await tx.query<Evidence>(
            `SELECT o.id,o.lesson_id,o.teacher_id,o.attempt_id,o.revision,o.skill,o.phase,o.task_version,
             o.result-'fields' AS result,COALESCE(o.result->'fields','{}') AS fields,o.support,o.replaces_id
             FROM placement_observations o JOIN lessons l ON l.id=o.lesson_id
             WHERE o.attempt_id=$1 AND l.status IN ('scheduled','completed')
             AND NOT EXISTS(SELECT 1 FROM placement_observations c WHERE c.replaces_id=o.id)
             ORDER BY o.revision FOR SHARE OF l`,
            [attempt.id],
          )
        ).rows
      : [];
    // Keep the original trial readable after the paid lesson adds evidence.
    // A partial historical view cannot be used for writes on the shared attempt.
    const observations = allObservations.filter((o) => allowed.has(o.lesson_id));
    const historical = observations.length !== allObservations.length;
    if (historical && (write || !own)) conflict();
    const revision = historical ? (observations.at(-1)?.revision ?? 0) : (attempt?.revision ?? 0);
    const latestUsable =
      observations.filter((o) => o.result.completed !== null).at(-1)?.revision ?? 0;
    const decision = attempt
      ? (
          await tx.query<{
            status: DecisionView['status'];
            skill_profile: unknown;
            writing_action: string | null;
          }>(
            `SELECT status,skill_profile,recommendation#>>'{writing_review,action}' AS writing_action FROM placement_decisions
              WHERE attempt_id=$1 AND evidence_version<=$2
                AND (recommendation->>'lesson_id' IS NULL OR recommendation->>'lesson_id'=ANY($3::text[]))
                AND (status='confirmed' OR evidence_version=$2
                  OR (recommendation->>'action'='request_more' AND evidence_version>=$4))
              ORDER BY (status='confirmed') DESC,evidence_version DESC LIMIT 1`,
            [attempt.id, revision, [...allowed], latestUsable],
          )
        ).rows[0]
      : undefined;
    if (
      write &&
      (decision?.status === 'confirmed' ||
        attempt?.state === 'closed' ||
        (active && active !== attempt?.id))
    )
      conflict();
    if (write && attempt && attempt.source !== 'direct' && attempt.state !== 'submitted') invalid();
    const profile: Profile = {};
    for (const o of observations) {
      const scores = (profile[o.skill] ??= {});
      scores[o.phase] = o.result;
    }
    const status = decision?.status ?? 'provisional';
    const shared =
      status === 'confirmed' ? profileSchema.parse(decision?.skill_profile) : undefined;
    return { attempt, revision, observations, decision, status, profile, shared, historical };
  }

  async get(actor: Actor, lessonId: string) {
    return this.db.transaction(async (tx) => {
      const lesson = await this.access(tx, actor, lessonId, false);
      const { attempt, revision, observations, status, profile, shared, historical, decision } =
        await this.load(tx, lessonId, lesson, false);
      if (!lesson.teacher)
        return verificationOutput.parse({ status, ...(shared ? { skill_profile: shared } : {}) });
      const source = attempt?.source ?? 'direct';
      const challenge = challengeEnabled(this.config.env, lesson.student_id);
      let online;
      if (
        attempt &&
        source !== 'direct' &&
        profile.reading?.independent?.completed != null &&
        profile.speaking?.independent?.completed != null
      ) {
        online = (
          await tx.query(
            `SELECT NOT EXISTS(SELECT 1 FROM placement_ratings r WHERE r.attempt_id=s.attempt_id AND r.input_revision=s.input_revision AND r.phase='before' AND r.condition_id=$2 AND r.rubric_version=$4) AS simulation,(s.objective_result->>'total_correct')::int correct,
             (s.objective_result->>'total_questions')::int total,
             COALESCE((SELECT jsonb_agg(jsonb_build_object('rater_slot',r.rater_slot,'model_version',r.model_version,'prediction',r.prediction,'reason_vi',r.reason_vi) ORDER BY r.rater_slot)
             FROM placement_ratings r WHERE r.attempt_id=s.attempt_id AND r.input_revision=s.input_revision
             AND r.phase='before' AND r.condition_id=$2 AND r.rubric_version IN ($3,$4)),'[]') reading_ratings
             FROM placement_submissions s WHERE s.attempt_id=$1`,
            [attempt.id, readingCondition, rubricVersion, liveRubric],
          )
        ).rows[0];
      }
      const recommendation = historical
        ? undefined
        : (await this.placement.load(tx, lesson.student_id, lesson.enrollment_id))?.recommendation;
      const reviews =
        recommendation &&
        attempt &&
        profile.reading?.independent?.completed != null &&
        profile.speaking?.independent?.completed != null
          ? await this.raters.review(
              tx,
              attempt.id,
              observations
                .filter((o) => o.phase === 'independent' && o.skill !== 'listening')
                .at(-1)?.revision ?? 0,
            )
          : [];
      if (recommendation && reviews.length) {
        recommendation.ai_state = reviews.some((r) => r.status === 'disagreement')
          ? 'disagreement'
          : reviews.length === 2 && reviews.every((r) => r.status === 'agreement')
            ? 'available'
            : 'partial';
      }
      const ragPreviewEnabled =
        this.config.env.ASSESSMENT_RAG_MODE === 'live' ||
        (this.config.env.ASSESSMENT_RAG_MODE === 'teacher_preview' &&
          (!this.config.env.ASSESSMENT_RAG_QA_TEACHER_IDS.length ||
            this.config.env.ASSESSMENT_RAG_QA_TEACHER_IDS.includes(actor.id)) &&
          (!this.config.env.ASSESSMENT_RAG_QA_STUDENT_IDS.length ||
            this.config.env.ASSESSMENT_RAG_QA_STUDENT_IDS.includes(lesson.student_id)));
      return verificationOutput.parse({
        context: lesson.kind === 'trial' ? 'trial' : 'first_paid',
        attempt_id: attempt?.id ?? null,
        revision,
        status,
        source,
        skill_profile: shared ?? profile,
        recommendation,
        ...(online && attempt && !historical && this.config.env.PLACEMENT_DUAL_WRITING_ENABLED
          ? {
              comparison: await currentComparison(tx, attempt.id, lesson.enrollment_id),
              writing_action: decision?.writing_action ?? undefined,
            }
          : {}),
        ...(online && attempt && !historical && ragPreviewEnabled
          ? { rag_preview_enabled: true }
          : {}),
        ...(reviews.length ? { reviews } : {}),
        required: shared ? [] : requirements(profile, source === 'direct' || challenge),
        tasks:
          shared || historical || (source !== 'direct' && attempt?.state !== 'submitted')
            ? []
            : tasksFor(profile, challenge, admitsPlacement(this.config.env, lesson.student_id)),
        online,
        observations: observations
          .filter((o) => o.lesson_id === lessonId && o.teacher_id === actor.id)
          .map((o) => ({
            id: o.id,
            attempt_id: o.attempt_id,
            skill: o.skill,
            revision: o.revision,
            phase: o.phase,
            task_version: o.task_version,
            fields: o.fields,
            result: o.result,
            support: o.support,
            replaces_id: o.replaces_id,
          })),
      });
    });
  }

  private async run(
    actor: Actor,
    lessonId: string,
    key: unknown,
    scope: string,
    input: ObservationInput | DecisionInput,
    work: (tx: Transaction, lesson: Lesson) => Promise<ObservationView | DecisionView>,
  ) {
    const authorize = (tx: Transaction) => this.access(tx, actor, lessonId, true);
    const result = await this.idem.execute(
      actor,
      scope,
      key,
      { lessonId, input },
      async (tx) => {
        const lesson = await authorize(tx);
        return { status: 200, body: await work(tx, lesson) };
      },
      async (tx) => {
        await authorize(tx);
      },
    );
    return result.body;
  }

  async recordObservation(
    actor: Actor,
    lessonId: string,
    input: ObservationInput,
    key: unknown,
  ): Promise<ObservationView> {
    const body = await this.run(
      actor,
      lessonId,
      key,
      'placement.observation',
      input,
      async (tx, lesson) => {
        const data = await this.load(tx, lessonId, lesson, true);
        if (input.attempt_id !== (data.attempt?.id ?? null)) conflict();
        checkVersion(data.revision, input.expected_revision);
        const prior = data.observations
          .slice()
          .reverse()
          .find((o) => o.skill === input.skill && o.phase === input.phase);
        // A technical failure permits a fresh attempt. A correction is always
        // attributed to the original observer and cannot target an older revision.
        if (input.replaces_id) {
          if (
            !prior ||
            input.replaces_id !== prior.id ||
            prior.teacher_id !== actor.id ||
            prior.lesson_id !== lessonId
          )
            conflict();
        } else if (prior && prior.result.completed !== null) conflict();
        if (
          input.phase !== 'independent' &&
          data.profile[input.skill]?.independent?.completed == null
        )
          invalid();
        // Corrections must use the original answer key, even after changing the challenge list.
        const challenge = input.replaces_id
          ? prior?.task_version.endsWith('-v2') === true
          : challengeEnabled(this.config.env, lesson.student_id);
        if (input.skill === 'listening' && !admitsPlacement(this.config.env, lesson.student_id))
          invalid();
        const result = evaluate(input, challenge);
        let attemptId = data.attempt?.id;
        if (!attemptId) {
          const created = await tx.query<{ id: string }>(
            `INSERT INTO placement_attempts(student_id,source) VALUES ($1,'direct')
             ON CONFLICT (student_id) WHERE state='open' DO NOTHING RETURNING id`,
            [lesson.student_id],
          );
          attemptId = created.rows[0]?.id;
          if (!attemptId) conflict();
        }
        const evidence = { ...result, fields: input.fields };
        const revision = await appendObservation(tx, lessonId, {
          attemptId,
          teacherId: actor.id,
          expectedRevision: input.expected_revision,
          skill: input.skill,
          phase: input.phase,
          taskVersion: input.task_version,
          result: evidence,
          support: input.support,
          ...(input.replaces_id ? { replacesId: input.replaces_id } : {}),
        });
        const saved = required(
          (
            await tx.query<{ id: string }>(
              'SELECT id FROM placement_observations WHERE attempt_id=$1 AND revision=$2',
              [attemptId, revision],
            )
          ).rows[0],
        );
        await retireReviews(
          tx,
          attemptId,
          input.phase === 'independent' && input.skill !== 'listening'
            ? 'independent'
            : 'observation',
        );
        if (
          this.placement.enabled() &&
          input.skill !== 'listening' &&
          input.phase === 'independent' &&
          result.completed !== null
        ) {
          const other = input.skill === 'reading' ? 'speaking' : 'reading';
          if (data.profile[other]?.independent?.completed != null) {
            await tx.query(
              `INSERT INTO placement_jobs(attempt_id,kind,input_revision,rater_slot)
             SELECT $1,k,$2,s FROM unnest(ARRAY['rate_reading_after','rate_speaking_after']) k
             CROSS JOIN unnest(ARRAY['A','B']) s ON CONFLICT DO NOTHING`,
              [attemptId, revision],
            );
          }
        }
        return observationOutput.parse({ attempt_id: attemptId, id: saved.id, revision, result });
      },
    );
    return observationOutput.parse(body);
  }

  async reviewPlacement(
    actor: Actor,
    lessonId: string,
    input: DecisionInput,
    key: unknown,
  ): Promise<DecisionView> {
    const body = await this.run(
      actor,
      lessonId,
      key,
      'placement.decision',
      input,
      async (tx, lesson) => {
        const { attempt, revision, observations, profile, decision } = await this.load(
          tx,
          lessonId,
          lesson,
          true,
        );
        if (
          !attempt ||
          attempt.id !== input.attempt_id ||
          decision ||
          !observations.some((o) => o.lesson_id === lessonId)
        )
          conflict();
        checkVersion(revision, input.evidence_version);
        const confirm = input.action === 'confirm';
        if (
          confirm &&
          requirements(
            profile,
            attempt.source === 'direct' || challengeEnabled(this.config.env, lesson.student_id),
          ).length
        )
          invalid();
        const comparison =
          this.config.env.PLACEMENT_DUAL_WRITING_ENABLED && attempt.source !== 'direct'
            ? await currentComparison(tx, attempt.id, lesson.enrollment_id)
            : undefined;
        if (
          input.writing_review &&
          (!comparison ||
            comparison.key !== input.writing_review.key ||
            profile.reading?.independent?.completed == null ||
            profile.speaking?.independent?.completed == null)
        )
          conflict();
        if (confirm && comparison && !input.writing_review) conflict();
        if (input.writing_review?.action === 'accept' && comparison?.gap == null) invalid();
        const status = confirm ? 'confirmed' : 'review_required';
        await tx.query(
          `INSERT INTO placement_decisions(attempt_id,evidence_version,status,skill_profile,recommendation,reviewer_id,reviewed_at)
           VALUES($1,$2,$3,$4,$5,$6,now())`,
          [
            attempt.id,
            revision,
            status,
            JSON.stringify(profile),
            JSON.stringify({
              lesson_id: lessonId,
              scope: 'reading_speaking',
              rationale: input.rationale,
              ...(input.writing_review ? { writing_review: input.writing_review } : {}),
              action: input.action,
              observation_ids: observations.filter((o) => o.skill !== 'listening').map((o) => o.id),
              listening_ids: observations.filter((o) => o.skill === 'listening').map((o) => o.id),
            }),
            actor.id,
          ],
        );
        if (confirm) await retireReviews(tx, attempt.id, 'confirmed');
        if (confirm && attempt.source === 'direct')
          await tx.query("UPDATE placement_attempts SET state='closed' WHERE id=$1", [attempt.id]);
        return decisionOutput.parse({
          attempt_id: attempt.id,
          evidence_version: revision,
          status,
          skill_profile: profile,
        });
      },
    );
    return decisionOutput.parse(body);
  }
}
