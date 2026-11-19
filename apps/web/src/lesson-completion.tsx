import { useEffect, useState } from 'react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Lesson, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { getLessonNote } from './lesson-notes';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { Field, LoadState, Modal, Notice, lessonStatus } from './ui';
type Body = Input<'/api/v1/lessons/{id}/completions'>;
type Completed = Output<'/api/v1/lessons/{id}/completions', 'post'>;

export function CompletionForm({
  lesson,
  close,
  saved,
}: {
  lesson: Lesson;
  close: () => void;
  saved: (row: Completed) => void;
}) {
  const { result, reload } = useLoad(lesson.id, (signal) => getLessonNote(lesson.id, signal));
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Xác nhận kết thúc buổi học" close={close} busy={busy}>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <CompletionFields
          lesson={lesson}
          summary={result.data?.summary ?? ''}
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
  close,
  saved,
  onBusy,
}: {
  lesson: Lesson;
  summary: string;
  close: () => void;
  saved: (row: Completed) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [attendance, setAttendance] = useState<Body['attendance']>('attended');
  const [summary, setSummary] = useState(initialSummary),
    [version, setVersion] = useState(lesson.version);
  const [summaryError, setSummaryError] = useState('');
  const [pending, setPending] = useState<Body>(),
    [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<Lesson>();
  const action = useAction();
  useEffect(() => {
    onBusy(action.busy);
  }, [action.busy, onBusy]);
  useEffect(() => {
    document.getElementById('completion-attendance')?.focus();
  }, []);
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
          const body: Body = pending ?? { attendance, summary: summary.trim(), version };
          void action.run(
            async () => {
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
                ? 'Chưa đến giờ kết thúc buổi học. Bạn có thể xác nhận từ ' +
                  fullDay(lesson.ends_at) +
                  ' · ' +
                  timeLabel(lesson.ends_at) +
                  ' (giờ Việt Nam).'
                : errorMessage(error),
          );
        }}
      >
        <Field id="completion-attendance" label="Tình trạng tham gia">
          <select
            id="completion-attendance"
            value={attendance}
            disabled={action.busy || Boolean(pending)}
            onChange={(event) => setAttendance(event.target.value as Body['attendance'])}
          >
            <option value="attended">Đã học</option>
            <option value="no_show">Vắng mặt</option>
          </select>
        </Field>
        <Field id="completion-summary" label="Tổng kết buổi học" error={summaryError}>
          <textarea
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
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      setVersion(latest.version);
                      setConflict(false);
                      action.clearError();
                    }}
                  >
                    Dùng thông tin buổi học mới
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="button secondary"
                disabled={action.busy}
                onClick={() => void action.run(readLatest)}
              >
                Tải thông tin mới
              </button>
            )}
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Về buổi học
          </button>
          <button className="button primary" disabled={action.busy || conflict}>
            {action.busy ? 'Đang xác nhận…' : pending ? 'Thử lại xác nhận' : 'Xác nhận buổi học'}
          </button>
        </div>
      </form>
    </>
  );
}
