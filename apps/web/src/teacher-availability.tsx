import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { collectPages, request, useAction, useLoad } from './api';
import type { Lesson } from './api';
import { AvailabilityBatchModal } from './availability-batch-modal';
import { AvailabilityForm } from './availability-form';
import { availabilityTimeLabel } from './availability-data';
import type { Availability } from './availability-data';
import { errorCode, errorMessage } from './copy';
import { dateKey, midnight, shiftDay, weekStart } from './dates';
import { uncertainWrite } from './setup-forms';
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
import './scheduling.css';

export function TeacherAvailability({
  teacherId,
  teacherName,
  scheduleHref = '/teacher',
  lessonDetailBase = '/teacher/buoi-hoc',
}: {
  teacherId: string;
  teacherName?: string;
  scheduleHref?: string;
  lessonDetailBase?: string;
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
  const [batchOpen, setBatchOpen] = useState(false);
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
    const [rows, lessons] = await Promise.all([
      collectPages<Availability>(
        '/teacher-availabilities',
        { teacher_id: teacherId, from: midnight(start), to: midnight(shiftDay(start, 7)) },
        signal,
      ),
      collectPages<Lesson>(
        '/lessons',
        { teacher_id: teacherId, from: midnight(start), to: midnight(shiftDay(start, 7)) },
        signal,
      ).catch(() => [] as Lesson[]),
    ]);
    const lessonCounts = new Map<string, number>();
    for (const lesson of lessons) {
      lessonCounts.set(lesson.availability_id, (lessonCounts.get(lesson.availability_id) ?? 0) + 1);
    }
    return {
      rows: rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id.localeCompare(b.id)),
      lessonCounts,
    };
  });
  useEffect(() => {
    if (!editing && !removing && !batchOpen && result.state !== 'loading' && returnFocus.current) {
      const target =
        document.getElementById(returnFocus.current) ?? document.getElementById('availability-add');
      if (target) {
        target.focus();
        keepFocusedControlVisible(target);
      }
      returnFocus.current = undefined;
    }
  }, [editing, removing, batchOpen, result.state]);
  return (
    <>
      <Heading
        title="Giờ rảnh"
        description={
          teacherName
            ? 'Quản lý giờ nhận lịch của ' + teacherName + '. Thời gian theo giờ Việt Nam.'
            : 'Mở thời gian có thể nhận buổi học. Tất cả thời gian theo giờ Việt Nam.'
        }
        aside={
          <div className="availability-heading-actions">
            <button
              id="availability-batch"
              type="button"
              className="button secondary"
              onClick={() => {
                action.clearError();
                setMessage('');
                setBatchOpen(true);
              }}
            >
              Lặp lại / Sao chép
            </button>
            <button
              id="availability-add"
              className="button primary"
              onClick={() => {
                action.clearError();
                setMessage('');
                setEditing({});
              }}
            >
              Thêm giờ rảnh
            </button>
          </div>
        }
      />
      {message && <Notice>{message}</Notice>}
      {action.error && !removing && <Notice error>{action.error}</Notice>}
      <section className="panel" aria-labelledby="availability-week-title">
        <div className="panel-heading">
          <h2 id="availability-week-title">Khung giờ trong tuần</h2>
          <WeekControls
            start={start}
            change={(next) => {
              action.clearError();
              setStart(next);
              setMessage('');
            }}
          />
        </div>
        <p className="muted availability-list-help">
          Khung giờ đã có buổi học vẫn được hiển thị ở đây.
        </p>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : !result.data.rows.length ? (
          <Empty>Chưa có khung giờ rảnh trong tuần này.</Empty>
        ) : (
          result.data.rows.map((row) => {
            const bookedCount = result.data.lessonCounts.get(row.id) ?? 0;
            return (
              <article
                className="availability-row"
                key={row.id}
                aria-label={'Giờ rảnh ' + availabilityTimeLabel(row.starts_at)}
              >
                <dl>
                  <div>
                    <dt>Bắt đầu</dt>
                    <dd>{availabilityTimeLabel(row.starts_at)}</dd>
                  </div>
                  <div>
                    <dt>Kết thúc</dt>
                    <dd>{availabilityTimeLabel(row.ends_at)}</dd>
                  </div>
                </dl>
                <div className="availability-actions">
                  {bookedCount > 0 && <span className="pill">Có {bookedCount} buổi học</span>}
                  <button
                    id={'availability-edit-' + row.id}
                    className="button secondary"
                    onClick={() => {
                      action.clearError();
                      setMessage('');
                      setEditing({ row });
                    }}
                  >
                    Sửa giờ rảnh
                  </button>
                  <button
                    id={'availability-delete-' + row.id}
                    className="button secondary"
                    onClick={() => {
                      action.clearError();
                      setMessage('');
                      setUnknownDelete(false);
                      setRemoving(row);
                    }}
                  >
                    Xóa giờ rảnh
                  </button>
                </div>
              </article>
            );
          })
        )}
      </section>
      <div className="section-gap">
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
          <p>Xóa khung giờ rảnh này? Học viên sẽ không thể đặt thêm buổi trong khoảng này.</p>
          {result.state === 'ready' && (result.data.lessonCounts.get(removing.id) ?? 0) > 0 && (
            <Notice>
              Khung giờ này đang có {result.data.lessonCounts.get(removing.id)} buổi học nên hệ
              thống sẽ giữ lại để bảo vệ lịch học.
            </Notice>
          )}
          <p className="muted">
            {availabilityTimeLabel(removing.starts_at)}
            <br />
            đến {availabilityTimeLabel(removing.ends_at)}
          </p>
          {action.error && <Notice error>{action.error}</Notice>}
          {unknownDelete && (
            <p className="notice notice-error" role="status">
              Chưa xác nhận được kết quả xóa. Hãy tải lại danh sách để kiểm tra khung giờ.
            </p>
          )}
          <div className="form-actions">
            <button className="button secondary" disabled={action.busy} onClick={closeRemoval}>
              {unknownDelete ? 'Đóng' : 'Giữ khung giờ'}
            </button>
            {unknownDelete ? (
              <button className="button secondary" disabled={action.busy} onClick={closeRemoval}>
                Tải lại danh sách
              </button>
            ) : (
              <button
                className="button destructive"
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
              </button>
            )}
          </div>
        </Modal>
      )}
      {batchOpen && (
        <AvailabilityBatchModal
          teacherId={teacherId}
          focusDay={start}
          weekStartKey={start}
          currentWeekAvailabilities={result.state === 'ready' ? result.data.rows : undefined}
          lessonDetailBase={lessonDetailBase}
          close={() => {
            returnFocus.current = 'availability-batch';
            setBatchOpen(false);
          }}
          onCompleted={(confirmation) => {
            action.clearError();
            returnFocus.current = 'availability-batch';
            setBatchOpen(false);
            setMessage(confirmation);
            reload();
          }}
        />
      )}
    </>
  );
}
