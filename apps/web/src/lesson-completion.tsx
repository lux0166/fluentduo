import { useEffect, useId, useState } from 'react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Lesson, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { fullDay, getUserTimezone, timeLabel, timezoneDisplayLabel } from './dates';
import {
  resolveCompletionEligibility,
  STUDENT_NO_SHOW_UNLOCK_MS,
  type CompletionEligibility,
} from './learner-schedule-utils';
import { getLessonNote } from './lesson-notes';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { Field, LoadState, Modal, Notice, lessonStatus } from './ui';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
type Body = Input<'/api/v1/lessons/{id}/completions'>;
type Completed = Output<'/api/v1/lessons/{id}/completions', 'post'>;
type GoalLinks = Output<'/api/v1/lessons/{id}/learning-goals'>;

export { resolveCompletionEligibility, STUDENT_NO_SHOW_UNLOCK_MS, type CompletionEligibility };

async function getLessonGoals(id: string, signal?: AbortSignal): Promise<GoalLinks | null> {
  try {
    return await request<GoalLinks>('/lessons/' + id + '/learning-goals', {
      ...(signal && { signal }),
    });
  } catch {
    return null;
  }
}

export function CompletionForm({
  lesson,
  hasNotes,
  close,
  saved,
}: {
  lesson: Lesson;
  hasNotes?: boolean | undefined;
  close: () => void;
  saved: (row: Completed) => void;
}) {
  const shouldLoadNote = (hasNotes ?? lesson.has_notes) !== false;
  const { result, reload } = useLoad(
    lesson.id + ':' + lesson.version + ':' + (shouldLoadNote ? '1' : '0'),
    async (signal) => {
      const [note, goals] = await Promise.all([
        shouldLoadNote ? getLessonNote(lesson.id, signal) : Promise.resolve(null),
        getLessonGoals(lesson.id, signal),
      ]);
      return { note, goals };
    },
  );
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Xác nhận kết thúc buổi học" close={close} busy={busy}>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <CompletionFields
          lesson={lesson}
          summary={result.data.note?.summary ?? ''}
          goals={result.data.goals}
          close={close}
          saved={saved}
          onBusy={setBusy}
        />
      )}
    </Modal>
  );
}
function CompletionFields({
  lesson,
  summary: initialSummary,
  goals: initialGoals,
  close,
  saved,
  onBusy,
}: {
  lesson: Lesson;
  summary: string;
  goals: GoalLinks | null;
  close: () => void;
  saved: (row: Completed) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [nowMs, setNowMs] = useState(Date.now);
  const eligibility = resolveCompletionEligibility(lesson, nowMs);
  const [attendance, setAttendance] = useState<Body['attendance']>(
    () => resolveCompletionEligibility(lesson).defaultAttendance,
  );
  const [summary, setSummary] = useState(initialSummary),
    [version, setVersion] = useState(lesson.version);
  const [goals, setGoals] = useState<GoalLinks | null>(initialGoals);
  const [selectedGoals, setSelectedGoals] = useState<string[]>(
    () => initialGoals?.items.map((item) => item.id) ?? [],
  );
  const [summaryError, setSummaryError] = useState('');
  const [pending, setPending] = useState<Body>(),
    [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<Lesson>();
  const action = useAction();
  useEffect(() => {
    if (eligibility.canMarkAttended || !Number.isFinite(eligibility.attendedAvailableAtMs)) return;
    const delay = Math.max(100, eligibility.attendedAvailableAtMs - nowMs + 50);
    const timer = window.setTimeout(() => setNowMs(Date.now()), Math.min(delay, 30_000));
    return () => window.clearTimeout(timer);
  }, [eligibility.canMarkAttended, eligibility.attendedAvailableAtMs, nowMs]);
  useEffect(() => {
    if (!eligibility.canMarkAttended && attendance === 'attended') {
      setAttendance('no_show');
    }
  }, [eligibility.canMarkAttended, attendance]);
  useEffect(() => {
    onBusy(action.busy);
  }, [action.busy, onBusy]);
  useEffect(() => {
    document.getElementById('completion-attendance')?.focus();
  }, []);
  const goalFieldId = useId();
  const initialGoalIds = goals?.items?.map((item) => item.id) ?? [];
  const goalsDirty =
    Boolean(goals?.can_edit) &&
    (selectedGoals.length !== initialGoalIds.length ||
      selectedGoals.some((id) => !initialGoalIds.includes(id)));
  const goalChoices = goals
    ? [
        ...new Map(
          [...(goals.available_items ?? []), ...(goals.items ?? [])].map((item) => [item.id, item]),
        ).values(),
      ]
    : [];
  async function readLatest() {
    setLatest(await request<Lesson>('/lessons/' + lesson.id, { signal: timeoutSignal() }));
  }
  return (
    <>
      <p>Cả hai lựa chọn đều tính 1 buổi đã sử dụng.</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (conflict) return;
          if (!summary.trim() || summary.trim().length > 5000) {
            setSummaryError('Nhập tổng kết từ 1 đến 5.000 ký tự.');
            focusField('completion-', { summary: '' });
            return;
          }
          setSummaryError('');
          void action.run(
            async () => {
              let nextVersion = version;
              if (!pending && goals && goalsDirty) {
                const updatedGoals = await request<GoalLinks>(
                  '/lessons/' + lesson.id + '/learning-goals',
                  {
                    method: 'PUT',
                    body: { version: goals.version, item_ids: selectedGoals },
                    signal: timeoutSignal(),
                  },
                );
                setGoals(updatedGoals);
                setSelectedGoals(updatedGoals.items.map((item) => item.id));
                const fresh = await request<Lesson>('/lessons/' + lesson.id, {
                  signal: timeoutSignal(),
                });
                nextVersion = fresh.version;
                setVersion(fresh.version);
              }
              const body: Body = pending ?? {
                attendance,
                summary: summary.trim(),
                version: nextVersion,
              };
              try {
                saved(
                  await action.send<Completed>(
                    '/lessons/' + lesson.id + '/completions',
                    { method: 'POST', body },
                    true,
                  ),
                );
              } catch (error) {
                if (uncertainWrite(error) || errorCode(error) === 'REQUEST_IN_PROGRESS') {
                  setPending(body);
                  throw error;
                }
                if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(error))) {
                  setPending(undefined);
                  setConflict(true);
                  await readLatest();
                  return;
                }
                const fields = serverFields(error, {
                  summary: 'Nhập tổng kết từ 1 đến 5.000 ký tự.',
                });
                if (fields.summary) {
                  setSummaryError(fields.summary);
                  focusField('completion-', fields);
                  return;
                }
                throw error;
              }
            },
            (error) =>
              errorCode(error) === 'TOO_EARLY'
                ? 'Chưa đến thời điểm xác nhận trạng thái này. Ghi nhận Đã học mở từ ' +
                  fullDay(lesson.ends_at) +
                  ' · ' +
                  timeLabel(lesson.ends_at) +
                  ' (' +
                  timezoneDisplayLabel(getUserTimezone()) +
                  ').'
                : errorMessage(error),
          );
        }}
      >
        <Field
          id="completion-attendance"
          label="Tình trạng tham gia"
          help={
            !eligibility.canMarkAttended
              ? `Trước giờ kết thúc buổi học (${timeLabel(lesson.ends_at)}), bạn có thể báo học viên vắng mặt sau ${eligibility.noshowGraceMinutes} phút chờ. Lựa chọn "Đã học" mở từ ${timeLabel(lesson.ends_at)}.`
              : undefined
          }
        >
          <NativeSelect
            id="completion-attendance"
            value={attendance}
            disabled={action.busy || Boolean(pending)}
            onChange={(event) => setAttendance(event.target.value as Body['attendance'])}
          >
            <option value="attended" disabled={!eligibility.canMarkAttended}>
              {eligibility.canMarkAttended ? 'Đã học' : 'Đã học (mở sau giờ kết thúc)'}
            </option>
            <option value="no_show">Vắng mặt</option>
          </NativeSelect>
        </Field>
        <Field id="completion-summary" label="Tổng kết buổi học" error={summaryError}>
          <Textarea
            id="completion-summary"
            rows={5}
            maxLength={5000}
            value={summary}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(summaryError)}
            aria-describedby={summaryError ? 'completion-summary-error' : undefined}
            onChange={(event) => setSummary(event.target.value)}
          />
        </Field>
        {goals?.can_edit && goalChoices.length > 0 && (
          <fieldset className="lesson-goal-confirm">
            <legend>Xác nhận mục tiêu buổi học trước khi kết thúc</legend>
            {selectedGoals.length === 0 && (
              <p className="muted">
                Chưa gắn mục tiêu nào. Chọn mục tiêu phù hợp trước khi kết thúc để giữ đầy đủ ngữ
                cảnh buổi học.
              </p>
            )}
            {goalChoices.map((item) => (
              <label key={item.id} htmlFor={goalFieldId + '-' + item.id}>
                <input
                  id={goalFieldId + '-' + item.id}
                  type="checkbox"
                  checked={selectedGoals.includes(item.id)}
                  disabled={action.busy || Boolean(pending)}
                  onChange={(event) =>
                    setSelectedGoals(
                      event.target.checked
                        ? [...selectedGoals, item.id]
                        : selectedGoals.filter((value) => value !== item.id),
                    )
                  }
                />
                <span>{item.objective}</span>
              </label>
            ))}
          </fieldset>
        )}
        <p className="muted">
          Xác nhận sẽ lưu tổng kết vừa nhập và chuyển 1 buổi đã giữ chỗ sang đã sử dụng. Học viên
          xem được tổng kết ngay sau khi xác nhận.
        </p>
        {action.error && <Notice error>{action.error}</Notice>}
        {pending && (
          <p className="notice notice-error" role="status">
            Chưa xác nhận được kết quả. Thử lại sẽ gửi đúng nội dung vừa xác nhận để kiểm tra kết
            quả.
          </p>
        )}
        {conflict && (
          <div className="lesson-comparison" role="alert">
            <p>
              Thông tin buổi học đã thay đổi. Tổng kết đang nhập vẫn được giữ. Kiểm tra trạng thái
              mới trước khi xác nhận.
            </p>
            {latest ? (
              <>
                <p>
                  Trạng thái: {lessonStatus[latest.status]} · {fullDay(latest.starts_at)} ·{' '}
                  {timeLabel(latest.starts_at)}
                </p>
                {latest.status === 'scheduled' && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setVersion(latest.version);
                      setConflict(false);
                      action.clearError();
                    }}
                  >
                    Dùng thông tin buổi học mới
                  </Button>
                )}
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() => void action.run(readLatest)}
              >
                Tải thông tin mới
              </Button>
            )}
          </div>
        )}
        <div className="form-actions flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
            Hủy
          </Button>
          <Button type="submit" disabled={action.busy || conflict}>
            {action.busy ? 'Đang xác nhận…' : pending ? 'Thử lại xác nhận' : 'Xác nhận buổi học'}
          </Button>
        </div>
      </form>
    </>
  );
}
