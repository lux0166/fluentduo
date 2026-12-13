import { useState } from 'react';
import { collectPages, request, timeoutSignal, useAction, useLoad } from './api';
import {
  availabilityFields,
  availabilityInput,
  availabilityTimeLabel,
  loadScheduleLimits,
  localAvailabilityTime,
} from './availability-data';
import type { Availability } from './availability-data';
import { errorCode } from './copy';
import { getUserTimezone, timezoneDisplayLabel } from './dates';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { Field, LoadState, Modal, Notice } from './ui';

export function formatAvailabilityTimezoneNote(tz: string): string {
  const display = timezoneDisplayLabel(tz).replace(/^Giờ\s+/i, '');
  return `Múi giờ: ${display}`;
}

export function AvailabilityForm({
  teacherId,
  initial,
  prefill,
  close,
  saved,
  onDeleted,
}: {
  teacherId: string;
  initial?: Availability | undefined;
  prefill?: { starts_at: string; ends_at: string } | undefined;
  close: () => void;
  saved: (row: Availability, message: string) => void;
  onDeleted?: ((id: string, message: string) => void) | undefined;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [values, setValues] = useState({
    starts_at: initial
      ? localAvailabilityTime(initial.starts_at)
      : prefill
        ? localAvailabilityTime(prefill.starts_at)
        : '',
    ends_at: initial
      ? localAvailabilityTime(initial.ends_at)
      : prefill
        ? localAvailabilityTime(prefill.ends_at)
        : '',
  });
  const [version, setVersion] = useState(initial?.version ?? 0),
    [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<Availability | null>();
  const [pending, setPending] = useState<{ starts_at: string; ends_at: string }>(),
    [match, setMatch] = useState<Availability>();
  const [message, setMessage] = useState('');
  const action = useAction();
  const limits = useLoad('scheduling-limits', loadScheduleLimits);
  const locked = action.busy || Boolean(pending);
  async function compareLatest() {
    if (!initial) return;
    try {
      setLatest(
        await request<Availability>('/teacher-availabilities/' + initial.id, {
          signal: timeoutSignal(),
        }),
      );
    } catch (error) {
      if (errorCode(error) === 'NOT_FOUND') setLatest(null);
      else throw error;
    }
  }
  async function reconcile(body: NonNullable<typeof pending>) {
    const rows = initial
      ? [
          await request<Availability>('/teacher-availabilities/' + initial.id, {
            signal: timeoutSignal(),
          }),
        ]
      : await collectPages<Availability>(
          '/teacher-availabilities',
          { teacher_id: teacherId, from: body.starts_at, to: body.ends_at },
          timeoutSignal(),
        );
    const candidates = rows.filter(
      (row) =>
        (!initial || row.version > version) &&
        Date.parse(row.starts_at) === Date.parse(body.starts_at) &&
        Date.parse(row.ends_at) === Date.parse(body.ends_at),
    );
    setMatch(candidates.length === 1 ? candidates[0] : undefined);
  }
  return (
    <Modal
      title={initial ? 'Sửa giờ rảnh' : 'Thêm giờ rảnh'}
      close={close}
      busy={action.busy}
      initialFocusId="availability-starts_at"
    >
      <p className="muted">
        {formatAvailabilityTimezoneNote(getUserTimezone())}.
        {limits.result.state === 'ready' &&
          ' Mỗi buổi học cần ' +
            limits.result.data.min_availability_ms / 60_000 +
            ' phút liên tục trong giờ rảnh.'}
      </p>
      {limits.result.state === 'error' && (
        <LoadState message={limits.result.message} retry={limits.reload} />
      )}
      <form
        className="availability-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (pending || conflict || limits.result.state !== 'ready') return;
          const input = availabilityInput(values, limits.result.data, initial);
          setErrors(input.errors);
          focusField('availability-', input.errors);
          const body = input.body;
          if (!body) return;
          void action.run(async () => {
            try {
              const row = await request<Availability>(
                initial ? '/teacher-availabilities/' + initial.id : '/teacher-availabilities',
                {
                  method: initial ? 'PATCH' : 'POST',
                  body: initial ? { ...body, version } : { ...body, teacher_id: teacherId },
                },
              );
              saved(row, initial ? 'Đã cập nhật giờ rảnh.' : 'Đã thêm giờ rảnh.');
            } catch (error) {
              if (uncertainWrite(error)) {
                setPending(body);
                await reconcile(body);
                return;
              }
              if (
                errorCode(error) === 'VERSION_CONFLICT' ||
                (initial && errorCode(error) === 'NOT_FOUND')
              ) {
                setConflict(true);
                await compareLatest();
                return;
              }
              const fields =
                errorCode(error) === 'OVERLAP'
                  ? {
                      ends_at:
                        'Khoảng thời gian này trùng với giờ rảnh đã có. Hãy chọn thời gian khác.',
                    }
                  : errorCode(error) === 'CONTAINS_LESSONS'
                    ? {
                        ends_at:
                          'Thời gian mới phải bao trọn các buổi học đã có trong khung giờ này.',
                      }
                    : serverFields(error, availabilityFields);
              setErrors(fields);
              focusField('availability-', fields);
              if (Object.keys(fields).length) return;
              throw error;
            }
          });
        }}
      >
        {(['starts_at', 'ends_at'] as const).map((name) => (
          <Field
            key={name}
            id={'availability-' + name}
            label={name === 'starts_at' ? 'Bắt đầu' : 'Kết thúc'}
            error={errors[name]}
          >
            <input
              id={'availability-' + name}
              type="datetime-local"
              step="any"
              value={values[name]}
              disabled={locked}
              aria-invalid={Boolean(errors[name])}
              aria-describedby={errors[name] ? 'availability-' + name + '-error' : undefined}
              onChange={(event) => setValues({ ...values, [name]: event.target.value })}
            />
          </Field>
        ))}
        {action.error && <Notice error>{action.error}</Notice>}
        {message && <Notice>{message}</Notice>}
        {conflict && (
          <div className="availability-conflict" role="alert">
            <p>
              Khung giờ đã thay đổi. Nội dung đang nhập vẫn được giữ. Kiểm tra bản mới trước khi
              lưu.
            </p>
            {latest ? (
              <>
                <p>
                  Bắt đầu: {availabilityTimeLabel(latest.starts_at)}
                  <br />
                  Kết thúc: {availabilityTimeLabel(latest.ends_at)}
                </p>
                <button
                  className="button secondary"
                  type="button"
                  disabled={action.busy}
                  onClick={() => {
                    setVersion(latest.version);
                    setConflict(false);
                    setMessage(
                      'Đã giữ thời gian đang nhập. Lưu sẽ thay thế khung giờ mới vừa xem.',
                    );
                  }}
                >
                  Dùng thời gian đang nhập
                </button>
                <button
                  className="button secondary"
                  type="button"
                  disabled={action.busy}
                  onClick={() => {
                    setValues({
                      starts_at: localAvailabilityTime(latest.starts_at),
                      ends_at: localAvailabilityTime(latest.ends_at),
                    });
                    setVersion(latest.version);
                    setConflict(false);
                    setErrors({});
                    setMessage('Đã nạp khung giờ mới trên hệ thống.');
                  }}
                >
                  Nạp khung giờ mới
                </button>
              </>
            ) : latest === null ? (
              <p>Khung giờ này không còn tồn tại. Đóng hộp thoại để kiểm tra danh sách.</p>
            ) : (
              <button
                className="button secondary"
                type="button"
                disabled={action.busy}
                onClick={() => void action.run(compareLatest)}
              >
                Tải khung giờ mới
              </button>
            )}
          </div>
        )}
        {pending && (
          <div className="availability-conflict" role="status">
            <p>
              {match
                ? 'Đã tìm thấy khung giờ cùng thời gian. Mở danh sách để kiểm tra trước khi lưu thêm.'
                : 'Chưa xác nhận được kết quả lưu. Thời gian đang nhập vẫn được giữ. Hãy kiểm tra lại kết quả.'}
            </p>
            {match ? (
              <button
                className="button secondary"
                type="button"
                disabled={action.busy}
                onClick={() => saved(match, 'Đã tìm thấy khung giờ cùng thời gian trên hệ thống.')}
              >
                Mở danh sách giờ rảnh
              </button>
            ) : (
              <button
                className="button secondary"
                type="button"
                disabled={action.busy}
                onClick={() => void action.run(() => reconcile(pending))}
              >
                Kiểm tra kết quả
              </button>
            )}
          </div>
        )}
        {confirmingDelete && initial && onDeleted && (
          <div className="availability-conflict" role="alert">
            <p>
              Xóa khung giờ rảnh này? Nếu đã có buổi học được đặt trong khung giờ, hệ thống sẽ giữ
              lại để bảo vệ lịch học.
            </p>
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={action.busy}
                onClick={() => setConfirmingDelete(false)}
              >
                Giữ khung giờ
              </button>
              <button
                type="button"
                className="button destructive"
                disabled={action.busy}
                onClick={() =>
                  void action.run(
                    async () => {
                      await request('/teacher-availabilities/' + initial.id, {
                        method: 'DELETE',
                        body: { version },
                      });
                      onDeleted(initial.id, 'Đã xóa giờ rảnh.');
                    },
                    (error) =>
                      errorCode(error) === 'CONTAINS_LESSONS'
                        ? 'Khung giờ này đã có buổi học nên không thể xóa. Hãy kiểm tra lịch dạy.'
                        : serverFields(error, availabilityFields).ends_at ||
                          (error instanceof Error && errorCode(error) === 'VERSION_CONFLICT'
                            ? 'Khung giờ đã thay đổi. Đóng và mở lại để tải bản mới.'
                            : 'Không thể xóa khung giờ rảnh.'),
                  )
                }
              >
                {action.busy ? 'Đang xóa…' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        )}
        <div className="form-actions">
          {initial && onDeleted && !confirmingDelete && (
            <button
              className="button secondary"
              type="button"
              disabled={locked}
              onClick={() => {
                action.clearError();
                setConfirmingDelete(true);
              }}
            >
              Xóa giờ rảnh
            </button>
          )}
          <button className="button secondary" type="button" disabled={action.busy} onClick={close}>
            Hủy
          </button>
          <button
            className="button primary"
            disabled={locked || conflict || confirmingDelete || limits.result.state !== 'ready'}
          >
            {action.busy ? 'Đang lưu…' : 'Lưu giờ rảnh'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
