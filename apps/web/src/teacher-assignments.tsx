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

  return (
    <div className="teacher-assignments-page">
      <Heading
        title="Bài tập"
        description="Theo dõi bài tập đã giao, chấm bài đã nộp và quản lý yêu cầu sửa bài."
        aside={
          <div className="teacher-assignments-actions">
            <Link className="button secondary" to={'/teacher/bai-tap/cham-lien-tiep' + filterQuery}>
              Chấm liên tiếp
            </Link>
            {activeEnrollments.length > 0 && (
              <>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setConfirmation('');
                    setAssignFromTemplateOpen(true);
                  }}
                >
                  <IconBook size={16} aria-hidden="true" />
                  <span>Giao từ mẫu</span>
                </button>
                <button
                  type="button"
                  className="button primary"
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
                  <IconPlus size={16} aria-hidden="true" />
                  <span>Giao bài tập</span>
                </button>
              </>
            )}
          </div>
        }
      />

      {confirmation && <Notice>{confirmation}</Notice>}

      <section className="panel" aria-label="Bộ lọc bài tập">
        <div className="teacher-tab-strip" role="tablist" aria-label="Trạng thái bài nộp">
          {STATE_TABS.map((tab) => (
            <button
              key={tab.value || 'all'}
              type="button"
              role="tab"
              aria-selected={stateFilter === tab.value}
              className={'teacher-tab-btn' + (stateFilter === tab.value ? ' is-active' : '')}
              onClick={() => updateFilters({ state: tab.value })}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="teacher-filter-bar teacher-filter-bar-compact">
          <Field id="assign-filter-skill" label="Kỹ năng">
            <select
              id="assign-filter-skill"
              value={skillFilter}
              onChange={(event) => updateFilters({ skill: event.target.value as '' | Skill })}
            >
              <option value="">Tất cả kỹ năng</option>
              {assessmentSkills.map((skill) => (
                <option key={skill} value={skill}>
                  {skillNames[skill]}
                </option>
              ))}
            </select>
          </Field>

          <Field id="assign-filter-enrollment" label="Học viên / Hồ sơ">
            <select
              id="assign-filter-enrollment"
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
            </select>
          </Field>
        </div>
      </section>

      <section className="panel section-gap" aria-label="Danh sách bài tập">
        <div className="panel-heading">
          <h2>Danh sách bài tập</h2>
          {result.state === 'ready' && (
            <span className="pill">{result.data.items.length} bài trong trang</span>
          )}
        </div>

        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.items.length === 0 ? (
          <Empty
            action={
              stateFilter || skillFilter || enrollmentFilter ? (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => updateFilters({ state: '', skill: '', enrollment: '' })}
                >
                  Xóa bộ lọc
                </button>
              ) : undefined
            }
          >
            Chưa có bài tập phù hợp với bộ lọc hiện tại.
          </Empty>
        ) : (
          <>
            {result.data.items.map((task) => {
              const enrollment = enrollmentById.get(task.enrollment_id);
              const studentName = enrollment
                ? resolveStudentName(
                    enrollment.student_id,
                    workspace.studentNames,
                    enrollment.student_display_name,
                  )
                : 'Học viên';
              return (
                <div className="flex flex-wrap items-center gap-2" key={task.id}>
                  <Link
                    className="list-row task-link min-w-0 flex-1"
                    to={'/teacher/hoc-vien/bai-tap/' + task.id + '?ho-so=' + task.enrollment_id}
                  >
                    {enrollment ? (
                      <span className={'teacher-avatar tone-' + avatarTone(enrollment.student_id)}>
                        {studentInitials(studentName)}
                      </span>
                    ) : (
                      <span className="tile-icon">
                        <IconClipboardText size={22} aria-hidden="true" />
                      </span>
                    )}
                    <span className="row-copy">
                      <strong>{task.title}</strong>
                      <span>
                        {studentName}
                        {enrollment ? ' · ' + enrollment.course_title_snapshot : ''} ·{' '}
                        {assignmentDeadline(task)}
                        {task.focus_skill ? ' · ' + skillNames[task.focus_skill] : ''}
                      </span>
                    </span>
                    <AssignmentState assignment={task} />
                    <IconChevronRight size={19} aria-hidden="true" />
                  </Link>
                  {task.submission_state !== 'reviewed' && (
                    <button
                      type="button"
                      className="button secondary"
                      aria-label={`Sửa / Gia hạn ${task.title}`}
                      onClick={() => {
                        setConfirmation('');
                        setEditingTask(task);
                      }}
                    >
                      <IconEdit size={15} aria-hidden="true" />
                      <span>Sửa / Gia hạn</span>
                    </button>
                  )}
                  {task.submission_state === 'not_submitted' && (
                    <button
                      type="button"
                      className="button secondary"
                      aria-label={`Thu hồi ${task.title}`}
                      onClick={() => {
                        setConfirmation('');
                        setDeletingTask(task);
                      }}
                    >
                      <IconTrash size={15} aria-hidden="true" />
                      <span>Thu hồi</span>
                    </button>
                  )}
                </div>
              );
            })}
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
          </>
        )}
      </section>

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
