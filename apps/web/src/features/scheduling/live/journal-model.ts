import { boolean, list, nullableString, number, record, string } from '@/lib/http/response';
import { member } from './scheduling-model';

export const sourceKinds = ['criterion', 'error', 'assignment'] as const;
export type SourceKind = (typeof sourceKinds)[number];
export const sourceLabels: Record<SourceKind, string> = {
  criterion: 'Tiêu chí mục tiêu',
  error: 'Lỗi cần luyện',
  assignment: 'Bài tập',
};
function positive(value: unknown) {
  const result = number(value);
  if (!Number.isSafeInteger(result) || result < 1) throw new Error('Phiên bản phiếu không hợp lệ.');
  return result;
}
function instant(value: unknown) {
  const result = string(value);
  if (!Number.isFinite(Date.parse(result))) throw new Error('Thời điểm phiếu không hợp lệ.');
  return result;
}
function lessonId(value: unknown, expected: string) {
  if (string(value) !== expected) throw new Error('Phiếu không thuộc buổi học đang xem.');
  return expected;
}
export function parseSource(input: unknown) {
  const row = record(input);
  return {
    kind: member(row['kind'], sourceKinds),
    id: string(row['id']),
    version: positive(row['version']),
    label: string(row['label']),
    isCurrent: boolean(row['is_current']),
  };
}
export type JournalSource = ReturnType<typeof parseSource>;
function sources(input: unknown) {
  const result = list(input).map(parseSource);
  if (result.length > 3 || new Set(result.map((source) => source.kind)).size !== result.length)
    throw new Error('Nguồn agenda không hợp lệ.');
  return result;
}
function preparation(input: unknown, expected: string) {
  const row = record(input);
  return {
    id: string(row['id']),
    lessonId: lessonId(row['lesson_id'], expected),
    version: positive(row['version']),
    createdAt: instant(row['created_at']),
    needsHelpWith: string(row['needs_help_with']),
    desiredOutcome: string(row['desired_outcome']),
  };
}
function agenda(input: unknown, expected: string) {
  const row = record(input);
  return {
    id: string(row['id']),
    lessonId: lessonId(row['lesson_id'], expected),
    version: positive(row['version']),
    createdAt: instant(row['created_at']),
    focus: string(row['focus']),
    preparationVersion:
      row['preparation_version'] === null ? null : positive(row['preparation_version']),
    sources: sources(row['sources']),
  };
}
export function parseJournal(input: unknown, expected: string) {
  const row = record(input);
  lessonId(row['lesson_id'], expected);
  const actions = list(row['follow_up_actions']).map((input) => {
    const action = record(input);
    return {
      id: string(action['id']),
      lessonId: lessonId(action['lesson_id'], expected),
      sequence: positive(action['sequence_no']),
      ownerRole: member(action['owner_role'], ['student', 'teacher'] as const),
      assigneeId: string(action['assignee_id']),
      task: string(action['task']),
      dueAt: instant(action['due_at']),
      status: member(action['status'], ['open', 'completed', 'cancelled'] as const),
      result: nullableString(action['result_text']),
      reason: nullableString(action['cancellation_reason']),
      version: positive(action['version']),
      closedAt: action['closed_at'] === null ? null : instant(action['closed_at']),
      overdue: boolean(action['overdue']),
      canComplete: boolean(action['can_complete']),
      canCancel: boolean(action['can_cancel']),
    };
  });
  if (
    actions.length > 10 ||
    actions.some((action) => action.sequence > 10) ||
    new Set(actions.map((action) => action.id)).size !== actions.length
  )
    throw new Error('Danh sách việc tiếp theo không hợp lệ.');
  return {
    preparation: row['preparation'] === null ? null : preparation(row['preparation'], expected),
    agenda: row['agenda'] === null ? null : agenda(row['agenda'], expected),
    preparationUsed:
      row['preparation_used'] === null ? null : preparation(row['preparation_used'], expected),
    preparationChanged: boolean(row['preparation_changed']),
    actions,
    canPrepare: boolean(row['can_prepare']),
    canSetAgenda: boolean(row['can_set_agenda']),
    canCreateFollowUp: boolean(row['can_create_follow_up']),
    canLinkLearningSources: boolean(row['can_link_learning_sources']),
    serverTime: instant(row['server_time']),
  };
}
export type Journal = ReturnType<typeof parseJournal>;
export type FollowUp = Journal['actions'][number];
export function parseSourcePage(input: unknown, kind: SourceKind) {
  const row = record(input),
    items = list(row['items']).map(parseSource);
  if (items.length > 20 || items.some((item) => item.kind !== kind))
    throw new Error('Danh sách nguồn không hợp lệ.');
  return { items, nextCursor: nullableString(row['next_cursor']) };
}
export function parseRevisionPage(
  input: unknown,
  expected: string,
  kind: 'preparation' | 'agenda',
) {
  const row = record(input),
    items = list(row['items']).map((input) => {
      const item = record(input);
      if (item['kind'] !== kind) throw new Error('Loại lịch sử phiếu không hợp lệ.');
      return kind === 'preparation'
        ? { kind: 'preparation' as const, ...preparation(input, expected) }
        : { kind: 'agenda' as const, ...agenda(input, expected) };
    });
  if (items.length > 20) throw new Error('Trang lịch sử phiếu quá lớn.');
  return { items, nextCursor: nullableString(row['next_cursor']) };
}
