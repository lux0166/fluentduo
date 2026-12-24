import { Inject, Injectable } from '@nestjs/common';
import { requireRole, type Actor } from '../../../shared/authorization/actor';
import { AppConfig } from '../../../shared/config/app-config';
import { Database, type Transaction } from '../../../shared/database/database';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { rubric } from '../dual-writing.policy';
import { currentComparison } from '../writing-comparison';
import {
  activateSnapshotOutput,
  assessmentFeedbackOutput,
  assessmentRagViewOutput,
  reviewExampleOutput,
  revokeSourceOutput,
  type ActivateSnapshotInput,
  type AssessmentFeedbackInput,
  type ReviewExampleInput,
  type RevokeSourceInput,
} from './api.schemas';
import type { RagCriterion, RagTaskId, RagTaskType } from './contracts';
import { splitNumberedSentences } from './replay';
import {
  activateAssessmentSnapshot,
  ingestAssessmentSource,
  revokeAssessmentSource,
} from './repository';
import { hasPromptInjectionSignal } from './retrieve';

interface LessonContext {
  lesson_id: string;
  student_id: string;
  enrollment_id: string;
  teacher_id: string;
  active: boolean;
}

@Injectable()
export class AssessmentRagFeedbackService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Idempotency) private readonly idem: Idempotency,
  ) {}

  private scopeId(): string {
    return this.config.env.ASSESSMENT_RAG_SCOPE_ID;
  }

  private assertModeEnabled(): void {
    if (this.config.env.ASSESSMENT_RAG_MODE === 'off') {
      throw new AppError(404, 'NOT_FOUND');
    }
  }

  private assertQaTeacherAllowed(actor: Actor): void {
    requireRole(actor, 'teacher');
    if (this.config.env.ASSESSMENT_RAG_MODE === 'live') return;
    const allow = this.config.env.ASSESSMENT_RAG_QA_TEACHER_IDS;
    if (allow.length > 0 && !allow.includes(actor.id)) {
      throw new AppError(404, 'NOT_FOUND');
    }
  }

  private assertQaStudentAllowed(studentId: string): void {
    if (this.config.env.ASSESSMENT_RAG_MODE === 'live') return;
    const allow = this.config.env.ASSESSMENT_RAG_QA_STUDENT_IDS;
    if (allow.length > 0 && !allow.includes(studentId)) {
      throw new AppError(404, 'NOT_FOUND');
    }
  }

  private assertReviewerAllowed(actor: Actor): void {
    const allow = this.config.env.ASSESSMENT_RAG_REVIEWER_IDS;
    const isAdmin = actor.roles.includes('admin');
    const isAllowlisted = allow.includes(actor.id);
    if (!isAdmin && !isAllowlisted) {
      throw new AppError(403, 'FORBIDDEN');
    }
  }

  private async authorizeTeacherLesson(
    tx: Transaction,
    actor: Actor,
    lessonId: string,
  ): Promise<LessonContext> {
    this.assertModeEnabled();
    this.assertQaTeacherAllowed(actor);

    const row = required(
      (
        await tx.query<LessonContext>(
          `SELECT l.id AS lesson_id, e.student_id, e.id AS enrollment_id,
                  COALESCE(l.substitute_teacher_id, a.teacher_id) AS teacher_id,
                  (e.status = 'active') AS active
           FROM lessons l
           JOIN enrollments e ON e.id = l.enrollment_id
           JOIN teacher_availabilities a ON a.id = l.availability_id
           WHERE l.id = $1 AND l.status IN ('scheduled', 'completed')
           FOR SHARE OF l, e, a`,
          [lessonId],
        )
      ).rows[0],
    );

    if (row.teacher_id !== actor.id || row.student_id === actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    this.assertQaStudentAllowed(row.student_id);
    return row;
  }

  private async resolveAttemptAndObservationGate(
    tx: Transaction,
    lesson: LessonContext,
  ): Promise<{
    attemptId: string;
    revision: number;
    drafts: Record<string, string>;
    decision: {
      id: string;
      evidence_version: number;
      status: string;
      reviewer_id: string | null;
    } | null;
  }> {
    const attempt = (
      await tx.query<{ id: string; revision: number; writing_drafts: Record<string, unknown> }>(
        `SELECT p.id, p.revision, s.writing_drafts
         FROM first_conversation_assessments fca
         JOIN placement_attempts p ON p.id = fca.active_attempt_id AND p.student_id = fca.student_id
         JOIN placement_submissions s ON s.attempt_id = p.id
         WHERE fca.student_id = $1
         FOR SHARE OF p`,
        [lesson.student_id],
      )
    ).rows[0];

    if (!attempt) {
      throw new AppError(404, 'NOT_FOUND');
    }

    // Require completed independent reading & speaking observations before viewing AI RAG review.
    const observed = (
      await tx.query<{ skill: string }>(
        `SELECT DISTINCT o.skill
         FROM placement_observations o
         WHERE o.attempt_id = $1
           AND o.phase = 'independent'
           AND o.skill IN ('reading', 'speaking')
           AND o.result->>'completed' IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM placement_observations c WHERE c.replaces_id = o.id)`,
        [attempt.id],
      )
    ).rows;
    const skills = new Set(observed.map((r) => r.skill));
    if (!skills.has('reading') || !skills.has('speaking')) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const decision =
      (
        await tx.query<{
          id: string;
          evidence_version: number;
          status: string;
          reviewer_id: string | null;
        }>(
          `SELECT id, evidence_version, status, reviewer_id
           FROM placement_decisions
           WHERE attempt_id = $1
           ORDER BY (status = 'confirmed') DESC, evidence_version DESC
           LIMIT 1
           FOR SHARE`,
          [attempt.id],
        )
      ).rows[0] ?? null;

    const rawDrafts = attempt.writing_drafts;
    const drafts: Record<string, string> = {
      task1: typeof rawDrafts.task1 === 'string' ? rawDrafts.task1 : '',
      task2: typeof rawDrafts.task2 === 'string' ? rawDrafts.task2 : '',
    };

    return { attemptId: attempt.id, revision: attempt.revision, drafts, decision };
  }

  private async resolveValidComparisonKeys(
    tx: Transaction,
    scope: string,
    attemptId: string,
    enrollmentId: string,
  ): Promise<Set<string>> {
    const liveComparison = await currentComparison(tx, attemptId, enrollmentId);
    const latestRagRun = (
      await tx.query<{ comparison_key: string; status: string }>(
        `SELECT comparison_key, status
         FROM assessment_rag_runs
         WHERE scope_id = $1 AND attempt_id = $2 AND enrollment_id = $3
           AND status IN ('complete', 'partial')
         ORDER BY completed_at DESC NULLS LAST, created_at DESC
         LIMIT 1`,
        [scope, attemptId, enrollmentId],
      )
    ).rows[0];

    const validKeys = new Set<string>();
    if (liveComparison?.key) validKeys.add(liveComparison.key);
    if (latestRagRun?.comparison_key) validKeys.add(latestRagRun.comparison_key);
    return validKeys;
  }

  async getLessonRag(actor: Actor, lessonId: string) {
    return this.db.transaction(async (tx) => {
      const lesson = await this.authorizeTeacherLesson(tx, actor, lessonId);
      const { attemptId, revision, drafts, decision } = await this.resolveAttemptAndObservationGate(
        tx,
        lesson,
      );

      const scope = this.scopeId();
      const run = (
        await tx.query<{
          id: string;
          status: 'queued' | 'running' | 'complete' | 'partial' | 'stale' | 'cancelled' | 'failed';
          arm: 'M3' | 'M4a' | 'M4b';
          snapshot_id: string | null;
          manifest_hash: string | null;
          prompt_version: string;
          comparison_key: string;
        }>(
          `SELECT r.id, r.status, r.arm, r.snapshot_id, s.manifest_hash, r.prompt_version, r.comparison_key
           FROM assessment_rag_runs r
           LEFT JOIN assessment_snapshots s ON s.scope_id = r.scope_id AND s.id = r.snapshot_id
           WHERE r.scope_id = $1 AND r.attempt_id = $2 AND r.enrollment_id = $3
           ORDER BY r.created_at DESC, r.id DESC
           LIMIT 1`,
          [scope, attemptId, lesson.enrollment_id],
        )
      ).rows[0];

      if (!run) {
        return assessmentRagViewOutput.parse({
          run_id: null,
          status: 'none',
          arm: null,
          snapshot_id: null,
          manifest_hash: null,
          prompt_version: null,
          comparison_key: null,
          evidence_version: decision?.evidence_version ?? revision,
          decision_confirmed: decision?.status === 'confirmed',
          can_submit_feedback: false,
          slots: [],
          feedback: [],
        });
      }

      // Check if any source in the run's citations or snapshot has been revoked; if so, block displaying revoked citations.
      const sentencesByTask: Record<RagTaskId, Map<number, string>> = {
        task1: new Map(splitNumberedSentences(drafts.task1 ?? '').map((s) => [s.id, s.text])),
        task2: new Map(splitNumberedSentences(drafts.task2 ?? '').map((s) => [s.id, s.text])),
      };

      const ratingRows = (
        await tx.query<{
          id: string;
          slot: 'A' | 'B';
          actual_model: string;
          task_id: RagTaskId;
          criterion: RagCriterion;
          score: number | null;
          evidence_kind: 'cited' | 'missing_requirement' | 'abstain';
          reason: string;
          abstain_code:
            | 'insufficient_source'
            | 'conflicting_rules'
            | 'invalid_citation'
            | 'model_abstain'
            | 'schema_invalid'
            | 'model_mismatch'
            | 'budget_exceeded'
            | 'provider_error'
            | null;
        }>(
          `SELECT id, slot, actual_model, task_id, criterion, score, evidence_kind, reason, abstain_code
           FROM assessment_rag_ratings
           WHERE scope_id = $1 AND run_id = $2
           ORDER BY slot ASC, task_id ASC, criterion ASC`,
          [scope, run.id],
        )
      ).rows;

      const citationRows = (
        await tx.query<{
          rating_id: string;
          chunk_id: string;
          source_id: string;
          source_key: string;
          version: number;
          kind: 'rule' | 'example';
          body: string;
          sentence_ids: number[];
          is_valid: boolean;
        }>(
          `SELECT c.rating_id, c.chunk_id, ch.source_id, src.source_key, src.version, src.kind,
                  ch.body, c.sentence_ids,
                  (src.revoked_at IS NULL AND src.status IN ('approved','active')
                   AND src.allow_external = TRUE
                   AND (src.expires_at IS NULL OR src.expires_at > CURRENT_TIMESTAMP)
                   AND ch.prompt_injection_flagged = FALSE) AS is_valid
           FROM assessment_rag_citations c
           JOIN assessment_chunks ch ON ch.scope_id = c.scope_id AND ch.id = c.chunk_id
           JOIN assessment_sources src ON src.scope_id = ch.scope_id AND src.id = ch.source_id
           JOIN assessment_rag_ratings rt ON rt.scope_id = c.scope_id AND rt.id = c.rating_id
           WHERE c.scope_id = $1 AND rt.run_id = $2`,
          [scope, run.id],
        )
      ).rows;

      const hasRevokedCitation = citationRows.some((c) => !c.is_valid);
      const effectiveStatus = hasRevokedCitation ? 'stale' : run.status;

      const slotMap = new Map<'A' | 'B', { actual_model: string; rows: typeof ratingRows }>();
      for (const r of ratingRows) {
        const entry = slotMap.get(r.slot) ?? { actual_model: r.actual_model, rows: [] };
        entry.rows.push(r);
        slotMap.set(r.slot, entry);
      }

      const slots = [...slotMap.entries()].map(([slot, entry]) => ({
        slot,
        actual_model: entry.actual_model,
        ratings: entry.rows.map((r) => {
          const allForRating = citationRows.filter((c) => c.rating_id === r.id);
          const validCitations = allForRating.filter((c) => c.is_valid);
          const ratingRevoked = allForRating.some((c) => !c.is_valid);
          const sentenceIds = [...new Set(validCitations.flatMap((c) => c.sentence_ids))];
          const quotes = ratingRevoked
            ? []
            : sentenceIds
                .map((sid) => sentencesByTask[r.task_id].get(sid))
                .filter((q): q is string => Boolean(q));

          return {
            task_id: r.task_id,
            criterion: r.criterion,
            score: ratingRevoked ? null : r.score,
            evidence_kind: ratingRevoked ? ('abstain' as const) : r.evidence_kind,
            quotes,
            guidance: ratingRevoked
              ? []
              : validCitations.map((c) => ({
                  chunk_id: c.chunk_id,
                  source_id: c.source_id,
                  source_key: c.source_key,
                  version: c.version,
                  kind: c.kind,
                  body: c.body,
                })),
            reason: ratingRevoked ? 'Căn cứ trích dẫn đã bị thu hồi.' : r.reason,
            abstain_code: ratingRevoked ? ('insufficient_source' as const) : r.abstain_code,
            needs_review: ratingRevoked || r.score === null || r.abstain_code !== null,
          };
        }),
      }));

      const isConfirmedReviewer = Boolean(
        decision && decision.status === 'confirmed' && decision.reviewer_id === actor.id,
      );
      const validComparisonKeys = isConfirmedReviewer
        ? await this.resolveValidComparisonKeys(tx, scope, attemptId, lesson.enrollment_id)
        : new Set<string>();
      const canSubmitFeedback = isConfirmedReviewer && validComparisonKeys.has(run.comparison_key);

      const feedbackRows =
        decision && decision.status === 'confirmed'
          ? (
              await tx.query<{
                feedback_id: string;
                task_id: RagTaskId;
                criterion: RagCriterion;
                teacher_score: number;
                error_tag: string;
                rationale: string;
                revision: number;
                state: 'recorded' | 'blocked' | 'superseded' | 'revoked';
                created_at: Date;
              }>(
                `SELECT DISTINCT ON (task_id, criterion)
                        id AS feedback_id, task_id, criterion, teacher_score,
                        error_tag, rationale, revision, state, created_at
                 FROM assessment_feedback
                 WHERE scope_id = $1
                   AND decision_id = $2
                   AND teacher_id = $3
                 ORDER BY task_id ASC, criterion ASC, revision DESC`,
                [scope, decision.id, actor.id],
              )
            ).rows
          : [];

      return assessmentRagViewOutput.parse({
        run_id: run.id,
        status: effectiveStatus,
        arm: run.arm,
        snapshot_id: run.snapshot_id,
        manifest_hash: run.manifest_hash,
        prompt_version: run.prompt_version,
        comparison_key: run.comparison_key,
        evidence_version: decision?.evidence_version ?? revision,
        decision_confirmed: decision?.status === 'confirmed',
        can_submit_feedback: canSubmitFeedback,
        slots,
        feedback: feedbackRows.map((row) => ({
          feedback_id: row.feedback_id,
          task_id: row.task_id,
          criterion: row.criterion,
          teacher_score: row.teacher_score,
          error_tag: row.error_tag,
          rationale: row.rationale,
          revision: row.revision,
          state: row.state,
          updated_at:
            row.created_at instanceof Date
              ? row.created_at.toISOString()
              : new Date(row.created_at).toISOString(),
        })),
      });
    });
  }

  async recordFeedback(
    actor: Actor,
    lessonId: string,
    input: AssessmentFeedbackInput,
    key: unknown,
  ) {
    this.assertModeEnabled();
    const authorize = (tx: Transaction) => this.authorizeTeacherLesson(tx, actor, lessonId);
    const result = await this.idem.execute(
      actor,
      'assessment_rag.feedback',
      key,
      { lessonId, input },
      async (tx) => {
        const lesson = await authorize(tx);
        const { attemptId, decision } = await this.resolveAttemptAndObservationGate(tx, lesson);
        if (!decision || decision.status !== 'confirmed') {
          throw new AppError(409, 'INVALID_STATE', 'Confirmed placement decision is required');
        }
        if (decision.reviewer_id !== actor.id) {
          throw new AppError(403, 'FORBIDDEN');
        }
        checkVersion(decision.evidence_version, input.evidence_version);

        // Verify comparison_key matches either currentComparison() or the latest completed RAG run for this attempt.
        const scope = this.scopeId();
        const validKeys = await this.resolveValidComparisonKeys(
          tx,
          scope,
          attemptId,
          lesson.enrollment_id,
        );
        if (!validKeys.has(input.comparison_key)) {
          throw new AppError(
            409,
            'VERSION_CONFLICT',
            'comparison_key does not match current review',
          );
        }

        // Check expected_revision against latest feedback for (scope, decision, task, criterion, teacher).
        const prior = (
          await tx.query<{ id: string; revision: number }>(
            `SELECT id, revision FROM assessment_feedback
             WHERE scope_id = $1 AND decision_id = $2 AND task_id = $3
               AND criterion = $4 AND teacher_id = $5
             ORDER BY revision DESC
             LIMIT 1
             FOR UPDATE`,
            [scope, decision.id, input.task_id, input.criterion, actor.id],
          )
        ).rows[0];

        const currentRev = prior?.revision ?? 0;
        checkVersion(currentRev, input.expected_revision);
        const nextRev = currentRev + 1;

        if (prior) {
          await tx.query(
            `UPDATE assessment_feedback SET state = 'superseded' WHERE scope_id = $1 AND id = $2`,
            [scope, prior.id],
          );
        }

        const hasReusePermission =
          input.reuse_permission_version !== undefined && input.reuse_permission_version !== null;
        const feedbackState =
          input.sanitized_example && !hasReusePermission ? 'blocked' : 'recorded';

        if (input.rule_source_id) {
          const expectedTaskType: RagTaskType =
            input.task_id === 'task1' ? 'email_confirmation' : 'workplace_proposal';
          const validRule = (
            await tx.query(
              `SELECT 1
               FROM assessment_sources s
               JOIN assessment_chunks c ON c.scope_id = s.scope_id AND c.source_id = s.id
               WHERE s.scope_id = $1 AND s.id = $2 AND s.kind = 'rule'
                 AND s.status IN ('approved', 'active') AND s.revoked_at IS NULL
                 AND c.criterion = $3 AND c.task_type = $4
               LIMIT 1`,
              [scope, input.rule_source_id, input.criterion, expectedTaskType],
            )
          ).rowCount;
          if (!validRule) {
            throw new AppError(
              409,
              'INVALID_STATE',
              'Referenced scoring rule is missing, revoked, or mismatched',
            );
          }
        }

        const insertedFeedback = required(
          (
            await tx.query<{ id: string }>(
              `INSERT INTO assessment_feedback(
                 scope_id, decision_id, attempt_id, student_id, evidence_version,
                 comparison_key, task_id, criterion, teacher_id, teacher_score,
                 error_tag, rationale, revision, supersedes_id, reuse_permission_version,
                 label_kind, state
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'post_ai_candidate',$16)
               RETURNING id`,
              [
                scope,
                decision.id,
                attemptId,
                lesson.student_id,
                decision.evidence_version,
                input.comparison_key,
                input.task_id,
                input.criterion,
                actor.id,
                input.teacher_score,
                input.error_tag,
                input.rationale,
                nextRev,
                prior?.id ?? null,
                input.reuse_permission_version ?? null,
                feedbackState,
              ],
            )
          ).rows[0],
        );

        await tx.query(
          `INSERT INTO assessment_rag_events(scope_id, actor_id, event_type, entity_id, to_version, reason_code)
           VALUES ($1, $2, 'feedback_recorded', $3, $4, $5)`,
          [scope, actor.id, insertedFeedback.id, String(nextRev), input.error_tag],
        );

        let exampleReviewId: string | null = null;
        let exampleVerdict: 'pending' | 'blocked' | null = null;

        if (input.sanitized_example) {
          if (hasPromptInjectionSignal(input.sanitized_example)) {
            throw new AppError(
              400,
              'VALIDATION_ERROR',
              'Sanitized example contains prohibited instruction patterns',
            );
          }

          // Enforce max 1 pending/approved example per (student, task_id, criterion, error_tag) in scope.
          const duplicateStudentExample = (
            await tx.query(
              `SELECT 1
               FROM assessment_example_reviews er
               JOIN assessment_feedback fb ON fb.scope_id = er.scope_id AND fb.id = er.feedback_id
               WHERE er.scope_id = $1
                 AND fb.student_id = $2
                 AND fb.task_id = $3
                 AND fb.criterion = $4
                 AND fb.error_tag = $5
                 AND er.verdict IN ('pending', 'approved')`,
              [scope, lesson.student_id, input.task_id, input.criterion, input.error_tag],
            )
          ).rowCount;

          exampleVerdict =
            !hasReusePermission || (duplicateStudentExample ?? 0) > 0 ? 'blocked' : 'pending';

          const reviewRow = required(
            (
              await tx.query<{ id: string }>(
                `INSERT INTO assessment_example_reviews(
                   scope_id, feedback_id, author_id, sanitized_example, rationale_public,
                   rule_source_id, revision, verdict, is_synthetic
                 ) VALUES ($1,$2,$3,$4,$5,$6,1,$7,TRUE)
                 RETURNING id`,
                [
                  scope,
                  insertedFeedback.id,
                  actor.id,
                  input.sanitized_example,
                  input.rationale_public ?? input.rationale,
                  input.rule_source_id ?? null,
                  exampleVerdict,
                ],
              )
            ).rows[0],
          );
          exampleReviewId = reviewRow.id;

          await tx.query(
            `INSERT INTO assessment_rag_events(scope_id, actor_id, event_type, entity_id, reason_code)
             VALUES ($1, $2, 'example_submitted', $3, $4)`,
            [scope, actor.id, reviewRow.id, exampleVerdict],
          );
        }

        const payload = assessmentFeedbackOutput.parse({
          feedback_id: insertedFeedback.id,
          revision: nextRev,
          state: feedbackState,
          example_review_id: exampleReviewId,
          example_verdict: exampleVerdict,
        });
        return { status: 201, body: payload };
      },
      async (tx) => {
        await authorize(tx);
      },
    );
    return assessmentFeedbackOutput.parse(result.body);
  }

  async reviewExample(actor: Actor, reviewId: string, input: ReviewExampleInput, key: unknown) {
    this.assertModeEnabled();
    this.assertReviewerAllowed(actor);

    const result = await this.idem.execute(
      actor,
      'assessment_rag.example_review',
      key,
      { reviewId, input },
      async (tx) => {
        const scope = this.scopeId();
        const row = (
          await tx.query<{
            id: string;
            author_id: string;
            revision: number;
            verdict: string;
            task_id: RagTaskId;
            criterion: RagCriterion;
            error_tag: string;
          }>(
            `SELECT er.id, er.author_id, er.revision, er.verdict, fb.task_id, fb.criterion, fb.error_tag
             FROM assessment_example_reviews er
             JOIN assessment_feedback fb ON fb.scope_id = er.scope_id AND fb.id = er.feedback_id
             WHERE er.scope_id = $1 AND er.id = $2
             FOR UPDATE OF er`,
            [scope, reviewId],
          )
        ).rows[0];

        if (!row) {
          throw new AppError(404, 'NOT_FOUND');
        }
        // Strictly reject self-review.
        if (row.author_id === actor.id) {
          throw new AppError(403, 'FORBIDDEN', 'Author cannot self-approve their own example');
        }
        checkVersion(row.revision, input.expected_revision);
        if (row.verdict !== 'pending') {
          throw new AppError(409, 'INVALID_STATE', 'Example review is no longer pending');
        }
        if (hasPromptInjectionSignal(input.sanitized_example)) {
          throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Sanitized example contains prohibited instruction patterns',
          );
        }

        // Validate referenced rule belongs to the same scope, task_type, criterion and is active/approved.
        const expectedTaskType: RagTaskType =
          row.task_id === 'task1' ? 'email_confirmation' : 'workplace_proposal';
        const rule = (
          await tx.query<{ id: string; rubric_version: string; task_type: RagTaskType }>(
            `SELECT s.id, s.rubric_version, c.task_type
             FROM assessment_sources s
             JOIN assessment_chunks c ON c.scope_id = s.scope_id AND c.source_id = s.id
             WHERE s.scope_id = $1 AND s.id = $2 AND s.kind = 'rule'
               AND s.status IN ('approved', 'active') AND s.revoked_at IS NULL
               AND c.criterion = $3 AND c.task_type = $4
             LIMIT 1`,
            [scope, input.rule_id, row.criterion, expectedTaskType],
          )
        ).rows[0];
        if (!rule) {
          throw new AppError(
            409,
            'INVALID_STATE',
            'Referenced scoring rule is missing, revoked, or mismatched',
          );
        }

        let publishedSourceId: string | null = null;
        if (input.verdict === 'approved') {
          const sourceKey = `EX-${row.task_id.toUpperCase()}-${row.criterion.toUpperCase()}-${row.id.slice(0, 8)}`;
          const ingested = await ingestAssessmentSource(tx, {
            scope_id: scope,
            source_key: sourceKey,
            version: 1,
            kind: 'example',
            rubric_version: rule.rubric_version || rubric,
            license_scope: 'fluentduo-qa-synthetic',
            allow_external: true,
            status: 'approved', // waits for offline/batch snapshot build — never auto-active
            priority: 80,
            approved_by: actor.id,
            actor_id: actor.id,
            chunks: [
              {
                ordinal: 1,
                task_type: rule.task_type,
                criterion: row.criterion,
                locale: 'en',
                requirement_tags:
                  rule.task_type === 'email_confirmation'
                    ? ['confirm_day', 'confirm_time', 'workplace_email', row.error_tag]
                    : ['state_change', 'give_reason', 'next_step', row.error_tag],
                band: '50-74',
                body: input.sanitized_example,
                offsets: { start: 0, end: input.sanitized_example.length },
              },
            ],
          });
          publishedSourceId = ingested.source_id;
        }

        const nextRev = row.revision + 1;
        await tx.query(
          `UPDATE assessment_example_reviews
           SET sanitized_example = $3,
               rationale_public = COALESCE($4, rationale_public),
               rule_source_id = $5,
               revision = $6,
               verdict = $7,
               reviewer_id = $8,
               reason_code = $9,
               reviewed_at = CURRENT_TIMESTAMP,
               published_source_id = $10
           WHERE scope_id = $1 AND id = $2`,
          [
            scope,
            reviewId,
            input.sanitized_example,
            input.rationale_public ?? null,
            input.rule_id,
            nextRev,
            input.verdict,
            actor.id,
            input.reason_code,
            publishedSourceId,
          ],
        );

        await tx.query(
          `INSERT INTO assessment_rag_events(scope_id, actor_id, event_type, entity_id, from_version, to_version, reason_code)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            scope,
            actor.id,
            input.verdict === 'approved' ? 'example_approved' : 'example_rejected',
            reviewId,
            String(row.revision),
            String(nextRev),
            input.reason_code,
          ],
        );

        return {
          status: 200,
          body: reviewExampleOutput.parse({
            review_id: reviewId,
            verdict: input.verdict,
            revision: nextRev,
            published_source_id: publishedSourceId,
          }),
        };
      },
      async () => {
        this.assertModeEnabled();
        this.assertReviewerAllowed(actor);
      },
    );
    return reviewExampleOutput.parse(result.body);
  }

  async activateSnapshot(
    actor: Actor,
    snapshotId: string,
    input: ActivateSnapshotInput,
    key: unknown,
  ) {
    this.assertModeEnabled();
    this.assertReviewerAllowed(actor);

    const result = await this.idem.execute(
      actor,
      'assessment_rag.snapshot_activate',
      key,
      { snapshotId, input },
      async (tx) => {
        const activated = await activateAssessmentSnapshot(tx, {
          scope_id: this.scopeId(),
          snapshot_id: snapshotId,
          expected_parent_id: input.expected_parent_id,
          expected_manifest_hash: input.manifest_hash,
          actor_id: actor.id,
        });
        return {
          status: 200,
          body: activateSnapshotOutput.parse({
            snapshot_id: activated.snapshot_id,
            retired_snapshot_id: activated.retired_snapshot_id,
            manifest_hash: activated.manifest_hash,
            status: 'active',
          }),
        };
      },
      async () => {
        this.assertModeEnabled();
        this.assertReviewerAllowed(actor);
      },
    );
    return activateSnapshotOutput.parse(result.body);
  }

  async revokeSource(actor: Actor, sourceId: string, input: RevokeSourceInput, key: unknown) {
    this.assertModeEnabled();
    this.assertReviewerAllowed(actor);

    const result = await this.idem.execute(
      actor,
      'assessment_rag.source_revoke',
      key,
      { sourceId, input },
      async (tx) => {
        const revoked = await revokeAssessmentSource(tx, {
          scope_id: this.scopeId(),
          source_id: sourceId,
          actor_id: actor.id,
          reason_code: input.reason_code,
        });
        return {
          status: 200,
          body: revokeSourceOutput.parse(revoked),
        };
      },
      async () => {
        this.assertModeEnabled();
        this.assertReviewerAllowed(actor);
      },
    );
    return revokeSourceOutput.parse(result.body);
  }
}
