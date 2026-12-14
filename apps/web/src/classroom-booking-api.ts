import { request, requestFormData } from './api';
import type { Input, Output } from './api';
import { dateKeyInTimezone, getUserTimezone } from './dates';

export type ClassroomTokenResponse = Output<'/api/v1/lessons/{id}/classroom/token', 'post'>;
export type ClassroomSignalBody = Input<'/api/v1/lessons/{id}/classroom/signal'>;
export type ClassroomSignalResponse = Output<'/api/v1/lessons/{id}/classroom/signal', 'post'>;
export type ClassroomPresenceBody = Input<'/api/v1/lessons/{id}/classroom/presence'>;
export type ClassroomPresenceResponse = Output<'/api/v1/lessons/{id}/classroom/presence', 'post'>;
export type ClassroomScratchpadResponse = Output<'/api/v1/lessons/{id}/classroom/scratchpad'>;
export type ClassroomScratchpadPutBody = Input<'/api/v1/lessons/{id}/classroom/scratchpad', 'put'>;
export type ClassroomWhiteboardResponse = Output<'/api/v1/lessons/{id}/classroom/whiteboard'>;
export type ClassroomWhiteboardPutBody = Input<'/api/v1/lessons/{id}/classroom/whiteboard', 'put'>;
export type ClassroomWhiteboardStroke = ClassroomWhiteboardResponse['strokes'][number];
export type ClassroomWhiteboardText = ClassroomWhiteboardResponse['texts'][number];
export type ClassroomWhiteboardPoint = ClassroomWhiteboardStroke['points'][number];
export type ClassroomWhiteboardStrokeTool = ClassroomWhiteboardStroke['tool'];
export type ClassroomAttendanceLogResponse = Output<'/api/v1/lessons/{id}/attendance-log'>;
export type LessonAttendanceLogResponse = ClassroomAttendanceLogResponse;
export type LessonAttendanceEvent = ClassroomAttendanceLogResponse['events'][number];

export type ChatUnreadCountResponse = Output<'/api/v1/chat/unread-count'>;
export type ChatUploadedAttachmentResponse = Output<
  '/api/v1/chat/threads/{id}/attachments',
  'post',
  201
>;
export type LearningAttachmentView = ChatUploadedAttachmentResponse;

export type PublicTeacherAvailabilityPreviewResponse =
  Output<'/api/v1/public/teachers/{id}/availability-preview'>;
export type PublicTeacherReviewsResponse = Output<'/api/v1/public/teachers/{id}/reviews'>;
export type PublicTeacherReviewItem = PublicTeacherReviewsResponse['items'][number];

export type StudentCalendarFeedTokenResponse = Output<'/api/v1/student/calendar-feed-token'>;
export type StudentCalendarFeedResponse = StudentCalendarFeedTokenResponse;

export type EnrollmentHandoffNotesPage = Output<'/api/v1/enrollments/{id}/handoff-notes'>;
export type EnrollmentHandoffNoteItem = EnrollmentHandoffNotesPage['items'][number];
export type EnrollmentHandoffNote = EnrollmentHandoffNoteItem;
export type HandoffNoteKind = EnrollmentHandoffNoteItem['handoff_kind'];
export type CreateEnrollmentHandoffNoteBody = Input<'/api/v1/enrollments/{id}/handoff-notes'>;
export type CreateEnrollmentHandoffNoteResponse = Output<
  '/api/v1/enrollments/{id}/handoff-notes',
  'post',
  201
>;

export interface GroupedPreviewDay {
  dayKey: string;
  slots: Array<{ starts_at: string; ends_at: string }>;
}

export function groupPreviewSlotsByDay(
  slots: readonly { starts_at: string; ends_at: string }[],
  tz: string = getUserTimezone(),
): GroupedPreviewDay[] {
  const sorted = [...slots].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const byDay = new Map<string, Array<{ starts_at: string; ends_at: string }>>();
  for (const slot of sorted) {
    if (!Number.isFinite(Date.parse(slot.starts_at))) continue;
    const key = dateKeyInTimezone(slot.starts_at, tz);
    const bucket = byDay.get(key);
    if (bucket) bucket.push({ starts_at: slot.starts_at, ends_at: slot.ends_at });
    else byDay.set(key, [{ starts_at: slot.starts_at, ends_at: slot.ends_at }]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dayKey, daySlots]) => ({ dayKey, slots: daySlots }));
}

export function issueClassroomToken(lessonId: string, signal?: AbortSignal) {
  return request<ClassroomTokenResponse>(
    `/lessons/${encodeURIComponent(lessonId)}/classroom/token`,
    { method: 'POST', ...(signal && { signal }) },
  );
}

export function sendClassroomSignal(
  lessonId: string,
  body: ClassroomSignalBody,
  signal?: AbortSignal,
) {
  return request<ClassroomSignalResponse>(
    `/lessons/${encodeURIComponent(lessonId)}/classroom/signal`,
    { method: 'POST', body, ...(signal && { signal }) },
  );
}

export function recordClassroomPresence(
  lessonId: string,
  body: ClassroomPresenceBody,
  signal?: AbortSignal,
) {
  return request<ClassroomPresenceResponse>(
    `/lessons/${encodeURIComponent(lessonId)}/classroom/presence`,
    { method: 'POST', body, ...(signal && { signal }) },
  );
}

export function getClassroomScratchpad(lessonId: string, signal?: AbortSignal) {
  return request<ClassroomScratchpadResponse>(
    `/lessons/${encodeURIComponent(lessonId)}/classroom/scratchpad`,
    { ...(signal && { signal }) },
  );
}

export function putClassroomScratchpad(
  lessonId: string,
  body: ClassroomScratchpadPutBody,
  signal?: AbortSignal,
) {
  return request<ClassroomScratchpadResponse>(
    `/lessons/${encodeURIComponent(lessonId)}/classroom/scratchpad`,
    { method: 'PUT', body, ...(signal && { signal }) },
  );
}

export function getClassroomWhiteboard(lessonId: string, signal?: AbortSignal) {
  return request<ClassroomWhiteboardResponse>(
    `/lessons/${encodeURIComponent(lessonId)}/classroom/whiteboard`,
    { ...(signal && { signal }) },
  );
}

export function putClassroomWhiteboard(
  lessonId: string,
  body: ClassroomWhiteboardPutBody,
  signal?: AbortSignal,
) {
  return request<ClassroomWhiteboardResponse>(
    `/lessons/${encodeURIComponent(lessonId)}/classroom/whiteboard`,
    { method: 'PUT', body, ...(signal && { signal }) },
  );
}

export function getLessonAttendanceLog(lessonId: string, signal?: AbortSignal) {
  return request<ClassroomAttendanceLogResponse>(
    `/lessons/${encodeURIComponent(lessonId)}/attendance-log`,
    { ...(signal && { signal }) },
  );
}

export function getChatUnreadCount(signal?: AbortSignal) {
  return request<ChatUnreadCountResponse>('/chat/unread-count', {
    ...(signal && { signal }),
  });
}

export function uploadChatAttachment(threadId: string, file: File, signal?: AbortSignal) {
  const formData = new FormData();
  formData.append('file', file, file.name);
  return requestFormData<ChatUploadedAttachmentResponse>(
    `/chat/threads/${encodeURIComponent(threadId)}/attachments`,
    formData,
    { ...(signal && { signal }) },
  );
}

export function getPublicTeacherAvailabilityPreview(
  teacherId: string,
  days = 7,
  durationMinutes?: number,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ days: String(days) });
  if (durationMinutes !== undefined) {
    query.set('duration_minutes', String(durationMinutes));
  }
  return request<PublicTeacherAvailabilityPreviewResponse>(
    `/public/teachers/${encodeURIComponent(teacherId)}/availability-preview?${query.toString()}`,
    { ...(signal && { signal }) },
  );
}

export function getPublicTeacherReviews(
  teacherId: string,
  params: { limit?: number; cursor?: string } = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ limit: String(params.limit ?? 10) });
  if (params.cursor) query.set('cursor', params.cursor);
  return request<PublicTeacherReviewsResponse>(
    `/public/teachers/${encodeURIComponent(teacherId)}/reviews?${query.toString()}`,
    { ...(signal && { signal }) },
  );
}

export function getStudentCalendarFeedToken(signal?: AbortSignal) {
  return request<StudentCalendarFeedTokenResponse>('/student/calendar-feed-token', {
    ...(signal && { signal }),
  });
}

export function rotateStudentCalendarFeedToken(signal?: AbortSignal) {
  return request<StudentCalendarFeedTokenResponse>('/student/calendar-feed-token/rotate', {
    method: 'POST',
    ...(signal && { signal }),
  });
}

export function listEnrollmentHandoffNotes(
  enrollmentId: string,
  params: { limit?: number; cursor?: string } = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ limit: String(params.limit ?? 20) });
  if (params.cursor) query.set('cursor', params.cursor);
  return request<EnrollmentHandoffNotesPage>(
    `/enrollments/${encodeURIComponent(enrollmentId)}/handoff-notes?${query.toString()}`,
    { ...(signal && { signal }) },
  );
}

export function createEnrollmentHandoffNote(
  enrollmentId: string,
  body: CreateEnrollmentHandoffNoteBody,
  idempotencyKey?: string,
  signal?: AbortSignal,
) {
  return request<CreateEnrollmentHandoffNoteResponse>(
    `/enrollments/${encodeURIComponent(enrollmentId)}/handoff-notes`,
    {
      method: 'POST',
      body,
      key: idempotencyKey ?? crypto.randomUUID(),
      ...(signal && { signal }),
    },
  );
}
