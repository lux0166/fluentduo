import { z } from 'zod';
import { id, instant } from '../../bootstrap/input';

export const classroomProviderSchema = z.enum(['livekit', 'daily']);
export const classroomRecordingStatusSchema = z.enum([
  'none',
  'recording',
  'processing',
  'ready',
  'failed',
]);

export const classroomTokenOutput = z
  .object({
    provider: classroomProviderSchema,
    room_url: z.string(),
    token: z.string(),
    expires_at: instant,
  })
  .strict();

export const classroomWebhookPayloadInput = z.record(z.string(), z.unknown());

export const classroomWebhookReceiptOutput = z
  .object({
    received: z.boolean(),
    duplicate: z.boolean(),
    event_kind: z.enum(['participant', 'recording', 'ignored']),
  })
  .strict();

export const classroomRecordingOutput = z
  .object({
    lesson_id: id,
    provider: classroomProviderSchema.nullable(),
    recording_status: classroomRecordingStatusSchema,
    duration_seconds: z.number().int().nullable(),
    stream_url: z.string().nullable(),
  })
  .strict();

export const roleAttendanceSummaryOutput = z
  .object({
    first_joined_at: instant.nullable(),
    last_left_at: instant.nullable(),
    total_present_seconds: z.number().int().min(0),
  })
  .strict();

export const participantAttendanceEventOutput = z
  .object({
    id,
    user_id: id,
    role: z.enum(['student', 'teacher']),
    event_type: z.enum(['joined', 'left']),
    occurred_at: instant,
  })
  .strict();

export const classroomAttendanceLogOutput = z
  .object({
    lesson_id: id,
    session: z
      .object({
        provider: classroomProviderSchema,
        room_name: z.string(),
        recording_status: classroomRecordingStatusSchema,
        duration_seconds: z.number().int().nullable(),
      })
      .strict()
      .nullable(),
    summary: z
      .object({
        student: roleAttendanceSummaryOutput,
        teacher: roleAttendanceSummaryOutput,
      })
      .strict(),
    events: z.array(participantAttendanceEventOutput),
  })
  .strict();
