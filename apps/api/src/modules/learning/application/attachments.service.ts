import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requireRole,
} from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError, required } from '../../../shared/errors/app-error';
import {
  contentDispositionForAttachment,
  sanitizeR2KeySegment,
  validateAttachmentUpload,
} from '../../../shared/storage/file-policy';
import { R2StorageService } from '../../../shared/storage/r2-storage.service';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { deliverNotification } from '../../notifications/notifications.public';
import { lessonFor } from '../../scheduling/scheduling.public';
import type { Lesson } from '../../scheduling/scheduling.public';
import type { Assignment, Submission } from '../infrastructure/assignments.repository';
import { AssignmentsRepository } from '../infrastructure/assignments.repository';
import { AttachmentsRepository } from '../infrastructure/attachments.repository';
import type { LearningAttachmentRow } from '../infrastructure/attachments.repository';
import { ResourcesRepository } from '../infrastructure/resources.repository';
import type { TeachingResourceRow } from '../infrastructure/resources.repository';
import type {
  LearningAttachmentListView,
  LearningAttachmentView,
} from '../presentation/attachments.contract';

export const MAX_ATTACHMENTS_PER_OWNER = 10;

export interface UploadedFileInput {
  originalName: string;
  reportedMimeType?: string | undefined;
  buffer: Buffer;
}

@Injectable()
export class AttachmentsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(R2StorageService) private readonly storage: R2StorageService,
    @Inject(AssignmentsRepository) private readonly assignments: AssignmentsRepository,
    @Inject(AttachmentsRepository) private readonly repo: AttachmentsRepository,
    @Optional()
    @Inject(ResourcesRepository)
    private readonly resources?: ResourcesRepository,
  ) {}

  private toView(row: LearningAttachmentRow, canDelete: boolean): LearningAttachmentView {
    return {
      id: row.id,
      owner_kind: row.owner_kind,
      owner_id: row.owner_id,
      assignment_id: row.assignment_id,
      lesson_id: row.lesson_id,
      resource_id: row.resource_id,
      file_name: row.file_name,
      mime_type: row.mime_type,
      size_bytes: row.size_bytes,
      sha256: row.sha256,
      uploaded_by: row.uploaded_by,
      created_at: row.created_at,
      content_url: `/api/v1/attachments/${row.id}/content`,
      download_url: `/api/v1/attachments/${row.id}/content?download=1`,
      can_delete: canDelete,
    };
  }

  private async loadEnrollmentMeta(sql: SqlClient, enrollmentId: string, lock = false) {
    return required(
      (
        await sql.query<{ status: string; student_id: string; mentor_id: string }>(
          `SELECT status,student_id,mentor_id FROM enrollments WHERE id=$1${lock ? ' FOR UPDATE' : ''}`,
          [enrollmentId],
        )
      ).rows[0],
    );
  }

  private async authorizeAssignmentRead(sql: SqlClient, actor: Actor, assignment: Assignment) {
    if (assignment.teacher_id === actor.id && actor.roles.includes('teacher')) {
      const enr = await this.loadEnrollmentMeta(sql, assignment.enrollment_id);
      if (enr.student_id !== actor.id) return enr;
    }
    const enr = await enrollmentFor(sql, actor, assignment.enrollment_id);
    return { status: enr.status, student_id: enr.student_id, mentor_id: enr.mentor_id };
  }

  private canModifyAssignmentAttachments(
    actor: Actor,
    assignment: Assignment,
    enr: { status: string; student_id: string; mentor_id: string },
    isGraded = false,
  ): boolean {
    if (enr.status === 'closed' || isGraded) return false;
    if (!actor.roles.includes('teacher') || enr.student_id === actor.id) return false;
    return actor.id === assignment.teacher_id || actor.id === enr.mentor_id;
  }

  private canModifyLessonAttachments(
    actor: Actor,
    lesson: Lesson,
    enr: { status: string; student_id: string; mentor_id: string },
  ): boolean {
    if (enr.status === 'closed' || lesson.status === 'cancelled') return false;
    if (!actor.roles.includes('teacher') || enr.student_id === actor.id) return false;
    return actor.id === lesson.teacher_id || actor.id === enr.mentor_id;
  }

  private canReadResource(actor: Actor, resource: TeachingResourceRow): boolean {
    if (
      !actor.roles.includes('teacher') &&
      !isAdminWithAnyPermission(actor, 'academics.manage', 'academics.view')
    ) {
      return false;
    }
    return resource.owner_id === actor.id || resource.visibility === 'shared_center';
  }

  private canModifyResource(actor: Actor, resource: TeachingResourceRow): boolean {
    if (resource.owner_id === actor.id) {
      return actor.roles.includes('teacher') || isAdminWithPermission(actor, 'academics.manage');
    }
    return (
      resource.visibility === 'shared_center' && isAdminWithPermission(actor, 'academics.manage')
    );
  }

  private isSubmissionEditableForAttachments(
    actor: Actor,
    assignment: Assignment,
    submission: Submission | null,
    enr: { status: string; student_id: string },
    now: Date,
  ): boolean {
    if (!submission || enr.status === 'closed') return false;
    if (!actor.roles.includes('student') || enr.student_id !== actor.id) return false;
    const revision = Boolean(submission.reviewed_at && submission.revision_request_id);
    if (revision) {
      return Boolean(submission.revision_due_at && submission.revision_due_at > now);
    }
    if (submission.reviewed_at) return false;
    return assignment.due_at > now;
  }

  private assertSubmissionWritableForAttachments(
    actor: Actor,
    assignment: Assignment,
    submission: Submission | null,
    enr: { status: string; student_id: string },
    now: Date,
  ): Submission | null {
    requireRole(actor, 'student');
    if (enr.student_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
    if (enr.status === 'closed') throw new AppError(409, 'INVALID_STATE');
    if (!submission) {
      if (assignment.due_at <= now) {
        throw new AppError(409, 'DEADLINE_PASSED');
      }
      return null;
    }
    const revision = Boolean(submission.reviewed_at && submission.revision_request_id);
    if (revision) {
      if (!submission.revision_due_at || submission.revision_due_at <= now) {
        throw new AppError(409, 'REVISION_DEADLINE_PASSED');
      }
      return submission;
    }
    if (submission.reviewed_at) {
      throw new AppError(409, 'INVALID_STATE');
    }
    if (assignment.due_at <= now) {
      throw new AppError(409, 'DEADLINE_PASSED');
    }
    return submission;
  }

  async listForAssignment(actor: Actor, assignmentId: string): Promise<LearningAttachmentListView> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const assignment = required(await this.assignments.find(tx, assignmentId));
      const enr = await this.authorizeAssignmentRead(tx, actor, assignment);
      const submission = await this.assignments.submission(tx, assignment.id);
      const isGraded = Boolean(submission?.reviewed_at);
      const canDelete = this.canModifyAssignmentAttachments(actor, assignment, enr, isGraded);
      const rows = await this.repo.listByOwner(tx, 'assignment', assignment.id);
      return {
        items: rows.map((row) => this.toView(row, canDelete)),
        max_attachments: MAX_ATTACHMENTS_PER_OWNER,
        max_upload_bytes: this.storage.maxUploadBytes,
        storage_enabled: this.storage.isEnabled(),
      };
    });
  }

  async listForSubmission(actor: Actor, assignmentId: string): Promise<LearningAttachmentListView> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const assignment = required(await this.assignments.find(tx, assignmentId));
      const enr = await this.authorizeAssignmentRead(tx, actor, assignment);
      const submission = await this.assignments.submission(tx, assignment.id);
      if (!submission) {
        const draft = await this.assignments.submissionRecord(tx, assignment.id);
        if (!draft || !actor.roles.includes('student') || enr.student_id !== actor.id) {
          return {
            items: [],
            max_attachments: MAX_ATTACHMENTS_PER_OWNER,
            max_upload_bytes: this.storage.maxUploadBytes,
            storage_enabled: this.storage.isEnabled(),
          };
        }
        const canDelete = enr.status !== 'closed' && assignment.due_at > this.clock.now();
        const rows = await this.repo.listByOwner(tx, 'submission', draft.id);
        return {
          items: rows.map((row) => this.toView(row, canDelete)),
          max_attachments: MAX_ATTACHMENTS_PER_OWNER,
          max_upload_bytes: this.storage.maxUploadBytes,
          storage_enabled: this.storage.isEnabled(),
        };
      }
      const canDelete = this.isSubmissionEditableForAttachments(
        actor,
        assignment,
        submission,
        enr,
        this.clock.now(),
      );
      const rows = await this.repo.listByOwner(tx, 'submission', submission.id);
      return {
        items: rows.map((row) => this.toView(row, canDelete)),
        max_attachments: MAX_ATTACHMENTS_PER_OWNER,
        max_upload_bytes: this.storage.maxUploadBytes,
        storage_enabled: this.storage.isEnabled(),
      };
    });
  }

  async assertCanUploadForAssignment(actor: Actor, assignmentId: string): Promise<void> {
    if (!this.storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    requireRole(actor, 'teacher');
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const assignment = required(await this.assignments.find(tx, assignmentId));
      const enr = await this.loadEnrollmentMeta(tx, assignment.enrollment_id);
      if (
        enr.student_id === actor.id ||
        (actor.id !== assignment.teacher_id && actor.id !== enr.mentor_id)
      ) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (enr.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const submission = await this.assignments.submission(tx, assignment.id);
      if (submission?.reviewed_at) {
        throw new AppError(409, 'ASSIGNMENT_ALREADY_GRADED');
      }
      const count = await this.repo.countByOwner(tx, 'assignment', assignment.id);
      if (count >= MAX_ATTACHMENTS_PER_OWNER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }
    });
  }

  async assertCanUploadForSubmission(actor: Actor, assignmentId: string): Promise<void> {
    if (!this.storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    requireRole(actor, 'student');
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const assignment = required(await this.assignments.find(tx, assignmentId));
      const enr = await this.loadEnrollmentMeta(tx, assignment.enrollment_id);
      const submission = await this.assignments.submission(tx, assignment.id);
      const writable = this.assertSubmissionWritableForAttachments(
        actor,
        assignment,
        submission,
        enr,
        this.clock.now(),
      );
      const targetId =
        writable?.id ?? (await this.assignments.submissionRecord(tx, assignment.id))?.id ?? null;
      if (targetId) {
        const count = await this.repo.countByOwner(tx, 'submission', targetId);
        if (count >= MAX_ATTACHMENTS_PER_OWNER) {
          throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
        }
      }
    });
  }

  async uploadForAssignment(
    actor: Actor,
    assignmentId: string,
    file: UploadedFileInput,
  ): Promise<LearningAttachmentView> {
    if (!this.storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    requireRole(actor, 'teacher');
    const validated = validateAttachmentUpload(file, this.storage.maxUploadBytes);

    return this.db.transaction(async (tx) => {
      const prior = required(await this.assignments.find(tx, assignmentId));
      const enr = await this.loadEnrollmentMeta(tx, prior.enrollment_id, true);
      if (
        enr.student_id === actor.id ||
        (actor.id !== prior.teacher_id && actor.id !== enr.mentor_id)
      ) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (enr.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const assignment = required(await this.assignments.find(tx, assignmentId, true));
      const submission = await this.assignments.submission(tx, assignment.id, true);
      if (submission?.reviewed_at) {
        throw new AppError(409, 'ASSIGNMENT_ALREADY_GRADED');
      }
      const count = await this.repo.countByOwner(tx, 'assignment', assignment.id);
      if (count >= MAX_ATTACHMENTS_PER_OWNER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }

      const attachmentId = randomUUID();
      const now = this.clock.now();
      const stored = await this.storage.putObject({
        relativeKey: `assignments/${assignment.id}/attachments/${attachmentId}-${sanitizeR2KeySegment(validated.fileName)}`,
        body: file.buffer,
        contentType: validated.mimeType,
      });

      try {
        const row = await this.repo.insert(tx, {
          id: attachmentId,
          owner_kind: 'assignment',
          owner_id: assignment.id,
          assignment_id: assignment.id,
          enrollment_id: assignment.enrollment_id,
          uploaded_by: actor.id,
          file_name: validated.fileName,
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
          sha256: stored.sha256,
          r2_key: stored.key,
          created_at: now,
        });
        await appendAudit(tx, actor, 'learning_attachment.uploaded', 'assignment', assignment.id, {
          attachment_id: attachmentId,
          owner_kind: 'assignment',
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
        });
        return this.toView(row, true);
      } catch (error) {
        await this.storage.deleteObject(stored.key).catch(() => undefined);
        throw error;
      }
    });
  }

  async uploadForSubmission(
    actor: Actor,
    assignmentId: string,
    file: UploadedFileInput,
  ): Promise<LearningAttachmentView> {
    if (!this.storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    requireRole(actor, 'student');
    const validated = validateAttachmentUpload(file, this.storage.maxUploadBytes);

    return this.db.transaction(async (tx) => {
      const prior = required(await this.assignments.find(tx, assignmentId));
      const enr = await this.loadEnrollmentMeta(tx, prior.enrollment_id, true);
      const assignment = required(await this.assignments.find(tx, assignmentId, true));
      const current = await this.assignments.submission(tx, assignment.id, true);
      const now = this.clock.now();
      const writable = this.assertSubmissionWritableForAttachments(
        actor,
        assignment,
        current,
        enr,
        now,
      );
      const submissionId =
        writable?.id ??
        (await this.assignments.submissionRecord(tx, assignment.id, true))?.id ??
        (await this.assignments.createDraftSubmission(tx, assignment.id)).id;
      const count = await this.repo.countByOwner(tx, 'submission', submissionId);
      if (count >= MAX_ATTACHMENTS_PER_OWNER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }

      const attachmentId = randomUUID();
      const stored = await this.storage.putObject({
        relativeKey: `assignments/${assignment.id}/submissions/${submissionId}/attachments/${attachmentId}-${sanitizeR2KeySegment(validated.fileName)}`,
        body: file.buffer,
        contentType: validated.mimeType,
      });

      try {
        const row = await this.repo.insert(tx, {
          id: attachmentId,
          owner_kind: 'submission',
          owner_id: submissionId,
          assignment_id: assignment.id,
          enrollment_id: assignment.enrollment_id,
          uploaded_by: actor.id,
          file_name: validated.fileName,
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
          sha256: stored.sha256,
          r2_key: stored.key,
          created_at: now,
        });
        await appendAudit(tx, actor, 'learning_attachment.uploaded', 'submission', submissionId, {
          attachment_id: attachmentId,
          owner_kind: 'submission',
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
        });
        return this.toView(row, true);
      } catch (error) {
        await this.storage.deleteObject(stored.key).catch(() => undefined);
        throw error;
      }
    });
  }

  async listForLesson(actor: Actor, lessonId: string): Promise<LearningAttachmentListView> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const enr = await this.loadEnrollmentMeta(tx, lesson.enrollment_id);
      const canDelete = this.canModifyLessonAttachments(actor, lesson, enr);
      const rows = await this.repo.listByOwner(tx, 'lesson', lesson.id);
      return {
        items: rows.map((row) => this.toView(row, canDelete)),
        max_attachments: MAX_ATTACHMENTS_PER_OWNER,
        max_upload_bytes: this.storage.maxUploadBytes,
        storage_enabled: this.storage.isEnabled(),
      };
    });
  }

  async assertCanUploadForLesson(actor: Actor, lessonId: string): Promise<void> {
    if (!this.storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    requireRole(actor, 'teacher');
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const enr = await this.loadEnrollmentMeta(tx, lesson.enrollment_id);
      if (
        enr.student_id === actor.id ||
        (actor.id !== lesson.teacher_id && actor.id !== enr.mentor_id)
      ) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (enr.status === 'closed' || lesson.status === 'cancelled') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const count = await this.repo.countByOwner(tx, 'lesson', lesson.id);
      if (count >= MAX_ATTACHMENTS_PER_OWNER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }
    });
  }

  async uploadForLesson(
    actor: Actor,
    lessonId: string,
    file: UploadedFileInput,
  ): Promise<LearningAttachmentView> {
    if (!this.storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    requireRole(actor, 'teacher');
    const validated = validateAttachmentUpload(file, this.storage.maxUploadBytes);

    return this.db.transaction(async (tx) => {
      const prior = await lessonFor(tx, actor, lessonId, 'read');
      const enr = await this.loadEnrollmentMeta(tx, prior.enrollment_id, true);
      const lesson = await lessonFor(tx, actor, lessonId, 'read', true);
      if (
        enr.student_id === actor.id ||
        (actor.id !== lesson.teacher_id && actor.id !== enr.mentor_id)
      ) {
        throw new AppError(404, 'NOT_FOUND');
      }
      if (enr.status === 'closed' || lesson.status === 'cancelled') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const count = await this.repo.countByOwner(tx, 'lesson', lesson.id);
      if (count >= MAX_ATTACHMENTS_PER_OWNER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }

      const attachmentId = randomUUID();
      const now = this.clock.now();
      const stored = await this.storage.putObject({
        relativeKey: `lessons/${lesson.id}/attachments/${attachmentId}-${sanitizeR2KeySegment(validated.fileName)}`,
        body: file.buffer,
        contentType: validated.mimeType,
      });

      try {
        const row = await this.repo.insert(tx, {
          id: attachmentId,
          owner_kind: 'lesson',
          owner_id: lesson.id,
          assignment_id: null,
          lesson_id: lesson.id,
          resource_id: null,
          enrollment_id: lesson.enrollment_id,
          uploaded_by: actor.id,
          file_name: validated.fileName,
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
          sha256: stored.sha256,
          r2_key: stored.key,
          created_at: now,
        });
        await appendAudit(tx, actor, 'learning_attachment.uploaded', 'lesson', lesson.id, {
          attachment_id: attachmentId,
          owner_kind: 'lesson',
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
        });
        if (lesson.student_id !== actor.id) {
          await deliverNotification(tx, {
            userId: lesson.student_id,
            lessonId: lesson.id,
            dedupeKey: `lesson:${lesson.id}:attachment:${attachmentId}:${lesson.student_id}`,
            title: 'Tài liệu buổi học mới',
            body: `${actor.display_name} vừa tải lên tài liệu "${validated.fileName}" cho buổi học.`,
            now,
            actionUrl: `/student/lich-hoc/${lesson.id}`,
            entityType: 'lesson',
            entityId: lesson.id,
          });
        }
        return this.toView(row, true);
      } catch (error) {
        await this.storage.deleteObject(stored.key).catch(() => undefined);
        throw error;
      }
    });
  }

  async listForResource(actor: Actor, resourceId: string): Promise<LearningAttachmentListView> {
    if (!this.resources) throw new AppError(404, 'NOT_FOUND');
    const resourcesRepo = this.resources;
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const resource = required(await resourcesRepo.find(tx, resourceId));
      if (!this.canReadResource(actor, resource)) throw new AppError(404, 'NOT_FOUND');
      const canDelete = this.canModifyResource(actor, resource);
      const rows = await this.repo.listByOwner(tx, 'library_resource', resource.id);
      return {
        items: rows.map((row) => this.toView(row, canDelete)),
        max_attachments: MAX_ATTACHMENTS_PER_OWNER,
        max_upload_bytes: this.storage.maxUploadBytes,
        storage_enabled: this.storage.isEnabled(),
      };
    });
  }

  async assertCanUploadForResource(actor: Actor, resourceId: string): Promise<void> {
    if (!this.storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    if (!this.resources) throw new AppError(404, 'NOT_FOUND');
    const resourcesRepo = this.resources;
    await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const resource = required(await resourcesRepo.find(tx, resourceId));
      if (!this.canModifyResource(actor, resource)) throw new AppError(404, 'NOT_FOUND');
      const count = await this.repo.countByOwner(tx, 'library_resource', resource.id);
      if (count >= MAX_ATTACHMENTS_PER_OWNER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }
    });
  }

  async uploadForResource(
    actor: Actor,
    resourceId: string,
    file: UploadedFileInput,
  ): Promise<LearningAttachmentView> {
    if (!this.storage.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    if (!this.resources) throw new AppError(404, 'NOT_FOUND');
    const resourcesRepo = this.resources;
    const validated = validateAttachmentUpload(file, this.storage.maxUploadBytes);

    return this.db.transaction(async (tx) => {
      const resource = required(await resourcesRepo.find(tx, resourceId, true));
      if (!this.canModifyResource(actor, resource)) throw new AppError(404, 'NOT_FOUND');
      const count = await this.repo.countByOwner(tx, 'library_resource', resource.id);
      if (count >= MAX_ATTACHMENTS_PER_OWNER) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }

      const attachmentId = randomUUID();
      const now = this.clock.now();
      const stored = await this.storage.putObject({
        relativeKey: `teaching-resources/${resource.id}/attachments/${attachmentId}-${sanitizeR2KeySegment(validated.fileName)}`,
        body: file.buffer,
        contentType: validated.mimeType,
      });

      try {
        const row = await this.repo.insert(tx, {
          id: attachmentId,
          owner_kind: 'library_resource',
          owner_id: resource.id,
          assignment_id: null,
          lesson_id: null,
          resource_id: resource.id,
          enrollment_id: null,
          uploaded_by: actor.id,
          file_name: validated.fileName,
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
          sha256: stored.sha256,
          r2_key: stored.key,
          created_at: now,
        });
        await appendAudit(
          tx,
          actor,
          'learning_attachment.uploaded',
          'teaching_resource',
          resource.id,
          {
            attachment_id: attachmentId,
            owner_kind: 'library_resource',
            mime_type: validated.mimeType,
            size_bytes: validated.sizeBytes,
          },
        );
        return this.toView(row, true);
      } catch (error) {
        await this.storage.deleteObject(stored.key).catch(() => undefined);
        throw error;
      }
    });
  }

  async downloadContent(
    actor: Actor,
    attachmentId: string,
    forceDownload: boolean,
    rangeHeader?: string,
  ) {
    const row = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attachment = required(await this.repo.findById(tx, attachmentId));
      if (attachment.owner_kind === 'assignment' || attachment.owner_kind === 'submission') {
        const assignment = required(
          await this.assignments.find(tx, required(attachment.assignment_id)),
        );
        const enr = await this.authorizeAssignmentRead(tx, actor, assignment);
        if (attachment.owner_kind === 'submission') {
          const submitted = await this.assignments.submission(tx, assignment.id);
          if (!submitted && (!actor.roles.includes('student') || enr.student_id !== actor.id)) {
            throw new AppError(404, 'NOT_FOUND');
          }
        }
      } else if (attachment.owner_kind === 'lesson' || attachment.owner_kind === 'lesson_note') {
        await lessonFor(tx, actor, required(attachment.lesson_id), 'read');
      } else if (attachment.owner_kind === 'library_resource') {
        if (!this.resources) throw new AppError(404, 'NOT_FOUND');
        const resource = required(await this.resources.find(tx, required(attachment.resource_id)));
        if (!this.canReadResource(actor, resource)) throw new AppError(404, 'NOT_FOUND');
      } else if (attachment.owner_kind === 'chat_thread') {
        const threadId = required(attachment.chat_thread_id ?? attachment.owner_id);
        const isStudent = actor.roles.includes('student');
        const isTeacher = actor.roles.includes('teacher');
        const allowed = (
          await tx.query(
            `SELECT 1 FROM chat_threads
             WHERE id = $1
               AND (($3::boolean AND student_id = $2) OR ($4::boolean AND teacher_id = $2))
             LIMIT 1`,
            [threadId, actor.id, isStudent, isTeacher],
          )
        ).rowCount;
        if (allowed !== 1) throw new AppError(404, 'NOT_FOUND');
      }
      return attachment;
    });

    const object = await this.storage.getObjectRange(row.r2_key, rangeHeader);
    return {
      status: object.status,
      body: object.body,
      mimeType: row.mime_type,
      fileName: row.file_name,
      sizeBytes: object.body.length,
      totalBytes: object.totalBytes,
      start: object.start,
      end: object.end,
      contentDisposition: contentDispositionForAttachment(
        row.file_name,
        row.mime_type,
        forceDownload,
      ),
    };
  }

  async removeForLesson(actor: Actor, lessonId: string, attachmentId: string): Promise<void> {
    requireRole(actor, 'teacher');
    const r2Key = await this.db.transaction(async (tx) => {
      const prior = required(await this.repo.findById(tx, attachmentId));
      if (prior.owner_kind !== 'lesson' || prior.lesson_id !== lessonId) {
        throw new AppError(404, 'NOT_FOUND');
      }
      const enr = await this.loadEnrollmentMeta(tx, required(prior.enrollment_id), true);
      const lesson = await lessonFor(tx, actor, lessonId, 'read', true);
      const locked = required(await this.repo.findById(tx, attachmentId, true));
      if (!this.canModifyLessonAttachments(actor, lesson, enr)) {
        if (enr.status === 'closed' || lesson.status === 'cancelled') {
          throw new AppError(409, 'INVALID_STATE');
        }
        throw new AppError(404, 'NOT_FOUND');
      }
      const now = this.clock.now();
      const deleted = await this.repo.softDelete(tx, locked.id, actor.id, now);
      if (!deleted) throw new AppError(404, 'NOT_FOUND');
      await appendAudit(tx, actor, 'learning_attachment.deleted', 'lesson', lesson.id, {
        attachment_id: locked.id,
        owner_kind: locked.owner_kind,
      });
      return locked.r2_key;
    });
    await this.storage.deleteObject(r2Key).catch(() => undefined);
  }

  async remove(actor: Actor, attachmentId: string): Promise<void> {
    const r2Key = await this.db.transaction(async (tx) => {
      const prior = required(await this.repo.findById(tx, attachmentId));
      const now = this.clock.now();
      let locked: LearningAttachmentRow;

      if (prior.owner_kind === 'assignment' || prior.owner_kind === 'submission') {
        const assignmentId = required(prior.assignment_id);
        const enr = await this.loadEnrollmentMeta(tx, required(prior.enrollment_id), true);
        const assignment = required(await this.assignments.find(tx, assignmentId, true));
        locked = required(await this.repo.findById(tx, attachmentId, true));
        if (locked.owner_kind === 'assignment') {
          if (
            !actor.roles.includes('teacher') ||
            enr.student_id === actor.id ||
            (actor.id !== assignment.teacher_id && actor.id !== enr.mentor_id)
          ) {
            throw new AppError(404, 'NOT_FOUND');
          }
          if (enr.status === 'closed') {
            throw new AppError(409, 'INVALID_STATE');
          }
          const submission = await this.assignments.submission(tx, assignment.id, true);
          if (submission?.reviewed_at) {
            throw new AppError(409, 'ASSIGNMENT_ALREADY_GRADED');
          }
        } else {
          const submission = await this.assignments.submission(tx, assignment.id, true);
          this.assertSubmissionWritableForAttachments(actor, assignment, submission, enr, now);
        }
      } else if (prior.owner_kind === 'lesson' || prior.owner_kind === 'lesson_note') {
        const lessonId = required(prior.lesson_id);
        const enr = await this.loadEnrollmentMeta(tx, required(prior.enrollment_id), true);
        const lesson = await lessonFor(tx, actor, lessonId, 'read', true);
        locked = required(await this.repo.findById(tx, attachmentId, true));
        if (!this.canModifyLessonAttachments(actor, lesson, enr)) {
          throw new AppError(404, 'NOT_FOUND');
        }
      } else if (prior.owner_kind === 'chat_thread') {
        const enr = await this.loadEnrollmentMeta(tx, required(prior.enrollment_id), true);
        locked = required(await this.repo.findById(tx, attachmentId, true));
        if (locked.uploaded_by !== actor.id || enr.status === 'closed') {
          throw new AppError(404, 'NOT_FOUND');
        }
      } else {
        if (!this.resources) throw new AppError(404, 'NOT_FOUND');
        const resource = required(await this.resources.find(tx, required(prior.resource_id), true));
        locked = required(await this.repo.findById(tx, attachmentId, true));
        if (!this.canModifyResource(actor, resource)) {
          throw new AppError(404, 'NOT_FOUND');
        }
      }

      const deleted = await this.repo.softDelete(tx, locked.id, actor.id, now);
      if (!deleted) throw new AppError(404, 'NOT_FOUND');
      await appendAudit(
        tx,
        actor,
        'learning_attachment.deleted',
        locked.owner_kind,
        locked.owner_id,
        {
          attachment_id: locked.id,
          owner_kind: locked.owner_kind,
        },
      );
      const stillReferenced = (
        await tx.query(
          `SELECT 1 FROM learning_attachments WHERE r2_key = $1 AND deleted_at IS NULL LIMIT 1`,
          [locked.r2_key],
        )
      ).rowCount;
      return stillReferenced === 0 ? locked.r2_key : null;
    });

    if (r2Key) {
      await this.storage.deleteObject(r2Key).catch(() => undefined);
    }
  }
}
