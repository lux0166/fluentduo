import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import {
  IconAlertTriangle,
  IconArrowUpRight,
  IconChevronDown,
  IconCircleCheck,
  IconClock,
  IconMessageChatbot,
  IconRefresh,
} from '@tabler/icons-react';
import { collectPages, isSessionLogoutInProgress, useLoad } from './api';
import type { Assignment, Enrollment } from './api';
import { useRealtimeStream } from './realtime';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { assignmentDeadline, AssignmentState } from './assignment-state';
import { copy } from './copy';
import {
  classifyAssignmentBucket,
  filterAndSortAssignments,
  formatAssignmentDueCue,
  summarizeAssignments,
} from './learner-assignments-utils';
import type { AssignmentStatusFilter } from './learner-assignments-utils';
import { LEARNER_SKILL_META, renderSkillIcon } from './learner-skill-meta';
import {
  buildPracticeSkillPath,
  type LearnerPracticeSkill,
} from './components/shell/learner-shell-nav';
import { cn } from './lib/utils';
import { Empty, Heading, LoadState } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

function withEnrollment(path: string, enrollment: Enrollment) {
  return path + '?ho-so=' + encodeURIComponent(enrollment.id);
}

function AssignmentRowCard({
  assignment,
  enrollment,
  returnTo,
  expanded,
  onToggle,
}: {
  assignment: Assignment;
  enrollment: Enrollment;
  returnTo: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const bucket = classifyAssignmentBucket(assignment);
  const dueCue = formatAssignmentDueCue(assignment);
  const skill = assignment.focus_skill;
  const isUrgent = bucket === 'overdue' || bucket === 'revision';
  const detailHref = withEnrollment('/student/bai-tap/' + assignment.id, enrollment);
  const practiceHref = skill
    ? buildPracticeSkillPath(skill as LearnerPracticeSkill, enrollment.id)
    : withEnrollment('/student/tu-luyen', enrollment);

  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 py-3.5 transition-colors first:pt-1 last:pb-1',
        bucket === 'overdue' && 'border-l-2 border-l-destructive pl-3',
        bucket === 'revision' && 'border-l-2 border-l-status-warning-fg pl-3',
      )}
    >
      <div className="fleet-tracker-row">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Link
            to={detailHref}
            state={{ returnTo }}
            className="task-link inline-flex min-h-11 max-w-full items-center text-sm font-medium leading-relaxed text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span className="truncate">{assignment.title}</span>
          </Link>

          <div className="flex flex-wrap items-center gap-1.5">
            {skill && (
              <Badge variant="outline" className="text-[11px]">
                {skillNames[skill]}
              </Badge>
            )}
            {(isUrgent || bucket === 'todo') && (
              <span
                className={cn(
                  'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
                  dueCue.tone === 'danger'
                    ? 'border-status-danger-border bg-status-danger-bg text-status-danger-fg'
                    : dueCue.tone === 'warning'
                      ? 'border-status-warning-border bg-status-warning-bg text-status-warning-fg'
                      : 'border-border/80 bg-muted/45 text-muted-foreground',
                )}
              >
                {dueCue.text}
              </span>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1 text-[13px] font-medium leading-relaxed">
          <div className="text-sm font-medium leading-relaxed text-foreground">
            {skill ? skillNames[skill] : 'Tổng hợp'}
          </div>
          <div className="truncate text-muted-foreground">{enrollment.course_title_snapshot}</div>
        </div>

        <div className="text-[13px] font-medium leading-relaxed text-muted-foreground tabular-nums">
          {assignmentDeadline(assignment)}
        </div>

        <div className="flex items-center">
          <AssignmentState assignment={assignment} />
        </div>

        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            className="fleet-circle-btn"
            aria-expanded={expanded}
            aria-label={'Xem chi tiết · ' + assignment.title}
            onClick={onToggle}
          >
            <IconChevronDown
              size={16}
              stroke={1.75}
              className={cn('transition-transform', expanded && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
          <Link
            to={detailHref}
            state={{ returnTo }}
            className="fleet-circle-btn"
            aria-label={'Mở bài tập · ' + assignment.title}
          >
            <IconArrowUpRight size={16} stroke={1.75} aria-hidden="true" />
          </Link>
        </div>
      </div>

      {expanded && (
        <div className="flex flex-col gap-3 border-t border-border/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">
            {assignment.instructions?.trim() ||
              'Mở trang chi tiết để nộp bài và xem hướng dẫn đầy đủ.'}
          </p>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" className="min-h-11 rounded-lg" asChild>
              <Link to={detailHref} state={{ returnTo }}>
                Xem chi tiết
              </Link>
            </Button>
            <Button size="sm" className="min-h-11 rounded-lg" asChild>
              <Link to={practiceHref} state={{ returnTo }}>
                {skill ? `Luyện ${skillNames[skill]} với AI` : 'Chọn ôn tập'}
              </Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function LearnerAssignmentsView({ enrollment }: { enrollment: Enrollment }) {
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;
  const [statusFilter, setStatusFilter] = useState<AssignmentStatusFilter>('all');
  const [skillFilter, setSkillFilter] = useState<Skill | ''>('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { result, reload } = useLoad(
    enrollment.id,
    (signal) => collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
    { retainOnReload: true },
  );

  const realtimeReloadTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (realtimeReloadTimerRef.current !== null) {
        window.clearTimeout(realtimeReloadTimerRef.current);
      }
    },
    [],
  );
  const handleAssignmentNotification = useEffectEvent((payload: Record<string, unknown>) => {
    if (isSessionLogoutInProgress()) return;
    if (payload.entity_type !== 'assignment') return;
    if (realtimeReloadTimerRef.current !== null) {
      window.clearTimeout(realtimeReloadTimerRef.current);
    }
    realtimeReloadTimerRef.current = window.setTimeout(() => {
      realtimeReloadTimerRef.current = null;
      if (isSessionLogoutInProgress()) return;
      reload();
    }, 200);
  });
  useRealtimeStream(
    { 'notification.created': handleAssignmentNotification },
    { enabled: Boolean(enrollment.student_id), userId: enrollment.student_id },
  );

  const assignments = result.state === 'ready' ? result.data : [];
  const summary = summarizeAssignments(assignments);
  const filtered = filterAndSortAssignments(assignments, statusFilter, skillFilter);
  const availableSkills = assessmentSkills.filter((sk) =>
    assignments.some((a) => a.focus_skill === sk),
  );

  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Bài tập"
        description={enrollment.course_title_snapshot}
        aside={
          <Button variant="outline" asChild>
            <Link to={withEnrollment('/student/tu-luyen', enrollment)}>
              <IconMessageChatbot data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Tự luyện AI</span>
            </Link>
          </Button>
        }
      />

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {assignments.length > 0 && (
            <div
              className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3"
              role="group"
              aria-label="Tổng quan bài tập"
            >
              <div className="flex flex-col justify-between gap-2 bg-[color:var(--learner-surface-card)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Cần hoàn thành</span>
                  <IconClock
                    size={16}
                    stroke={2}
                    className={summary.overdue > 0 ? 'text-status-danger-fg' : 'text-primary'}
                    aria-hidden="true"
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                    {summary.pending} bài
                  </strong>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {summary.overdue > 0
                      ? `${summary.overdue} bài quá hạn`
                      : 'Đúng tiến độ hiện tại'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-2 bg-[color:var(--learner-surface-card)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Cần sửa / Chờ chấm
                  </span>
                  <IconAlertTriangle
                    size={16}
                    stroke={2}
                    className="text-status-warning-fg"
                    aria-hidden="true"
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                    {summary.revision + summary.submitted} bài
                  </strong>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {summary.revision} cần sửa · {summary.submitted} chờ chấm
                  </span>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-2 bg-[color:var(--learner-surface-card)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Đã chấm</span>
                  <IconCircleCheck
                    size={16}
                    stroke={2}
                    className="text-status-success-fg"
                    aria-hidden="true"
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                    {summary.reviewed} bài
                  </strong>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Trên tổng {summary.total} bài được giao
                  </span>
                </div>
              </div>
            </div>
          )}

          <Card
            role="region"
            aria-label="Danh sách bài tập"
            className="overflow-hidden rounded-xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
          >
            <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
              {assignments.length > 0 && (
                <div className="flex flex-col gap-3 border-b border-border/70 pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ToggleGroup
                      type="single"
                      value={statusFilter}
                      onValueChange={(next) => {
                        if (
                          next === 'all' ||
                          next === 'todo' ||
                          next === 'revision' ||
                          next === 'submitted' ||
                          next === 'reviewed'
                        ) {
                          setStatusFilter(next);
                        }
                      }}
                      aria-label="Lọc trạng thái bài tập"
                    >
                      <ToggleGroupItem value="all" className="px-3 text-xs">
                        Tất cả ({summary.total})
                      </ToggleGroupItem>
                      <ToggleGroupItem value="todo" className="px-3 text-xs">
                        Cần làm ({summary.pending})
                      </ToggleGroupItem>
                      {summary.revision > 0 && (
                        <ToggleGroupItem value="revision" className="px-3 text-xs">
                          Cần sửa ({summary.revision})
                        </ToggleGroupItem>
                      )}
                      {summary.submitted > 0 && (
                        <ToggleGroupItem value="submitted" className="px-3 text-xs">
                          Chờ chấm ({summary.submitted})
                        </ToggleGroupItem>
                      )}
                      <ToggleGroupItem value="reviewed" className="px-3 text-xs">
                        Đã chấm ({summary.reviewed})
                      </ToggleGroupItem>
                    </ToggleGroup>

                    <Button type="button" variant="outline" size="sm" onClick={reload}>
                      <IconRefresh data-icon="inline-start" aria-hidden="true" />
                      <span>Tải lại</span>
                    </Button>
                  </div>

                  {availableSkills.length > 1 && (
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      role="group"
                      aria-label="Lọc theo kỹ năng"
                    >
                      <button
                        type="button"
                        aria-pressed={skillFilter === ''}
                        onClick={() => setSkillFilter('')}
                        className={cn(
                          'inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                          skillFilter === ''
                            ? 'border-border bg-card text-foreground shadow-xs'
                            : 'border-border/80 bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                        )}
                      >
                        Tất cả kỹ năng
                      </button>
                      {availableSkills.map((sk) => {
                        const active = skillFilter === sk;
                        const theme = LEARNER_SKILL_META[sk];
                        return (
                          <button
                            key={sk}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSkillFilter(active ? '' : sk)}
                            className={cn(
                              'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                              active
                                ? 'border-border bg-card text-foreground shadow-xs'
                                : 'border-border/80 bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                            )}
                          >
                            <span className={theme.textClass}>{renderSkillIcon(sk, 13)}</span>
                            <span>{skillNames[sk]}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {assignments.length === 0 ? (
                <Empty>{copy.noAssignments}</Empty>
              ) : filtered.length === 0 ? (
                <div className="flex flex-col items-start gap-3 rounded-lg bg-muted/35 p-4">
                  <p className="text-sm text-muted-foreground">
                    Không có bài tập nào khớp bộ lọc đang chọn.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setStatusFilter('all');
                      setSkillFilter('');
                    }}
                  >
                    Xóa bộ lọc
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col">
                  <div
                    className="hidden border-b border-border/70 pb-2.5 min-[960px]:block"
                    aria-hidden="true"
                  >
                    <div className="fleet-tracker-row text-xs font-medium text-muted-foreground">
                      <span>Bài tập</span>
                      <span>Kỹ năng &amp; khóa học</span>
                      <span>Hạn nộp</span>
                      <span>Trạng thái</span>
                      <span className="min-w-[94px] text-right">Thao tác</span>
                    </div>
                  </div>
                  <div className="flex flex-col divide-y divide-border/70">
                    {filtered.map((assignment) => (
                      <AssignmentRowCard
                        key={assignment.id}
                        assignment={assignment}
                        enrollment={enrollment}
                        returnTo={returnTo}
                        expanded={expandedId === assignment.id}
                        onToggle={() =>
                          setExpandedId((prev) => (prev === assignment.id ? null : assignment.id))
                        }
                      />
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
