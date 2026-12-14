import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import {
  IconChevronDown,
  IconChevronUp,
  IconExternalLink,
  IconPlus,
  IconRefresh,
  IconSend,
} from '@tabler/icons-react';
import { collectPages, request, useLoad } from './api';
import type { Assignment, Input, Submission } from './api';
import { skillNames } from './assessment-data';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { errorCode, errorMessage } from './copy';
import { Button } from './components/ui/button';
import { Textarea } from './components/ui/textarea';
import { Empty, LoadState, Notice } from './ui';

const AssignForm = lazy(() => import('./learning').then((m) => ({ default: m.AssignForm })));

export interface ClassroomAssignmentsPanelProps {
  lessonId: string;
  enrollmentId: string;
  role: 'teacher' | 'student';
  canTeach: boolean;
  enrollmentClosed: boolean;
  lessonCancelled: boolean;
  refreshToken?: number;
  onCountChange?: (count: number) => void;
}

export function ClassroomAssignmentsPanel({
  lessonId,
  enrollmentId,
  role,
  canTeach,
  enrollmentClosed,
  lessonCancelled,
  refreshToken = 0,
  onCountChange,
}: ClassroomAssignmentsPanelProps) {
  const newTabHintId = useId();
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [createdAssignments, setCreatedAssignments] = useState<Assignment[]>([]);
  const [submittedIds, setSubmittedIds] = useState<Record<string, boolean>>({});
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [submitErrors, setSubmitErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');

  const assignmentsLoad = useLoad(
    `classroom-assignments:${lessonId}:${enrollmentId}`,
    async (signal) => {
      try {
        return await collectPages<Assignment>(
          '/assignments',
          { enrollment_id: enrollmentId, lesson_id: lessonId },
          signal,
        );
      } catch (caught) {
        if (errorCode(caught) === 'NOT_FOUND') return [] as Assignment[];
        throw caught;
      }
    },
    { retainOnReload: true },
  );
  const { reload: reloadAssignments } = assignmentsLoad;
  const prevRefreshTokenRef = useRef(refreshToken);

  useEffect(() => {
    prevRefreshTokenRef.current = refreshToken;
    setCreatedAssignments([]);
    setSubmittedIds({});
    setExpandedTaskId(null);
    setDraftAnswers({});
    setSubmitErrors({});
    setNotice('');
  }, [lessonId, enrollmentId]);

  useEffect(() => {
    if (refreshToken === prevRefreshTokenRef.current) return;
    prevRefreshTokenRef.current = refreshToken;
    if (refreshToken > 0) {
      reloadAssignments();
    }
  }, [refreshToken, reloadAssignments]);

  const lessonAssignments = (() => {
    const base =
      assignmentsLoad.result.state === 'ready'
        ? assignmentsLoad.result.data.filter((item) => item.lesson_id === lessonId)
        : [];
    const extras = createdAssignments.filter(
      (created) => created.lesson_id === lessonId && !base.some((item) => item.id === created.id),
    );
    return [...extras, ...base].map((item) =>
      submittedIds[item.id] && item.submission_state === 'not_submitted'
        ? { ...item, submission_state: 'submitted' as const }
        : item,
    );
  })();

  const countReady = assignmentsLoad.result.state === 'ready' || createdAssignments.length > 0;
  useEffect(() => {
    if (!countReady) return;
    onCountChange?.(lessonAssignments.length);
  }, [countReady, lessonAssignments.length, onCountChange]);

  const canAssignHomework = role === 'teacher' && canTeach && !enrollmentClosed && !lessonCancelled;

  async function handleQuickSubmit(task: Assignment) {
    const answerText = (draftAnswers[task.id] ?? '').trim();
    if (!answerText || submittingId === task.id) return;

    setSubmittingId(task.id);
    setSubmitErrors((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
    setNotice('');

    try {
      const body: Input<'/api/v1/assignments/{id}/submission', 'post'> = {
        answer_text: answerText,
        answer_url: null,
        version: 0,
      };
      await request<Submission>(`/assignments/${encodeURIComponent(task.id)}/submission`, {
        method: 'POST',
        body,
      });
      setSubmittedIds((prev) => ({ ...prev, [task.id]: true }));
      setDraftAnswers((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
      setExpandedTaskId(null);
      setNotice('Đã nộp bài.');
      assignmentsLoad.reload();
    } catch (caught) {
      setSubmitErrors((prev) => ({ ...prev, [task.id]: errorMessage(caught) }));
    } finally {
      setSubmittingId((current) => (current === task.id ? null : current));
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="classroom-assignments-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">Bài tập buổi học</h3>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Tải lại bài tập"
            title="Tải lại bài tập"
            className="min-h-11 min-w-11"
            onClick={assignmentsLoad.reload}
          >
            <IconRefresh stroke={1.75} aria-hidden="true" />
          </Button>
          {canAssignHomework && (
            <Button
              type="button"
              size="sm"
              data-testid="classroom-assign-btn"
              onClick={() => {
                setNotice('');
                setAssignModalOpen(true);
              }}
            >
              <IconPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Giao bài tập</span>
            </Button>
          )}
        </div>
      </div>

      {role === 'teacher' && canTeach && enrollmentClosed && (
        <Notice>Hồ sơ học đã kết thúc nên không thể giao thêm bài tập.</Notice>
      )}
      {notice && <Notice>{notice}</Notice>}

      {assignmentsLoad.result.state === 'error' && lessonAssignments.length === 0 ? (
        <LoadState message={assignmentsLoad.result.message} retry={assignmentsLoad.reload} />
      ) : assignmentsLoad.result.state === 'loading' && lessonAssignments.length === 0 ? (
        <LoadState />
      ) : lessonAssignments.length === 0 ? (
        <Empty>Chưa có bài tập cho buổi học này.</Empty>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {lessonAssignments.map((task) => {
            const href =
              role === 'teacher'
                ? `/teacher/hoc-vien/bai-tap/${encodeURIComponent(task.id)}?ho-so=${encodeURIComponent(enrollmentId)}`
                : `/student/bai-tap/${encodeURIComponent(task.id)}?ho-so=${encodeURIComponent(enrollmentId)}`;
            const canQuickSubmit =
              role === 'student' &&
              task.submission_state === 'not_submitted' &&
              !enrollmentClosed &&
              !lessonCancelled;
            const expanded = expandedTaskId === task.id;
            const draft = draftAnswers[task.id] ?? '';
            const taskError = submitErrors[task.id];
            const isSubmitting = submittingId === task.id;

            return (
              <li
                key={task.id}
                data-testid={`classroom-assignment-item-${task.id}`}
                className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 text-sm font-medium break-words text-foreground">
                    {task.title}
                  </p>
                  <AssignmentState assignment={task} />
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">{assignmentDeadline(task)}</span>
                  {task.focus_skill && <span>{skillNames[task.focus_skill]}</span>}
                </div>

                {role === 'student' && !expanded && task.instructions && (
                  <p className="line-clamp-3 text-xs leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
                    {task.instructions}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                  {canQuickSubmit ? (
                    <Button
                      type="button"
                      variant={expanded ? 'secondary' : 'outline'}
                      size="sm"
                      data-testid={`quick-submit-toggle-${task.id}`}
                      aria-expanded={expanded}
                      onClick={() =>
                        setExpandedTaskId((current) => (current === task.id ? null : task.id))
                      }
                    >
                      {expanded ? (
                        <IconChevronUp data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      ) : (
                        <IconChevronDown
                          data-icon="inline-start"
                          stroke={1.75}
                          aria-hidden="true"
                        />
                      )}
                      <span>{expanded ? 'Thu gọn' : 'Làm & nộp ngay'}</span>
                    </Button>
                  ) : (
                    <span />
                  )}

                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-describedby={newTabHintId}
                    className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-primary underline-offset-4 hover:underline"
                  >
                    <span>
                      {role === 'teacher'
                        ? task.submission_state === 'submitted'
                          ? 'Chấm bài'
                          : 'Xem chi tiết'
                        : 'Mở trang bài tập'}
                    </span>
                    <IconExternalLink size={14} stroke={1.75} aria-hidden="true" />
                  </a>
                </div>

                {canQuickSubmit && expanded && (
                  <form
                    className="flex flex-col gap-2.5 border-t border-border pt-2.5"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleQuickSubmit(task);
                    }}
                  >
                    {task.instructions && (
                      <div className="rounded-lg border border-border bg-muted/35 p-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words text-foreground">
                        {task.instructions}
                      </div>
                    )}
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor={`quick-answer-${task.id}`}
                        className="text-xs font-medium text-foreground"
                      >
                        Nội dung bài làm
                      </label>
                      <Textarea
                        id={`quick-answer-${task.id}`}
                        data-testid={`quick-submit-textarea-${task.id}`}
                        rows={4}
                        maxLength={20000}
                        required
                        disabled={isSubmitting}
                        value={draft}
                        onChange={(event) =>
                          setDraftAnswers((prev) => ({
                            ...prev,
                            [task.id]: event.target.value,
                          }))
                        }
                      />
                    </div>
                    {taskError && <Notice error>{taskError}</Notice>}
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="submit"
                        size="sm"
                        data-testid={`quick-submit-btn-${task.id}`}
                        disabled={isSubmitting || !draft.trim()}
                      >
                        <IconSend data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        <span>{isSubmitting ? 'Đang nộp…' : 'Nộp bài'}</span>
                      </Button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>

      {assignModalOpen && (
        <Suspense fallback={null}>
          <AssignForm
            enrollmentId={enrollmentId}
            lessonId={lessonId}
            close={() => setAssignModalOpen(false)}
            saved={(assignment) => {
              setCreatedAssignments((prev) => [
                assignment,
                ...prev.filter((item) => item.id !== assignment.id),
              ]);
              setAssignModalOpen(false);
              setNotice('Đã giao bài tập.');
              assignmentsLoad.reload();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
