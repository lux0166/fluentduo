import type { SqlClient } from '../../../shared/database/database';
import type { SanitizedAiContext } from '../ai.dto';
import type { AiRepository, EnrollmentAiRow } from '../infrastructure/ai.repository';

export type FreshnessCheckResult =
  | { fresh: true; enrollment: EnrollmentAiRow }
  | { fresh: false; reason: string; code?: 'STALE_AI_SOURCE' | 'AI_CONSENT_REQUIRED' };

export async function verifySourceFreshness(
  sql: SqlClient,
  repo: AiRepository,
  context: SanitizedAiContext,
  lockMode: 'share' | 'update',
  consentDefault: 'allowed' | 'required' = 'allowed',
): Promise<FreshnessCheckResult> {
  const enrollment = await repo.findEnrollment(sql, context.enrollment_id, lockMode);
  if (!enrollment) {
    return { fresh: false, reason: 'Hồ sơ học không tồn tại.' };
  }
  if (enrollment.status === 'closed') {
    return { fresh: false, reason: 'Hồ sơ học đã đóng.' };
  }
  if (enrollment.mentor_id !== context.source_snapshot.mentor_id) {
    return { fresh: false, reason: 'Giáo viên hướng dẫn của hồ sơ đã thay đổi.' };
  }

  const consentRow = await repo.findAiConsent(sql, context.enrollment_id, lockMode);
  const consentAllowed = consentRow ? consentRow.allowed : consentDefault === 'allowed';
  const currentConsentVersion = consentRow ? consentRow.version : 0;
  if (!consentAllowed) {
    return {
      fresh: false,
      code: 'AI_CONSENT_REQUIRED',
      reason: 'Học viên chưa cấp hoặc đã tắt quyền đồng thuận sử dụng AI cho hồ sơ này.',
    };
  }
  if (
    context.source_snapshot.consent_version !== undefined &&
    currentConsentVersion !== context.source_snapshot.consent_version
  ) {
    return {
      fresh: false,
      code: 'STALE_AI_SOURCE',
      reason: 'Trạng thái đồng thuận AI của hồ sơ đã thay đổi kể từ khi tạo gợi ý.',
    };
  }

  if (context.source_snapshot.plan_id !== null) {
    const plan = await repo.findPlanById(sql, context.source_snapshot.plan_id, lockMode);
    if (
      !plan ||
      plan.status !== 'published' ||
      plan.version !== context.source_snapshot.plan_version
    ) {
      return {
        fresh: false,
        reason: 'Lộ trình đã thay đổi phiên bản hoặc không còn đang áp dụng.',
      };
    }
  } else {
    const published = await repo.findPlan(sql, context.enrollment_id, undefined, lockMode);
    if (published !== null) {
      return { fresh: false, reason: 'Hồ sơ vừa có lộ trình mới được công bố.' };
    }
  }

  if (context.task_kind === 'writing_review') {
    if (!context.source_snapshot.submission_id || !context.assignment) {
      return { fresh: false, reason: 'Thiếu dữ liệu bài tập hoặc bài nộp nguồn.' };
    }
    const assignment = await repo.findAssignment(
      sql,
      context.assignment.id,
      context.assignment.writing_task_type,
      context.assignment.chart_context,
      lockMode,
    );
    if (!assignment) {
      return { fresh: false, reason: 'Bài tập nguồn không còn tồn tại.' };
    }
    const submission = await repo.findSubmissionById(
      sql,
      context.source_snapshot.submission_id,
      enrollment.mentor_id,
      lockMode,
    );
    if (!submission) {
      return { fresh: false, reason: 'Bài nộp nguồn không còn tồn tại.' };
    }
    if (submission.version !== context.source_snapshot.submission_version) {
      return { fresh: false, reason: 'Học viên hoặc giáo viên đã cập nhật bài nộp.' };
    }
    if (submission.reviewed_at !== null) {
      return { fresh: false, reason: 'Bài nộp đã được chấm điểm trước đó.' };
    }
  }

  return { fresh: true, enrollment };
}
