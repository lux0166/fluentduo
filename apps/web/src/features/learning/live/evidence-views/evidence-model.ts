import type { paths } from '@fluentduo/contracts';
import { boolean, list, nullableString, number, record, string } from '@/lib/http/response';

type ProgressWire =
  paths['/api/v1/enrollments/{id}/progress']['get']['responses'][200]['content']['application/json'];
type HistoryWire =
  paths['/api/v1/enrollments/{id}/learning-history']['get']['responses'][200]['content']['application/json'];
export type Skill = ProgressWire['skills'][number]['skill'];
export type HistoryEntity = HistoryWire['items'][number]['entity_type'];
export type HistoryAction = HistoryWire['items'][number]['action'];

export const skillLabels: Record<Skill, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};
export const entityLabels: Record<HistoryEntity, string> = {
  lesson: 'Buổi học',
  learning_plan: 'Lộ trình',
  assessment: 'Đánh giá',
  assignment: 'Bài tập',
  submission: 'Bài nộp',
};
export const actionLabels: Record<HistoryAction, string> = {
  'learning_plan.created': 'Tạo lộ trình',
  'learning_plan.updated': 'Sửa lộ trình nháp',
  'learning_plan.published': 'Công bố lộ trình',
  'learning_plan.retired': 'Lưu phiên bản lộ trình cũ',
  'learning_plan.stage_progress_updated': 'Cập nhật tiến độ chặng',
  'learning_plan.adapted': 'Tạo lộ trình điều chỉnh',
  'learning_plan.criteria_updated': 'Cập nhật tiêu chí',
  'learning_plan.observed': 'Ghi nhận năng lực',
  'learning_plan.recommendation_decided': 'Duyệt hoặc từ chối đề xuất',
  'learning_plan.criterion_confirmed': 'Xác nhận đạt tiêu chí',
  'learning_plan.improvement_started': 'Mở đợt cải thiện',
  'learning_plan.reassessment_released': 'Giao bài tái đánh giá',
  'learning_plan.improvement_concluded': 'Kết luận đợt cải thiện',
  'learning_plan.improvement_cancelled': 'Hủy đợt cải thiện',
  'assessment.created': 'Tạo đánh giá nháp',
  'assessment.updated': 'Sửa đánh giá nháp',
  'assessment.published': 'Công bố đánh giá',
  'assessment.correction_created': 'Tạo bản đính chính đánh giá',
  'assignment.created': 'Giao bài tập',
  'submission.updated': 'Lưu bài nộp',
  'submission.reviewed': 'Chấm bài nộp',
  'lesson.booked': 'Đặt buổi học',
  'lesson.cancelled': 'Hủy buổi học',
  'lesson.completed': 'Hoàn thành buổi học',
  'lesson.meeting_updated': 'Cập nhật phòng học',
  'lesson_note.updated': 'Cập nhật nhận xét buổi học',
  'lesson_note.completed': 'Lưu nhận xét khi hoàn thành buổi học',
  'lesson_preparation.created': 'Lưu chuẩn bị buổi học',
  'lesson_agenda.created': 'Chốt nội dung buổi học',
  'lesson_follow_up.created': 'Giao việc tiếp theo',
  'lesson_follow_up.completed': 'Hoàn thành việc tiếp theo',
  'lesson_follow_up.cancelled': 'Hủy việc tiếp theo',
};
function member<T extends string>(input: unknown, allowed: readonly T[]): T {
  for (const value of allowed) if (input === value) return value;
  throw new Error('Dữ liệu học tập không hợp lệ.');
}
function instant(input: unknown) {
  const value = string(input);
  if (!Number.isFinite(Date.parse(value))) throw new Error('Thời điểm học tập không hợp lệ.');
  return value;
}
function count(input: unknown) {
  const value = number(input);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Số liệu học tập không hợp lệ.');
  return value;
}
function score(input: unknown): number | null {
  if (input === null) return null;
  const value = number(input);
  if (value < 0 || value > 100) throw new Error('Điểm đánh giá không hợp lệ.');
  return value;
}
function measurement(input: unknown) {
  if (input === null) return null;
  const row = record(input);
  return { id: string(row['id']), assessedAt: instant(row['assessed_at']) };
}
export function parseProgress(input: unknown) {
  const row = record(input),
    lessons = record(row['lessons']),
    assignments = record(row['assignments']);
  const skills = list(row['skills']).map((input) => {
    const value = record(input);
    const delta = value['delta'] === null ? null : number(value['delta']);
    if (delta !== null && (delta < -100 || delta > 100))
      throw new Error('Chênh lệch điểm không hợp lệ.');
    return {
      skill: member(value['skill'], ['listening', 'speaking', 'reading', 'writing'] as const),
      baseline: score(value['baseline']),
      latest: score(value['latest']),
      delta,
    };
  });
  if (skills.length !== 4 || new Set(skills.map((skill) => skill.skill)).size !== 4)
    throw new Error('Thiếu dữ liệu bốn kỹ năng.');
  return {
    enrollmentId: string(row['enrollment_id']),
    rubric: string(row['rubric_version']),
    baseline: measurement(row['baseline']),
    latest: measurement(row['latest']),
    comparisonAvailable: boolean(row['comparison_available']),
    skills,
    completed: count(lessons['completed']),
    assigned: count(assignments['assigned']),
    submitted: count(assignments['submitted']),
    reviewed: count(assignments['reviewed']),
  };
}
function optionalString(row: Record<string, unknown>, key: string) {
  return row[key] === undefined ? undefined : string(row[key]);
}
function optionalNumber(row: Record<string, unknown>, key: string) {
  return row[key] === undefined ? undefined : number(row[key]);
}
export function parseLearningHistory(input: unknown) {
  const page = record(input);
  return {
    nextCursor: nullableString(page['next_cursor']),
    items: list(page['items']).map((input) => {
      const row = record(input),
        metadata = record(row['safe_metadata']);
      return {
        id: string(row['id']),
        actorId: nullableString(row['actor_id']),
        actorName: nullableString(row['actor_display_name']),
        action: member(row['action'], Object.keys(actionLabels) as HistoryAction[]),
        entityType: member(row['entity_type'], Object.keys(entityLabels) as HistoryEntity[]),
        entityId: string(row['entity_id']),
        createdAt: instant(row['created_at']),
        metadata: {
          reason: optionalString(metadata, 'reason'),
          version: optionalNumber(metadata, 'version'),
          previousVersion: optionalNumber(metadata, 'previous_version'),
          revision: optionalNumber(metadata, 'revision'),
          actionId: optionalString(metadata, 'action_id'),
          preparationVersion:
            metadata['preparation_version'] === null
              ? null
              : optionalNumber(metadata, 'preparation_version'),
          ownerRole:
            metadata['owner_role'] === undefined
              ? undefined
              : member(metadata['owner_role'], ['student', 'teacher'] as const),
          followUpStatus:
            metadata['follow_up_status'] === undefined
              ? undefined
              : member(metadata['follow_up_status'], ['open', 'completed', 'cancelled'] as const),
          previousScore:
            metadata['previous_score'] === undefined
              ? undefined
              : score(metadata['previous_score']),
          newScore: metadata['new_score'] === undefined ? undefined : score(metadata['new_score']),
          attendance:
            metadata['attendance'] === undefined
              ? undefined
              : member(metadata['attendance'], ['attended', 'no_show'] as const),
          policy:
            metadata['policy'] === undefined
              ? undefined
              : member(metadata['policy'], ['refundable', 'late'] as const),
          status:
            metadata['status'] === undefined
              ? undefined
              : member(metadata['status'], ['not_started', 'in_progress', 'completed'] as const),
          previousStatus:
            metadata['previous_status'] === undefined
              ? undefined
              : member(metadata['previous_status'], [
                  'not_started',
                  'in_progress',
                  'completed',
                ] as const),
          shiftDays: optionalNumber(metadata, 'shift_days'),
        },
      };
    }),
  };
}
export const dateTime = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
export const displayScore = (value: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value);
export const vietnamDate = (value = new Date()) =>
  new Date(value.getTime() + 7 * 3600000).toISOString().slice(0, 10);
