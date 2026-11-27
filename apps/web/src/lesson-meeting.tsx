import { useState } from 'react';
import { request, timeoutSignal, useAction } from './api';
import type { Lesson } from './api';
import { errorCode } from './copy';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { Field, Modal, Notice, lessonStatus } from './ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function MeetingForm({
  lesson,
  close,
  saved,
}: {
  lesson: Lesson;
  close: () => void;
  saved: (row: Lesson, message: string) => void;
}) {
  const [value, setValue] = useState(lesson.meeting_url ?? '');
  const [version, setVersion] = useState(lesson.version);
  const [fieldError, setFieldError] = useState('');
  const [choice, setChoice] = useState('');
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<Lesson>();
  const [pending, setPending] = useState<string>();
  const [match, setMatch] = useState<Lesson>();
  const action = useAction();
  async function readLatest() {
    const row = await request<Lesson>('/lessons/' + lesson.id, {
      signal: timeoutSignal(),
    });
    setLatest(row);
    return row;
  }
  async function reconcile(url: string) {
    const row = await readLatest();
    setMatch(row.version > version && row.meeting_url === url ? row : undefined);
  }
  return (
    <Modal
      title={lesson.meeting_url ? 'Sửa liên kết học' : 'Thêm liên kết học'}
      close={close}
      busy={action.busy}
      initialFocusId="meeting-url"
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (pending || conflict) return;
          let url: URL;
          try {
            url = new URL(value.trim());
            if (url.protocol !== 'https:' || url.username || url.password || url.port)
              throw new Error();
          } catch {
            setFieldError('Dán liên kết phòng học hợp lệ bắt đầu bằng https://.');
            focusField('meeting-', { url: '' });
            return;
          }
          setFieldError('');
          const meeting_url = url.href;
          void action.run(async () => {
            try {
              const row = await request<Lesson>('/lessons/' + lesson.id + '/meeting-link', {
                method: 'PATCH',
                body: { meeting_url, version },
              });
              saved(row, 'Đã lưu liên kết học.');
            } catch (error) {
              if (uncertainWrite(error)) {
                setPending(meeting_url);
                await reconcile(meeting_url);
                return;
              }
              if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(error))) {
                setConflict(true);
                await readLatest();
                return;
              }
              const fields = serverFields(error, { meeting_url: 'Dán liên kết phòng học hợp lệ.' });
              if (errorCode(error) === 'INVALID_MEETING_URL' || fields.meeting_url) {
                setFieldError(
                  fields.meeting_url ??
                    'Liên kết chưa được chấp nhận. Hãy kiểm tra địa chỉ phòng học hoặc liên hệ quản trị.',
                );
                document.getElementById('meeting-url')?.focus();
                return;
              }
              throw error;
            }
          });
        }}
      >
        <Field
          id="meeting-url"
          label="Liên kết phòng học"
          help="Dán liên kết phòng học bắt đầu bằng https://."
          error={fieldError}
        >
          <Input
            id="meeting-url"
            type="url"
            value={value}
            maxLength={2048}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(fieldError)}
            aria-describedby={'meeting-url-help' + (fieldError ? ' meeting-url-error' : '')}
            onChange={(event) => setValue(event.target.value)}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        {choice && <Notice>{choice}</Notice>}
        {conflict && (
          <div className="lesson-comparison" role="alert">
            <p>
              Thông tin buổi học đã thay đổi. Liên kết đang nhập vẫn được giữ. Kiểm tra bản mới
              trước khi lưu.
            </p>
            {latest ? (
              <>
                <p>
                  Trạng thái: {lessonStatus[latest.status]}
                  <br />
                  Liên kết hiện tại:{' '}
                  <span className="lesson-url">{latest.meeting_url ?? 'Chưa có liên kết'}</span>
                </p>
                {latest.status === 'scheduled' ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setVersion(latest.version);
                        setConflict(false);
                        setChoice('Đã giữ liên kết đang nhập. Lưu sẽ thay thế liên kết vừa xem.');
                        action.clearError();
                      }}
                    >
                      Giữ liên kết đang nhập
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setValue(latest.meeting_url ?? '');
                        setVersion(latest.version);
                        setConflict(false);
                        setFieldError('');
                        setChoice('Đã nạp liên kết hiện tại trên hệ thống.');
                        action.clearError();
                      }}
                    >
                      Nạp liên kết mới
                    </Button>
                  </div>
                ) : (
                  <p>Chỉ có thể sửa liên kết khi buổi học đang được đặt.</p>
                )}
              </>
            ) : (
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
                Tải thông tin mới
              </Button>
            )}
          </div>
        )}
        {pending && (
          <div className="lesson-comparison" role="status">
            <p>
              {match
                ? 'Đã tìm thấy liên kết này trên hệ thống. Mở lại buổi học để kiểm tra.'
                : 'Chưa xác nhận được kết quả lưu. Liên kết đang nhập vẫn được giữ. Hãy kiểm tra lại kết quả.'}
            </p>
            {match ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => saved(match, 'Đã tìm thấy liên kết này trên hệ thống.')}
              >
                Xem buổi học đã cập nhật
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
            {action.busy ? 'Đang lưu…' : 'Lưu liên kết'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
