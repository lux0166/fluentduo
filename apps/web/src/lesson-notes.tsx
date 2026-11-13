import { useEffect, useRef, useState } from 'react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Output } from './api';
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
import './lesson-workbench.css';

export type LessonNote = Output<'/api/v1/lessons/{id}/notes'>;
type NoteBody = Input<'/api/v1/lessons/{id}/notes', 'put'>;
type Values = Pick<LessonNote, 'summary' | 'strengths' | 'improvements'>;
const labels = {
  summary: 'Tổng kết buổi học',
  strengths: 'Điểm làm tốt',
  improvements: 'Phần cần luyện thêm',
};
const fields = {
  summary: 'Nhập tổng kết từ 1 đến 5.000 ký tự.',
  strengths: 'Điểm làm tốt không được dài quá 5.000 ký tự.',
  improvements: 'Phần cần luyện thêm không được dài quá 5.000 ký tự.',
};
const valuesOf = (note?: LessonNote | null): Values => ({
  summary: note?.summary ?? '',
  strengths: note?.strengths ?? '',
  improvements: note?.improvements ?? '',
});
export async function getLessonNote(id: string, signal?: AbortSignal) {
  try {
    return await request<LessonNote>('/lessons/' + id + '/notes', { ...(signal && { signal }) });
  } catch (error) {
    if (errorCode(error) === 'NOT_FOUND') return null;
    throw error;
  }
}
function NoteContent({ note }: { note: LessonNote }) {
  return (
    <div className="lesson-note-content">
      {(['summary', 'strengths', 'improvements'] as const).map(
        (name) =>
          note[name] && (
            <div key={name}>
              <h3>{labels[name]}</h3>
              <p>{note[name]}</p>
            </div>
          ),
      )}
      <p className="muted lesson-note-time">
        Cập nhật {fullDay(note.updated_at)} · {timeLabel(note.updated_at)}
      </p>
    </div>
  );
}
export function LessonNotes({
  lessonId,
  canEdit,
  revision,
}: {
  lessonId: string;
  canEdit: boolean;
  revision: number;
}) {
  const { result, reload } = useLoad(lessonId + ':' + revision, (signal) =>
    getLessonNote(lessonId, signal),
  );
  const [editing, setEditing] = useState<{ note: LessonNote | null }>();
  const [message, setMessage] = useState('');
  const returnFocus = useRef(false);
  useEffect(() => {
    if (!editing && result.state === 'ready' && returnFocus.current) {
      const button = document.getElementById('lesson-note-edit');
      button?.focus();
      if (button) keepFocusedControlVisible(button);
      returnFocus.current = false;
    }
  }, [editing, result.state]);
  return (
    <section className="panel section-gap" aria-labelledby="lesson-notes-title">
      <div className="panel-heading">
        <div>
          <h2 id="lesson-notes-title">Nhận xét buổi học</h2>
          {canEdit && <p>Học viên xem được nhận xét ngay sau khi lưu.</p>}
        </div>
        {canEdit && !editing && result.state === 'ready' && (
          <button
            id="lesson-note-edit"
            className="button secondary"
            onClick={() => {
              setMessage('');
              setEditing({ note: result.data });
            }}
          >
            {result.data ? 'Sửa nhận xét' : 'Viết nhận xét'}
          </button>
        )}
      </div>
      {message && <Notice>{message}</Notice>}
      {editing ? (
        <NoteForm
          lessonId={lessonId}
          initial={editing.note}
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
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : result.data ? (
        <NoteContent note={result.data} />
      ) : (
        <Empty>Giáo viên chưa ghi nhận xét cho buổi học này.</Empty>
      )}
    </section>
  );
}
function NoteForm({
  lessonId,
  initial,
  close,
  saved,
}: {
  lessonId: string;
  initial: LessonNote | null;
  close: () => void;
  saved: (confirmation: string) => void;
}) {
  const [values, setValues] = useState(valuesOf(initial));
  const [version, setVersion] = useState(initial?.version ?? 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState('');
  const [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<LessonNote | null>();
  const [pending, setPending] = useState<NoteBody>(),
    [match, setMatch] = useState(false);
  const action = useAction();
  const focusVisibility = useFormFocusVisibility();
  const firstInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    firstInput.current?.focus();
    if (firstInput.current) keepFocusedControlVisible(firstInput.current);
  }, []);
  async function readLatest() {
    const row = await getLessonNote(lessonId, timeoutSignal());
    setLatest(row);
    return row;
  }
  async function reconcile(body: NoteBody) {
    const row = await readLatest();
    setMatch(
      Boolean(
        row &&
        row.version > body.version &&
        row.summary === body.summary &&
        row.strengths === body.strengths &&
        row.improvements === body.improvements,
      ),
    );
  }
  return (
    <form
      noValidate
      {...focusVisibility}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || conflict) return;
        const next = Object.fromEntries(
          Object.entries(values).map(([name, value]) => [name, value.trim()]),
        ) as Values;
        const invalid: Record<string, string> = {};
        for (const name of ['summary', 'strengths', 'improvements'] as const)
          if (next[name].length > 5000 || (name === 'summary' && !next.summary))
            invalid[name] = fields[name];
        setErrors(invalid);
        focusField('lesson-note-', invalid);
        if (Object.keys(invalid).length) return;
        const body: NoteBody = { ...next, version };
        void action.run(async () => {
          try {
            await request<LessonNote>('/lessons/' + lessonId + '/notes', { method: 'PUT', body });
            saved('Đã lưu nhận xét buổi học.');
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
            const invalidFields = serverFields(error, fields);
            setErrors(invalidFields);
            focusField('lesson-note-', invalidFields);
            if (!Object.keys(invalidFields).length) throw error;
          }
        });
      }}
    >
      {(['summary', 'strengths', 'improvements'] as const).map((name) => (
        <Field
          key={name}
          id={'lesson-note-' + name}
          label={labels[name]}
          help={
            name === 'summary'
              ? 'Bắt buộc. Tối đa 5.000 ký tự.'
              : 'Không bắt buộc. Tối đa 5.000 ký tự.'
          }
          error={errors[name]}
        >
          <textarea
            id={'lesson-note-' + name}
            ref={name === 'summary' ? firstInput : undefined}
            rows={name === 'summary' ? 5 : 3}
            value={values[name]}
            maxLength={5000}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(errors[name])}
            aria-describedby={
              'lesson-note-' +
              name +
              '-help' +
              (errors[name] ? ' lesson-note-' + name + '-error' : '')
            }
            onChange={(event) => setValues({ ...values, [name]: event.target.value })}
          />
        </Field>
      ))}
      {action.error && <Notice error>{action.error}</Notice>}
      {choice && <Notice>{choice}</Notice>}
      {conflict && (
        <div className="lesson-comparison" role="alert">
          <p>
            Nhận xét đã thay đổi. Nội dung đang nhập vẫn được giữ. Kiểm tra bản mới trước khi lưu.
          </p>
          {latest ? (
            <>
              <NoteContent note={latest} />
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setVersion(latest.version);
                  setConflict(false);
                  setChoice('Đã giữ nội dung đang nhập. Lưu sẽ thay thế nhận xét vừa xem.');
                  action.clearError();
                }}
              >
                Giữ nội dung đang nhập
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setValues(valuesOf(latest));
                  setVersion(latest.version);
                  setConflict(false);
                  setErrors({});
                  setChoice('Đã nạp nhận xét hiện tại trên hệ thống.');
                  action.clearError();
                }}
              >
                Nạp nhận xét mới
              </button>
            </>
          ) : latest === null ? (
            <p>Chưa đọc được nhận xét hiện tại. Về buổi học để kiểm tra lại.</p>
          ) : (
            <button
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await readLatest();
                })
              }
            >
              Tải nhận xét mới
            </button>
          )}
        </div>
      )}
      {pending && (
        <div className="lesson-comparison" role="status">
          <p>
            {match
              ? 'Đã tìm thấy nhận xét trùng nội dung trên hệ thống. Mở lại nhận xét để kiểm tra.'
              : 'Chưa xác nhận được kết quả lưu. Nội dung đang nhập vẫn được giữ. Hãy kiểm tra lại kết quả.'}
          </p>
          {match ? (
            <button
              type="button"
              className="button secondary"
              onClick={() => saved('Đã tìm thấy nhận xét trùng nội dung trên hệ thống.')}
            >
              Xem nhận xét đã lưu
            </button>
          ) : (
            <button
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={() => void action.run(() => reconcile(pending))}
            >
              Kiểm tra kết quả
            </button>
          )}
        </div>
      )}
      <div className="form-actions">
        <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
          Về nhận xét
        </button>
        <button className="button primary" disabled={action.busy || Boolean(pending) || conflict}>
          {action.busy ? 'Đang lưu…' : 'Lưu nhận xét'}
        </button>
      </div>
    </form>
  );
}
