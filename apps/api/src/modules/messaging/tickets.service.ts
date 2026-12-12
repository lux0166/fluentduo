import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdmin,
  isAdminWithAnyPermission,
  requirePermission,
  requireRole,
} from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { appendAudit } from '../audit/audit.public';
import {
  deliverNotification,
  deliverNotificationAndEmail,
} from '../notifications/notifications.public';
import type {
  createSupportTicketInput,
  createSupportTicketMessageInput,
  patchSupportTicketInput,
  supportTicketQuery,
} from './messaging.dto';
import {
  TicketsRepository,
  type SupportTicketDetailRow,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from './tickets.repository';

const TICKET_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  open: 'Mới tiếp nhận',
  in_progress: 'Đang xử lý',
  waiting_user: 'Chờ phản hồi',
  resolved: 'Đã giải quyết',
  closed: 'Đã đóng',
};

const HOUR_MS = 60 * 60 * 1000;

function computeSlaDueAt(now: Date, priority: SupportTicketPriority): Date {
  const hours =
    priority === 'urgent' ? 4 : priority === 'high' ? 12 : priority === 'normal' ? 24 : 48;
  return new Date(now.getTime() + hours * HOUR_MS);
}

function generateTicketCode(): string {
  return `TKT-${randomBytes(4).toString('hex').toUpperCase()}`;
}

@Injectable()
export class TicketsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(TicketsRepository) private readonly repo: TicketsRepository,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}

  async create(
    actor: Actor,
    input: z.infer<typeof createSupportTicketInput>,
    idempotencyKey: unknown,
  ) {
    requireRole(actor, 'student', 'teacher');
    const requesterRole: 'student' | 'teacher' = input.requester_role
      ? (requireRole(actor, input.requester_role), input.requester_role)
      : actor.roles.includes('student')
        ? 'student'
        : 'teacher';

    const postCommit: {
      event: { targets: string[]; ticketId: string; ticketCode: string } | null;
    } = { event: null };
    const result = await this.idem.execute(
      actor,
      'POST /support-tickets',
      idempotencyKey,
      input,
      async (tx) => {
        await this.repo.verifyParticipantLinks(tx, actor, input.enrollment_id, input.lesson_id);
        const ticketId = randomUUID();
        const ticketCode = generateTicketCode();
        const now = this.clock.now();
        const slaDueAt = computeSlaDueAt(now, input.priority);

        await this.repo.createTicket(tx, {
          id: ticketId,
          ticketCode,
          requesterId: actor.id,
          requesterRole,
          category: input.category,
          enrollmentId: input.enrollment_id ?? null,
          lessonId: input.lesson_id ?? null,
          subject: input.subject,
          priority: input.priority,
          slaDueAt,
          now,
        });

        await this.repo.insertMessage(tx, {
          ticketId,
          authorId: actor.id,
          isInternalNote: false,
          body: input.body,
          now,
          touchUpdatedAt: false,
        });

        await appendAudit(tx, actor, 'support_ticket.created', 'support_ticket', ticketId, {
          category: input.category,
          priority: input.priority,
        });

        const adminIds = await this.repo.listSupportAdminIds(tx);
        for (const adminId of adminIds) {
          await deliverNotification(tx, {
            userId: adminId,
            lessonId: input.lesson_id ?? null,
            dedupeKey: `support_ticket:${ticketId}:created:${adminId}`,
            title: `Yêu cầu hỗ trợ mới (${ticketCode})`,
            body: `${actor.display_name}: ${input.subject}`,
            actionUrl: '/admin/ho-tro',
            entityType: 'ticket',
            entityId: ticketId,
            now,
          });
        }

        const summary = required(await this.repo.findTicketSummary(tx, ticketId, false));
        const messages = await this.repo.listMessages(tx, ticketId, false);
        const detail: SupportTicketDetailRow = { ...summary, messages };
        postCommit.event = { targets: adminIds, ticketId, ticketCode };
        return { status: 201, body: detail };
      },
      () => requireRole(actor, 'student', 'teacher'),
    );
    if (postCommit.event && this.realtime) {
      for (const userId of new Set(postCommit.event.targets)) {
        await this.realtime.publishAfterCommit(userId, 'ticket.updated', {
          ticket_id: postCommit.event.ticketId,
          ticket_code: postCommit.event.ticketCode,
          status: 'open',
          action: 'created',
        });
      }
    }
    return result;
  }

  async list(actor: Actor, input: z.infer<typeof supportTicketQuery>) {
    const canAdminView = isAdminWithAnyPermission(actor, 'support.view', 'support.manage');
    if (canAdminView) {
      return this.repo.listTickets(this.db, {
        scopeActorId: null,
        includeInternalNotes: true,
        filter: input,
      });
    }
    if (!actor.roles.includes('student') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (input.assigned_to) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.repo.listTickets(this.db, {
      scopeActorId: actor.id,
      includeInternalNotes: false,
      filter: input,
    });
  }

  async detail(actor: Actor, ticketId: string): Promise<SupportTicketDetailRow> {
    const canAdminView = isAdminWithAnyPermission(actor, 'support.view', 'support.manage');
    const isPortalUser = actor.roles.includes('student') || actor.roles.includes('teacher');
    if (!canAdminView && !isPortalUser) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const summary = required(
      await this.repo.findTicketSummary(this.db, ticketId, canAdminView, false),
    );
    if (!canAdminView && summary.requester_id !== actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const messages = await this.repo.listMessages(this.db, ticketId, canAdminView);
    return { ...summary, messages };
  }

  async addMessage(
    actor: Actor,
    ticketId: string,
    input: z.infer<typeof createSupportTicketMessageInput>,
  ) {
    const canManageSupport = isAdminWithAnyPermission(actor, 'support.manage');
    const isPortalUser = actor.roles.includes('student') || actor.roles.includes('teacher');
    if (!canManageSupport && !isPortalUser) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const postCommit: {
      event: {
        targets: string[];
        ticketId: string;
        ticketCode: string;
        status: string;
        messageId: string;
      } | null;
    } = { event: null };

    const message = await this.db.transaction(async (tx) => {
      const ticket = required(
        await this.repo.findTicketSummary(tx, ticketId, canManageSupport, true),
      );
      const isRequester = isPortalUser && ticket.requester_id === actor.id;
      if (!canManageSupport && !isRequester) {
        if (isAdmin(actor)) throw new AppError(403, 'FORBIDDEN');
        throw new AppError(404, 'NOT_FOUND');
      }
      if (input.is_internal_note && !canManageSupport) {
        throw new AppError(403, 'FORBIDDEN');
      }
      if (ticket.status === 'closed' && !canManageSupport) {
        throw new AppError(409, 'INVALID_STATE');
      }

      const now = this.clock.now();
      const inserted = await this.repo.insertMessage(tx, {
        ticketId: ticket.id,
        authorId: actor.id,
        isInternalNote: input.is_internal_note,
        body: input.body,
        now,
      });

      const notifyTargets: string[] = [];
      if (!input.is_internal_note) {
        if (actor.id !== ticket.requester_id) {
          notifyTargets.push(ticket.requester_id);
          await deliverNotificationAndEmail(tx, {
            userId: ticket.requester_id,
            lessonId: ticket.lesson_id,
            dedupeKey: `support_ticket:${ticket.id}:reply:${inserted.id}:${ticket.requester_id}`,
            title: `Phản hồi hỗ trợ (${ticket.ticket_code})`,
            body: `${actor.display_name} đã phản hồi yêu cầu "${ticket.subject}".`,
            now,
            templateKey: 'support_ticket.reply',
            category: 'learning',
            actionUrl: `/${ticket.requester_role}/ho-tro`,
            entityType: 'ticket',
            entityId: ticket.id,
            payload: {
              ticket_id: ticket.id,
              ticket_code: ticket.ticket_code,
              subject: ticket.subject,
            },
          });
        } else {
          const targets = ticket.assigned_to
            ? [ticket.assigned_to]
            : await this.repo.listSupportAdminIds(tx);
          for (const adminId of targets) {
            notifyTargets.push(adminId);
            await deliverNotification(tx, {
              userId: adminId,
              lessonId: ticket.lesson_id,
              dedupeKey: `support_ticket:${ticket.id}:user_reply:${inserted.id}:${adminId}`,
              title: `Cập nhật từ người dùng (${ticket.ticket_code})`,
              body: `${actor.display_name} đã phản hồi trong "${ticket.subject}".`,
              actionUrl: '/admin/ho-tro',
              entityType: 'ticket',
              entityId: ticket.id,
              now,
            });
          }
        }
      } else if (ticket.assigned_to && ticket.assigned_to !== actor.id) {
        notifyTargets.push(ticket.assigned_to);
      }

      postCommit.event = {
        targets: notifyTargets,
        ticketId: ticket.id,
        ticketCode: ticket.ticket_code,
        status: ticket.status,
        messageId: inserted.id,
      };
      return inserted;
    });

    if (postCommit.event && this.realtime) {
      for (const userId of new Set(postCommit.event.targets)) {
        await this.realtime.publishAfterCommit(userId, 'ticket.updated', {
          ticket_id: postCommit.event.ticketId,
          ticket_code: postCommit.event.ticketCode,
          status: postCommit.event.status,
          message_id: postCommit.event.messageId,
          action: 'message',
        });
      }
    }
    return message;
  }

  async patch(
    actor: Actor,
    ticketId: string,
    input: z.infer<typeof patchSupportTicketInput>,
  ): Promise<SupportTicketDetailRow> {
    requirePermission(actor, 'support.manage');
    const postCommit: {
      event: {
        targets: string[];
        ticketId: string;
        ticketCode: string;
        status: string;
        version: number;
      } | null;
    } = { event: null };
    const detail = await this.db.transaction(async (tx) => {
      const existing = required(await this.repo.findTicketSummary(tx, ticketId, true, true));
      checkVersion(existing.version, input.version);

      const hasAssignedTo = Object.hasOwn(input, 'assigned_to');
      if (hasAssignedTo && input.assigned_to) {
        const validAdmin = await this.repo.isActiveAdmin(tx, input.assigned_to);
        if (!validAdmin) throw new AppError(404, 'NOT_FOUND');
      }

      const now = this.clock.now();
      await this.repo.updateTicket(tx, ticketId, {
        status: input.status,
        priority: input.priority,
        assigned_to: input.assigned_to,
        hasAssignedTo,
        now,
      });

      const updated = required(await this.repo.findTicketSummary(tx, ticketId, true, false));
      await appendAudit(tx, actor, 'support_ticket.updated', 'support_ticket', ticketId, {
        previous_status: existing.status,
        status: updated.status,
        previous_version: existing.version,
        version: updated.version,
      });

      if (updated.status !== existing.status && updated.requester_id !== actor.id) {
        const statusLabel = TICKET_STATUS_LABELS[updated.status] ?? updated.status;
        await deliverNotification(tx, {
          userId: updated.requester_id,
          lessonId: updated.lesson_id,
          dedupeKey: `support_ticket:${ticketId}:status:v${updated.version}:${updated.requester_id}`,
          title: `Cập nhật trạng thái hỗ trợ (${updated.ticket_code})`,
          body: `Yêu cầu "${updated.subject}" đã chuyển sang trạng thái ${statusLabel}.`,
          actionUrl: `/${updated.requester_role}/ho-tro`,
          entityType: 'ticket',
          entityId: ticketId,
          now,
        });
      }

      const targets: string[] = [];
      if (updated.requester_id !== actor.id) {
        targets.push(updated.requester_id);
      }
      if (updated.assigned_to && updated.assigned_to !== actor.id) {
        targets.push(updated.assigned_to);
      }
      postCommit.event = {
        targets,
        ticketId,
        ticketCode: updated.ticket_code,
        status: updated.status,
        version: updated.version,
      };

      const messages = await this.repo.listMessages(tx, ticketId, true);
      return { ...updated, messages };
    });

    if (postCommit.event && this.realtime) {
      for (const userId of new Set(postCommit.event.targets)) {
        await this.realtime.publishAfterCommit(userId, 'ticket.updated', {
          ticket_id: postCommit.event.ticketId,
          ticket_code: postCommit.event.ticketCode,
          status: postCommit.event.status,
          version: postCommit.event.version,
          action: 'updated',
        });
      }
    }
    return detail;
  }
}
