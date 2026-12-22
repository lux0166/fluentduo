import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Database } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import type { Stage2ModuleTrigger } from '../../academics/enrollment-requests.service';
import type { PaidEnrollmentPceTrigger } from '../../billing/billing.public';
import type { Stage4RemedialTrigger } from '../../learning/application/lesson-notes.service';
import type { Stage3PreLessonTrigger } from '../../scheduling/booking.service';
import { CurriculumPlannerService } from './curriculum-planner.service';

export type PceAsyncStage = 'stage_2_module' | 'stage_3_pre_lesson' | 'stage_4_remedial';
export type PceAsyncJobStatus = 'generating' | 'ready' | 'failed';

export interface PceAsyncEnqueueResult {
  job_id: string;
  stage: PceAsyncStage;
  status: PceAsyncJobStatus;
  enrollment_id: string | null;
  lesson_id: string | null;
}

function sanitizeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'unknown error');
  return raw.replace(/\s+/g, ' ').trim().slice(0, 500) || 'PCE generation failed';
}

/**
 * Non-blocking async runner for PCE Stage 2/3/4 generation triggers (`M-P2-03` / `PROD-P2-04`).
 * Persists job lifecycle (`generating` -> `ready` | `failed`) in `pce_generation_jobs` and
 * runs LLM/retrieval generation outside HTTP request latency so `POST /lessons`, `PUT /notes`,
 * and enrollment settlement return promptly (<300ms).
 */
@Injectable()
export class PceAsyncTriggerService
  implements
    Stage2ModuleTrigger,
    PaidEnrollmentPceTrigger,
    Stage3PreLessonTrigger,
    Stage4RemedialTrigger,
    OnModuleDestroy
{
  private readonly logger = new Logger(PceAsyncTriggerService.name);
  private readonly inFlightByKey = new Map<string, { jobId: string; promise: Promise<void> }>();
  private readonly allInFlight = new Set<Promise<void>>();
  private shuttingDown = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(CurriculumPlannerService) private readonly planner: CurriculumPlannerService,
  ) {}

  pendingCount(): number {
    return this.allInFlight.size;
  }

  async drain(): Promise<void> {
    while (this.allInFlight.size > 0) {
      await Promise.allSettled([...this.allInFlight]);
    }
  }

  async waitForTarget(stage: PceAsyncStage, targetId: string): Promise<void> {
    const existing = this.inFlightByKey.get(`${stage}:${targetId}`);
    if (existing) {
      await existing.promise.catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    await this.drain();
  }

  private async insertJobRow(params: {
    jobId: string;
    stage: PceAsyncStage;
    enrollmentId: string;
    lessonId: string | null;
    studentId: string;
  }): Promise<boolean> {
    try {
      await this.db.query(
        `INSERT INTO pce_generation_jobs (
           id, stage, enrollment_id, lesson_id, student_id, status, attempts, started_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, 'generating', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [params.jobId, params.stage, params.enrollmentId, params.lessonId, params.studentId],
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `Unable to persist pce_generation_jobs row for ${params.stage}: ${sanitizeErrorMessage(error)}`,
      );
      return false;
    }
  }

  private async markJobReady(
    jobId: string,
    result: { packageId?: string | null; moduleId?: string | null },
  ): Promise<void> {
    try {
      await this.db.query(
        `UPDATE pce_generation_jobs
         SET status = $2,
             result_package_id = COALESCE($3, result_package_id),
             result_module_id = COALESCE($4, result_module_id),
             error_message = NULL,
             completed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [jobId, 'ready', result.packageId ?? null, result.moduleId ?? null],
      );
    } catch (error) {
      this.logger.warn(
        `Unable to update pce_generation_jobs(${jobId}) to ready: ${sanitizeErrorMessage(error)}`,
      );
    }
  }

  private async markJobFailed(jobId: string, error: unknown): Promise<void> {
    const message = sanitizeErrorMessage(error);
    try {
      await this.db.query(
        `UPDATE pce_generation_jobs
         SET status = $2,
             error_message = $3,
             completed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [jobId, 'failed', message],
      );
    } catch (updateErr) {
      this.logger.warn(
        `Unable to update pce_generation_jobs(${jobId}) to failed: ${sanitizeErrorMessage(updateErr)}`,
      );
    }
  }

  private async clearSkippedJob(jobId: string): Promise<void> {
    try {
      await this.db.query(
        `DELETE FROM pce_generation_jobs
         WHERE id = $1
           AND status = 'generating'`,
        [jobId],
      );
    } catch (error) {
      this.logger.warn(
        `Unable to clean up skipped pce_generation_jobs(${jobId}): ${sanitizeErrorMessage(error)}`,
      );
    }
  }

  private scheduleDetached(
    key: string,
    jobId: string,
    work: () => Promise<{
      packageId?: string | null;
      moduleId?: string | null;
      skipped?: boolean;
      skipReason?: string;
    }>,
  ): void {
    if (this.shuttingDown) return;
    if (this.inFlightByKey.has(key)) return;

    const taskPromise = new Promise<void>((resolve) => {
      setImmediate(() => {
        void (async () => {
          try {
            const output = await work();
            if (output.skipped) {
              this.logger.debug(
                `Skipped async PCE job ${key}: ${output.skipReason ?? 'no longer applicable'}`,
              );
              await this.clearSkippedJob(jobId);
              return;
            }
            await this.markJobReady(jobId, output);
          } catch (error) {
            this.logger.warn(`Async PCE job ${key} failed: ${sanitizeErrorMessage(error)}`);
            await this.markJobFailed(jobId, error);
          } finally {
            this.inFlightByKey.delete(key);
            this.allInFlight.delete(taskPromise);
            resolve();
          }
        })();
      });
    });

    this.inFlightByKey.set(key, { jobId, promise: taskPromise });
    this.allInFlight.add(taskPromise);
  }

  // Reconcile committed classroom decisions with drafts created before verification.
  // The decision remains discoverable across restarts. Never auto-publish or replace
  // a reviewed draft, a transferred course, or a teacher's subsequent revision.
  async refreshVerifiedEnrollment(students: readonly string[] | null) {
    if (this.shuttingDown || students?.length === 0) return;
    const target = (
      await this.db.query<{
        enrollment: string;
        student: string;
        decision: string;
        draft: string | null;
      }>(
        `
    SELECT e.id AS enrollment,e.student_id AS student,d.id AS decision,
           m.id::text || ':' || m.version::text AS draft
    FROM enrollments e
    JOIN enrollment_requests r ON r.enrollment_id=e.id AND r.student_id=e.student_id
      AND r.status='approved' AND r.request_kind IN ('trial','standard')
    JOIN lessons l ON l.enrollment_id=e.id AND l.status IN ('completed','scheduled')
    JOIN placement_attempts p ON p.student_id=e.student_id AND p.state IN ('submitted','closed')
    JOIN placement_decisions d ON d.attempt_id=p.id AND d.evidence_version=p.revision
      AND d.status='confirmed' AND d.reviewer_id IS NOT NULL
      AND d.recommendation->>'scope'='reading_speaking' AND d.recommendation->>'lesson_id'=l.id::text
    LEFT JOIN curriculum_frameworks f ON f.enrollment_id=e.id AND f.student_id=e.student_id AND f.status<>'superseded'
    LEFT JOIN curriculum_modules m ON m.framework_id=f.id AND m.module_index=1
    WHERE e.status='active' AND ($1::uuid[] IS NULL OR e.student_id=ANY($1))
      AND (r.request_kind='trial' OR NOT EXISTS (
        SELECT 1 FROM enrollment_requests t WHERE t.student_id=e.student_id AND t.request_kind='trial' AND t.status='approved'))
      AND (m.id IS NULL OR (m.status IN ('outlined','pending_review') AND m.version<=2
        AND m.synced_plan_id IS NULL AND m.placement_decision_id IS NULL AND m.adapted_from_evaluation_id IS NULL))
      AND NOT EXISTS (SELECT 1 FROM pce_generation_jobs j WHERE j.enrollment_id=e.id AND j.stage='stage_2_module'
        AND ((j.status='generating' AND j.started_at>now()-interval '10 minutes')
          OR (j.status='failed' AND j.updated_at>now()-interval '1 minute')))
      AND (SELECT count(*) FROM pce_generation_jobs j WHERE j.enrollment_id=e.id AND j.stage='stage_2_module'
        AND j.started_at>=d.reviewed_at)<3
    ORDER BY d.reviewed_at LIMIT 1`,
        [students],
      )
    ).rows[0];
    if (target)
      await this.triggerStage2Module1(target.enrollment, target.student, {
        decision: target.decision,
        draft: target.draft,
      });
  }

  async triggerStage2Module1(
    enrollmentId: string,
    studentId: string,
    expected?: { decision: string; draft: string | null },
  ): Promise<PceAsyncEnqueueResult> {
    const key = `stage_2_module:${enrollmentId}`;
    const existing = this.inFlightByKey.get(key);
    if (existing) {
      return {
        job_id: existing.jobId,
        stage: 'stage_2_module',
        status: 'generating',
        enrollment_id: enrollmentId,
        lesson_id: null,
      };
    }

    const jobId = randomUUID();
    if (this.shuttingDown) {
      return {
        job_id: jobId,
        stage: 'stage_2_module',
        status: 'failed',
        enrollment_id: enrollmentId,
        lesson_id: null,
      };
    }

    await this.insertJobRow({
      jobId,
      stage: 'stage_2_module',
      enrollmentId,
      lessonId: null,
      studentId,
    });

    this.scheduleDetached(key, jobId, async () => {
      const res = expected
        ? await this.planner.triggerStage2Module1(enrollmentId, studentId, { expected })
        : await this.planner.triggerStage2Module1(enrollmentId, studentId);
      return { moduleId: res?.module_id ?? null };
    });

    return {
      job_id: jobId,
      stage: 'stage_2_module',
      status: 'generating',
      enrollment_id: enrollmentId,
      lesson_id: null,
    };
  }

  async triggerStage2ThenStage3(
    enrollmentId: string,
    studentId: string,
    bookedLessonId: string,
  ): Promise<PceAsyncEnqueueResult> {
    const stage2 = await this.triggerStage2Module1(enrollmentId, studentId);
    if (!this.shuttingDown) {
      const chainPromise: Promise<void> = (async () => {
        try {
          await this.waitForTarget('stage_2_module', enrollmentId);
          if (!this.shuttingDown) {
            await this.triggerStage3PreLesson(bookedLessonId);
          }
        } catch (error) {
          this.logger.warn(
            `Chained Stage 2 -> Stage 3 trigger failed for enrollment ${enrollmentId}, lesson ${bookedLessonId}: ${sanitizeErrorMessage(error)}`,
          );
        }
      })().finally(() => {
        this.allInFlight.delete(chainPromise);
      });
      this.allInFlight.add(chainPromise);
    }
    return stage2;
  }

  async onPaidEnrollmentSettled(
    enrollmentId: string,
    studentId?: string,
  ): Promise<{ transferred: boolean; hasModules: boolean }> {
    let resolvedStudentId = studentId;
    if (!resolvedStudentId) {
      const enrRes = await this.db.query<{ student_id: string }>(
        'SELECT student_id FROM enrollments WHERE id = $1 LIMIT 1',
        [enrollmentId],
      );
      resolvedStudentId = enrRes.rows[0]?.student_id;
    }
    if (!resolvedStudentId) {
      return { transferred: false, hasModules: false };
    }

    const adopted = await this.planner.adoptTrialFramework(enrollmentId, resolvedStudentId);
    if (adopted.transferred) {
      if (!adopted.hasModules) {
        await this.triggerStage2Module1(enrollmentId, resolvedStudentId);
      }
      return adopted;
    }

    const hasExistingFramework =
      (
        await this.db.query<{ id: string }>(
          `SELECT id FROM curriculum_frameworks
         WHERE enrollment_id = $1 AND status <> 'superseded'
         LIMIT 1`,
          [enrollmentId],
        )
      ).rows.length > 0;
    if (hasExistingFramework) {
      return adopted;
    }

    const hasUnboundOrPaidReq = (
      await this.db.query<{ ok: boolean }>(
        `SELECT (
           EXISTS(
             SELECT 1 FROM curriculum_frameworks
             WHERE student_id = $2 AND enrollment_id IS NULL AND status <> 'superseded'
           )
           OR EXISTS(
             SELECT 1 FROM enrollment_requests
             WHERE enrollment_id = $1 AND request_kind IN ('standard', 'upgrade')
           )
         ) AS ok`,
        [enrollmentId, resolvedStudentId],
      )
    ).rows[0]?.ok;

    if (hasUnboundOrPaidReq) {
      await this.triggerStage2Module1(enrollmentId, resolvedStudentId);
    }
    return adopted;
  }

  private async resolveLessonScope(
    bookedLessonId: string,
  ): Promise<{ enrollment_id: string; student_id: string; status: string } | null> {
    const row = (
      await this.db.query<{ enrollment_id: string; student_id: string; status: string }>(
        `SELECT l.enrollment_id, e.student_id, l.status
         FROM lessons l
         JOIN enrollments e ON e.id = l.enrollment_id
         WHERE l.id = $1
         LIMIT 1`,
        [bookedLessonId],
      )
    ).rows[0];
    return row ?? null;
  }

  async triggerStage3PreLesson(bookedLessonId: string): Promise<PceAsyncEnqueueResult> {
    const key = `stage_3_pre_lesson:${bookedLessonId}`;
    const existing = this.inFlightByKey.get(key);
    if (existing) {
      return {
        job_id: existing.jobId,
        stage: 'stage_3_pre_lesson',
        status: 'generating',
        enrollment_id: null,
        lesson_id: bookedLessonId,
      };
    }

    const jobId = randomUUID();
    if (this.shuttingDown) {
      return {
        job_id: jobId,
        stage: 'stage_3_pre_lesson',
        status: 'failed',
        enrollment_id: null,
        lesson_id: bookedLessonId,
      };
    }

    const scope = await this.resolveLessonScope(bookedLessonId);
    if (scope && scope.status !== 'scheduled') {
      return {
        job_id: jobId,
        stage: 'stage_3_pre_lesson',
        status: 'failed',
        enrollment_id: scope.enrollment_id,
        lesson_id: bookedLessonId,
      };
    }
    const hadScope = scope !== null;
    if (scope) {
      await this.insertJobRow({
        jobId,
        stage: 'stage_3_pre_lesson',
        enrollmentId: scope.enrollment_id,
        lessonId: bookedLessonId,
        studentId: scope.student_id,
      });
    }

    this.scheduleDetached(key, jobId, async () => {
      const latestScope = await this.resolveLessonScope(bookedLessonId);
      if ((hadScope && !latestScope) || (latestScope && latestScope.status !== 'scheduled')) {
        return {
          skipped: true,
          skipReason: latestScope ? `lesson status is ${latestScope.status}` : 'lesson not found',
        };
      }
      try {
        const res = await this.planner.generateStage3PreLesson(bookedLessonId);
        return { packageId: res?.package_id ?? null };
      } catch (error) {
        const isStateOrMissingError =
          error instanceof AppError &&
          ((error.status === 409 && error.code === 'INVALID_STATE') ||
            (error.status === 404 && error.code === 'NOT_FOUND'));
        if (isStateOrMissingError) {
          let afterScope:
            { enrollment_id: string; student_id: string; status: string } | null | undefined;
          try {
            afterScope = await this.resolveLessonScope(bookedLessonId);
          } catch {
            afterScope = undefined;
          }
          if (afterScope !== undefined && (!afterScope || afterScope.status !== 'scheduled')) {
            return {
              skipped: true,
              skipReason: afterScope ? `lesson status is ${afterScope.status}` : 'lesson not found',
            };
          }
        }
        throw error;
      }
    });

    return {
      job_id: jobId,
      stage: 'stage_3_pre_lesson',
      status: 'generating',
      enrollment_id: scope?.enrollment_id ?? null,
      lesson_id: bookedLessonId,
    };
  }

  async triggerStage4Remedial(bookedLessonId: string): Promise<PceAsyncEnqueueResult> {
    const key = `stage_4_remedial:${bookedLessonId}`;
    const existing = this.inFlightByKey.get(key);
    if (existing) {
      return {
        job_id: existing.jobId,
        stage: 'stage_4_remedial',
        status: 'generating',
        enrollment_id: null,
        lesson_id: bookedLessonId,
      };
    }

    const jobId = randomUUID();
    if (this.shuttingDown) {
      return {
        job_id: jobId,
        stage: 'stage_4_remedial',
        status: 'failed',
        enrollment_id: null,
        lesson_id: bookedLessonId,
      };
    }

    const scope = await this.resolveLessonScope(bookedLessonId);
    if (scope) {
      await this.insertJobRow({
        jobId,
        stage: 'stage_4_remedial',
        enrollmentId: scope.enrollment_id,
        lessonId: bookedLessonId,
        studentId: scope.student_id,
      });
    }

    this.scheduleDetached(key, jobId, async () => {
      const res = await this.planner.generateStage4Remedial(bookedLessonId);
      return { packageId: res?.package_id ?? null };
    });

    return {
      job_id: jobId,
      stage: 'stage_4_remedial',
      status: 'generating',
      enrollment_id: scope?.enrollment_id ?? null,
      lesson_id: bookedLessonId,
    };
  }
}
