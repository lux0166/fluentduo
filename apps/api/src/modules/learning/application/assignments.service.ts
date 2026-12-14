import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import type { SqlClient } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { RealtimeBusService } from '../../../shared/realtime/realtime-bus.service';
import { enrollmentFor, onSubmissionReviewedProgressSync } from '../../academics/academics.public';
import { lessonFor, lessonInEnrollment } from '../../scheduling/scheduling.public';
import { appendAudit } from '../../audit/audit.public';
import {
  deliverNotification,
  deliverNotificationAndEmail,
} from '../../notifications/notifications.public';
import { AssignmentsRepository } from '../infrastructure/assignments.repository';
import type { Assignment, Submission } from '../infrastructure/assignments.repository';
import { AttachmentsRepository } from '../infrastructure/attachments.repository';
import { SubmissionCyclesRepository } from '../infrastructure/submission-cycles.repository';
import { assertSubmissionEditable } from '../domain/learning-policy';
import type {
  AssignmentEditInput,
  AssignmentInput,
  AssignmentQuery,
  SubmissionInput,
  ReviewInput,
} from '../presentation/learning-input';
import { KanbanService } from './kanban.service';
import {
  AssignmentContentStore,
  stripAssignmentStorageMeta,
  stripSubmissionStorageMeta,
} from './assignment-content.store';

@Injectable()
export class AssignmentsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AssignmentsRepository) private readonly repo: AssignmentsRepository,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(SubmissionCyclesRepository) private readonly cycles: SubmissionCyclesRepository,
    @Optional()
    @Inject(KanbanService)
    private readonly kanban?: KanbanService,
    @Optional()
    @Inject(AssignmentContentStore)
    private readonly contentStore?: AssignmentContentStore,
    @Optional()
    @Inject(AttachmentsRepository)
    private readonly attachmentsRepo?: AttachmentsRepository,
    @Optional()
    @Inject(RealtimeBusService)
    private readonly realtime?: RealtimeBusService,
  ) {}
  private async hydrateAssignment(row: Assignment): Promise<Assignment> {
    if (this.contentStore) return this.contentStore.hydrateAssignment(row);
    return stripAssignmentStorageMeta(row);
  }
  private async hydrateSubmission(row: Submission): Promise<Submission> {
    if (this.contentStore) return this.contentStore.hydrateSubmission(row);
    return stripSubmissionStorageMeta(row);
  }
  private async authorizeRead(sql: SqlClient, actor: Actor, assignment: Assignment) {
    if (assignment.teacher_id === actor.id && actor.roles.includes('teacher')) {
      const row = (
        await sql.query<{ student_id: string }>('SELECT student_id FROM enrollments WHERE id=$1', [
          assignment.enrollment_id,
        ])
      ).rows[0];
      if (row && row.student_id !== actor.id) return;
    }
    await enrollmentFor(sql, actor, assignment.enrollment_id);
  }
  private async lockEnrollmentForReview(
    sql: SqlClient,
    actor: Actor,
    assignment: Assignment,
  ): Promise<{ status: string; student_id: string }> {
    requireRole(actor, 'teacher');
    const enrollment = required(
      (
        await sql.query<{ student_id: string; mentor_id: string; status: string }>(
          'SELECT student_id,mentor_id,status FROM enrollments WHERE id=$1 FOR UPDATE',
          [assignment.enrollment_id],
        )
      ).rows[0],
    );
    if (
      enrollment.student_id === actor.id ||
      (actor.id !== enrollment.mentor_id && actor.id !== assignment.teacher_id)
    )
      throw new AppError(404, 'NOT_FOUND');
    return enrollment;
  }
  async create(
    actor: Actor,
    input: AssignmentInput,
    options?: { templateId?: string | null | undefined },
  ) {
    const result = await this.db.transaction(async (tx) => {
      requireRole(actor, 'teacher');
      const enrollment = required(
        (
          await tx.query<{ status: string; student_id: string; mentor_id: string }>(
            'SELECT status,student_id,mentor_id FROM enrollments WHERE id=$1 FOR UPDATE',
            [input.enrollment_id],
          )
        ).rows[0],
      );
      let linkedLesson: { student_id: string; teacher_id: string } | null = null;
      if (input.lesson_id) {
        try {
          const lesson = await lessonFor(tx, actor, input.lesson_id, 'teach');
          if (lesson.enrollment_id !== input.enrollment_id)
            throw new AppError(422, 'LESSON_ENROLLMENT_MISMATCH');
          linkedLesson = { student_id: lesson.student_id, teacher_id: lesson.teacher_id };
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
          if (actor.id !== enrollment.mentor_id || actor.id === enrollment.student_id)
            throw new AppError(404, 'NOT_FOUND');
          const lesson = await lessonInEnrollment(tx, input.enrollment_id, input.lesson_id);
          linkedLesson = { student_id: lesson.student_id, teacher_id: lesson.teacher_id };
        }
      } else if (actor.id !== enrollment.mentor_id || actor.id === enrollment.student_id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const now = this.clock.now();
      if (new Date(input.due_at).getTime() <= now.getTime())
        throw new AppError(422, 'INVALID_DEADLINE');
      const focusSkill =
        input.focus_skill !== undefined
          ? input.focus_skill
          : input.lesson_id
            ? await this.repo.derivedLessonSkill(tx, input.lesson_id)
            : null;
      const id = randomUUID();
      const prepared = this.contentStore
        ? await this.contentStore.prepareAssignmentInstructions(id, input.instructions)
        : { inlineText: input.instructions, r2Key: null, sha256: null };
      try {
        await this.repo.create(
          tx,
          {
            ...input,
            instructions: prepared.inlineText,
            content_r2_key: prepared.r2Key,
            content_sha256: prepared.sha256,
            focus_skill: focusSkill,
            template_id: options?.templateId ?? null,
          },
          actor.id,
          now,
          id,
        );
        await appendAudit(tx, actor, 'assignment.created', 'assignment', id, {
          version: 1,
          ...(options?.templateId ? { template_id: options.templateId } : {}),
        });
        await deliverNotificationAndEmail(tx, {
          userId: enrollment.student_id,
          lessonId: input.lesson_id ?? null,
          dedupeKey: `assignment:${id}:created:${enrollment.student_id}`,
          title: 'Bài tập mới được giao',
          body: `Giáo viên vừa giao bài tập "${input.title}". Hãy kiểm tra và hoàn thành trước hạn nộp.`,
          templateKey: 'assignment.created',
          category: 'learning',
          actionUrl: `/student/bai-tap/${id}?ho-so=${input.enrollment_id}`,
          entityType: 'assignment',
          entityId: id,
          payload: {
            assignment_id: id,
            enrollment_id: input.enrollment_id,
            due_at: input.due_at,
          },
          now,
        });
        await this.kanban?.syncEnrollmentAssignment(tx, input.enrollment_id, id);
        const created = required(await this.repo.find(tx, id, false, this.clock.now()));
        return {
          linkedLesson,
          output: { ...stripAssignmentStorageMeta(created), instructions: input.instructions },
        };
      } catch (error) {
        await this.contentStore?.cleanupKeys([prepared.r2Key]);
        throw error;
      }
    });
    if (this.realtime && input.lesson_id && result.linkedLesson) {
      const recipients = [
        ...new Set([result.linkedLesson.student_id, result.linkedLesson.teacher_id]),
      ];
      for (const userId of recipients) {
        await this.realtime.publishAfterCommit(userId, 'classroom.assignment', {
          lesson_id: input.lesson_id,
          enrollment_id: input.enrollment_id,
          assignment_id: result.output.id,
          title: result.output.title,
        });
      }
    }
    return result.output;
  }
  async update(actor: Actor, id: string, input: AssignmentEditInput) {
    let oldR2KeyToCleanup: string | null = null;
    const updated = await this.db.transaction(async (tx) => {
      requireRole(actor, 'teacher');
      const prior = required(await this.repo.find(tx, id));
      const enrollment = await this.lockEnrollmentForReview(tx, actor, prior);
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const assignment = required(await this.repo.find(tx, id, true));
      checkVersion(assignment.version, input.version);
      const submission = await this.repo.submission(tx, id, true);
      if (submission?.reviewed_at) {
        throw new AppError(409, 'ASSIGNMENT_ALREADY_GRADED');
      }
      const now = this.clock.now();
      if (input.due_at !== undefined && new Date(input.due_at).getTime() <= now.getTime()) {
        throw new AppError(422, 'INVALID_DEADLINE');
      }
      const nextTitle = input.title ?? assignment.title;
      const nextDueAt = input.due_at ?? assignment.due_at;
      const nextFocusSkill =
        input.focus_skill !== undefined ? input.focus_skill : assignment.focus_skill;

      let nextInlineInstructions = assignment.instructions;
      let nextR2Key = assignment.content_r2_key ?? null;
      let nextSha256 = assignment.content_sha256 ?? null;
      let hydratedInstructions: string | null = null;
      let newR2Key: string | null = null;
      if (input.instructions !== undefined) {
        const prepared = this.contentStore
          ? await this.contentStore.prepareAssignmentInstructions(id, input.instructions)
          : { inlineText: input.instructions, r2Key: null, sha256: null };
        nextInlineInstructions = prepared.inlineText;
        nextR2Key = prepared.r2Key;
        nextSha256 = prepared.sha256;
        hydratedInstructions = input.instructions;
        newR2Key = prepared.r2Key;
        if (assignment.content_r2_key && assignment.content_r2_key !== prepared.r2Key) {
          oldR2KeyToCleanup = assignment.content_r2_key;
        }
      }
      try {
        await this.repo.update(tx, id, {
          title: nextTitle,
          instructions: nextInlineInstructions,
          content_r2_key: nextR2Key,
          content_sha256: nextSha256,
          due_at: nextDueAt,
          focus_skill: nextFocusSkill,
        });
        await this.kanban?.syncUpdatedAssignment(tx, assignment.enrollment_id, id);
        await appendAudit(tx, actor, 'assignment.updated', 'assignment', id, {
          previous_version: assignment.version,
          version: assignment.version + 1,
          has_submission: Boolean(submission),
        });
        await deliverNotification(tx, {
          userId: enrollment.student_id,
          lessonId: assignment.lesson_id ?? null,
          dedupeKey: `assignment:${id}:updated:v${assignment.version + 1}:${enrollment.student_id}`,
          title: 'Bài tập đã được cập nhật',
          body: `Giáo viên vừa cập nhật bài tập "${nextTitle}".`,
          actionUrl: `/student/bai-tap/${id}?ho-so=${assignment.enrollment_id}`,
          entityType: 'assignment',
          entityId: id,
          now,
        });
        const row = required(await this.repo.find(tx, id, false, now));
        if (hydratedInstructions !== null) {
          return { ...stripAssignmentStorageMeta(row), instructions: hydratedInstructions };
        }
        return this.hydrateAssignment(row);
      } catch (error) {
        await this.contentStore?.cleanupKeys([newR2Key]);
        throw error;
      }
    });
    if (oldR2KeyToCleanup) {
      await this.contentStore?.cleanupKeys([oldR2KeyToCleanup]);
    }
    return updated;
  }
  async remove(actor: Actor, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      requireRole(actor, 'teacher');
      const prior = required(await this.repo.find(tx, id));
      const enrollment = await this.lockEnrollmentForReview(tx, actor, prior);
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const assignment = required(await this.repo.find(tx, id, true));
      const submission = await this.repo.submission(tx, id, true);
      if (submission !== null) {
        throw new AppError(409, 'ASSIGNMENT_HAS_SUBMISSION');
      }
      const now = this.clock.now();
      const deleted = await this.repo.softDelete(tx, id, now);
      if (!deleted) throw new AppError(404, 'NOT_FOUND');
      await this.kanban?.deleteAssignmentCard(tx, assignment.enrollment_id, id);
      await appendAudit(tx, actor, 'assignment.deleted', 'assignment', id, {
        previous_version: assignment.version,
        version: assignment.version + 1,
      });
      await deliverNotification(tx, {
        userId: enrollment.student_id,
        lessonId: assignment.lesson_id ?? null,
        dedupeKey: `assignment:${id}:deleted:${enrollment.student_id}`,
        title: 'Bài tập đã được thu hồi',
        body: `Giáo viên đã thu hồi bài tập "${assignment.title}".`,
        actionUrl: `/student/bai-tap?ho-so=${assignment.enrollment_id}`,
        entityType: 'assignment',
        entityId: id,
        now,
      });
    });
  }
  async list(
    actor: Actor,
    query: AssignmentQuery,
  ): Promise<{ items: Assignment[]; next_cursor: string | null }>;
  async list(
    actor: Actor,
    enrollmentId: string,
    limit: number,
    cursor?: string,
  ): Promise<{ items: Assignment[]; next_cursor: string | null }>;
  async list(
    actor: Actor,
    enrollmentIdOrQuery: string | AssignmentQuery,
    limitArg?: number,
    cursorArg?: string,
  ) {
    const query: AssignmentQuery =
      typeof enrollmentIdOrQuery === 'string'
        ? {
            enrollment_id: enrollmentIdOrQuery,
            limit: limitArg ?? 20,
            ...(cursorArg !== undefined && { cursor: cursorArg }),
          }
        : enrollmentIdOrQuery;
    if (query.role) {
      requireRole(actor, query.role);
      actor = { ...actor, roles: [query.role] };
    }
    let teacherId: string | null = null;
    let mentorOrTeacherId: string | null = null;
    if (query.enrollment_id) {
      try {
        await enrollmentFor(this.db, actor, query.enrollment_id);
      } catch (error) {
        if (
          !(error instanceof AppError) ||
          error.code !== 'NOT_FOUND' ||
          !actor.roles.includes('teacher') ||
          !(await this.repo.hasOwned(this.db, query.enrollment_id, actor.id))
        )
          throw error;
        teacherId = actor.id;
      }
    } else {
      requireRole(actor, 'teacher');
      mentorOrTeacherId = actor.id;
    }
    const scope = JSON.stringify([
      'assignments',
      actor.id,
      query.enrollment_id ?? null,
      teacherId ?? (mentorOrTeacherId ? `teacher:${mentorOrTeacherId}` : 'all'),
      query.lesson_id ?? null,
      query.submission_state ?? null,
      query.focus_skill ?? null,
    ]);
    const after = this.pagination.read(query.cursor, scope);
    const page = this.pagination.page(
      await this.repo.list(
        this.db,
        {
          enrollmentId: query.enrollment_id ?? null,
          teacherId,
          mentorOrTeacherId,
          lessonId: query.lesson_id ?? null,
          submissionState: query.submission_state ?? null,
          focusSkill: query.focus_skill ?? null,
        },
        query.limit + 1,
        after?.created_at ?? null,
        after?.id ?? null,
        this.clock.now(),
      ),
      query.limit,
      scope,
    );
    return {
      ...page,
      items: await Promise.all(page.items.map((item) => this.hydrateAssignment(item))),
    };
  }
  async get(actor: Actor, id: string) {
    const row = required(await this.repo.find(this.db, id, false, this.clock.now()));
    await this.authorizeRead(this.db, actor, row);
    return this.hydrateAssignment(row);
  }
  async submission(actor: Actor, assignmentId: string) {
    const assignment = required(await this.repo.find(this.db, assignmentId));
    await this.authorizeRead(this.db, actor, assignment);
    return this.hydrateSubmission(required(await this.repo.submission(this.db, assignmentId)));
  }
  async submit(actor: Actor, id: string, input: SubmissionInput) {
    return this.db.transaction(async (tx) => {
      requireRole(actor, 'student');
      const priorAssignment = required(await this.repo.find(tx, id));
      const enrollment = await enrollmentFor(
        tx,
        actor,
        priorAssignment.enrollment_id,
        'read',
        true,
      );
      if (enrollment.student_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const assignment = required(await this.repo.find(tx, id, true));
      const current = await this.repo.submission(tx, id, true);
      const draft = current ? null : await this.repo.submissionRecord(tx, id, true);
      const targetSubmissionId = current?.id ?? draft?.id ?? null;
      if (input.answer_text.length === 0) {
        const attachmentCount = targetSubmissionId
          ? this.attachmentsRepo
            ? await this.attachmentsRepo.countByOwner(tx, 'submission', targetSubmissionId)
            : ((
                await tx.query<{ cnt: number }>(
                  `SELECT COUNT(*)::int AS cnt FROM learning_attachments WHERE owner_kind='submission' AND owner_id=$1 AND deleted_at IS NULL`,
                  [targetSubmissionId],
                )
              ).rows[0]?.cnt ?? 0)
          : 0;
        if (attachmentCount < 1) {
          throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
            { path: ['answer_text'], code: 'TOO_SMALL' },
          ]);
        }
      }
      const revision = Boolean(current?.reviewed_at && current.revision_request_id);
      if (revision && current?.revision_due_at && current.revision_due_at <= this.clock.now()) {
        checkVersion(current.version, input.version);
        throw new AppError(409, 'REVISION_DEADLINE_PASSED');
      }
      assertSubmissionEditable(
        current?.version ?? null,
        input.version,
        revision ? null : (current?.reviewed_at ?? null),
        revision ? required(current?.revision_due_at) : assignment.due_at,
        this.clock.now(),
      );
      const prepared = this.contentStore
        ? await this.contentStore.prepareSubmissionAnswer(id, input.answer_text)
        : { inlineText: input.answer_text, r2Key: null, sha256: null };
      try {
        await this.repo.submit(
          tx,
          id,
          prepared.inlineText,
          input.answer_url,
          this.clock.now(),
          current ?? (draft ? { id: draft.id } : null),
          revision,
          { r2Key: prepared.r2Key, sha256: prepared.sha256 },
        );
        const result = required(await this.repo.submission(tx, id));
        if (revision && current?.revision_request_id) {
          const attempt = required(await this.cycles.latestAttempt(tx, result.id));
          await this.cycles.fulfill(tx, current.revision_request_id, attempt.id);
        }
        await appendAudit(tx, actor, 'submission.updated', 'submission', result.id, {
          previous_version: current?.version ?? 0,
          version: result.version,
        });
        await deliverNotificationAndEmail(tx, {
          userId: assignment.teacher_id,
          lessonId: assignment.lesson_id ?? null,
          dedupeKey: `submission:${result.id}:v${result.version}:${assignment.teacher_id}`,
          title: revision ? 'Học viên đã nộp bản sửa bài' : 'Học viên đã nộp bài tập',
          body: revision
            ? `Học viên vừa nộp lại bài "${assignment.title}" theo yêu cầu chỉnh sửa.`
            : `Học viên vừa nộp bài "${assignment.title}". Hãy vào chấm điểm và phản hồi.`,
          templateKey: revision ? 'submission.revision_submitted' : 'submission.submitted',
          category: 'learning',
          actionUrl: `/teacher/hoc-vien/bai-tap/${assignment.id}?ho-so=${assignment.enrollment_id}`,
          entityType: 'assignment',
          entityId: assignment.id,
          payload: {
            assignment_id: assignment.id,
            submission_id: result.id,
            version: result.version,
            is_revision: revision,
          },
          now: this.clock.now(),
        });
        return {
          status: current ? 200 : 201,
          body: await this.hydrateSubmission({
            ...result,
            answer_text: input.answer_text,
            content_r2_key: null,
          }),
        };
      } catch (error) {
        await this.contentStore?.cleanupKeys([prepared.r2Key]);
        throw error;
      }
    });
  }
  async review(actor: Actor, id: string, input: ReviewInput) {
    return this.db.transaction(async (tx) => {
      const prior = required(await this.repo.submissionById(tx, id));
      const priorAssignment = required(await this.repo.find(tx, prior.assignment_id));
      const enrollment = await this.lockEnrollmentForReview(tx, actor, priorAssignment);
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const assignment = required(await this.repo.find(tx, prior.assignment_id, true));
      const current = required(await this.repo.submission(tx, assignment.id, true));
      checkVersion(current.version, input.version);
      const prepared = this.contentStore
        ? await this.contentStore.prepareSubmissionFeedback(assignment.id, id, input.feedback)
        : { inlineText: input.feedback, r2Key: null, sha256: null };
      try {
        const now = this.clock.now();
        await this.repo.review(
          tx,
          id,
          actor.id,
          input.score,
          prepared.inlineText,
          now,
          prepared.r2Key,
        );
        await onSubmissionReviewedProgressSync(tx, {
          submissionId: id,
          assignmentId: assignment.id,
          enrollmentId: assignment.enrollment_id,
          studentId: enrollment.student_id,
          score: input.score,
          maxScore: 100,
          feedback: input.feedback,
          errorTags: input.error_tags,
          reviewedBy: actor.id,
          now,
          recordAutoGoalEvidence: false,
        });
        await appendAudit(tx, actor, 'submission.reviewed', 'submission', id, {
          previous_version: current.version,
          version: current.version + 1,
          previous_score: current.score,
          new_score: input.score,
        });
        await deliverNotificationAndEmail(tx, {
          userId: enrollment.student_id,
          lessonId: assignment.lesson_id ?? null,
          dedupeKey: `submission:${id}:reviewed:v${current.version + 1}:${enrollment.student_id}`,
          title: 'Bài tập đã được chấm điểm',
          body: `Giáo viên đã chấm điểm (${input.score}/100) và gửi nhận xét cho bài "${assignment.title}".`,
          templateKey: 'submission.reviewed',
          category: 'learning',
          actionUrl: `/student/bai-tap/${assignment.id}?ho-so=${assignment.enrollment_id}`,
          entityType: 'assignment',
          entityId: assignment.id,
          payload: {
            assignment_id: assignment.id,
            submission_id: id,
            score: input.score,
          },
          now,
        });
        const updated = required(await this.repo.submission(tx, assignment.id));
        return this.hydrateSubmission({
          ...updated,
          feedback: input.feedback,
          feedback_r2_key: null,
        });
      } catch (error) {
        await this.contentStore?.cleanupKeys([prepared.r2Key]);
        throw error;
      }
    });
  }
}
