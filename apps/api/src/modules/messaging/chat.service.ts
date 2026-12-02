import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { requireRole } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { deliverNotificationAndEmail } from '../notifications/notifications.public';
import { ChatRepository } from './chat.repository';
import type { chatMessageCreateInput, chatMessagesQuery, chatThreadQuery } from './messaging.dto';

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
  ) {}

  async listThreads(actor: Actor, input: z.infer<typeof chatThreadQuery>) {
    requireRole(actor, 'student', 'teacher');
    return this.db.transaction(async (tx) => {
      await this.repo.ensureEligibleThreads(tx, actor, this.clock.now());
      return this.repo.listThreads(tx, actor, input);
    });
  }

  async listMessages(actor: Actor, threadId: string, input: z.infer<typeof chatMessagesQuery>) {
    requireRole(actor, 'student', 'teacher');
    return this.repo.listMessages(actor, threadId, input);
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
        const now = this.clock.now();
        const message = await this.repo.insertMessage(tx, {
          threadId: thread.id,
          senderId: actor.id,
          body: input.body,
          attachmentId: input.attachment_id,
          now,
        });
        const recipientId = actor.id === thread.student_id ? thread.teacher_id : thread.student_id;
        await deliverNotificationAndEmail(tx, {
          userId: recipientId,
          dedupeKey: `chat_message:${message.id}:${recipientId}`,
          title: `Tin nhắn mới từ ${actor.display_name}`,
          body: previewText(input.body),
          now,
          templateKey: 'chat.message_received',
          category: 'learning',
          payload: {
            thread_id: thread.id,
            sender_name: actor.display_name,
            preview: previewText(input.body),
          },
        });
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
      await this.realtime.publishAfterCommit(postCommit.event.recipientId, 'chat.message', {
        thread_id: postCommit.event.threadId,
        message_id: postCommit.event.messageId,
        sender_id: postCommit.event.senderId,
        created_at: postCommit.event.createdAt,
      });
    }
    return result;
  }

  async markRead(actor: Actor, threadId: string): Promise<{ updated_count: number }> {
    requireRole(actor, 'student', 'teacher');
    return this.db.transaction(async (tx) => {
      await this.repo.requireAuthorizedThread(tx, actor, threadId, false);
      const updatedCount = await this.repo.markThreadRead(tx, threadId, actor.id, this.clock.now());
      return { updated_count: updatedCount };
    });
  }
}
