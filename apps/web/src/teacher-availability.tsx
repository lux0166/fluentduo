import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { IconClock, IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import { AvailabilityForm } from './availability-form';
import { availabilityTimeLabel } from './availability-data';
import type { Availability } from './availability-data';
import { errorCode, errorMessage } from './copy';
import { dateKey, midnight, shiftDay, weekStart } from './dates';
import { uncertainWrite } from './setup-forms';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { InfoTip } from './components/ui/info-tip';
import {
  Empty,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  Modal,
  Notice,
  TextLink,
  WeekControls,
} from './ui';

export function TeacherAvailability({
  teacherId,
  teacherName,
  scheduleHref = '/teacher',
}: {
  teacherId: string;
  teacherName?: string;
  scheduleHref?: string;
}) {
  const [params, setParams] = useSearchParams();
  const week = params.get('tuan');
  const validWeek =
    week &&
    /^\d{4}-\d{2}-\d{2}$/.test(week) &&
    Number.isFinite(Date.parse(week + 'T00:00:00Z')) &&
    new Date(week + 'T00:00:00Z').toISOString().slice(0, 10) === week;
  const start = validWeek ? weekStart(week) : weekStart();
  const [editing, setEditing] = useState<{ row?: Availability }>();
  function setStart(value: string) {
    const next = new URLSearchParams(params);
    next.set('tuan', value);
    setParams(next, { replace: true });
  }
  const [removing, setRemoving] = useState<Availability>(),
    [unknownDelete, setUnknownDelete] = useState(false);
  const [message, setMessage] = useState('');
  const action = useAction();
  const returnFocus = useRef<string | undefined>(undefined);
  function closeRemoval() {
    returnFocus.current = removing ? 'availability-delete-' + removing.id : 'availability-add';
    setRemoving(undefined);
    reload();
  }
  const { result, reload } = useLoad(teacherId + ':' + start, async (signal) => {
    const rows = await collectPages<Availability>(
      '/teacher-availabilities',
      { teacher_id: teacherId, from: midnight(start), to: midnight(shiftDay(start, 7)) },
      signal,
    );
    return rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id.localeCompare(b.id));
  });
  useEffect(() => {
    if (!editing && !removing && result.state !== 'loading' && returnFocus.current) {
      const target =
        document.getElementById(returnFocus.current) ?? document.getElementById('availability-add');
      if (target) {
        target.focus();
        keepFocusedControlVisible(target);
      }
      returnFocus.current = undefined;
    }
  }, [editing, removing, result.state]);

  return (
    <>
      <Heading
        title="Giờ rảnh"
        description={teacherName ? teacherName + ' · Giờ Việt Nam' : undefined}
        aside={
          <Button
            id="availability-add"
            type="button"
            onClick={() => {
              action.clearError();
              setMessage('');
              setEditing({});
            }}
          >
            <IconPlus data-icon="inline-start" stroke={2} aria-hidden="true" />
            Thêm giờ rảnh
          </Button>
        }
      />
      {message && <Notice>{message}</Notice>}
      {action.error && !removing && <Notice error>{action.error}</Notice>}
      <Card aria-labelledby="availability-week-title">
        <CardHeader className="items-center">
          <div className="flex items-center gap-1.5">
            <CardTitle id="availability-week-title">Khung giờ trong tuần</CardTitle>
            <Badge variant="outline">UTC+7</Badge>
            <InfoTip label="Lưu ý về khung giờ rảnh">
              Khung giờ đã có buổi học vẫn được hiển thị ở đây. Tất cả thời gian theo giờ Việt Nam.
            </InfoTip>
          </div>
          <CardAction>
            <WeekControls
              start={start}
              change={(next) => {
                action.clearError();
                setStart(next);
                setMessage('');
              }}
            />
          </CardAction>
        </CardHeader>
        <CardContent>
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : !result.data.length ? (
            <Empty>Chưa có khung giờ rảnh trong tuần này.</Empty>
          ) : (
            <div className="divide-y divide-border">
              {result.data.map((row) => (
                <article
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                  key={row.id}
                  aria-label={'Giờ rảnh ' + availabilityTimeLabel(row.starts_at)}
                >
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                      <IconClock size={18} stroke={1.75} aria-hidden="true" />
                    </span>
                    <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
                      <div>
                        <dt className="text-[0.6875rem] font-medium text-muted-foreground">
                          Bắt đầu
                        </dt>
                        <dd className="font-semibold text-foreground">
                          {availabilityTimeLabel(row.starts_at)}
                        </dd>
                      </div>
                      <div className="border-l border-border pl-4">
                        <dt className="text-[0.6875rem] font-medium text-muted-foreground">
                          Kết thúc
                        </dt>
                        <dd className="font-semibold text-foreground">
                          {availabilityTimeLabel(row.ends_at)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      id={'availability-edit-' + row.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        action.clearError();
                        setMessage('');
                        setEditing({ row });
                      }}
                    >
                      <IconEdit data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      Sửa giờ rảnh
                    </Button>
                    <Button
                      id={'availability-delete-' + row.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        action.clearError();
                        setMessage('');
                        setUnknownDelete(false);
                        setRemoving(row);
                      }}
                    >
                      <IconTrash data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      Xóa giờ rảnh
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <div className="mt-4">
        <TextLink to={scheduleHref}>Xem lịch dạy đã đặt</TextLink>
      </div>
      {editing && (
        <AvailabilityForm
          teacherId={teacherId}
          initial={editing.row}
          close={() => {
            returnFocus.current = editing.row
              ? 'availability-edit-' + editing.row.id
              : 'availability-add';
            setEditing(undefined);
            reload();
          }}
          saved={(row, confirmation) => {
            action.clearError();
            returnFocus.current = 'availability-edit-' + row.id;
            setEditing(undefined);
            setStart(weekStart(dateKey(row.starts_at)));
            setMessage(confirmation);
            reload();
          }}
        />
      )}
      {removing && (
        <Modal title="Xóa giờ rảnh" close={closeRemoval} busy={action.busy}>
          <p className="text-sm text-foreground">
            Xóa khung giờ rảnh này? Học viên sẽ không thể đặt thêm buổi trong khoảng này.
          </p>
          <p className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs font-medium text-foreground tabular-nums">
            {availabilityTimeLabel(removing.starts_at)} → {availabilityTimeLabel(removing.ends_at)}
          </p>
          {action.error && <Notice error>{action.error}</Notice>}
          {unknownDelete && (
            <p className="notice notice-error" role="status">
              Chưa xác nhận được kết quả xóa. Hãy tải lại danh sách để kiểm tra khung giờ.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={action.busy} onClick={closeRemoval}>
              {unknownDelete ? 'Đóng' : 'Giữ khung giờ'}
            </Button>
            {unknownDelete ? (
              <Button type="button" variant="outline" disabled={action.busy} onClick={closeRemoval}>
                Tải lại danh sách
              </Button>
            ) : (
              <Button
                type="button"
                variant="destructive"
                disabled={action.busy}
                onClick={() =>
                  void action.run(
                    async () => {
                      try {
                        await request('/teacher-availabilities/' + removing.id, {
                          method: 'DELETE',
                          body: { version: removing.version },
                        });
                        closeRemoval();
                        setMessage('Đã xóa giờ rảnh.');
                      } catch (error) {
                        if (uncertainWrite(error)) {
                          setUnknownDelete(true);
                          return;
                        }
                        if (['VERSION_CONFLICT', 'NOT_FOUND'].includes(errorCode(error))) {
                          closeRemoval();
                        }
                        throw error;
                      }
                    },
                    (error) =>
                      errorCode(error) === 'CONTAINS_LESSONS'
                        ? 'Khung giờ này đã có buổi học nên không thể xóa. Hãy kiểm tra lịch dạy.'
                        : errorMessage(error),
                  )
                }
              >
                {action.busy ? 'Đang xóa…' : 'Xóa giờ rảnh'}
              </Button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
