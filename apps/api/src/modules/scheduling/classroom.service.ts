import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { lessonFor } from './scheduling.public';
import {
  CLASSROOM_CLOSE_AFTER_MS,
  CLASSROOM_OPEN_BEFORE_MS,
  ClassroomProvider,
  classroomRoomNameForLesson,
  isClassroomProvider,
  isWithinClassroomWindow,
  normalizeClassroomWebhookEvent,
  summarizeAttendanceEvents,
  verifyClassroomWebhookSignature,
} from './classroom-provider';
import type {
  ClassroomParticipantEventType,
  ClassroomParticipantRole,
  ClassroomProviderName,
  ClassroomRecordingStatus,
} from './classroom-provider';
import type {
  classroomAttendanceLogOutput,
  classroomPresenceInput,
  classroomPresenceOutput,
  classroomRecordingOutput,
  classroomScratchpadOutput,
  classroomScratchpadPutInput,
  classroomSignalInput,
  classroomSignalOutput,
  classroomTokenOutput,
  classroomVocabItemSchema,
  classroomWebhookReceiptOutput,
  classroomWhiteboardOutput,
  classroomWhiteboardPutInput,
  whiteboardStrokeSchema,
  whiteboardTextSchema,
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
  event_type: ClassroomParticipantEventType;
  occurred_at: Date;
}

interface LessonParticipantContext {
  id: string;
  student_id: string;
  teacher_id: string;
  starts_at: Date;
  ends_at: Date;
  status: string;
  role: ClassroomParticipantRole;
  otherUserId: string;
}

interface ScratchpadRow {
  lesson_id: string;
  shared_notes: string;
  vocab_items_json: unknown;
  version: number;
  updated_by: string | null;
  updated_at: Date;
}

interface WhiteboardRow {
  lesson_id: string;
  strokes_json: unknown;
  texts_json: unknown;
  version: number;
  updated_by: string | null;
  updated_at: Date;
}

const PEER_ACTIVE_WINDOW_MS = 90_000;
const MAX_SIGNAL_PAYLOAD_BYTES = 32_768;
const MAX_WHITEBOARD_PAYLOAD_BYTES = 512 * 1024;
const WHITEBOARD_TOOLS = new Set(['pen', 'highlighter', 'line', 'arrow', 'rect']);
const WHITEBOARD_HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

const LESSON_UUID_FROM_ROOM_REGEX =
  /^fd-lesson-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function normalizeVocabItems(raw: unknown): Array<z.infer<typeof classroomVocabItemSchema>> {
  if (!Array.isArray(raw)) return [];
  const items: Array<z.infer<typeof classroomVocabItemSchema>> = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.term !== 'string' || !rec.term.trim()) continue;
    items.push({
      term: rec.term.trim().slice(0, 200),
      ...(typeof rec.meaning === 'string' && rec.meaning.trim()
        ? { meaning: rec.meaning.trim().slice(0, 500) }
        : {}),
      ...(typeof rec.example === 'string' && rec.example.trim()
        ? { example: rec.example.trim().slice(0, 1000) }
        : {}),
      ...(typeof rec.note === 'string' && rec.note.trim()
        ? { note: rec.note.trim().slice(0, 500) }
        : {}),
    });
  }
  return items;
}

function normalizeWhiteboardStrokes(raw: unknown): Array<z.infer<typeof whiteboardStrokeSchema>> {
  if (!Array.isArray(raw)) return [];
  const strokes: Array<z.infer<typeof whiteboardStrokeSchema>> = [];
  for (const entry of raw) {
    if (strokes.length >= 500) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
    if (typeof rec.tool !== 'string' || !WHITEBOARD_TOOLS.has(rec.tool)) continue;
    if (typeof rec.color !== 'string' || !WHITEBOARD_HEX_COLOR_REGEX.test(rec.color)) continue;
    if (
      typeof rec.width !== 'number' ||
      !Number.isFinite(rec.width) ||
      rec.width < 1 ||
      rec.width > 24
    ) {
      continue;
    }
    if (!Array.isArray(rec.points) || rec.points.length === 0) continue;
    const points: Array<{ x: number; y: number }> = [];
    for (const pt of rec.points) {
      if (points.length >= 1000) break;
      if (!pt || typeof pt !== 'object' || Array.isArray(pt)) continue;
      const pointRec = pt as Record<string, unknown>;
      if (
        typeof pointRec.x !== 'number' ||
        typeof pointRec.y !== 'number' ||
        !Number.isFinite(pointRec.x) ||
        !Number.isFinite(pointRec.y) ||
        pointRec.x < 0 ||
        pointRec.x > 1 ||
        pointRec.y < 0 ||
        pointRec.y > 1
      ) {
        continue;
      }
      points.push({ x: pointRec.x, y: pointRec.y });
    }
    if (points.length === 0) continue;
    strokes.push({
      id: rec.id.trim().slice(0, 64),
      tool: rec.tool as z.infer<typeof whiteboardStrokeSchema>['tool'],
      color: rec.color,
      width: rec.width,
      points,
    });
  }
  return strokes;
}

function normalizeWhiteboardTexts(raw: unknown): Array<z.infer<typeof whiteboardTextSchema>> {
  if (!Array.isArray(raw)) return [];
  const texts: Array<z.infer<typeof whiteboardTextSchema>> = [];
  for (const entry of raw) {
    if (texts.length >= 100) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
    if (typeof rec.text !== 'string' || !rec.text.trim()) continue;
    if (typeof rec.color !== 'string' || !WHITEBOARD_HEX_COLOR_REGEX.test(rec.color)) continue;
    if (
      typeof rec.x !== 'number' ||
      typeof rec.y !== 'number' ||
      !Number.isFinite(rec.x) ||
      !Number.isFinite(rec.y) ||
      rec.x < 0 ||
      rec.x > 1 ||
      rec.y < 0 ||
      rec.y > 1
    ) {
      continue;
    }
    if (
      typeof rec.font_size !== 'number' ||
      !Number.isFinite(rec.font_size) ||
      rec.font_size < 10 ||
      rec.font_size > 48
    ) {
      continue;
    }
    texts.push({
      id: rec.id.trim().slice(0, 64),
      x: rec.x,
      y: rec.y,
      text: rec.text.trim().slice(0, 500),
      color: rec.color,
      font_size: rec.font_size,
    });
  }
  return texts;
}

@Injectable()
export class ClassroomService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ClassroomProvider) private readonly provider: ClassroomProvider,
    @Inject(R2StorageService) private readonly storage: R2StorageService,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}

  private async authorizeParticipant(
    tx: SqlClient,
    actor: Actor,
    lessonId: string,
  ): Promise<LessonParticipantContext> {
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

    const role: ClassroomParticipantRole = isTeacher && !isStudent ? 'teacher' : 'student';
    const otherUserId = role === 'student' ? lesson.teacher_id : lesson.student_id;
    return { ...lesson, role, otherUserId };
  }

  private async ensureSession(
    tx: SqlClient,
    lessonId: string,
    now: Date,
  ): Promise<ClassroomSessionRow> {
    const defaultProvider = this.provider.defaultProvider();
    const defaultRoomName = classroomRoomNameForLesson(lessonId);
    await tx.query(
      `INSERT INTO lesson_classroom_sessions (lesson_id, provider, room_name)
       VALUES ($1, $2, $3)
       ON CONFLICT (lesson_id) DO NOTHING`,
      [lessonId, defaultProvider, defaultRoomName],
    );

    const session = required(
      (
        await tx.query<ClassroomSessionRow>(
          `SELECT id, lesson_id, provider, room_name, recording_status, recording_r2_key, duration_seconds
           FROM lesson_classroom_sessions
           WHERE lesson_id = $1`,
          [lessonId],
        )
      ).rows[0],
    );

    const effectiveProvider = this.provider.resolveEffectiveProvider(session.provider);
    if (effectiveProvider !== session.provider) {
      await tx.query(
        `UPDATE lesson_classroom_sessions SET provider = $2, updated_at = $3 WHERE id = $1`,
        [session.id, effectiveProvider, now],
      );
      return { ...session, provider: effectiveProvider };
    }
    return session;
  }

  private async isPeerRecentlyConnected(
    tx: SqlClient,
    lessonId: string,
    peerUserId: string,
    now: Date,
  ): Promise<boolean> {
    const rows = (
      await tx.query<{
        user_id?: string;
        event_type: ClassroomParticipantEventType;
        occurred_at: Date;
      }>(
        `SELECT user_id, event_type, occurred_at
         FROM lesson_participant_events
         WHERE lesson_id = $1 AND user_id = $2
         ORDER BY occurred_at DESC, id DESC
         LIMIT 1`,
        [lessonId, peerUserId],
      )
    ).rows;
    const latest = rows.filter((row) => !row.user_id || row.user_id === peerUserId).at(-1);
    if (!latest || latest.event_type === 'left') return false;
    const ageMs = now.getTime() - new Date(latest.occurred_at).getTime();
    return ageMs >= -5_000 && ageMs <= PEER_ACTIVE_WINDOW_MS;
  }

  async issueToken(actor: Actor, lessonId: string): Promise<z.infer<typeof classroomTokenOutput>> {
    return this.db.transaction(async (tx) => {
      const lesson = await this.authorizeParticipant(tx, actor, lessonId);

      if (lesson.status === 'cancelled') {
        throw new AppError(409, 'INVALID_STATE', 'Cancelled lessons cannot open a classroom');
      }

      const now = this.clock.now();
      const startsAt = new Date(lesson.starts_at);
      const endsAt = new Date(lesson.ends_at);
      if (!isWithinClassroomWindow(startsAt, endsAt, now, lesson.role)) {
        throw new AppError(
          409,
          'CLASSROOM_NOT_OPEN_YET',
          lesson.role === 'student'
            ? 'Classroom has closed 30 minutes after the lesson ended'
            : 'Classroom is only open from 15 minutes before start until 30 minutes after end',
        );
      }

      const session = await this.ensureSession(tx, lesson.id, now);
      const peerConnected = await this.isPeerRecentlyConnected(
        tx,
        lesson.id,
        lesson.otherUserId,
        now,
      );

      return this.provider.issueRoomToken({
        lessonId: lesson.id,
        sessionId: session.id,
        roomName: session.room_name,
        userId: actor.id,
        displayName: actor.display_name,
        role: lesson.role,
        now,
        windowCloseAt: new Date(endsAt.getTime() + CLASSROOM_CLOSE_AFTER_MS),
        peerConnected,
        providerOverride: session.provider,
      });
    });
  }

  async sendSignal(
    actor: Actor,
    lessonId: string,
    input: z.infer<typeof classroomSignalInput>,
  ): Promise<z.infer<typeof classroomSignalOutput>> {
    const payloadBytes = Buffer.byteLength(JSON.stringify(input.payload), 'utf8');
    if (payloadBytes > MAX_SIGNAL_PAYLOAD_BYTES) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Classroom signal payload exceeds maximum size');
    }

    const now = this.clock.now();
    const ctx = await this.db.transaction(async (tx) => {
      const lesson = await this.authorizeParticipant(tx, actor, lessonId);
      if (lesson.status === 'cancelled') {
        throw new AppError(409, 'INVALID_STATE', 'Cancelled lessons cannot exchange signals');
      }
      if (
        !isWithinClassroomWindow(
          new Date(lesson.starts_at),
          new Date(lesson.ends_at),
          now,
          lesson.role,
        )
      ) {
        throw new AppError(
          409,
          'CLASSROOM_NOT_OPEN_YET',
          lesson.role === 'student'
            ? 'Classroom has closed 30 minutes after the lesson ended'
            : 'Classroom is only open from 15 minutes before start until 30 minutes after end',
        );
      }
      return lesson;
    });

    const sentAt = now.toISOString();
    const recipientConnected = this.realtime
      ? this.realtime.listenerCount(ctx.otherUserId) > 0
      : false;
    if (this.realtime) {
      await this.realtime.publishAfterCommit(ctx.otherUserId, 'classroom.signal', {
        lesson_id: ctx.id,
        kind: input.kind,
        payload: input.payload,
        from_user_id: actor.id,
        from_role: ctx.role,
        sent_at: sentAt,
      });
    }

    return {
      delivered: true,
      recipient_connected: recipientConnected,
      sent_at: sentAt,
    };
  }

  async recordPresence(
    actor: Actor,
    lessonId: string,
    input: z.infer<typeof classroomPresenceInput>,
  ): Promise<z.infer<typeof classroomPresenceOutput>> {
    const now = this.clock.now();
    const eventType: ClassroomParticipantEventType =
      input.action === 'join' ? 'joined' : input.action === 'leave' ? 'left' : 'heartbeat';

    const result = await this.db.transaction(async (tx) => {
      const lesson = await this.authorizeParticipant(tx, actor, lessonId);
      if (lesson.status === 'cancelled') {
        throw new AppError(
          409,
          'INVALID_STATE',
          'Cancelled lessons cannot record classroom presence',
        );
      }
      const startsAt = new Date(lesson.starts_at);
      const endsAt = new Date(lesson.ends_at);
      if (
        input.action !== 'leave' &&
        !isWithinClassroomWindow(startsAt, endsAt, now, lesson.role)
      ) {
        throw new AppError(
          409,
          'CLASSROOM_NOT_OPEN_YET',
          lesson.role === 'student'
            ? 'Classroom has closed 30 minutes after the lesson ended'
            : 'Classroom is only open from 15 minutes before start until 30 minutes after end',
        );
      }

      const session = await this.ensureSession(tx, lesson.id, now);
      const attendanceOpenAtMs = startsAt.getTime() - CLASSROOM_OPEN_BEFORE_MS;
      const isEarlyPreview = now.getTime() < attendanceOpenAtMs;

      let totalPresentSeconds = 0;
      if (!isEarlyPreview) {
        let effectiveEventType = eventType;
        if (effectiveEventType === 'heartbeat') {
          const latestForActor = (
            await tx.query<{ event_type: ClassroomParticipantEventType }>(
              `SELECT event_type
               FROM lesson_participant_events
               WHERE lesson_id = $1 AND user_id = $2 AND occurred_at >= $3
               ORDER BY occurred_at DESC, id DESC
               LIMIT 1`,
              [lesson.id, actor.id, new Date(attendanceOpenAtMs)],
            )
          ).rows[0];
          if (!latestForActor || latestForActor.event_type === 'left') {
            effectiveEventType = 'joined';
          }
        }

        await tx.query(
          `INSERT INTO lesson_participant_events
             (lesson_id, user_id, role, event_type, occurred_at, media_state_json)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
          [
            lesson.id,
            actor.id,
            lesson.role,
            effectiveEventType,
            now,
            input.media ? JSON.stringify(input.media) : null,
          ],
        );

        const events = (
          await tx.query<ParticipantEventRow>(
            `SELECT id, user_id, role, event_type, occurred_at
             FROM lesson_participant_events
             WHERE lesson_id = $1
             ORDER BY occurred_at ASC, id ASC`,
            [lesson.id],
          )
        ).rows;
        const summary = summarizeAttendanceEvents(events, { startsAt, endsAt });
        totalPresentSeconds = summary[lesson.role].total_present_seconds;
        const durationSeconds = Math.max(
          summary.student.total_present_seconds,
          summary.teacher.total_present_seconds,
        );
        await tx.query(
          `UPDATE lesson_classroom_sessions
           SET duration_seconds = GREATEST(COALESCE(duration_seconds, 0), $2),
               updated_at = $3
           WHERE id = $1`,
          [session.id, durationSeconds, now],
        );
      }

      const peerConnected = await this.isPeerRecentlyConnected(
        tx,
        lesson.id,
        lesson.otherUserId,
        now,
      );

      return {
        otherUserId: lesson.otherUserId,
        response: {
          session_id: session.id,
          lesson_id: lesson.id,
          action: input.action,
          role: lesson.role,
          peer_connected: peerConnected,
          total_present_seconds: totalPresentSeconds,
          occurred_at: now.toISOString(),
        } satisfies z.infer<typeof classroomPresenceOutput>,
      };
    });

    if (this.realtime) {
      await this.realtime.publishAfterCommit(result.otherUserId, 'classroom.peer', {
        lesson_id: result.response.lesson_id,
        user_id: actor.id,
        role: result.response.role,
        action: input.action,
        media: input.media ?? null,
        occurred_at: result.response.occurred_at,
      });
    }

    return result.response;
  }

  async getScratchpad(
    actor: Actor,
    lessonId: string,
  ): Promise<z.infer<typeof classroomScratchpadOutput>> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const row = (
        await tx.query<ScratchpadRow>(
          `SELECT lesson_id, shared_notes, vocab_items_json, version, updated_by, updated_at
           FROM lesson_classroom_scratchpads
           WHERE lesson_id = $1`,
          [lesson.id],
        )
      ).rows[0];
      if (!row) {
        return {
          lesson_id: lesson.id,
          shared_notes: '',
          vocab_items: [],
          version: 0,
          updated_by: null,
          updated_at: null,
        };
      }
      return {
        lesson_id: row.lesson_id,
        shared_notes: row.shared_notes,
        vocab_items: normalizeVocabItems(row.vocab_items_json),
        version: row.version,
        updated_by: row.updated_by,
        updated_at: new Date(row.updated_at).toISOString(),
      };
    });
  }

  async putScratchpad(
    actor: Actor,
    lessonId: string,
    input: z.infer<typeof classroomScratchpadPutInput>,
  ): Promise<z.infer<typeof classroomScratchpadOutput>> {
    const now = this.clock.now();
    const vocabJson = JSON.stringify(input.vocab_items);
    const saved = await this.db.transaction(async (tx) => {
      const lesson = await this.authorizeParticipant(tx, actor, lessonId);
      if (lesson.status !== 'scheduled') {
        throw new AppError(
          409,
          'INVALID_STATE',
          lesson.status === 'cancelled'
            ? 'Cancelled lessons cannot edit scratchpad'
            : 'Completed or closed lessons cannot edit scratchpad',
        );
      }
      const existing = (
        await tx.query<ScratchpadRow>(
          `SELECT lesson_id, shared_notes, vocab_items_json, version, updated_by, updated_at
           FROM lesson_classroom_scratchpads
           WHERE lesson_id = $1
           FOR UPDATE`,
          [lesson.id],
        )
      ).rows[0];
      checkVersion(existing?.version ?? 0, input.version);

      const row = existing
        ? required(
            (
              await tx.query<ScratchpadRow>(
                `UPDATE lesson_classroom_scratchpads
                 SET shared_notes = $2,
                     vocab_items_json = $3::jsonb,
                     version = version + 1,
                     updated_by = $4,
                     updated_at = $5
                 WHERE lesson_id = $1
                 RETURNING lesson_id, shared_notes, vocab_items_json, version, updated_by, updated_at`,
                [lesson.id, input.shared_notes, vocabJson, actor.id, now],
              )
            ).rows[0],
          )
        : required(
            (
              await tx.query<ScratchpadRow>(
                `INSERT INTO lesson_classroom_scratchpads
                   (lesson_id, shared_notes, vocab_items_json, version, updated_by, created_at, updated_at)
                 VALUES ($1, $2, $3::jsonb, 1, $4, $5, $5)
                 RETURNING lesson_id, shared_notes, vocab_items_json, version, updated_by, updated_at`,
                [lesson.id, input.shared_notes, vocabJson, actor.id, now],
              )
            ).rows[0],
          );

      return {
        otherUserId: lesson.otherUserId,
        output: {
          lesson_id: row.lesson_id,
          shared_notes: row.shared_notes,
          vocab_items: normalizeVocabItems(row.vocab_items_json),
          version: row.version,
          updated_by: row.updated_by,
          updated_at: new Date(row.updated_at).toISOString(),
        } satisfies z.infer<typeof classroomScratchpadOutput>,
      };
    });

    if (this.realtime) {
      await this.realtime.publishAfterCommit(saved.otherUserId, 'classroom.scratchpad', {
        lesson_id: saved.output.lesson_id,
        shared_notes: saved.output.shared_notes,
        vocab_items: saved.output.vocab_items,
        version: saved.output.version,
        updated_by: saved.output.updated_by,
        updated_at: saved.output.updated_at,
      });
    }

    return saved.output;
  }

  async getWhiteboard(
    actor: Actor,
    lessonId: string,
  ): Promise<z.infer<typeof classroomWhiteboardOutput>> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read');
      const row = (
        await tx.query<WhiteboardRow>(
          `SELECT lesson_id, strokes_json, texts_json, version, updated_by, updated_at
           FROM lesson_classroom_whiteboards
           WHERE lesson_id = $1`,
          [lesson.id],
        )
      ).rows[0];
      if (!row) {
        return {
          lesson_id: lesson.id,
          strokes: [],
          texts: [],
          version: 0,
          updated_by: null,
          updated_at: null,
        };
      }
      return {
        lesson_id: row.lesson_id,
        strokes: normalizeWhiteboardStrokes(row.strokes_json),
        texts: normalizeWhiteboardTexts(row.texts_json),
        version: row.version,
        updated_by: row.updated_by,
        updated_at: new Date(row.updated_at).toISOString(),
      };
    });
  }

  async putWhiteboard(
    actor: Actor,
    lessonId: string,
    input: z.infer<typeof classroomWhiteboardPutInput>,
  ): Promise<z.infer<typeof classroomWhiteboardOutput>> {
    const now = this.clock.now();
    const strokesJson = JSON.stringify(input.strokes);
    const textsJson = JSON.stringify(input.texts);
    if (
      Buffer.byteLength(strokesJson, 'utf8') + Buffer.byteLength(textsJson, 'utf8') >
      MAX_WHITEBOARD_PAYLOAD_BYTES
    ) {
      throw new AppError(422, 'VALIDATION_FAILED', 'Whiteboard payload exceeds maximum size');
    }

    const saved = await this.db.transaction(async (tx) => {
      const lesson = await this.authorizeParticipant(tx, actor, lessonId);
      if (lesson.status !== 'scheduled') {
        throw new AppError(
          409,
          'INVALID_STATE',
          lesson.status === 'cancelled'
            ? 'Cancelled lessons cannot edit whiteboard'
            : 'Completed or closed lessons cannot edit whiteboard',
        );
      }
      const existing = (
        await tx.query<WhiteboardRow>(
          `SELECT lesson_id, strokes_json, texts_json, version, updated_by, updated_at
           FROM lesson_classroom_whiteboards
           WHERE lesson_id = $1
           FOR UPDATE`,
          [lesson.id],
        )
      ).rows[0];
      checkVersion(existing?.version ?? 0, input.version);

      let row: WhiteboardRow;
      if (existing) {
        row = required(
          (
            await tx.query<WhiteboardRow>(
              `UPDATE lesson_classroom_whiteboards
               SET strokes_json = $2::jsonb,
                   texts_json = $3::jsonb,
                   version = version + 1,
                   updated_by = $4,
                   updated_at = $5
               WHERE lesson_id = $1
               RETURNING lesson_id, strokes_json, texts_json, version, updated_by, updated_at`,
              [lesson.id, strokesJson, textsJson, actor.id, now],
            )
          ).rows[0],
        );
      } else {
        const inserted = (
          await tx.query<WhiteboardRow>(
            `INSERT INTO lesson_classroom_whiteboards
               (lesson_id, strokes_json, texts_json, version, updated_by, created_at, updated_at)
             VALUES ($1, $2::jsonb, $3::jsonb, 1, $4, $5, $5)
             ON CONFLICT (lesson_id) DO NOTHING
             RETURNING lesson_id, strokes_json, texts_json, version, updated_by, updated_at`,
            [lesson.id, strokesJson, textsJson, actor.id, now],
          )
        ).rows[0];
        if (!inserted) {
          throw new AppError(409, 'VERSION_CONFLICT');
        }
        row = inserted;
      }

      return {
        studentId: lesson.student_id,
        teacherId: lesson.teacher_id,
        output: {
          lesson_id: row.lesson_id,
          strokes: normalizeWhiteboardStrokes(row.strokes_json),
          texts: normalizeWhiteboardTexts(row.texts_json),
          version: row.version,
          updated_by: row.updated_by,
          updated_at: new Date(row.updated_at).toISOString(),
        } satisfies z.infer<typeof classroomWhiteboardOutput>,
      };
    });

    if (this.realtime) {
      const recipients = [...new Set([saved.studentId, saved.teacherId])];
      for (const userId of recipients) {
        await this.realtime.publishAfterCommit(userId, 'classroom.whiteboard', {
          lesson_id: saved.output.lesson_id,
          strokes: saved.output.strokes,
          texts: saved.output.texts,
          version: saved.output.version,
          updated_by: saved.output.updated_by,
          updated_at: saved.output.updated_at,
        });
      }
    }

    return saved.output;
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

  async downloadRecordingContent(actor: Actor, lessonId: string, rangeHeader?: string) {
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

    const object = await this.storage.getObjectRange(r2Key, rangeHeader);
    return {
      status: object.status,
      body: object.body,
      contentType: object.contentType,
      sizeBytes: object.body.length,
      totalBytes: object.totalBytes,
      start: object.start,
      end: object.end,
    };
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

      const attendanceOpenAtMs = new Date(lesson.starts_at).getTime() - CLASSROOM_OPEN_BEFORE_MS;
      const visibleAttendanceEvents = Number.isFinite(attendanceOpenAtMs)
        ? events.filter((ev) => new Date(ev.occurred_at).getTime() >= attendanceOpenAtMs)
        : events;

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
        summary: summarizeAttendanceEvents(events, {
          startsAt: lesson.starts_at,
          endsAt: lesson.ends_at,
        }),
        events: visibleAttendanceEvents.map((ev) => ({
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
