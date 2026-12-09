import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { requireRole } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { sanitizeR2KeySegment, validateAttachmentUpload } from '../../shared/storage/file-policy';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { appendAudit } from '../audit/audit.public';
import type { LearningAttachmentView } from '../learning/presentation/attachments.contract';
import {
  deliverNotification,
  deliverNotificationAndEmail,
} from '../notifications/notifications.public';
import { ChatRepository } from './chat.repository';
import type { chatMessageCreateInput, chatMessagesQuery, chatThreadQuery } from './messaging.dto';

export const CHAT_EMAIL_DEBOUNCE_MS = 15 * 60 * 1000;
export const MAX_ATTACHMENTS_PER_CHAT_THREAD = 100;

export interface ChatUploadedFileInput {
  originalName: string;
  reportedMimeType?: string | undefined;
  buffer: Buffer;
}

function previewText(body: string, maxLength = 120): string {
  const normalized = body.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return normalized.slice(0, maxLength - 1) + '…';
}

@Injectable()
export class ChatService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(ChatRepository) private readonly repo: ChatRepository,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
  ) {}

  async listThreads(actor: Actor, input: z.infer<typeof chatThreadQuery>) {
    requireRole(actor, 'student', 'teacher');
    return this.db.transaction(async (tx) => {
      await this.repo.ensureEligibleThreads(tx, actor, this.clock.now());
      return this.repo.listThreads(tx, actor, input);
    });
  }

  async getUnreadCount(
    actor: Actor,
  ): Promise<{ unread_chat_count: number; unread_threads_count: number }> {
    requireRole(actor, 'student', 'teacher');
    return this.repo.countUnread(this.db, actor);
  }

  async listMessages(actor: Actor, threadId: string, input: z.infer<typeof chatMessagesQuery>) {
    requireRole(actor, 'student', 'teacher');
    return this.repo.listMessages(actor, threadId, input);
  }

  async assertCanUploadAttachment(actor: Actor, threadId: string): Promise<void> {
    if (!this.storage?.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    requireRole(actor, 'student', 'teacher');
    await this.db.transaction(async (tx) => {
      const thread = await this.repo.requireAuthorizedThread(tx, actor, threadId, false);
      if (thread.enrollment_status === 'closed') {
        throw new AppError(
          409,
          'ENROLLMENT_CLOSED',
          'Cannot upload attachments on a closed enrollment',
        );
      }
      const countRow = (
        await tx.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM learning_attachments
           WHERE owner_kind = 'chat_thread' AND owner_id = $1 AND deleted_at IS NULL`,
          [thread.id],
        )
      ).rows[0];
      if ((countRow?.cnt ?? 0) >= MAX_ATTACHMENTS_PER_CHAT_THREAD) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }
    });
  }

  async uploadAttachment(
    actor: Actor,
    threadId: string,
    file: ChatUploadedFileInput,
  ): Promise<LearningAttachmentView> {
    if (!this.storage?.isEnabled()) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Object storage is currently disabled');
    }
    requireRole(actor, 'student', 'teacher');
    const storage = this.storage;
    const validated = validateAttachmentUpload(file, storage.maxUploadBytes);

    return this.db.transaction(async (tx) => {
      const thread = await this.repo.requireAuthorizedThread(tx, actor, threadId, true);
      if (thread.enrollment_status === 'closed') {
        throw new AppError(
          409,
          'ENROLLMENT_CLOSED',
          'Cannot upload attachments on a closed enrollment',
        );
      }
      const countRow = (
        await tx.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM learning_attachments
           WHERE owner_kind = 'chat_thread' AND owner_id = $1 AND deleted_at IS NULL`,
          [thread.id],
        )
      ).rows[0];
      if ((countRow?.cnt ?? 0) >= MAX_ATTACHMENTS_PER_CHAT_THREAD) {
        throw new AppError(409, 'ATTACHMENT_LIMIT_REACHED');
      }

      const attachmentId = randomUUID();
      const now = this.clock.now();
      const stored = await storage.putObject({
        relativeKey: `chat-threads/${thread.id}/attachments/${attachmentId}-${sanitizeR2KeySegment(validated.fileName)}`,
        body: file.buffer,
        contentType: validated.mimeType,
      });

      try {
        const row = (
          await tx.query<{
            id: string;
            owner_kind: 'chat_thread';
            owner_id: string;
            assignment_id: string | null;
            lesson_id: string | null;
            resource_id: string | null;
            file_name: string;
            mime_type: string;
            size_bytes: number;
            sha256: string;
            uploaded_by: string;
            created_at: string;
          }>(
            `INSERT INTO learning_attachments
               (id, owner_kind, owner_id, assignment_id, lesson_id, resource_id, chat_thread_id, enrollment_id, uploaded_by, file_name, mime_type, size_bytes, sha256, r2_key, created_at)
             VALUES ($1, 'chat_thread', $2, NULL, NULL, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             RETURNING id, owner_kind, owner_id, assignment_id, lesson_id, resource_id, file_name, mime_type, size_bytes, sha256, uploaded_by,
                       to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`,
            [
              attachmentId,
              thread.id,
              thread.id,
              thread.enrollment_id,
              actor.id,
              validated.fileName,
              validated.mimeType,
              validated.sizeBytes,
              stored.sha256,
              stored.key,
              now,
            ],
          )
        ).rows[0];
        if (!row) throw new AppError(500, 'INTERNAL_ERROR');

        await appendAudit(tx, actor, 'learning_attachment.uploaded', 'chat_thread', thread.id, {
          attachment_id: attachmentId,
          owner_kind: 'chat_thread',
          mime_type: validated.mimeType,
          size_bytes: validated.sizeBytes,
        });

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
          can_delete: true,
        };
      } catch (error) {
        await storage.deleteObject(stored.key).catch(() => undefined);
        throw error;
      }
    });
  }

  async sendMessage(
    actor: Actor,
    threadId: string,
    input: z.infer<typeof chatMessageCreateInput>,
    idempotencyKey: unknown,
  ) {
    requireRole(actor, 'student', 'teacher');
    const scope = `POST /chat/threads/${threadId}/messages`;
    const postCommit: {
      event: {
        recipientId: string;
        threadId: string;
        messageId: string;
        senderId: string;
        createdAt: string;
      } | null;
    } = { event: null };
    const result = await this.idem.execute(
      actor,
      scope,
      idempotencyKey,
      input,
      async (tx) => {
        const thread = await this.repo.requireAuthorizedThread(tx, actor, threadId, true);
        if (thread.enrollment_status === 'closed') {
          throw new AppError(
            409,
            'ENROLLMENT_CLOSED',
            'Cannot send messages on a closed enrollment',
          );
        }
        if (input.attachment_id) {
          const valid = await this.repo.verifyAttachmentForEnrollment(
            tx,
            input.attachment_id,
            thread.enrollment_id,
          );
          if (!valid) {
            throw new AppError(
              422,
              'INVALID_ATTACHMENT',
              'Attachment does not exist or does not belong to this enrollment',
            );
          }
        }
        const now = this.clock.now();
        const message = await this.repo.insertMessage(tx, {
          threadId: thread.id,
          senderId: actor.id,
          body: input.body,
          attachmentId: input.attachment_id,
          now,
        });
        const recipientId = actor.id === thread.student_id ? thread.teacher_id : thread.student_id;
        const recipientRole: 'student' | 'teacher' =
          recipientId === thread.student_id ? 'student' : 'teacher';
        const actionUrl = `/${recipientRole}/tin-nhan?thread=${thread.id}`;
        const lastEmailAt =
          recipientRole === 'student'
            ? thread.last_student_email_notified_at
            : thread.last_teacher_email_notified_at;
        const shouldEmail =
          !lastEmailAt || now.getTime() - new Date(lastEmailAt).getTime() >= CHAT_EMAIL_DEBOUNCE_MS;

        if (shouldEmail) {
          await deliverNotificationAndEmail(tx, {
            userId: recipientId,
            dedupeKey: `chat_message:${message.id}:${recipientId}`,
            title: `Tin nhắn mới từ ${actor.display_name}`,
            body: previewText(input.body),
            now,
            actionUrl,
            entityType: 'chat_thread',
            entityId: thread.id,
            templateKey: 'chat.message_received',
            category: 'learning',
            payload: {
              thread_id: thread.id,
              sender_name: actor.display_name,
              preview: previewText(input.body),
              action_url: actionUrl,
            },
          });
          await this.repo.markEmailNotified(tx, thread.id, recipientRole, now);
        } else {
          await deliverNotification(tx, {
            userId: recipientId,
            dedupeKey: `chat_message:${message.id}:${recipientId}`,
            title: `Tin nhắn mới từ ${actor.display_name}`,
            body: previewText(input.body),
            now,
            actionUrl,
            entityType: 'chat_thread',
            entityId: thread.id,
            payload: { thread_id: thread.id },
          });
        }

        postCommit.event = {
          recipientId,
          threadId: thread.id,
          messageId: message.id,
          senderId: actor.id,
          createdAt: message.created_at,
        };
        return { status: 201, body: message };
      },
      async (tx) => {
        requireRole(actor, 'student', 'teacher');
        await this.repo.requireAuthorizedThread(tx, actor, threadId, false);
      },
    );
    if (postCommit.event && this.realtime) {
      const sseData = {
        thread_id: postCommit.event.threadId,
        message_id: postCommit.event.messageId,
        sender_id: postCommit.event.senderId,
        created_at: postCommit.event.createdAt,
      };
      await this.realtime.publishAfterCommit(postCommit.event.recipientId, 'chat.message', sseData);
      if (postCommit.event.senderId !== postCommit.event.recipientId) {
        await this.realtime.publishAfterCommit(postCommit.event.senderId, 'chat.message', sseData);
      }
    }
    return result;
  }

  async markRead(actor: Actor, threadId: string): Promise<{ updated_count: number }> {
    requireRole(actor, 'student', 'teacher');
    const now = this.clock.now();
    const res = await this.db.transaction(async (tx) => {
      const thread = await this.repo.requireAuthorizedThread(tx, actor, threadId, false);
      const updatedCount = await this.repo.markThreadRead(tx, threadId, actor.id, now);
      const otherUserId = actor.id === thread.student_id ? thread.teacher_id : thread.student_id;
      return { updatedCount, otherUserId };
    });
    if (res.updatedCount > 0 && this.realtime) {
      const payload = {
        thread_id: threadId,
        reader_id: actor.id,
        read_at: now.toISOString(),
        updated_count: res.updatedCount,
      };
      await this.realtime.publishAfterCommit(res.otherUserId, 'chat.read', payload);
      if (actor.id !== res.otherUserId) {
        await this.realtime.publishAfterCommit(actor.id, 'chat.read', payload);
      }
    }
    return { updated_count: res.updatedCount };
  }
}
