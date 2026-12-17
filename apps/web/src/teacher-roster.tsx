import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  IconArrowRight,
  IconCalendar,
  IconChartBar,
  IconClipboardText,
  IconDots,
  IconHistory,
  IconMessageCircle,
  IconSearch,
  IconTrendingUp,
  IconUser,
} from '@tabler/icons-react';
import type { Enrollment, User } from './api';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { formatRosterProgressMeta } from './progress-timeline-api';
import {
  avatarTone,
  formatRosterRemainingUnits,
  resolveStudentName,
  studentInitials,
} from './teacher-schedule-data';
import { useTeacherWorkspace } from './teacher-shell';
import type { TeacherRosterItem } from './teacher-shell';
import { Empty, Heading, LoadState } from './ui';

type RosterTab = 'active' | 'closed' | 'all';

type SignalFilter =
  | 'all'
  | 'at_risk'
  | 'low_credits'
  | 'unbooked_over_7d'
  | 'overdue_assignments'
  | 'reassessment_due'
  | 'awaiting_onboarding';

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

function primaryStatusBadge(item: TeacherRosterItem): {
  label: string;
  variant: 'success' | 'warning' | 'secondary' | 'outline';
} {
  if (item.status === 'closed') {
    return { label: ENROLLMENT_STATUS_LABELS.closed, variant: 'outline' };
  }
  if (item.status === 'paused') {
    return { label: ENROLLMENT_STATUS_LABELS.paused, variant: 'secondary' };
  }
  const onboarding = ONBOARDING_BADGES[item.onboarding_status];
  if (
    item.onboarding_status === 'awaiting_diagnostic' ||
    item.onboarding_status === 'awaiting_plan'
  ) {
    return { label: onboarding ?? 'Chờ đầu vào', variant: 'warning' };
  }
  if (onboarding) {
    return { label: onboarding, variant: 'success' };
  }
  return { label: ENROLLMENT_STATUS_LABELS.active, variant: 'success' };
}

export function TeacherRoster({ user }: { user: User }) {
  const workspace = useTeacherWorkspace();
  const [activeTab, setActiveTab] = useState<RosterTab>('active');
  const [searchTerm, setSearchTerm] = useState('');
  const [signalFilter, setSignalFilter] = useState<SignalFilter>('all');

  const rosterItems = useMemo<TeacherRosterItem[]>(() => {
    const source = workspace.roster
      ? workspace.roster.items
      : workspace.enrollments.map((row) => fallbackRosterItem(row, workspace.studentNames));
    return source.filter((item) => item.mentor_id === user.id && item.student_id !== user.id);
  }, [workspace.roster, workspace.enrollments, workspace.studentNames, user.id]);

  const counts = useMemo(() => {
    const activeOrPaused = rosterItems.filter((item) => item.status !== 'closed').length;
    const closedCount = rosterItems.filter((item) => item.status === 'closed').length;
    if (workspace.roster) {
      return {
        ...workspace.roster.counts,
        activeOrPaused,
        closedCount,
      };
    }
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
      activeOrPaused,
      closedCount,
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
      if (activeTab === 'active' && item.status === 'closed') return false;
      if (activeTab === 'closed' && item.status !== 'closed') return false;

      if (signalFilter === 'at_risk' && item.risk_flags.length === 0) return false;
      if (signalFilter === 'awaiting_onboarding') {
        if (
          item.onboarding_status !== 'awaiting_diagnostic' &&
          item.onboarding_status !== 'awaiting_plan'
        ) {
          return false;
        }
      } else if (
        signalFilter !== 'all' &&
        signalFilter !== 'at_risk' &&
        !item.risk_flags.includes(signalFilter)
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
  }, [rosterItems, activeTab, searchTerm, signalFilter, workspace.studentNames]);

  const hasActiveFilters = searchTerm.trim().length > 0 || signalFilter !== 'all';

  return (
    <div className="teacher-roster-page flex flex-col gap-5">
      <Heading
        title="Học viên"
        description="Theo dõi lớp học 1–1, số buổi còn lại và truy cập nhanh từng học viên."
        aside={
          <Button variant="outline" size="sm" asChild>
            <Link to="/teacher/bai-tap">Hộp thư bài tập</Link>
          </Button>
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
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 border-b border-border pb-0 sm:flex-row sm:items-end sm:justify-between">
            <Tabs
              value={activeTab}
              onValueChange={(value) => setActiveTab(value as RosterTab)}
              className="w-full sm:w-auto"
            >
              <TabsList
                variant="line"
                aria-label="Phân loại học viên"
                className="w-full justify-start overflow-x-auto p-0 sm:w-auto"
              >
                <TabsTrigger
                  value="active"
                  className="rounded-none border-x-0 border-t-0 border-b-2 px-3 py-2.5 text-sm font-medium focus-visible:ring-offset-0 focus-visible:ring-inset data-[state=active]:border-x-0 data-[state=active]:border-t-0 data-[state=active]:border-b-primary"
                >
                  <span>Đang dạy</span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    ({counts.activeOrPaused})
                  </span>
                </TabsTrigger>
                <TabsTrigger
                  value="closed"
                  className="rounded-none border-x-0 border-t-0 border-b-2 px-3 py-2.5 text-sm font-medium focus-visible:ring-offset-0 focus-visible:ring-inset data-[state=active]:border-x-0 data-[state=active]:border-t-0 data-[state=active]:border-b-primary"
                >
                  <span>Đã kết thúc</span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    ({counts.closedCount})
                  </span>
                </TabsTrigger>
                <TabsTrigger
                  value="all"
                  className="rounded-none border-x-0 border-t-0 border-b-2 px-3 py-2.5 text-sm font-medium focus-visible:ring-offset-0 focus-visible:ring-inset data-[state=active]:border-x-0 data-[state=active]:border-t-0 data-[state=active]:border-b-primary"
                >
                  <span>Tất cả</span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    ({counts.total})
                  </span>
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <section
              aria-label="Thống kê học viên"
              className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pb-2.5 text-xs text-muted-foreground tabular-nums"
            >
              <span>
                Cần chú ý:{' '}
                <strong
                  data-testid="roster-at-risk-count"
                  className={cn(
                    'font-semibold',
                    counts.at_risk > 0 ? 'text-status-warning-fg' : 'text-foreground',
                  )}
                >
                  {counts.at_risk}
                </strong>
              </span>
              {counts.awaiting_onboarding > 0 && (
                <span>
                  Chờ đầu vào:{' '}
                  <strong className="font-semibold text-status-warning-fg">
                    {counts.awaiting_onboarding}
                  </strong>
                </span>
              )}
              <span>
                Đang hiển thị:{' '}
                <strong className="font-semibold text-foreground">{filtered.length}</strong>
              </span>
            </section>
          </div>

          <div
            className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
            role="group"
            aria-label="Tìm kiếm và lọc học viên"
          >
            <InputGroup className="w-full sm:max-w-sm">
              <InputGroupAddon align="inline-start" className="border-r-0 pr-0">
                <IconSearch size={16} stroke={1.75} aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                id="roster-search"
                type="search"
                aria-label="Tìm học viên hoặc khóa học"
                placeholder="Tìm tên học viên hoặc khóa học…"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
            </InputGroup>

            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <div className="w-full sm:w-56">
                <NativeSelect
                  id="roster-signal-filter"
                  aria-label="Lọc tín hiệu cần chú ý"
                  value={signalFilter}
                  onChange={(event) => setSignalFilter(event.target.value as SignalFilter)}
                >
                  <option value="all">Tất cả tín hiệu</option>
                  <option value="at_risk">Cần chú ý ({counts.at_risk})</option>
                  <option value="low_credits">Sắp hết buổi (≤2)</option>
                  <option value="unbooked_over_7d">Chưa đặt &gt;7 ngày</option>
                  <option value="overdue_assignments">Bài quá hạn</option>
                  <option value="reassessment_due">Đến hạn đánh giá lại</option>
                  <option value="awaiting_onboarding">Chờ lộ trình đầu vào</option>
                </NativeSelect>
              </div>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchTerm('');
                    setSignalFilter('all');
                  }}
                >
                  Xóa bộ lọc
                </Button>
              )}
            </div>
          </div>

          <section
            aria-label="Danh sách học viên"
            className="overflow-hidden rounded-xl border border-border bg-card"
          >
            <div
              className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(132px,0.95fr)_auto] items-center gap-4 border-b border-border bg-muted/35 px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid"
              aria-hidden="true"
            >
              <span>Học viên</span>
              <span>Trạng thái &amp; ghi chú</span>
              <span>Số buổi còn lại</span>
              <span className="text-right">Thao tác</span>
            </div>

            {filtered.length === 0 ? (
              <div className="p-6">
                <Empty
                  action={
                    hasActiveFilters ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSearchTerm('');
                          setSignalFilter('all');
                        }}
                      >
                        Xóa bộ lọc
                      </Button>
                    ) : activeTab === 'active' && counts.closedCount > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setActiveTab('closed')}
                      >
                        Xem học viên đã kết thúc
                      </Button>
                    ) : undefined
                  }
                >
                  {activeTab === 'closed' && !hasActiveFilters
                    ? 'Chưa có học viên nào kết thúc khóa học.'
                    : 'Không tìm thấy học viên phù hợp với bộ lọc hiện tại.'}
                </Empty>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filtered.map((item) => {
                  const name = resolveStudentName(
                    item.student_id,
                    workspace.studentNames,
                    item.student_name,
                  );
                  const statusBadge = primaryStatusBadge(item);
                  const dotLevel = riskDotLevel(item);
                  const remainingUnitsLabel = formatRosterRemainingUnits(
                    item.available_lesson_units,
                    item.booked_lesson_units,
                  );
                  const progressMeta = formatRosterProgressMeta(item);
                  const streakText =
                    progressMeta.streakLabel ??
                    (typeof item.streak_days === 'number' && Number.isFinite(item.streak_days)
                      ? `Chuỗi ${Math.max(0, Math.trunc(item.streak_days))} ngày`
                      : null);

                  const attentionNotes: Array<{
                    key: string;
                    text: string;
                    tone: 'info' | 'warning' | 'danger';
                  }> = [];
                  if (item.pending_grading_count > 0) {
                    attentionNotes.push({
                      key: 'pending-grading',
                      text: `${item.pending_grading_count} bài chờ chấm`,
                      tone: 'info',
                    });
                  }
                  if (item.risk_flags.includes('overdue_assignments')) {
                    attentionNotes.push({
                      key: 'overdue',
                      text: `${item.overdue_assignments_count} bài quá hạn`,
                      tone: 'danger',
                    });
                  }
                  if (item.risk_flags.includes('unbooked_over_7d')) {
                    attentionNotes.push({
                      key: 'unbooked',
                      text:
                        item.days_since_last_lesson === null
                          ? 'Chưa có buổi sắp tới >7 ngày'
                          : `${item.days_since_last_lesson} ngày chưa đặt lịch`,
                      tone: 'warning',
                    });
                  }
                  if (item.risk_flags.includes('reassessment_due')) {
                    attentionNotes.push({
                      key: 'reassessment',
                      text: 'Đến hạn đánh giá lại',
                      tone: 'warning',
                    });
                  }

                  return (
                    <article
                      key={item.enrollment_id}
                      className="teacher-roster-row grid grid-cols-1 items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/35 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(132px,0.95fr)_auto] md:gap-4"
                    >
                      {/* Col 1: Student identity & course */}
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="teacher-roster-avatar-wrap">
                          <Avatar className="size-10 rounded-lg border-0">
                            <AvatarFallback
                              className={cn(
                                'rounded-lg text-xs font-semibold',
                                'tone-' + avatarTone(item.student_id),
                              )}
                            >
                              {studentInitials(name)}
                            </AvatarFallback>
                          </Avatar>
                          {dotLevel && (
                            <span
                              className="teacher-risk-dot"
                              data-risk-level={dotLevel}
                              aria-hidden="true"
                            />
                          )}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <Link
                            to={'/teacher/hoc-vien?ho-so=' + item.enrollment_id}
                            className="truncate text-sm font-semibold text-foreground hover:underline"
                          >
                            {name}
                          </Link>
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                            <span className="truncate">{item.course_title}</span>
                            {progressMeta.cefrLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span data-testid="roster-cefr-badge">
                                  {progressMeta.cefrLabel}
                                </span>
                              </>
                            )}
                            {streakText && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span data-testid="roster-streak-badge">{streakText}</span>
                              </>
                            )}
                            {progressMeta.studyHoursLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span data-testid="roster-hours-badge">
                                  {progressMeta.studyHoursLabel}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Col 2: Clean status + inline attention cues */}
                      <div className="flex min-w-0 flex-col items-start gap-1">
                        <Badge variant={statusBadge.variant} className="font-medium">
                          {statusBadge.label}
                        </Badge>
                        {attentionNotes.length > 0 && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            {attentionNotes.map((note, idx) => (
                              <span
                                key={note.key}
                                className={cn(
                                  'inline-flex items-center gap-1.5 font-medium',
                                  note.tone === 'danger' && 'text-status-danger-fg',
                                  note.tone === 'warning' && 'text-status-warning-fg',
                                  note.tone === 'info' && 'text-status-info-fg',
                                )}
                              >
                                {idx > 0 && (
                                  <span aria-hidden="true" className="text-muted-foreground">
                                    ·
                                  </span>
                                )}
                                <span>{note.text}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Col 3: Prepaid lesson balance (Preply style) */}
                      <div className="flex flex-row items-baseline justify-between gap-2 tabular-nums md:flex-col md:items-start md:gap-0.5">
                        {item.status !== 'closed' ? (
                          <>
                            <span
                              className={cn(
                                'text-sm font-medium',
                                item.risk_flags.includes('low_credits')
                                  ? 'text-status-warning-fg'
                                  : 'text-foreground',
                              )}
                            >
                              {remainingUnitsLabel}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {item.completed_lessons_count}/{item.package_units} buổi đã học
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-sm font-medium text-muted-foreground">
                              Đã hoàn tất
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {item.completed_lessons_count}/{item.package_units} buổi
                            </span>
                          </>
                        )}
                      </div>

                      {/* Col 4: Compact icon quick actions (Preply style) */}
                      <div className="flex items-center justify-end gap-0.5">
                        <Button variant="ghost" size="icon" asChild>
                          <Link
                            to={'/teacher?khoa=' + encodeURIComponent(item.course_title)}
                            aria-label={'Lịch dạy · ' + name}
                            title="Lịch dạy"
                          >
                            <IconCalendar stroke={1.75} aria-hidden="true" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" asChild>
                          <Link
                            to={'/teacher/bai-tap?ho-so=' + item.enrollment_id}
                            aria-label={'Bài tập · ' + name}
                            title="Bài tập"
                          >
                            <IconClipboardText stroke={1.75} aria-hidden="true" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" asChild>
                          <Link
                            to={'/teacher/danh-gia?ho-so=' + item.enrollment_id}
                            aria-label="Đánh giá"
                            title="Đánh giá năng lực"
                          >
                            <IconChartBar stroke={1.75} aria-hidden="true" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" asChild>
                          <Link
                            to="/teacher/tin-nhan"
                            aria-label={'Nhắn tin · ' + name}
                            title="Nhắn tin"
                          >
                            <IconMessageCircle stroke={1.75} aria-hidden="true" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" asChild>
                          <Link
                            to={'/teacher/hoc-vien?ho-so=' + item.enrollment_id}
                            aria-label="Mở hồ sơ"
                            title="Mở hồ sơ học viên"
                          >
                            <IconArrowRight stroke={1.75} aria-hidden="true" />
                          </Link>
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={'Thêm thao tác · ' + name}
                              title="Thêm thao tác"
                            >
                              <IconDots stroke={1.75} aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" workspaceShell="teacher">
                            <DropdownMenuGroup>
                              <DropdownMenuItem asChild>
                                <Link to={'/teacher/hoc-vien?ho-so=' + item.enrollment_id}>
                                  <IconUser stroke={1.75} aria-hidden="true" />
                                  <span>Mở hồ sơ học viên</span>
                                </Link>
                              </DropdownMenuItem>
                              <DropdownMenuItem asChild>
                                <Link to={'/teacher/hoc-vien/tien-bo?ho-so=' + item.enrollment_id}>
                                  <IconTrendingUp stroke={1.75} aria-hidden="true" />
                                  <span>Tiến bộ học tập</span>
                                </Link>
                              </DropdownMenuItem>
                              <DropdownMenuItem asChild>
                                <Link to={'/teacher/hoc-vien/lich-su?ho-so=' + item.enrollment_id}>
                                  <IconHistory stroke={1.75} aria-hidden="true" />
                                  <span>Nhật ký thay đổi</span>
                                </Link>
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
