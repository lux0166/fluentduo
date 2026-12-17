import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  IconBook,
  IconChevronRight,
  IconClipboardText,
  IconEdit,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import { isSessionLogoutInProgress, listPath, request, useLoad } from './api';
import type { Assignment, Enrollment, Output, User } from './api';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { useRealtimeStream } from './realtime';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { useCursorHistory } from './cursor-history';
import { AssignForm, DeleteAssignmentModal, EditAssignmentModal } from './learning';
import { AssignFromTemplateModal } from './teacher-library';
import { avatarTone, resolveStudentName, studentInitials } from './teacher-schedule-data';
import { useTeacherWorkspace } from './teacher-shell';
import { Empty, Field, Heading, LoadState, Modal, Notice, PageControls } from './ui';

type AssignmentPage = Output<'/api/v1/assignments'>;
type SubmissionStateFilter = '' | Assignment['submission_state'];

const STATE_TABS: ReadonlyArray<{ value: SubmissionStateFilter; label: string }> = [
  { value: '', label: 'Tất cả' },
  { value: 'submitted', label: 'Chờ chấm' },
  { value: 'not_submitted', label: 'Chưa nộp' },
  { value: 'revision_requested', label: 'Cần sửa' },
  { value: 'revision_expired', label: 'Quá hạn sửa' },
  { value: 'reviewed', label: 'Đã chấm' },
];

export function TeacherAssignments({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const workspace = useTeacherWorkspace();
  const stateFilter = (params.get('trang-thai') ?? '') as SubmissionStateFilter;
  const skillFilter = (params.get('ky-nang') ?? '') as '' | Skill;
  const enrollmentFilter = params.get('ho-so') ?? '';
  const cursor = params.get('sau') ?? '';

  const [pickingEnrollment, setPickingEnrollment] = useState(false);
  const [assignEnrollmentId, setAssignEnrollmentId] = useState<string | null>(null);
  const [assignFromTemplateOpen, setAssignFromTemplateOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Assignment | null>(null);
  const [deletingTask, setDeletingTask] = useState<Assignment | null>(null);
  const [selectedForNew, setSelectedForNew] = useState('');
  const [confirmation, setConfirmation] = useState('');

  const scopeKey = `teacher-assignments:${user.id}:${stateFilter}:${skillFilter}:${enrollmentFilter}`;
  const { pushCursor, popCursor, clearHistory } = useCursorHistory(scopeKey, cursor);

  const { result, reload } = useLoad(
    `${scopeKey}:${cursor}`,
    (signal) =>
      request<AssignmentPage>(
        listPath('/assignments', {
          role: 'teacher',
          ...(stateFilter && { submission_state: stateFilter }),
          ...(skillFilter && { focus_skill: skillFilter }),
          ...(enrollmentFilter && { enrollment_id: enrollmentFilter }),
          ...(cursor && { cursor }),
        }),
        { signal },
      ),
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
    { enabled: Boolean(user.id), userId: user.id },
  );

  const activeEnrollments = useMemo(
    () =>
      workspace.enrollments.filter(
        (row) => row.status !== 'closed' && row.student_id !== user.id && row.mentor_id === user.id,
      ),
    [workspace.enrollments, user.id],
  );

  const enrollmentById = useMemo(() => {
    const map = new Map<string, Enrollment>();
    for (const row of workspace.enrollments) {
      map.set(row.id, row);
    }
    return map;
  }, [workspace.enrollments]);

  function updateFilters(patch: {
    state?: SubmissionStateFilter;
    skill?: '' | Skill;
    enrollment?: string;
    nextCursor?: string;
  }) {
    clearHistory();
    const next = new URLSearchParams();
    const nextState = patch.state !== undefined ? patch.state : stateFilter;
    const nextSkill = patch.skill !== undefined ? patch.skill : skillFilter;
    const nextEnrollment = patch.enrollment !== undefined ? patch.enrollment : enrollmentFilter;
    if (nextState) next.set('trang-thai', nextState);
    if (nextSkill) next.set('ky-nang', nextSkill);
    if (nextEnrollment) next.set('ho-so', nextEnrollment);
    if (patch.nextCursor) next.set('sau', patch.nextCursor);
    setParams(next, { replace: true });
  }

  function changeCursor(nextCursor: string) {
    const next = new URLSearchParams(params);
    if (nextCursor) next.set('sau', nextCursor);
    else next.delete('sau');
    setParams(next, { replace: true });
  }

  const filterQuery = useMemo(() => {
    const next = new URLSearchParams();
    if (skillFilter) next.set('ky-nang', skillFilter);
    if (enrollmentFilter) next.set('ho-so', enrollmentFilter);
    const qs = next.toString();
    return qs ? '?' + qs : '';
  }, [skillFilter, enrollmentFilter]);

  const hasSecondaryFilters = Boolean(skillFilter || enrollmentFilter);

  return (
    <div className="teacher-assignments-page flex flex-col gap-5">
      <Heading
        title="Bài tập"
        description="Theo dõi bài tập đã giao, chấm bài đã nộp và quản lý yêu cầu sửa bài."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to={'/teacher/bai-tap/cham-lien-tiep' + filterQuery}>Chấm liên tiếp</Link>
            </Button>
            {activeEnrollments.length > 0 && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setConfirmation('');
                    setAssignFromTemplateOpen(true);
                  }}
                >
                  <IconBook data-icon="inline-start" aria-hidden="true" />
                  <span>Giao từ mẫu</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setConfirmation('');
                    if (
                      enrollmentFilter &&
                      activeEnrollments.some((e) => e.id === enrollmentFilter)
                    ) {
                      setAssignEnrollmentId(enrollmentFilter);
                    } else if (activeEnrollments.length === 1 && activeEnrollments[0]) {
                      setAssignEnrollmentId(activeEnrollments[0].id);
                    } else {
                      setSelectedForNew(activeEnrollments[0]?.id ?? '');
                      setPickingEnrollment(true);
                    }
                  }}
                >
                  <IconPlus data-icon="inline-start" aria-hidden="true" />
                  <span>Giao bài tập</span>
                </Button>
              </>
            )}
          </div>
        }
      />

      {confirmation && <Notice>{confirmation}</Notice>}

      <div className="flex flex-col gap-4">
        <div className="border-b border-border">
          <Tabs
            value={stateFilter || 'all'}
            onValueChange={(value) =>
              updateFilters({ state: (value === 'all' ? '' : value) as SubmissionStateFilter })
            }
          >
            <TabsList
              variant="line"
              aria-label="Trạng thái bài nộp"
              className="w-full justify-start overflow-x-auto p-0 sm:w-auto"
            >
              {STATE_TABS.map((tab) => (
                <TabsTrigger
                  key={tab.value || 'all'}
                  value={tab.value || 'all'}
                  className="rounded-none border-x-0 border-t-0 border-b-2 px-3 py-2.5 text-sm font-medium focus-visible:ring-offset-0 focus-visible:ring-inset data-[state=active]:border-x-0 data-[state=active]:border-t-0 data-[state=active]:border-b-primary"
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        <div
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
          role="group"
          aria-label="Bộ lọc bài tập"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="w-full sm:w-48">
              <NativeSelect
                id="assign-filter-skill"
                aria-label="Kỹ năng"
                value={skillFilter}
                onChange={(event) => updateFilters({ skill: event.target.value as '' | Skill })}
              >
                <option value="">Tất cả kỹ năng</option>
                {assessmentSkills.map((skill) => (
                  <option key={skill} value={skill}>
                    {skillNames[skill]}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="w-full sm:w-64">
              <NativeSelect
                id="assign-filter-enrollment"
                aria-label="Học viên / Hồ sơ"
                value={enrollmentFilter}
                onChange={(event) => updateFilters({ enrollment: event.target.value })}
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
              </NativeSelect>
            </div>

            {hasSecondaryFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => updateFilters({ skill: '', enrollment: '' })}
              >
                Xóa bộ lọc
              </Button>
            )}
          </div>

          {result.state === 'ready' && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {result.data.items.length} bài trong trang
            </span>
          )}
        </div>

        <section
          className="overflow-hidden rounded-xl border border-border bg-card"
          aria-label="Danh sách bài tập"
        >
          <div
            className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(124px,0.9fr)_minmax(120px,0.9fr)_auto] items-center gap-4 border-b border-border bg-muted/35 px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid"
            aria-hidden="true"
          >
            <span>Bài tập</span>
            <span>Học viên &amp; khóa học</span>
            <span>Hạn nộp</span>
            <span>Trạng thái</span>
            <span className="text-right">Thao tác</span>
          </div>

          {result.state !== 'ready' ? (
            <div className="p-6">
              <LoadState
                {...(result.state === 'error' && { message: result.message, retry: reload })}
              />
            </div>
          ) : result.data.items.length === 0 ? (
            <div className="p-6">
              <Empty
                action={
                  stateFilter || skillFilter || enrollmentFilter ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => updateFilters({ state: '', skill: '', enrollment: '' })}
                    >
                      Xóa bộ lọc
                    </Button>
                  ) : undefined
                }
              >
                Chưa có bài tập phù hợp với bộ lọc hiện tại.
              </Empty>
            </div>
          ) : (
            <>
              <div className="divide-y divide-border">
                {result.data.items.map((task) => {
                  const enrollment = enrollmentById.get(task.enrollment_id);
                  const studentName = enrollment
                    ? resolveStudentName(
                        enrollment.student_id,
                        workspace.studentNames,
                        enrollment.student_display_name,
                      )
                    : 'Học viên';
                  const detailHref =
                    '/teacher/hoc-vien/bai-tap/' + task.id + '?ho-so=' + task.enrollment_id;

                  return (
                    <article
                      key={task.id}
                      className="grid grid-cols-1 items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/35 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(124px,0.9fr)_minmax(120px,0.9fr)_auto] md:gap-4"
                    >
                      {/* Col 1: Assignment title + skill */}
                      <div className="flex min-w-0 flex-col gap-1">
                        <Link
                          to={detailHref}
                          className="task-link truncate text-sm font-semibold text-foreground hover:underline"
                        >
                          {task.title}
                        </Link>
                        {task.focus_skill && (
                          <div>
                            <Badge variant="outline" className="font-normal">
                              {skillNames[task.focus_skill]}
                            </Badge>
                          </div>
                        )}
                      </div>

                      {/* Col 2: Student + course */}
                      <div className="flex min-w-0 items-center gap-2.5">
                        {enrollment ? (
                          <Avatar className="size-8 rounded-lg border-0">
                            <AvatarFallback
                              className={cn(
                                'rounded-lg text-[11px] font-semibold',
                                'tone-' + avatarTone(enrollment.student_id),
                              )}
                            >
                              {studentInitials(studentName)}
                            </AvatarFallback>
                          </Avatar>
                        ) : (
                          <span className="tile-icon shrink-0">
                            <IconClipboardText size={18} aria-hidden="true" />
                          </span>
                        )}
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-medium text-foreground">
                            {studentName}
                          </span>
                          {enrollment && (
                            <span className="truncate text-xs text-muted-foreground">
                              {enrollment.course_title_snapshot}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Col 3: Deadline */}
                      <div className="text-xs text-muted-foreground tabular-nums md:text-sm">
                        {assignmentDeadline(task)}
                      </div>

                      {/* Col 4: Submission state */}
                      <div className="flex items-center">
                        <AssignmentState assignment={task} />
                      </div>

                      {/* Col 5: Compact inline actions */}
                      <div className="flex items-center justify-end gap-0.5">
                        {task.submission_state !== 'reviewed' && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Sửa / Gia hạn ${task.title}`}
                            title="Sửa / Gia hạn"
                            onClick={() => {
                              setConfirmation('');
                              setEditingTask(task);
                            }}
                          >
                            <IconEdit stroke={1.75} aria-hidden="true" />
                          </Button>
                        )}
                        {task.submission_state === 'not_submitted' && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Thu hồi ${task.title}`}
                            title="Thu hồi bài tập"
                            onClick={() => {
                              setConfirmation('');
                              setDeletingTask(task);
                            }}
                          >
                            <IconTrash stroke={1.75} aria-hidden="true" />
                          </Button>
                        )}
                        <Button variant="ghost" size="icon" asChild>
                          <Link
                            to={detailHref}
                            aria-label={`Mở bài tập ${task.title}`}
                            title="Mở chi tiết bài tập"
                          >
                            <IconChevronRight stroke={1.75} aria-hidden="true" />
                          </Link>
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
              <div className="border-t border-border px-4 py-2">
                <PageControls
                  label="Phân trang bài tập"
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
              </div>
            </>
          )}
        </section>
      </div>

      {pickingEnrollment && (
        <Modal title="Chọn hồ sơ để giao bài tập" close={() => setPickingEnrollment(false)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!selectedForNew) return;
              setPickingEnrollment(false);
              setAssignEnrollmentId(selectedForNew);
            }}
          >
            <Field id="pick-enrollment-assign" label="Học viên / Hồ sơ">
              <select
                id="pick-enrollment-assign"
                value={selectedForNew}
                onChange={(event) => setSelectedForNew(event.target.value)}
              >
                {activeEnrollments.map((row) => (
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
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setPickingEnrollment(false)}
              >
                Hủy
              </button>
              <button className="button primary" type="submit" disabled={!selectedForNew}>
                Tiếp tục
              </button>
            </div>
          </form>
        </Modal>
      )}

      {assignEnrollmentId && (
        <AssignForm
          enrollmentId={assignEnrollmentId}
          close={() => setAssignEnrollmentId(null)}
          saved={() => {
            setAssignEnrollmentId(null);
            setConfirmation('Đã giao bài tập mới cho học viên.');
            reload();
          }}
        />
      )}

      {assignFromTemplateOpen && (
        <AssignFromTemplateModal
          enrollments={activeEnrollments}
          studentNames={workspace.studentNames}
          initialEnrollmentId={enrollmentFilter || undefined}
          close={() => setAssignFromTemplateOpen(false)}
          assigned={(created) => {
            setAssignFromTemplateOpen(false);
            setConfirmation(`Đã giao bài tập "${created.title}" từ mẫu.`);
            reload();
          }}
        />
      )}

      {editingTask && (
        <EditAssignmentModal
          assignment={editingTask}
          close={() => setEditingTask(null)}
          saved={(updated) => {
            setEditingTask(null);
            setConfirmation(`Đã cập nhật bài tập "${updated.title}".`);
            reload();
          }}
        />
      )}

      {deletingTask && (
        <DeleteAssignmentModal
          assignment={deletingTask}
          close={() => setDeletingTask(null)}
          deleted={() => {
            setDeletingTask(null);
            setConfirmation('Đã thu hồi bài tập.');
            reload();
          }}
        />
      )}
    </div>
  );
}
