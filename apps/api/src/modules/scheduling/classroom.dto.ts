import { z } from 'zod';
import { id, instant } from '../../bootstrap/input';

export const classroomProviderSchema = z.enum(['webrtc_p2p', 'livekit', 'daily']);
export const classroomRecordingStatusSchema = z.enum([
  'none',
  'recording',
  'processing',
  'ready',
  'failed',
]);

export const classroomIceServerOutput = z
  .object({
    urls: z.union([z.string(), z.array(z.string())]),
    username: z.string().optional(),
    credential: z.string().optional(),
  })
  .strict();

export const classroomTokenOutput = z
  .object({
    mode: classroomProviderSchema,
    provider: classroomProviderSchema,
    session_id: id,
    room_id: z.string(),
    participant_role: z.enum(['student', 'teacher']),
    ice_servers: z.array(classroomIceServerOutput),
    peer_connected: z.boolean(),
    room_url: z.string().nullable(),
    token: z.string().nullable(),
    expires_at: instant,
  })
  .strict();

export const classroomSignalInput = z
  .object({
    kind: z.enum(['offer', 'answer', 'ice', 'renegotiate', 'media_state']),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();

export const classroomSignalOutput = z
  .object({
    delivered: z.boolean(),
    recipient_connected: z.boolean(),
    sent_at: instant,
  })
  .strict();

export const classroomPresenceInput = z
  .object({
    action: z.enum(['join', 'heartbeat', 'leave']),
    media: z
      .object({
        audio: z.boolean().optional(),
        video: z.boolean().optional(),
        screen: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const classroomPresenceOutput = z
  .object({
    session_id: id,
    lesson_id: id,
    action: z.enum(['join', 'heartbeat', 'leave']),
    role: z.enum(['student', 'teacher']),
    peer_connected: z.boolean(),
    total_present_seconds: z.number().int().min(0),
    occurred_at: instant,
  })
  .strict();

export const classroomVocabItemSchema = z
  .object({
    term: z.string().trim().min(1).max(200),
    meaning: z.string().trim().max(500).optional(),
    example: z.string().trim().max(1000).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const classroomScratchpadPutInput = z
  .object({
    shared_notes: z.string().max(20000),
    vocab_items: z.array(classroomVocabItemSchema).max(200),
    version: z.number().int().min(0),
  })
  .strict();

export const classroomScratchpadOutput = z
  .object({
    lesson_id: id,
    shared_notes: z.string(),
    vocab_items: z.array(classroomVocabItemSchema),
    version: z.number().int().min(0),
    updated_by: id.nullable(),
    updated_at: instant.nullable(),
  })
  .strict();

export const whiteboardToolSchema = z.enum(['pen', 'highlighter', 'line', 'arrow', 'rect']);

export const whiteboardHexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const whiteboardPointSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  })
  .strict();

export const whiteboardStrokeSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    tool: whiteboardToolSchema,
    color: whiteboardHexColorSchema,
    width: z.number().min(1).max(24),
    points: z.array(whiteboardPointSchema).min(1).max(1000),
  })
  .strict();

export const whiteboardTextSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    text: z.string().trim().min(1).max(500),
    color: whiteboardHexColorSchema,
    font_size: z.number().min(10).max(48),
  })
  .strict();

export const classroomWhiteboardPutInput = z
  .object({
    strokes: z.array(whiteboardStrokeSchema).max(500),
    texts: z.array(whiteboardTextSchema).max(100),
    version: z.number().int().min(0),
  })
  .strict();

export const classroomWhiteboardOutput = z
  .object({
    lesson_id: id,
    strokes: z.array(whiteboardStrokeSchema),
    texts: z.array(whiteboardTextSchema),
    version: z.number().int().min(0),
    updated_by: id.nullable(),
    updated_at: instant.nullable(),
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
    event_type: z.enum(['joined', 'left', 'heartbeat']),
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
