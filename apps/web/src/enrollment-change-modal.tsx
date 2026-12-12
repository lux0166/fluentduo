import { useState } from 'react';
import { IconPlayerPause, IconPlayerPlay, IconUserCheck } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { calendarDate, dateKeyInTimezone, timeLabel, VIETNAM_TIMEZONE } from './dates';
import { loadTeachers } from './enrollments';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Textarea } from './components/ui/textarea';
import { Field, LoadState, Modal, Notice } from './ui';

type ChangeRequest = Output<'/api/v1/enrollments/{id}/change-requests'>['items'][number];
type ChangeRequestPage = Output<'/api/v1/enrollments/{id}/change-requests'>;
type ChangeKind = 'change_mentor' | 'pause' | 'resume';

const KIND_LABELS: Record<ChangeKind, string> = {
  change_mentor: 'Xin đổi giáo viên',
  pause: 'Xin bảo lưu khóa học',
  resume: 'Xin tiếp tục học lại',
};

const STATUS_LABELS: Record<ChangeRequest['status'], string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  withdrawn: 'Đã rút',
};

const STATUS_VARIANTS: Record<
  ChangeRequest['status'],
  'warning' | 'success' | 'destructive' | 'secondary'
> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'destructive',
  withdrawn: 'secondary',
};

function EnrollmentChangeModal({
  enrollment,
  initialKind,
  onClose,
}: {
  enrollment: Enrollment;
  initialKind: ChangeKind;
  onClose: () => void;
}) {
  const [kind] = useState<ChangeKind>(initialKind);
  const [requestedMentorId, setRequestedMentorId] = useState('');
  const [pauseUntil, setPauseUntil] = useState('');
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  const action = useAction();

  const historyLoad = useLoad(`enrollment-change-requests:${enrollment.id}`, (signal) =>
    request<ChangeRequestPage>(
      '/enrollments/' + encodeURIComponent(enrollment.id) + '/change-requests?limit=20',
      { signal },
    ),
  );

  const teachersLoad = useLoad(
    kind === 'change_mentor' ? `enrollment-change-teachers:${enrollment.id}` : '',
    (signal) => (kind === 'change_mentor' ? loadTeachers(signal) : Promise.resolve([])),
  );

  const teacherOptions =
    teachersLoad.result.state === 'ready'
      ? teachersLoad.result.data.filter(
          (teacher) => teacher.id !== enrollment.student_id && teacher.id !== enrollment.mentor_id,
        )
      : [];

  const history = historyLoad.result.state === 'ready' ? historyLoad.result.data.items : [];
  const hasPendingSameKind = history.some(
    (item) => item.kind === kind && item.status === 'pending',
  );
  const todayDate = dateKeyInTimezone(new Date(), VIETNAM_TIMEZONE);

  return (
    <Modal title={KIND_LABELS[kind]} busy={action.busy} close={onClose}>
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          Khóa học: <strong className="text-foreground">{enrollment.course_title_snapshot}</strong>
        </p>

        {notice && <Notice>{notice}</Notice>}

        {!hasPendingSameKind ? (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (reason.trim().length < 3) return;
              if (kind === 'change_mentor' && !requestedMentorId) return;
              void action.run(async () => {
                await action.send(
                  '/enrollments/' + encodeURIComponent(enrollment.id) + '/change-requests',
                  {
                    method: 'POST',
                    body: {
                      kind,
                      ...(kind === 'change_mentor'
                        ? { requested_mentor_id: requestedMentorId }
                        : {}),
                      ...(kind === 'pause' && pauseUntil ? { pause_until: pauseUntil } : {}),
                      reason: reason.trim(),
                    },
                  },
                  true,
                );
                setReason('');
                setPauseUntil('');
                setRequestedMentorId('');
                setNotice('Đã gửi yêu cầu tới quản trị viên.');
                historyLoad.reload();
              });
            }}
          >
            {kind === 'change_mentor' && (
              <Field id="change-mentor-select" label="Giáo viên mong muốn">
                {teachersLoad.result.state === 'loading' ? (
                  <LoadState />
                ) : teachersLoad.result.state === 'error' ? (
                  <LoadState message={teachersLoad.result.message} retry={teachersLoad.reload} />
                ) : (
                  <NativeSelect
                    id="change-mentor-select"
                    value={requestedMentorId}
                    required
                    disabled={action.busy}
                    onChange={(event) => setRequestedMentorId(event.target.value)}
                  >
                    <option value="">Chọn giáo viên mới</option>
                    {teacherOptions.map((teacher) => (
                      <option key={teacher.id} value={teacher.id}>
                        {teacher.display_name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            )}

            {kind === 'pause' && (
              <Field id="pause-until-input" label="Ngày dự kiến học lại (không bắt buộc)">
                <Input
                  id="pause-until-input"
                  type="date"
                  min={todayDate}
                  value={pauseUntil}
                  disabled={action.busy}
                  onChange={(event) => setPauseUntil(event.target.value)}
                />
              </Field>
            )}

            <Field id="change-request-reason" label="Lý do gửi yêu cầu (tối thiểu 3 ký tự)">
              <Textarea
                id="change-request-reason"
                rows={3}
                required
                minLength={3}
                maxLength={1000}
                value={reason}
                disabled={action.busy}
                placeholder={
                  kind === 'change_mentor'
                    ? 'Ví dụ: Lịch rảnh của giáo viên mới phù hợp hơn với giờ làm việc của em.'
                    : kind === 'pause'
                      ? 'Ví dụ: Em đi công tác nước ngoài trong 2 tuần tới.'
                      : 'Ví dụ: Em đã sắp xếp xong thời gian và sẵn sàng học tiếp.'
                }
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>

            {action.error && <Notice error>{action.error}</Notice>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={action.busy} onClick={onClose}>
                Đóng
              </Button>
              <Button
                type="submit"
                disabled={
                  action.busy ||
                  reason.trim().length < 3 ||
                  (kind === 'change_mentor' && !requestedMentorId)
                }
              >
                {action.busy ? 'Đang gửi…' : 'Gửi yêu cầu'}
              </Button>
            </div>
          </form>
        ) : (
          !notice && (
            <Notice>
              Hồ sơ này đang có một yêu cầu {KIND_LABELS[kind].toLowerCase()} chờ duyệt bên dưới.
            </Notice>
          )
        )}

        <div className="grid gap-2 border-t border-border pt-3">
          <h3 className="text-sm font-semibold text-foreground">Lịch sử yêu cầu của hồ sơ</h3>
          {historyLoad.result.state === 'loading' ? (
            <LoadState />
          ) : historyLoad.result.state === 'error' ? (
            <LoadState message={historyLoad.result.message} retry={historyLoad.reload} />
          ) : history.length === 0 ? (
            <p className="text-xs text-muted-foreground">Chưa có yêu cầu thay đổi nào.</p>
          ) : (
            <ul className="flex max-h-56 list-none flex-col divide-y divide-border/70 overflow-y-auto p-0 pr-1">
              {history.map((item) => (
                <li key={item.id} className="grid gap-1.5 py-2.5 text-xs first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{KIND_LABELS[item.kind]}</span>
                    <Badge variant={STATUS_VARIANTS[item.status]}>
                      {STATUS_LABELS[item.status]}
                    </Badge>
                  </div>
                  {item.requested_mentor_name && (
                    <p className="text-muted-foreground">
                      Giáo viên đề xuất: {item.requested_mentor_name}
                    </p>
                  )}
                  {item.pause_until && (
                    <p className="text-muted-foreground">
                      Tạm dừng đến: {calendarDate(item.pause_until)}
                    </p>
                  )}
                  <p className="text-foreground">{item.reason}</p>
                  {item.admin_note && (
                    <p className="text-muted-foreground">Phản hồi: {item.admin_note}</p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground">
                    <span>
                      {calendarDate(item.created_at)} · {timeLabel(item.created_at)}
                    </span>
                    {item.status === 'pending' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={action.busy}
                        onClick={() =>
                          void action.run(async () => {
                            await action.send(
                              '/enrollment-change-requests/' +
                                encodeURIComponent(item.id) +
                                '/withdraw',
                              {
                                method: 'POST',
                                body: { version: item.version },
                              },
                              true,
                            );
                            setNotice('Đã rút yêu cầu.');
                            historyLoad.reload();
                          })
                        }
                      >
                        Rút yêu cầu
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function EnrollmentChangeActions({
  enrollment,
  size = 'sm',
  buttonClassName,
}: {
  enrollment: Enrollment;
  size?: 'sm' | 'xs';
  buttonClassName?: string;
}) {
  const [modalKind, setModalKind] = useState<ChangeKind | null>(null);

  if (enrollment.status === 'closed') return null;

  const isFreeTrial = enrollment.agreed_price_vnd === 0;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={size}
        className={buttonClassName}
        onClick={() => setModalKind('change_mentor')}
      >
        <IconUserCheck data-icon="inline-start" stroke={1.75} aria-hidden="true" />
        <span>Xin đổi giáo viên</span>
      </Button>
      {enrollment.status === 'active' ? (
        !isFreeTrial && (
          <Button
            type="button"
            variant="outline"
            size={size}
            className={buttonClassName}
            onClick={() => setModalKind('pause')}
          >
            <IconPlayerPause data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Xin bảo lưu</span>
          </Button>
        )
      ) : (
        <Button
          type="button"
          variant="outline"
          size={size}
          className={buttonClassName}
          onClick={() => setModalKind('resume')}
        >
          <IconPlayerPlay data-icon="inline-start" stroke={1.75} aria-hidden="true" />
          <span>Xin học lại</span>
        </Button>
      )}
      {modalKind && (
        <EnrollmentChangeModal
          enrollment={enrollment}
          initialKind={modalKind}
          onClose={() => setModalKind(null)}
        />
      )}
    </>
  );
}
