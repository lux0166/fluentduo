import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { IconArrowRight, IconSearch } from '@tabler/icons-react';
import type { Enrollment, User } from './api';
import { formatRosterProgressMeta } from './progress-timeline-api';
import {
  avatarTone,
  formatRosterRemainingUnits,
  resolveStudentName,
  studentInitials,
} from './teacher-schedule-data';
import { useTeacherWorkspace } from './teacher-shell';
import type { TeacherRosterItem } from './teacher-shell';
import { Empty, Field, Heading, LoadState } from './ui';

type RiskFilter =
  | 'all'
  | 'at_risk'
  | 'low_credits'
  | 'unbooked_over_7d'
  | 'overdue_assignments'
  | 'reassessment_due';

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

const RADAR_FILTERS: ReadonlyArray<{ value: RiskFilter; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'at_risk', label: 'Cần chú ý' },
  { value: 'low_credits', label: 'Sắp hết buổi (≤2)' },
  { value: 'unbooked_over_7d', label: 'Chưa đặt >7 ngày' },
  { value: 'overdue_assignments', label: 'Bài quá hạn' },
  { value: 'reassessment_due', label: 'Đến hạn đánh giá lại' },
];

function fallbackRosterItem(
  row: Enrollment,
  studentNames: ReadonlyMap<string, string>,
): TeacherRosterItem {
  return {
    enrollment_id: row.id,
    student_id: row.student_id,
    student_name: resolveStudentName(row.student_id, studentNames, row.student_display_name),
    mentor_id: row.mentor_id,
    course_id: row.course_id,
    course_title: row.course_title_snapshot,
    package_units: row.package_units_snapshot,
    onboarding_policy: row.onboarding_policy_snapshot,
    onboarding_status: row.onboarding_status,
    status: row.status,
    version: row.version,
    available_lesson_units: row.package_units_snapshot,
    booked_lesson_units: 0,
    completed_lessons_count: 0,
    last_completed_lesson_at: null,
    next_scheduled_lesson_at: null,
    days_since_last_lesson: null,
    overdue_assignments_count: 0,
    pending_grading_count: 0,
    reassessment_due: false,
    risk_flags: [],
    created_at: row.created_at,
  };
}

function riskDotLevel(item: TeacherRosterItem): 'high' | 'watch' | null {
  if (item.risk_flags.length === 0) return null;
  if (
    item.risk_flags.length >= 2 ||
    item.risk_flags.includes('low_credits') ||
    item.risk_flags.includes('overdue_assignments')
  ) {
    return 'high';
  }
  return 'watch';
}

export function TeacherRoster({ user }: { user: User }) {
  const workspace = useTeacherWorkspace();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Enrollment['status']>('all');
  const [onboardingFilter, setOnboardingFilter] = useState<'all' | 'pending' | 'ready'>('all');
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');

  const rosterItems = useMemo<TeacherRosterItem[]>(() => {
    const source = workspace.roster
      ? workspace.roster.items
      : workspace.enrollments.map((row) => fallbackRosterItem(row, workspace.studentNames));
    return source.filter((item) => item.mentor_id === user.id && item.student_id !== user.id);
  }, [workspace.roster, workspace.enrollments, workspace.studentNames, user.id]);

  const counts = useMemo(() => {
    if (workspace.roster) return workspace.roster.counts;
    let active = 0;
    let awaitingOnboarding = 0;
    let closed = 0;
    for (const item of rosterItems) {
      if (item.status === 'active') {
        active += 1;
        if (
          item.onboarding_status === 'awaiting_diagnostic' ||
          item.onboarding_status === 'awaiting_plan'
        ) {
          awaitingOnboarding += 1;
        }
      } else if (item.status === 'closed') {
        closed += 1;
      }
    }
    return {
      total: rosterItems.length,
      active,
      at_risk: 0,
      low_credits: 0,
      unbooked_over_7d: 0,
      overdue_assignments: 0,
      due_reassessments: 0,
      awaiting_onboarding: awaitingOnboarding,
      closed,
    };
  }, [workspace.roster, rosterItems]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rosterItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (onboardingFilter === 'pending') {
        if (
          item.onboarding_status !== 'awaiting_diagnostic' &&
          item.onboarding_status !== 'awaiting_plan'
        ) {
          return false;
        }
      } else if (onboardingFilter === 'ready') {
        if (item.onboarding_status !== 'ready' && item.onboarding_status !== 'not_applicable') {
          return false;
        }
      }
      if (riskFilter === 'at_risk' && item.risk_flags.length === 0) return false;
      if (
        riskFilter !== 'all' &&
        riskFilter !== 'at_risk' &&
        !item.risk_flags.includes(riskFilter)
      ) {
        return false;
      }
      if (q) {
        const studentName = resolveStudentName(
          item.student_id,
          workspace.studentNames,
          item.student_name,
        ).toLowerCase();
        const courseTitle = item.course_title.toLowerCase();
        if (!studentName.includes(q) && !courseTitle.includes(q)) return false;
      }
      return true;
    });
  }, [rosterItems, searchTerm, statusFilter, onboardingFilter, riskFilter, workspace.studentNames]);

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
      ) : rosterItems.length === 0 ? (
        <Empty>Bạn chưa được phân công học viên. Liên hệ quản trị để kiểm tra danh sách.</Empty>
      ) : (
        <>
          <section className="teacher-kpi-grid" aria-label="Thống kê học viên">
            <div className="teacher-kpi-card">
              <span>Tổng hồ sơ phụ trách</span>
              <strong>{counts.total}</strong>
            </div>
            <div className={'teacher-kpi-card' + (counts.at_risk > 0 ? ' is-warn' : '')}>
              <span>Cần chú ý</span>
              <strong>{counts.at_risk}</strong>
            </div>
            <div
              className={'teacher-kpi-card' + (counts.awaiting_onboarding > 0 ? ' is-warn' : '')}
            >
              <span>Chờ lộ trình đầu vào</span>
              <strong>{counts.awaiting_onboarding}</strong>
            </div>
            <div className="teacher-kpi-card">
              <span>Đã kết thúc</span>
              <strong>{counts.closed}</strong>
            </div>
          </section>

          <section className="panel section-gap" aria-label="Bộ lọc học viên">
            <div className="teacher-tab-strip" role="group" aria-label="Bộ lọc tín hiệu cần chú ý">
              {RADAR_FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  aria-pressed={riskFilter === filter.value}
                  className={'teacher-tab-btn' + (riskFilter === filter.value ? ' is-active' : '')}
                  onClick={() => setRiskFilter(filter.value)}
                >
                  {filter.label}
                </button>
              ))}
            </div>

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
                      setRiskFilter('all');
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
                  item.student_name,
                );
                const onboardingBadge = ONBOARDING_BADGES[item.onboarding_status];
                const isPendingOnboarding =
                  item.onboarding_status === 'awaiting_diagnostic' ||
                  item.onboarding_status === 'awaiting_plan';
                const dotLevel = riskDotLevel(item);
                const remainingUnitsLabel = formatRosterRemainingUnits(
                  item.available_lesson_units,
                  item.booked_lesson_units,
                );
                const progressMeta = formatRosterProgressMeta(item);
                return (
                  <article className="list-row teacher-roster-row" key={item.enrollment_id}>
                    <span className="teacher-roster-avatar-wrap">
                      <span className={'teacher-avatar tone-' + avatarTone(item.student_id)}>
                        {studentInitials(name)}
                      </span>
                      {dotLevel && (
                        <span
                          className="teacher-risk-dot"
                          data-risk-level={dotLevel}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <div className="row-copy">
                      <strong>{name}</strong>
                      <span>
                        {item.course_title} · Gói {item.package_units} buổi
                        {progressMeta.lastActivityLabel
                          ? ` · Hoạt động gần nhất: ${progressMeta.lastActivityLabel}`
                          : ''}
                      </span>
                      <div className="teacher-roster-badges">
                        <span className={'pill ' + (item.status === 'active' ? 'positive' : '')}>
                          {ENROLLMENT_STATUS_LABELS[item.status]}
                        </span>
                        {progressMeta.cefrLabel && (
                          <span className="pill info" data-testid="roster-cefr-badge">
                            {progressMeta.cefrLabel}
                          </span>
                        )}
                        {progressMeta.placementLabel && (
                          <span className="pill" data-testid="roster-placement-badge">
                            {progressMeta.placementLabel}
                          </span>
                        )}
                        {progressMeta.streakLabel ? (
                          <span className="pill positive" data-testid="roster-streak-badge">
                            {progressMeta.streakLabel}
                          </span>
                        ) : typeof item.streak_days === 'number' &&
                          Number.isFinite(item.streak_days) ? (
                          <span className="pill" data-testid="roster-streak-badge">
                            Chuỗi {Math.max(0, Math.trunc(item.streak_days))} ngày
                          </span>
                        ) : null}
                        {progressMeta.studyHoursLabel && (
                          <span className="pill" data-testid="roster-hours-badge">
                            {progressMeta.studyHoursLabel}
                          </span>
                        )}
                        {onboardingBadge && (
                          <span className={'pill ' + (isPendingOnboarding ? 'pending' : '')}>
                            {onboardingBadge}
                          </span>
                        )}
                        {item.status === 'active' && (
                          <span
                            className={
                              'pill ' + (item.risk_flags.includes('low_credits') ? 'pending' : '')
                            }
                          >
                            {remainingUnitsLabel}
                          </span>
                        )}
                        {item.risk_flags.includes('unbooked_over_7d') && (
                          <span className="pill pending">
                            {item.days_since_last_lesson === null
                              ? 'Chưa có buổi sắp tới >7 ngày'
                              : `${item.days_since_last_lesson} ngày chưa đặt lịch`}
                          </span>
                        )}
                        {item.risk_flags.includes('overdue_assignments') && (
                          <span className="pill danger">
                            {item.overdue_assignments_count} bài quá hạn
                          </span>
                        )}
                        {item.risk_flags.includes('reassessment_due') && (
                          <span className="pill pending">Đến hạn đánh giá lại</span>
                        )}
                        {item.pending_grading_count > 0 && (
                          <span className="pill info">
                            {item.pending_grading_count} bài chờ chấm
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="teacher-roster-actions">
                      <Link
                        className="button secondary"
                        to={'/teacher/danh-gia?ho-so=' + item.enrollment_id}
                      >
                        Đánh giá
                      </Link>
                      <Link
                        className="button secondary"
                        to={'/teacher/hoc-vien/tien-bo?ho-so=' + item.enrollment_id}
                      >
                        Tiến bộ
                      </Link>
                      <Link
                        className="button primary"
                        to={'/teacher/hoc-vien?ho-so=' + item.enrollment_id}
                      >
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
