import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconArrowRight, IconRobot } from '@tabler/icons-react';
import { listPath, request, useLoad } from './api';
import type { Enrollment, Output, User } from './api';
import { useCursorHistory } from './cursor-history';
import { fullDay, timeLabel } from './dates';
import { avatarTone, resolveStudentName, studentInitials } from './teacher-schedule-data';
import { useTeacherWorkspace } from './teacher-shell';
import { Empty, Field, Heading, LoadState, PageControls } from './ui';

type AiJobList = Output<'/api/v1/ai-jobs'>;
type AiJob = AiJobList['items'][number];

const TASK_LABELS: Record<AiJob['task_kind'], string> = {
  assignment_suggestion: 'Gợi ý bài tập',
  plan_adaptation_suggestion: 'Gợi ý điều chỉnh lộ trình',
  writing_review: 'Gợi ý chấm bài viết',
};

const STATUS_LABELS: Record<AiJob['status'], string> = {
  queued: 'Đang xếp hàng',
  running: 'Đang xử lý',
  succeeded: 'Hoàn tất',
  failed: 'Thất bại',
  stale: 'Đã cũ (Stale)',
  cancelled: 'Đã hủy',
};

const DECISION_LABELS: Record<NonNullable<AiJob['decision']>['decision'], string> = {
  accepted: 'Đã duyệt nguyên bản',
  accepted_with_edits: 'Đã chỉnh sửa & duyệt',
  rejected: 'Đã từ chối',
};

const MODE_LABELS: Record<AiJobList['execution_mode'], string> = {
  fixture: 'Mô phỏng kiểm thử',
  live: 'Trực tiếp',
  disabled: 'Đang tắt',
};

export function TeacherAiJobs({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const workspace = useTeacherWorkspace();
  const taskKind = (params.get('loai') ?? '') as '' | AiJob['task_kind'];
  const status = (params.get('trang-thai') ?? '') as '' | AiJob['status'];
  const enrollmentId = params.get('ho-so') ?? '';
  const cursor = params.get('sau') ?? '';

  const scopeKey = `teacher-ai-jobs:${user.id}:${taskKind}:${status}:${enrollmentId}`;
  const { pushCursor, popCursor, clearHistory } = useCursorHistory(scopeKey, cursor);

  const { result, reload } = useLoad(
    `${scopeKey}:${cursor}`,
    (signal) =>
      request<AiJobList>(
        listPath('/ai-jobs', {
          role: 'teacher',
          ...(taskKind && { task_kind: taskKind }),
          ...(status && { status }),
          ...(enrollmentId && { enrollment_id: enrollmentId }),
          ...(cursor && { cursor }),
        }),
        { signal },
      ),
    { retainOnReload: true },
  );

  const hasActiveJob =
    result.state === 'ready' &&
    result.data.items.some((job) => job.status === 'queued' || job.status === 'running');

  useEffect(() => {
    if (!hasActiveJob) return;
    const timer = window.setTimeout(() => reload(), 1500);
    return () => window.clearTimeout(timer);
  }, [hasActiveJob, result, reload]);

  const enrollmentById = useMemo(() => {
    const map = new Map<string, Enrollment>();
    for (const row of workspace.enrollments) map.set(row.id, row);
    return map;
  }, [workspace.enrollments]);

  function updateFilters(patch: {
    taskKind?: '' | AiJob['task_kind'];
    status?: '' | AiJob['status'];
    enrollmentId?: string;
  }) {
    clearHistory();
    const next = new URLSearchParams();
    const k = patch.taskKind !== undefined ? patch.taskKind : taskKind;
    const s = patch.status !== undefined ? patch.status : status;
    const e = patch.enrollmentId !== undefined ? patch.enrollmentId : enrollmentId;
    if (k) next.set('loai', k);
    if (s) next.set('trang-thai', s);
    if (e) next.set('ho-so', e);
    setParams(next, { replace: true });
  }

  function changeCursor(nextCursor: string) {
    const next = new URLSearchParams(params);
    if (nextCursor) next.set('sau', nextCursor);
    else next.delete('sau');
    setParams(next, { replace: true });
  }

  return (
    <div className="teacher-ai-page">
      <Heading
        title="Trợ lý AI"
        description="Theo dõi các yêu cầu gợi ý bài tập, điều chỉnh lộ trình và chấm bài viết."
      />

      {result.state === 'ready' && (
        <section className="teacher-kpi-grid" aria-label="Hạn mức Trợ lý AI">
          <div className="teacher-kpi-card">
            <span>Trạng thái dịch vụ</span>
            <strong>{MODE_LABELS[result.data.execution_mode]}</strong>
          </div>
          <div className="teacher-kpi-card">
            <span>Lượt dùng hôm nay</span>
            <strong>
              {result.data.used_today} / {result.data.daily_limit}
            </strong>
          </div>
        </section>
      )}

      <section className="panel section-gap" aria-label="Bộ lọc tác vụ AI">
        <div className="teacher-filter-bar">
          <Field id="ai-filter-kind" label="Loại gợi ý">
            <select
              id="ai-filter-kind"
              value={taskKind}
              onChange={(event) =>
                updateFilters({ taskKind: event.target.value as '' | AiJob['task_kind'] })
              }
            >
              <option value="">Tất cả loại</option>
              <option value="assignment_suggestion">Gợi ý bài tập</option>
              <option value="plan_adaptation_suggestion">Gợi ý điều chỉnh lộ trình</option>
              <option value="writing_review">Gợi ý chấm bài viết</option>
            </select>
          </Field>

          <Field id="ai-filter-status" label="Trạng thái">
            <select
              id="ai-filter-status"
              value={status}
              onChange={(event) =>
                updateFilters({ status: event.target.value as '' | AiJob['status'] })
              }
            >
              <option value="">Tất cả trạng thái</option>
              <option value="succeeded">Hoàn tất</option>
              <option value="queued">Đang xếp hàng</option>
              <option value="running">Đang xử lý</option>
              <option value="stale">Đã cũ</option>
              <option value="failed">Thất bại</option>
            </select>
          </Field>

          <Field id="ai-filter-enrollment" label="Học viên / Hồ sơ">
            <select
              id="ai-filter-enrollment"
              value={enrollmentId}
              onChange={(event) => updateFilters({ enrollmentId: event.target.value })}
            >
              <option value="">Tất cả học viên</option>
              {workspace.enrollments.map((row) => (
                <option key={row.id} value={row.id}>
                  {resolveStudentName(
                    row.student_id,
                    workspace.studentNames,
                    row.student_display_name,
                  )}{' '}
                  · {row.course_title_snapshot}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>

      <section className="panel section-gap" aria-label="Danh sách tác vụ AI">
        <div className="panel-heading">
          <h2 className="flex items-center gap-2">
            <IconRobot size={18} aria-hidden="true" /> Lịch sử tác vụ AI
          </h2>
          {result.state === 'ready' && (
            <span className="pill">{result.data.items.length} tác vụ</span>
          )}
        </div>

        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.items.length === 0 ? (
          <Empty
            action={
              taskKind || status || enrollmentId ? (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => updateFilters({ taskKind: '', status: '', enrollmentId: '' })}
                >
                  Xóa bộ lọc
                </button>
              ) : (
                <Link className="button secondary" to="/teacher/hoc-vien">
                  Mở hồ sơ học viên
                </Link>
              )
            }
          >
            Chưa có tác vụ Trợ lý AI nào. Bạn có thể tạo gợi ý ngay trong hồ sơ học viên hoặc trang
            chấm bài viết.
          </Empty>
        ) : (
          <>
            {result.data.items.map((job) => {
              const enrollment = enrollmentById.get(job.enrollment_id);
              const studentName = enrollment
                ? resolveStudentName(
                    enrollment.student_id,
                    workspace.studentNames,
                    enrollment.student_display_name,
                  )
                : 'Học viên';
              const targetUrl =
                job.task_kind === 'writing_review' && job.input_payload.assignment
                  ? `/teacher/hoc-vien/bai-tap/${job.input_payload.assignment.id}?ho-so=${job.enrollment_id}`
                  : `/teacher/hoc-vien?ho-so=${job.enrollment_id}`;
              return (
                <div className="list-row teacher-hub-row" key={job.id}>
                  {enrollment ? (
                    <span className={'teacher-avatar tone-' + avatarTone(enrollment.student_id)}>
                      {studentInitials(studentName)}
                    </span>
                  ) : (
                    <span className="tile-icon">
                      <IconRobot size={20} aria-hidden="true" />
                    </span>
                  )}
                  <div className="row-copy">
                    <strong>
                      {TASK_LABELS[job.task_kind]} · {studentName}
                    </strong>
                    <span>
                      {enrollment ? enrollment.course_title_snapshot + ' · ' : ''}
                      {fullDay(job.created_at)} {timeLabel(job.created_at)}
                      {job.input_payload.assignment
                        ? ' · Bài: ' + job.input_payload.assignment.title
                        : ''}
                    </span>
                    <div className="teacher-roster-badges">
                      <span
                        className={
                          'pill ' +
                          (job.status === 'succeeded'
                            ? 'positive'
                            : job.status === 'queued' || job.status === 'running'
                              ? 'pending'
                              : '')
                        }
                      >
                        {STATUS_LABELS[job.status]}
                      </span>
                      {job.decision && (
                        <span className="pill">{DECISION_LABELS[job.decision.decision]}</span>
                      )}
                    </div>
                  </div>
                  <Link className="button secondary" to={targetUrl}>
                    Mở chi tiết <IconArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              );
            })}
            <PageControls
              label="Phân trang tác vụ AI"
              previous={
                cursor
                  ? () => {
                      const prev = popCursor();
                      changeCursor(prev);
                    }
                  : undefined
              }
              next={
                result.data.next_cursor
                  ? () => {
                      const nextCursor = result.data.next_cursor ?? '';
                      pushCursor(nextCursor);
                      changeCursor(nextCursor);
                    }
                  : undefined
              }
            />
          </>
        )}
      </section>
    </div>
  );
}
