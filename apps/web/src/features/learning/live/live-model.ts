export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Dữ liệu học tập không hợp lệ.');
  return value as Record<string, unknown>;
}
export function string(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Dữ liệu văn bản không hợp lệ.');
  return value;
}
export function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error('Dữ liệu số không hợp lệ.');
  return value;
}
export function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Dữ liệu trạng thái không hợp lệ.');
  return value;
}
export function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Danh sách không hợp lệ.');
  return value;
}
export function nullableString(value: unknown): string | null {
  return value === null ? null : string(value);
}

export interface SessionUser {
  id: SessionWire['id'];
  name: SessionWire['display_name'];
  roles: SessionWire['roles'];
  mustChangePassword: SessionWire['must_change_password'];
}
export function parseUser(input: unknown): SessionUser {
  const row = record(input);
  const roles = list(row['roles']).map((value) => {
    const role = string(value);
    if (role !== 'student' && role !== 'teacher' && role !== 'admin')
      throw new Error('Vai trò phiên không hợp lệ.');
    return role;
  });
  if (!roles.length || roles.some((role) => !['student', 'teacher', 'admin'].includes(role)))
    throw new Error('Vai trò phiên không hợp lệ.');
  return {
    id: string(row['id']),
    name: string(row['display_name']),
    roles,
    mustChangePassword: boolean(row['must_change_password']),
  };
}
export interface Enrollment {
  id: EnrollmentWire['id'];
  title: EnrollmentWire['course_title_snapshot'];
  status: EnrollmentWire['status'];
  mentorId: EnrollmentWire['mentor_id'];
  studentId: EnrollmentWire['student_id'];
}
export function parseEnrollments(input: unknown) {
  const body = record(input);
  return {
    items: list(body['items']).map((input) => {
      const row = record(input);
      return {
        id: string(row['id']),
        title: string(row['course_title_snapshot']),
        status: (() => {
          const value = string(row['status']);
          if (value !== 'active' && value !== 'paused' && value !== 'closed')
            throw new Error('Trạng thái khóa không hợp lệ.');
          return value;
        })(),
        mentorId: string(row['mentor_id']),
        studentId: string(row['student_id']),
      };
    }),
    nextCursor: nullableString(body['next_cursor']),
  };
}
export interface Observation {
  id: string;
  outcome: string;
  reason: string;
  sourceKind: string;
  sourceId: string;
  valid: boolean;
  createdAt: string;
}
export interface Criterion {
  id: string;
  code: string;
  label: string;
  state: string;
  observations: Observation[];
  achieved: boolean;
  ready: boolean;
  decisionState: string;
}
export interface Recommendation {
  id: string;
  kind: string;
  status: string;
  reason: string;
  version: number;
  assignmentId: string | null;
  draftPlanId: string | null;
  contentId: string | null;
  evidence: { kind: string; id: string; outcome: string | null }[];
  proposedItems: {
    skill: string;
    objective: string;
    targetScore: number | null;
    targetDate: string | null;
  }[];
}
export interface Workspace {
  historyLimit: number;
  enrollmentId: string;
  plan: { id: string; version: number; goal: string; status: string } | null;
  criteria: Criterion[];
  recommendations: Recommendation[];
}
export function parseWorkspace(input: unknown): Workspace {
  const row = record(input);
  const plan = row['plan'] === null ? null : record(row['plan']);
  return {
    historyLimit: number(row['observation_history_limit']),
    enrollmentId: string(row['enrollment_id']),
    plan: plan
      ? {
          id: string(plan['id']),
          version: number(plan['version']),
          goal: string(plan['goal']),
          status: string(plan['status']),
        }
      : null,
    criteria: list(row['criteria']).map((input) => {
      const c = record(input);
      return {
        id: string(c['id']),
        code: string(c['competency_code']),
        label: string(c['label']),
        state: string(c['state']),
        achieved: boolean(c['achieved']),
        ready: boolean(c['ready_for_review']),
        decisionState: string(c['decision_state']),
        observations: list(c['observations']).map((input) => {
          const o = record(input);
          return {
            id: string(o['id']),
            outcome: string(o['outcome']),
            reason: string(o['reason']),
            sourceKind: string(o['source_kind']),
            sourceId: string(o['source_id']),
            valid: boolean(o['valid']),
            createdAt: string(o['created_at']),
          };
        }),
      };
    }),
    recommendations: list(row['recommendations']).map((input) => {
      const r = record(input);
      return {
        id: string(r['id']),
        kind: string(r['kind']),
        status: string(r['status']),
        reason: string(r['reason_code']),
        version: number(r['version']),
        assignmentId: nullableString(r['assignment_id']),
        draftPlanId: nullableString(r['draft_plan_id']),
        contentId: nullableString(r['content_id']),
        evidence: list(r['evidence_snapshot']).map((input) => {
          const e = record(input);
          return {
            kind: string(e['kind']),
            id: string(e['id']),
            outcome: e['outcome'] === undefined ? null : string(e['outcome']),
          };
        }),
        proposedItems: list(r['proposed_items']).map((input) => {
          const p = record(input);
          return {
            skill: string(p['skill']),
            objective: string(p['objective']),
            targetScore: p['target_score'] === null ? null : number(p['target_score']),
            targetDate: nullableString(p['target_date']),
          };
        }),
      };
    }),
  };
}
export interface LearnerError {
  id: string;
  excerpt: string;
  correction: string;
  status: string;
  version: number;
  sourceValid: boolean;
  itemId: string;
  contentId: string;
}
export function parseErrors(input: unknown): LearnerError[] {
  return list(record(input)['items']).map((input) => {
    const r = record(input);
    return {
      id: string(r['id']),
      excerpt: string(r['excerpt']),
      correction: string(r['correction']),
      status: string(r['status']),
      version: number(r['version']),
      sourceValid: boolean(r['source_valid']),
      itemId: string(r['item_id']),
      contentId: string(r['content_id']),
    };
  });
}
export interface Today {
  items: { itemId: string; title: string; minutes: number; due: string }[];
  assignments: { assignmentId: string; title: string; minutes: number; due: string }[];
  used: number;
  deferred: number;
  reason: string | null;
}
export function parseToday(input: unknown): Today {
  const row = record(input);
  return {
    items: list(row['items']).map((input) => {
      const r = record(input);
      return {
        itemId: string(r['item_id']),
        title: string(r['title']),
        minutes: number(r['estimated_minutes']),
        due: string(r['next_due_at']),
      };
    }),
    assignments: list(row['assignments']).map((input) => {
      const r = record(input);
      return {
        assignmentId: string(r['assignment_id']),
        title: string(r['title']),
        minutes: number(r['estimated_minutes']),
        due: string(r['due_at']),
      };
    }),
    used: number(row['used_minutes']),
    deferred: number(row['deferred_count']),
    reason: nullableString(row['reason_code']),
  };
}
export interface PracticeItem {
  id: string;
  title: string;
  prompt: string;
  options: string[];
  sourceValid: boolean;
  nextDue: string;
  latest: { correct: boolean; createdAt: string } | null;
}
export function parsePractice(input: unknown): PracticeItem {
  const r = record(input);
  const latest = r['latest_attempt'] === null ? null : record(r['latest_attempt']);
  return {
    id: string(r['id']),
    title: string(r['title']),
    prompt: string(r['prompt']),
    options: list(r['options']).map(string),
    sourceValid: boolean(r['source_valid']),
    nextDue: string(r['next_due_at']),
    latest: latest
      ? { correct: boolean(latest['correct']), createdAt: string(latest['created_at']) }
      : null,
  };
}
export interface Content {
  id: string;
  code: string;
  title: string;
  status: string;
  version: number;
  prompt: string;
  options: string[];
}
export interface ContentState {
  data: Content[] | null;
  error: string;
  loading: boolean;
}
export function parseContent(input: unknown): Content[] {
  return list(record(input)['items']).map((input) => {
    const r = record(input);
    return {
      id: string(r['id']),
      code: string(r['competency_code']),
      title: string(r['title']),
      status: string(r['status']),
      version: number(r['version']),
      prompt: string(r['prompt']),
      options: list(r['options']).map(string),
    };
  });
}
export const stateLabels: Record<string, string> = {
  not_observed: 'Chưa có quan sát',
  needs_practice: 'Cần luyện thêm',
  with_support: 'Làm được khi hỗ trợ',
  independent: 'Thực hiện độc lập',
  pending: 'Chờ mentor duyệt',
  approved: 'Đã duyệt',
  rejected: 'Đã từ chối',
  published: 'Đã công bố',
  draft: 'Bản nháp',
  retired: 'Bản cũ',
  stale: 'Nguồn đã thay đổi',
  confirmed: 'Đã xác nhận',
};
export const reasonLabels: Record<string, string> = {
  needs_diagnosis: 'Cần đánh giá tiêu chí này',
  practice_ready_for_reassessment: 'Đã luyện đúng, cần kiểm chứng độc lập',
  verify_independently: 'Cần nhiệm vụ kiểm chứng độc lập',
  competency_gap: 'Luyện phần năng lực còn thiếu',
  evidence_based_plan: 'Điều chỉnh từ bằng chứng học tập hiện tại',
  diagnostic_needed: 'Cần đánh giá tiêu chí này',
  needs_practice: 'Cần luyện phần còn thiếu',
  with_support: 'Cần giảm dần hỗ trợ',
  independent: 'Cần nhiệm vụ kiểm chứng độc lập',
  review_due: 'Đến hạn ôn lỗi',
  assigned_goal_task: 'Bài tập theo mục tiêu đã được giao',
  no_matching_content: 'Chưa có nội dung phù hợp',
  not_configured: 'Chưa thiết lập tiêu chí',
  no_due_items: 'Chưa có bài ôn đến hạn',
  budget_too_small: 'Chưa có bài phù hợp thời lượng đã chọn',
};
export const localTime = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
import type { paths } from '@fluentduo/contracts';
type SessionWire = paths['/api/v1/auth/me']['get']['responses'][200]['content']['application/json'];
type EnrollmentWire =
  paths['/api/v1/enrollments']['get']['responses'][200]['content']['application/json']['items'][number];
