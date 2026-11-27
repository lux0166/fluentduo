import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAction } from './api';
import type { Input, Lesson } from './api';
import { errorCode, errorMessage } from './copy';
import { RescheduleModal } from './lesson-reschedule';
import { Field, Modal, Notice } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';

export function StaffLessonScheduleActions({
  lesson,
  role,
  actorId,
  disabled,
  onChanged,
  refresh,
}: {
  lesson: Lesson;
  role: 'admin' | 'teacher';
  actorId: string;
  disabled?: boolean;
  onChanged: (lesson: Lesson) => void;
  refresh: () => void;
}) {
  const [dialog, setDialog] = useState<'cancel' | 'reschedule'>();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const action = useAction();
  const schedule = lesson.actions;
  const focus = useRef<HTMLHeadingElement>(null);
  function open(kind: 'cancel' | 'reschedule') {
    action.clearError();
    setReason('');
    setMessage('');
    setDialog(kind);
  }
  function reportChange() {
    setDialog(undefined);
    setMessage('Buổi học đã thay đổi. Kiểm tra lại lịch trước khi thao tác tiếp.');
    refresh();
    requestAnimationFrame(() => focus.current?.focus({ preventScroll: true }));
  }
  return (
    <Card className="section-gap" aria-label="Điều chỉnh lịch học">
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <h2
          tabIndex={-1}
          ref={focus}
          className="text-base font-semibold tracking-tight text-foreground"
        >
          Điều chỉnh lịch học
        </h2>
        {message ? (
          <Notice>{message}</Notice>
        ) : (
          state?.rescheduled === true && <Notice>Đã đổi giờ học sang lịch mới.</Notice>
        )}
        {schedule && (schedule.can_reschedule || schedule.cancellation) ? (
          <div className="form-actions flex flex-wrap gap-2">
            {schedule.can_reschedule && (
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => open('reschedule')}
              >
                Đổi giờ học
              </Button>
            )}
            {schedule.cancellation && (
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => open('cancel')}
              >
                Hủy buổi học
              </Button>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Chỉ buổi đang được đặt mới có thể hủy hoặc đổi giờ.
          </p>
        )}
        {dialog === 'cancel' && schedule?.cancellation && (
          <Modal
            title="Hủy buổi học"
            busy={action.busy}
            close={() => setDialog(undefined)}
            initialFocusId="staff-cancel-reason"
          >
            <p className="text-sm text-muted-foreground">
              {schedule.cancellation === 'release'
                ? 'Một buổi sẽ được trả lại vào số buổi còn lại của học viên.'
                : 'Buổi này sẽ được tính là đã sử dụng.'}
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!reason.trim()) return;
                void action.run(
                  async () => {
                    const body: Input<'/api/v1/lessons/{id}/cancellations'> = {
                      reason: reason.trim(),
                      version: lesson.version,
                      accept_late_charge: schedule.cancellation === 'consume',
                    };
                    const next = await action.send<Lesson>(
                      '/lessons/' + lesson.id + '/cancellations',
                      { method: 'POST', body },
                      true,
                    );
                    onChanged(next);
                    setDialog(undefined);
                    setMessage(
                      next.cancellation_policy === 'refundable'
                        ? 'Đã hủy buổi học và trả lại một buổi cho học viên.'
                        : 'Đã hủy buổi học.',
                    );
                    requestAnimationFrame(() => focus.current?.focus({ preventScroll: true }));
                  },
                  (error) => {
                    if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(error))) {
                      reportChange();
                      return '';
                    }
                    return errorMessage(error);
                  },
                );
              }}
            >
              <Field id="staff-cancel-reason" label="Lý do hủy">
                <Textarea
                  id="staff-cancel-reason"
                  maxLength={schedule.reason_max_length}
                  required
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
              {action.error && <Notice error>{action.error}</Notice>}
              <div className="form-actions flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => setDialog(undefined)}
                >
                  Giữ lịch
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={action.busy || !reason.trim()}
                >
                  {action.busy ? 'Đang hủy…' : 'Xác nhận hủy buổi học'}
                </Button>
              </div>
            </form>
          </Modal>
        )}
        {dialog === 'reschedule' && schedule?.can_reschedule && (
          <RescheduleModal
            lesson={lesson}
            onClose={() => setDialog(undefined)}
            onOutdated={reportChange}
            onRescheduled={(next) => {
              setDialog(undefined);
              if (role === 'admin' || next.teacher_id === actorId) {
                void navigate('/' + role + '/buoi-hoc/' + next.id + search, {
                  state: { rescheduled: true },
                });
              } else {
                setMessage('Đã đổi lịch và chuyển buổi học sang giáo viên đã chọn.');
                refresh();
                requestAnimationFrame(() => focus.current?.focus({ preventScroll: true }));
              }
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}
