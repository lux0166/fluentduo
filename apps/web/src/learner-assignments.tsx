import { useState } from 'react';
import { Link } from 'react-router';
import {
  IconAlertTriangle,
  IconChevronRight,
  IconCircleCheck,
  IconClipboardText,
  IconClock,
  IconMessageChatbot,
  IconRefresh,
} from '@tabler/icons-react';
import { collectPages, useLoad } from './api';
import type { Assignment, Enrollment } from './api';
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
}: {
  assignment: Assignment;
  enrollment: Enrollment;
}) {
  const bucket = classifyAssignmentBucket(assignment);
  const dueCue = formatAssignmentDueCue(assignment);
  const skill = assignment.focus_skill;
  const skillTheme = skill ? LEARNER_SKILL_META[skill] : null;
  const isUrgent = bucket === 'overdue' || bucket === 'revision';

  return (
    <Link
      to={withEnrollment('/student/bai-tap/' + assignment.id, enrollment)}
      className={cn(
        'task-link group flex flex-col gap-3 rounded-2xl border bg-[color:var(--learner-panel-bg)] p-3.5 transition-colors hover:bg-muted/25 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:flex-row sm:items-center sm:justify-between sm:p-4',
        bucket === 'overdue'
          ? 'border-status-danger-border/85'
          : bucket === 'revision'
            ? 'border-status-warning-border/90'
            : 'border-border/80',
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-xl border',
            skillTheme ? skillTheme.chipClass : 'border-border/80 bg-muted/50 text-foreground',
          )}
        >
          {skill ? (
            renderSkillIcon(skill, 18)
          ) : (
            <IconClipboardText size={18} stroke={1.75} aria-hidden="true" />
          )}
        </span>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold text-foreground">
              {assignment.title}
            </span>
            {skill && (
              <Badge variant="outline" className="text-[11px]">
                {skillNames[skill]}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
            <span>{assignmentDeadline(assignment)}</span>
            {isUrgent || bucket === 'todo' ? (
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
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 sm:shrink-0 sm:justify-end">
        <AssignmentState assignment={assignment} />
        <IconChevronRight
          size={17}
          stroke={1.75}
          className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </div>
    </Link>
  );
}

export function LearnerAssignmentsView({ enrollment }: { enrollment: Enrollment }) {
  const [statusFilter, setStatusFilter] = useState<AssignmentStatusFilter>('all');
  const [skillFilter, setSkillFilter] = useState<Skill | ''>('');

  const { result, reload } = useLoad(enrollment.id, (signal) =>
    collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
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
              className="grid grid-cols-1 gap-3 sm:grid-cols-3"
              role="group"
              aria-label="Tổng quan bài tập"
            >
              <div className="flex flex-col justify-between gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-4 shadow-none">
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

              <div className="flex flex-col justify-between gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-4 shadow-none">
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

              <div className="flex flex-col justify-between gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-4 shadow-none">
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
            className="overflow-hidden rounded-3xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
          >
            <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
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
                <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border bg-muted/25 p-5">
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
                <div className="flex flex-col gap-2.5">
                  {filtered.map((assignment) => (
                    <AssignmentRowCard
                      key={assignment.id}
                      assignment={assignment}
                      enrollment={enrollment}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
