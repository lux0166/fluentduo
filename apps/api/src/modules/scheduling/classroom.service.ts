import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { AppError, required } from '../../shared/errors/app-error';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { lessonFor } from './scheduling.public';
import {
  CLASSROOM_CLOSE_AFTER_MS,
  ClassroomProvider,
  classroomRoomNameForLesson,
  isClassroomProvider,
  isWithinClassroomWindow,
  normalizeClassroomWebhookEvent,
  summarizeAttendanceEvents,
  verifyClassroomWebhookSignature,
} from './classroom-provider';
import type {
  ClassroomParticipantRole,
  ClassroomProviderName,
  ClassroomRecordingStatus,
} from './classroom-provider';
import type {
  classroomAttendanceLogOutput,
  classroomRecordingOutput,
  classroomTokenOutput,
  classroomWebhookReceiptOutput,
} from './classroom.dto';

interface ClassroomSessionRow {
  id: string;
  lesson_id: string;
  provider: ClassroomProviderName;
  room_name: string;
  recording_status: ClassroomRecordingStatus;
  recording_r2_key: string | null;
  duration_seconds: number | null;
}

interface ParticipantEventRow {
  id: string;
  user_id: string;
  role: ClassroomParticipantRole;
  event_type: 'joined' | 'left';
  occurred_at: Date;
}

const LESSON_UUID_FROM_ROOM_REGEX =
  /^fd-lesson-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

@Injectable()
export class ClassroomService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ClassroomProvider) private readonly provider: ClassroomProvider,
    @Inject(R2StorageService) private readonly storage: R2StorageService,
  ) {}

  async issueToken(actor: Actor, lessonId: string): Promise<z.infer<typeof classroomTokenOutput>> {
    return this.db.transaction(async (tx) => {
      const lesson = required(
        (
          await tx.query<{
            id: string;
            student_id: string;
            teacher_id: string;
            starts_at: Date;
            ends_at: Date;
            status: string;
          }>(
            'SELECT id, student_id, teacher_id, starts_at, ends_at, status FROM lesson_details WHERE id = $1',
            [lessonId],
          )
        ).rows[0],
      );

      const isStudent = actor.roles.includes('student') && actor.id === lesson.student_id;
      const isTeacher = actor.roles.includes('teacher') && actor.id === lesson.teacher_id;
      if (!isStudent && !isTeacher) {
        throw new AppError(404, 'NOT_FOUND');
      }

      if (lesson.status === 'cancelled') {
        throw new AppError(409, 'INVALID_STATE', 'Cancelled lessons cannot open a classroom');
      }

      const now = this.clock.now();
      const startsAt = new Date(lesson.starts_at);
      const endsAt = new Date(lesson.ends_at);
      if (!isWithinClassroomWindow(startsAt, endsAt, now)) {
        throw new AppError(
          409,
          'CLASSROOM_NOT_OPEN_YET',
          'Classroom is only open from 15 minutes before start until 30 minutes after end',
        );
      }

      const defaultProvider = this.provider.defaultProvider();
      const defaultRoomName = classroomRoomNameForLesson(lesson.id);
      await tx.query(
        `INSERT INTO lesson_classroom_sessions (lesson_id, provider, room_name)
         VALUES ($1, $2, $3)
         ON CONFLICT (lesson_id) DO NOTHING`,
        [lesson.id, defaultProvider, defaultRoomName],
      );

      const session = required(
        (
          await tx.query<ClassroomSessionRow>(
            `SELECT id, lesson_id, provider, room_name, recording_status, recording_r2_key, duration_seconds
             FROM lesson_classroom_sessions
             WHERE lesson_id = $1`,
            [lesson.id],
          )
        ).rows[0],
      );

      const role: ClassroomParticipantRole = isTeacher && !isStudent ? 'teacher' : 'student';
      return this.provider.issueRoomToken({
        lessonId: lesson.id,
        roomName: session.room_name,
        userId: actor.id,
        displayName: actor.display_name,
        role,
        now,
        windowCloseAt: new Date(endsAt.getTime() + CLASSROOM_CLOSE_AFTER_MS),
        providerOverride: session.provider,
      });
    });
  }

  async handleWebhook(
    providerRaw: string,
    rawBody: Buffer | undefined,
    headers: Record<string, string | string[] | undefined>,
  ): Promise<z.infer<typeof classroomWebhookReceiptOutput>> {
    if (!isClassroomProvider(providerRaw)) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const secret = this.provider.resolveWebhookSecret(providerRaw);
    if (!secret || !rawBody || rawBody.length === 0) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    const verified = verifyClassroomWebhookSignature({
      provider: providerRaw,
      rawBody,
      headers,
      secret,
      now: this.clock.now(),
    });
    if (!verified) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new AppError(400, 'INVALID_JSON', 'Webhook body is not valid JSON');
    }

    const normalized = normalizeClassroomWebhookEvent(providerRaw, parsedPayload);
    if (normalized.kind === 'ignored') {
      return { received: true, duplicate: false, event_kind: 'ignored' };
    }

    return this.db.transaction(async (tx) => {
      const resolved = await this.resolveSessionAndLesson(tx, providerRaw, normalized.roomName);
      if (!resolved) {
        return { received: true, duplicate: false, event_kind: 'ignored' as const };
      }

      if (normalized.kind === 'participant') {
        const role: ClassroomParticipantRole | null =
          normalized.userId === resolved.student_id
            ? 'student'
            : normalized.userId === resolved.teacher_id
              ? 'teacher'
              : null;
        if (!role) {
          return { received: true, duplicate: false, event_kind: 'ignored' as const };
        }

        if (normalized.externalEventId) {
          const inserted = await tx.query<{ id: string }>(
            `INSERT INTO lesson_participant_events
               (lesson_id, user_id, role, event_type, occurred_at, external_event_id)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (external_event_id) WHERE external_event_id IS NOT NULL DO NOTHING
             RETURNING id`,
            [
              resolved.lesson_id,
              normalized.userId,
              role,
              normalized.eventType,
              normalized.occurredAt,
              normalized.externalEventId,
            ],
          );
          return {
            received: true,
            duplicate: inserted.rowCount === 0,
            event_kind: 'participant' as const,
          };
        }

        const duplicateCheck = await tx.query<{ id: string }>(
          `SELECT id
           FROM lesson_participant_events
           WHERE lesson_id = $1 AND user_id = $2 AND event_type = $3 AND occurred_at = $4
           LIMIT 1`,
          [resolved.lesson_id, normalized.userId, normalized.eventType, normalized.occurredAt],
        );
        if ((duplicateCheck.rowCount ?? 0) > 0) {
          return { received: true, duplicate: true, event_kind: 'participant' as const };
        }

        await tx.query(
          `INSERT INTO lesson_participant_events
             (lesson_id, user_id, role, event_type, occurred_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            resolved.lesson_id,
            normalized.userId,
            role,
            normalized.eventType,
            normalized.occurredAt,
          ],
        );
        return { received: true, duplicate: false, event_kind: 'participant' as const };
      }

      await tx.query(
        `UPDATE lesson_classroom_sessions
         SET recording_status = $2,
             recording_r2_key = COALESCE($3, recording_r2_key),
             duration_seconds = COALESCE($4, duration_seconds),
             updated_at = $5
         WHERE id = $1`,
        [
          resolved.session_id,
          normalized.status,
          normalized.recordingR2Key,
          normalized.durationSeconds,
          this.clock.now(),
        ],
      );
      return { received: true, duplicate: false, event_kind: 'recording' as const };
    });
  }

  private async resolveSessionAndLesson(
    tx: SqlClient,
    provider: ClassroomProviderName,
    roomName: string,
  ): Promise<{
    session_id: string;
    lesson_id: string;
    student_id: string;
    teacher_id: string;
  } | null> {
    const existing = (
      await tx.query<{
        session_id: string;
        lesson_id: string;
        student_id: string;
        teacher_id: string;
      }>(
        `SELECT s.id AS session_id, s.lesson_id, l.student_id, l.teacher_id
         FROM lesson_classroom_sessions s
         JOIN lesson_details l ON l.id = s.lesson_id
         WHERE s.room_name = $1`,
        [roomName],
      )
    ).rows[0];
    if (existing) return existing;

    const match = LESSON_UUID_FROM_ROOM_REGEX.exec(roomName);
    const candidateLessonId = match?.[1];
    if (!candidateLessonId) return null;

    const lesson = (
      await tx.query<{ id: string; student_id: string; teacher_id: string }>(
        'SELECT id, student_id, teacher_id FROM lesson_details WHERE id = $1',
        [candidateLessonId],
      )
    ).rows[0];
    if (!lesson) return null;

    await tx.query(
      `INSERT INTO lesson_classroom_sessions (lesson_id, provider, room_name)
       VALUES ($1, $2, $3)
       ON CONFLICT (lesson_id) DO NOTHING`,
      [lesson.id, provider, roomName],
    );
    const session = (
      await tx.query<{ id: string }>(
        'SELECT id FROM lesson_classroom_sessions WHERE lesson_id = $1',
        [lesson.id],
      )
    ).rows[0];
    if (!session) return null;

    return {
      session_id: session.id,
      lesson_id: lesson.id,
      student_id: lesson.student_id,
      teacher_id: lesson.teacher_id,
    };
  }

  async getRecording(
    actor: Actor,
    lessonId: string,
  ): Promise<z.infer<typeof classroomRecordingOutput>> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const session = (
        await tx.query<ClassroomSessionRow>(
          `SELECT id, lesson_id, provider, room_name, recording_status, recording_r2_key, duration_seconds
           FROM lesson_classroom_sessions
           WHERE lesson_id = $1`,
          [lesson.id],
        )
      ).rows[0];

      if (!session) {
        return {
          lesson_id: lesson.id,
          provider: null,
          recording_status: 'none',
          duration_seconds: null,
          stream_url: null,
        };
      }

      const hasStream = session.recording_status === 'ready' && Boolean(session.recording_r2_key);
      return {
        lesson_id: lesson.id,
        provider: session.provider,
        recording_status: session.recording_status,
        duration_seconds: session.duration_seconds,
        stream_url: hasStream ? `/api/v1/lessons/${lesson.id}/recording/content` : null,
      };
    });
  }

  async downloadRecordingContent(actor: Actor, lessonId: string) {
    const r2Key = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const session = (
        await tx.query<{
          recording_status: ClassroomRecordingStatus;
          recording_r2_key: string | null;
        }>(
          `SELECT recording_status, recording_r2_key
           FROM lesson_classroom_sessions
           WHERE lesson_id = $1`,
          [lesson.id],
        )
      ).rows[0];
      if (!session || session.recording_status !== 'ready' || !session.recording_r2_key) {
        throw new AppError(404, 'NOT_FOUND', 'Recording is not available for this lesson');
      }
      return session.recording_r2_key;
    });

    return this.storage.getObject(r2Key);
  }

  async getAttendanceLog(
    actor: Actor,
    lessonId: string,
  ): Promise<z.infer<typeof classroomAttendanceLogOutput>> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const session = (
        await tx.query<ClassroomSessionRow>(
          `SELECT id, lesson_id, provider, room_name, recording_status, recording_r2_key, duration_seconds
           FROM lesson_classroom_sessions
           WHERE lesson_id = $1`,
          [lesson.id],
        )
      ).rows[0];

      const events = (
        await tx.query<ParticipantEventRow>(
          `SELECT id, user_id, role, event_type, occurred_at
           FROM lesson_participant_events
           WHERE lesson_id = $1
           ORDER BY occurred_at ASC, id ASC`,
          [lesson.id],
        )
      ).rows;

      return {
        lesson_id: lesson.id,
        session: session
          ? {
              provider: session.provider,
              room_name: session.room_name,
              recording_status: session.recording_status,
              duration_seconds: session.duration_seconds,
            }
          : null,
        summary: summarizeAttendanceEvents(events),
        events: events.map((ev) => ({
          id: ev.id,
          user_id: ev.user_id,
          role: ev.role,
          event_type: ev.event_type,
          occurred_at: new Date(ev.occurred_at).toISOString(),
        })),
      };
    });
  }
}
