import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { IconArrowRight, IconSearch } from '@tabler/icons-react';
import type { Enrollment, User } from './api';
import { avatarTone, resolveStudentName, studentInitials } from './teacher-schedule-data';
import { useTeacherWorkspace } from './teacher-shell';
import { Empty, Field, Heading, LoadState } from './ui';

const ENROLLMENT_STATUS_LABELS: Record<Enrollment['status'], string> = {
  active: 'Đang học',
  paused: 'Tạm dừng',
  closed: 'Đã kết thúc',
};

const ONBOARDING_BADGES: Record<Enrollment['onboarding_status'], string | null> = {
  not_applicable: null,
  awaiting_diagnostic: 'Chờ buổi đầu vào',
  awaiting_plan: 'Chờ đánh giá & lộ trình',
  ready: 'Sẵn sàng học',
};

export function TeacherRoster({ user }: { user: User }) {
  const workspace = useTeacherWorkspace();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Enrollment['status']>('all');
  const [onboardingFilter, setOnboardingFilter] = useState<'all' | 'pending' | 'ready'>('all');

  const enrollments = useMemo(
    () =>
      workspace.enrollments.filter(
        (row) => row.mentor_id === user.id && row.student_id !== user.id,
      ),
    [workspace.enrollments, user.id],
  );

  const summary = useMemo(() => {
    let active = 0;
    let awaitingOnboarding = 0;
    let closed = 0;
    for (const row of enrollments) {
      if (row.status === 'active') {
        active += 1;
        if (
          row.onboarding_status === 'awaiting_diagnostic' ||
          row.onboarding_status === 'awaiting_plan'
        ) {
          awaitingOnboarding += 1;
        }
      } else if (row.status === 'closed') {
        closed += 1;
      }
    }
    return { total: enrollments.length, active, awaitingOnboarding, closed };
  }, [enrollments]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrollments.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (onboardingFilter === 'pending') {
        if (
          row.onboarding_status !== 'awaiting_diagnostic' &&
          row.onboarding_status !== 'awaiting_plan'
        ) {
          return false;
        }
      } else if (onboardingFilter === 'ready') {
        if (row.onboarding_status !== 'ready' && row.onboarding_status !== 'not_applicable') {
          return false;
        }
      }
      if (q) {
        const studentName = resolveStudentName(
          row.student_id,
          workspace.studentNames,
          row.student_display_name,
        ).toLowerCase();
        const courseTitle = row.course_title_snapshot.toLowerCase();
        if (!studentName.includes(q) && !courseTitle.includes(q)) return false;
      }
      return true;
    });
  }, [enrollments, searchTerm, statusFilter, onboardingFilter, workspace.studentNames]);

  return (
    <div className="teacher-roster-page">
      <Heading
        title="Học viên"
        description="Danh sách học viên và hồ sơ bạn đang phụ trách."
        aside={
          <Link className="button secondary" to="/teacher/bai-tap">
            Hộp thư bài tập
          </Link>
        }
      />

      {workspace.loading ? (
        <LoadState />
      ) : workspace.failed ? (
        <LoadState
          message="Không tải được danh sách học viên."
          retry={workspace.reloadEnrollments}
        />
      ) : enrollments.length === 0 ? (
        <Empty>Bạn chưa được phân công học viên. Liên hệ quản trị để kiểm tra danh sách.</Empty>
      ) : (
        <>
          <section className="teacher-kpi-grid" aria-label="Thống kê học viên">
            <div className="teacher-kpi-card">
              <span>Tổng hồ sơ phụ trách</span>
              <strong>{summary.total}</strong>
            </div>
            <div className="teacher-kpi-card">
              <span>Đang học</span>
              <strong>{summary.active}</strong>
            </div>
            <div
              className={'teacher-kpi-card' + (summary.awaitingOnboarding > 0 ? ' is-warn' : '')}
            >
              <span>Chờ lộ trình đầu vào</span>
              <strong>{summary.awaitingOnboarding}</strong>
            </div>
            <div className="teacher-kpi-card">
              <span>Đã kết thúc</span>
              <strong>{summary.closed}</strong>
            </div>
          </section>

          <section className="panel section-gap" aria-label="Bộ lọc học viên">
            <div className="teacher-filter-bar">
              <Field id="roster-search" label="Tìm học viên hoặc khóa học">
                <div className="teacher-search-field">
                  <IconSearch size={16} aria-hidden="true" />
                  <input
                    id="roster-search"
                    type="search"
                    placeholder="Nhập tên học viên, khóa học…"
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                  />
                </div>
              </Field>
              <Field id="roster-status" label="Trạng thái hồ sơ">
                <select
                  id="roster-status"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(event.target.value as 'all' | Enrollment['status'])
                  }
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="active">Đang học</option>
                  <option value="paused">Tạm dừng</option>
                  <option value="closed">Đã kết thúc</option>
                </select>
              </Field>
              <Field id="roster-onboarding" label="Đầu vào & lộ trình">
                <select
                  id="roster-onboarding"
                  value={onboardingFilter}
                  onChange={(event) =>
                    setOnboardingFilter(event.target.value as 'all' | 'pending' | 'ready')
                  }
                >
                  <option value="all">Tất cả</option>
                  <option value="pending">Chờ hoàn tất đầu vào</option>
                  <option value="ready">Đã sẵn sàng</option>
                </select>
              </Field>
            </div>
          </section>

          <section className="panel section-gap" aria-label="Danh sách học viên">
            <div className="panel-heading">
              <h2>Danh sách hồ sơ</h2>
              <span className="pill">{filtered.length} hồ sơ</span>
            </div>

            {filtered.length === 0 ? (
              <Empty
                action={
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      setSearchTerm('');
                      setStatusFilter('all');
                      setOnboardingFilter('all');
                    }}
                  >
                    Xóa bộ lọc
                  </button>
                }
              >
                Không tìm thấy học viên phù hợp với bộ lọc hiện tại.
              </Empty>
            ) : (
              filtered.map((item) => {
                const name = resolveStudentName(
                  item.student_id,
                  workspace.studentNames,
                  item.student_display_name,
                );
                const onboardingBadge = ONBOARDING_BADGES[item.onboarding_status];
                const isPendingOnboarding =
                  item.onboarding_status === 'awaiting_diagnostic' ||
                  item.onboarding_status === 'awaiting_plan';
                return (
                  <article className="list-row teacher-roster-row" key={item.id}>
                    <span className={'teacher-avatar tone-' + avatarTone(item.student_id)}>
                      {studentInitials(name)}
                    </span>
                    <div className="row-copy">
                      <strong>{name}</strong>
                      <span>
                        {item.course_title_snapshot} · Gói {item.package_units_snapshot} buổi
                      </span>
                      <div className="teacher-roster-badges">
                        <span className={'pill ' + (item.status === 'active' ? 'positive' : '')}>
                          {ENROLLMENT_STATUS_LABELS[item.status]}
                        </span>
                        {onboardingBadge && (
                          <span className={'pill ' + (isPendingOnboarding ? 'pending' : '')}>
                            {onboardingBadge}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="teacher-roster-actions">
                      <Link className="button secondary" to={'/teacher/danh-gia?ho-so=' + item.id}>
                        Đánh giá
                      </Link>
                      <Link
                        className="button secondary"
                        to={'/teacher/hoc-vien/tien-bo?ho-so=' + item.id}
                      >
                        Tiến bộ
                      </Link>
                      <Link className="button primary" to={'/teacher/hoc-vien?ho-so=' + item.id}>
                        Mở hồ sơ <IconArrowRight size={15} aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        </>
      )}
    </div>
  );
}
