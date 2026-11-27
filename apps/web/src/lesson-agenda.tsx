import { useEffect, useId, useRef, useState } from 'react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Lesson, Output } from './api';
import { errorCode } from './copy';
import { fullDay, timeLabel } from './dates';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import {
  Empty,
  Field,
  keepFocusedControlVisible,
  LoadState,
  Notice,
  useFormFocusVisibility,
} from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import './lesson-workbench.css';

export type LessonAgenda = Output<'/api/v1/lessons/{id}/agenda'>;
type AgendaBody = Input<'/api/v1/lessons/{id}/agenda', 'put'>;
type GoalLinks = Output<'/api/v1/lessons/{id}/learning-goals'>;

export async function getLessonAgenda(id: string, signal?: AbortSignal) {
  return request<LessonAgenda>('/lessons/' + id + '/agenda', { ...(signal && { signal }) });
}

function AgendaContent({ agenda }: { agenda: LessonAgenda }) {
  const empty = !agenda.focus_prompt && !agenda.warmup_tasks && !agenda.student_questions;
  if (empty) {
    return <Empty>Chưa có nội dung chuẩn bị cho buổi học này.</Empty>;
  }
  return (
    <div className="lesson-note-content">
      {agenda.focus_prompt && (
        <div>
          <h3>Trọng tâm buổi học</h3>
          <p>{agenda.focus_prompt}</p>
          {agenda.version === 0 && (
            <p className="muted">Gợi ý từ mục tiêu chưa hoàn thành đầu tiên trong lộ trình.</p>
          )}
        </div>
      )}
      {agenda.warmup_tasks && (
        <div>
          <h3>Bài tập khởi động</h3>
          <p>{agenda.warmup_tasks}</p>
        </div>
      )}
      {agenda.student_questions && (
        <div>
          <h3>Câu hỏi của học viên</h3>
          <p>{agenda.student_questions}</p>
        </div>
      )}
      {agenda.updated_at && (
        <p className="muted lesson-note-time">
          Cập nhật {fullDay(agenda.updated_at)} · {timeLabel(agenda.updated_at)}
        </p>
      )}
    </div>
  );
}

export function LessonAgendaPanel({ lesson, revision }: { lesson: Lesson; revision: number }) {
  const titleId = useId();
  const { result, reload } = useLoad(lesson.id + ':agenda:' + revision, (signal) =>
    getLessonAgenda(lesson.id, signal),
  );
  const [editing, setEditing] = useState<{ agenda: LessonAgenda; mode: 'teaching' | 'student' }>();
  const [message, setMessage] = useState('');
  const returnFocus = useRef(false);
  useEffect(() => {
    if (!editing && result.state === 'ready' && returnFocus.current) {
      const button = document.getElementById('lesson-agenda-edit');
      button?.focus();
      if (button) keepFocusedControlVisible(button);
      returnFocus.current = false;
    }
  }, [editing, result.state]);
  const agenda = result.state === 'ready' ? result.data : undefined;
  const editMode: 'teaching' | 'student' | null = agenda?.can_edit_focus
    ? 'teaching'
    : agenda?.can_edit_questions
      ? 'student'
      : null;

  return (
    <Card className="section-gap" aria-labelledby={titleId}>
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="panel-heading flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-foreground">
              Chuẩn bị trước buổi học
            </h2>
            <p className="text-sm text-muted-foreground">
              {editMode === 'teaching'
                ? 'Giáo viên đặt trọng tâm và khởi động trước khi kết thúc buổi học.'
                : editMode === 'student'
                  ? 'Học viên có thể gửi câu hỏi trước giờ bắt đầu buổi học.'
                  : 'Trọng tâm, bài khởi động và câu hỏi trước buổi học.'}
            </p>
          </div>
          {editMode && agenda && !editing && (
            <Button
              type="button"
              variant="outline"
              id="lesson-agenda-edit"
              onClick={() => {
                setMessage('');
                setEditing({ agenda, mode: editMode });
              }}
            >
              {editMode === 'teaching'
                ? 'Chuẩn bị nội dung buổi học'
                : 'Gửi câu hỏi trước buổi học'}
            </Button>
          )}
        </div>
        {message && <Notice>{message}</Notice>}
        {editing ? (
          <AgendaForm
            lessonId={lesson.id}
            initial={editing.agenda}
            mode={editing.mode}
            close={() => {
              returnFocus.current = true;
              setEditing(undefined);
              reload();
            }}
            saved={(confirmation) => {
              returnFocus.current = true;
              setMessage(confirmation);
              setEditing(undefined);
              reload();
            }}
          />
        ) : result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <AgendaContent agenda={result.data} />
        )}
      </CardContent>
    </Card>
  );
}

const fieldErrors = {
  focus_prompt: 'Trọng tâm buổi học không được dài quá 2.000 ký tự.',
  warmup_tasks: 'Bài tập khởi động không được dài quá 2.000 ký tự.',
  student_questions: 'Câu hỏi không được dài quá 2.000 ký tự.',
};

function AgendaForm({
  lessonId,
  initial,
  mode,
  close,
  saved,
}: {
  lessonId: string;
  initial: LessonAgenda;
  mode: 'teaching' | 'student';
  close: () => void;
  saved: (confirmation: string) => void;
}) {
  const [focusPrompt, setFocusPrompt] = useState(initial.focus_prompt);
  const [warmupTasks, setWarmupTasks] = useState(initial.warmup_tasks);
  const [studentQuestions, setStudentQuestions] = useState(initial.student_questions);
  const [version, setVersion] = useState(initial.version);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<LessonAgenda>();
  const [pending, setPending] = useState<AgendaBody>();
  const [match, setMatch] = useState(false);
  const [choice, setChoice] = useState('');
  const action = useAction();
  const focusVisibility = useFormFocusVisibility();
  const firstInput = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    firstInput.current?.focus();
    if (firstInput.current) keepFocusedControlVisible(firstInput.current);
  }, []);

  async function readLatest() {
    const row = await getLessonAgenda(lessonId, timeoutSignal());
    setLatest(row);
    return row;
  }

  async function reconcile(body: AgendaBody) {
    const row = await readLatest();
    const matches =
      row.version > body.version &&
      (mode === 'teaching'
        ? row.focus_prompt === (body.focus_prompt ?? '') &&
          row.warmup_tasks === (body.warmup_tasks ?? '')
        : row.student_questions === (body.student_questions ?? ''));
    setMatch(matches);
  }

  return (
    <form
      noValidate
      {...focusVisibility}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || conflict) return;
        const invalid: Record<string, string> = {};
        if (mode === 'teaching') {
          if (focusPrompt.trim().length > 2000) invalid.focus_prompt = fieldErrors.focus_prompt;
          if (warmupTasks.trim().length > 2000) invalid.warmup_tasks = fieldErrors.warmup_tasks;
        } else if (studentQuestions.trim().length > 2000) {
          invalid.student_questions = fieldErrors.student_questions;
        }
        setErrors(invalid);
        focusField('lesson-agenda-', invalid);
        if (Object.keys(invalid).length) return;
        const body: AgendaBody =
          mode === 'teaching'
            ? {
                focus_prompt: focusPrompt.trim(),
                warmup_tasks: warmupTasks.trim(),
                version,
              }
            : {
                student_questions: studentQuestions.trim(),
                version,
              };
        void action.run(async () => {
          try {
            await request<LessonAgenda>('/lessons/' + lessonId + '/agenda', {
              method: 'PUT',
              body,
            });
            saved(
              mode === 'teaching'
                ? 'Đã lưu chuẩn bị trước buổi học.'
                : 'Đã gửi câu hỏi trước buổi học.',
            );
          } catch (error) {
            if (uncertainWrite(error)) {
              setPending(body);
              await reconcile(body);
              return;
            }
            if (errorCode(error) === 'VERSION_CONFLICT') {
              setConflict(true);
              await readLatest();
              return;
            }
            const invalidFields = serverFields(error, fieldErrors);
            setErrors(invalidFields);
            focusField('lesson-agenda-', invalidFields);
            if (!Object.keys(invalidFields).length) throw error;
          }
        });
      }}
    >
      {mode === 'teaching' ? (
        <>
          <Field
            id="lesson-agenda-focus_prompt"
            label="Trọng tâm buổi học"
            help="Tối đa 2.000 ký tự."
            error={errors.focus_prompt}
          >
            <Textarea
              id="lesson-agenda-focus_prompt"
              ref={firstInput}
              rows={3}
              maxLength={2000}
              value={focusPrompt}
              disabled={action.busy || Boolean(pending)}
              aria-invalid={Boolean(errors.focus_prompt)}
              aria-describedby={
                'lesson-agenda-focus_prompt-help' +
                (errors.focus_prompt ? ' lesson-agenda-focus_prompt-error' : '')
              }
              onChange={(event) => setFocusPrompt(event.target.value)}
            />
          </Field>
          <Field
            id="lesson-agenda-warmup_tasks"
            label="Bài tập khởi động"
            help="Không bắt buộc. Tối đa 2.000 ký tự."
            error={errors.warmup_tasks}
          >
            <Textarea
              id="lesson-agenda-warmup_tasks"
              rows={3}
              maxLength={2000}
              value={warmupTasks}
              disabled={action.busy || Boolean(pending)}
              aria-invalid={Boolean(errors.warmup_tasks)}
              aria-describedby={
                'lesson-agenda-warmup_tasks-help' +
                (errors.warmup_tasks ? ' lesson-agenda-warmup_tasks-error' : '')
              }
              onChange={(event) => setWarmupTasks(event.target.value)}
            />
          </Field>
        </>
      ) : (
        <Field
          id="lesson-agenda-student_questions"
          label="Câu hỏi trước buổi học"
          help="Có thể cập nhật trước giờ bắt đầu buổi học. Tối đa 2.000 ký tự."
          error={errors.student_questions}
        >
          <Textarea
            id="lesson-agenda-student_questions"
            ref={firstInput}
            rows={4}
            maxLength={2000}
            value={studentQuestions}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(errors.student_questions)}
            aria-describedby={
              'lesson-agenda-student_questions-help' +
              (errors.student_questions ? ' lesson-agenda-student_questions-error' : '')
            }
            onChange={(event) => setStudentQuestions(event.target.value)}
          />
        </Field>
      )}
      {action.error && <Notice error>{action.error}</Notice>}
      {choice && <Notice>{choice}</Notice>}
      {conflict && (
        <div className="lesson-comparison" role="alert">
          <p>Nội dung chuẩn bị đã thay đổi. Kiểm tra bản mới trước khi lưu.</p>
          {latest ? (
            <div className="flex flex-wrap gap-2">
              <AgendaContent agenda={latest} />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setVersion(latest.version);
                  setConflict(false);
                  setChoice('Đã giữ nội dung đang nhập. Lưu sẽ cập nhật theo phiên bản mới.');
                  action.clearError();
                }}
              >
                Giữ nội dung đang nhập
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setFocusPrompt(latest.focus_prompt);
                  setWarmupTasks(latest.warmup_tasks);
                  setStudentQuestions(latest.student_questions);
                  setVersion(latest.version);
                  setConflict(false);
                  setErrors({});
                  setChoice('Đã nạp nội dung mới nhất trên hệ thống.');
                  action.clearError();
                }}
              >
                Nạp nội dung mới
              </Button>
            </div>
          ) : (
            <div className="mt-2">
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    await readLatest();
                  })
                }
              >
                Tải lại nội dung mới nhất
              </Button>
            </div>
          )}
        </div>
      )}
      {pending && (
        <div className="lesson-comparison" role="status">
          <p>
            {match
              ? 'Đã tìm thấy nội dung chuẩn bị trên hệ thống.'
              : 'Chưa xác nhận được kết quả lưu. Hãy kiểm tra lại.'}
          </p>
          {match ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => saved('Đã tìm thấy nội dung chuẩn bị trên hệ thống.')}
            >
              Xem nội dung đã lưu
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => void action.run(() => reconcile(pending))}
            >
              Kiểm tra kết quả
            </Button>
          )}
        </div>
      )}
      <div className="form-actions flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
          Hủy
        </Button>
        <Button type="submit" disabled={action.busy || Boolean(pending) || conflict}>
          {action.busy ? 'Đang lưu…' : mode === 'teaching' ? 'Lưu chuẩn bị' : 'Lưu câu hỏi'}
        </Button>
      </div>
    </form>
  );
}

export function PreCompletionGoalPrompt({
  lessonId,
  revision,
}: {
  lessonId: string;
  revision: number;
}) {
  const { result } = useLoad(lessonId + ':goal-prompt:' + revision, async (signal) => {
    try {
      return await request<GoalLinks>('/lessons/' + lessonId + '/learning-goals', { signal });
    } catch {
      return null;
    }
  });
  if (result.state !== 'ready' || !result.data || result.data.available_items.length === 0)
    return null;
  if (result.data.items.length > 0) {
    return (
      <p className="muted lesson-goal-status">
        Đã gắn {result.data.items.length} mục tiêu lộ trình:{' '}
        {result.data.items.map((item) => item.objective).join(', ')}.
      </p>
    );
  }
  return (
    <p className="lesson-goal-prompt" role="note">
      Buổi học chưa gắn mục tiêu lộ trình. Hãy xác nhận mục tiêu trước khi kết thúc buổi học để
      tránh mất quyền cập nhật ngữ cảnh sau khi hoàn tất.
    </p>
  );
}
