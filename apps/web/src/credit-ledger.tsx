import { useState } from 'react';
import { Link } from 'react-router';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { calendarDate, timeLabel } from './dates';
import { Empty, LoadState } from './ui';

type Ledger = Output<'/api/v1/enrollments/{id}/credit-ledger'>;
const movementLabels: Record<Ledger['items'][number]['kind'], string> = {
  grant: 'Cộng buổi sau thanh toán',
  reserve: 'Giữ chỗ buổi học',
  release: 'Trả lại buổi đã giữ',
  consume: 'Ghi nhận buổi đã sử dụng',
  refund_hold: 'Giữ buổi chờ hoàn tiền',
  refund_release: 'Trả lại buổi giữ để hoàn tiền',
  refund_paid: 'Hoàn tiền',
};
const signedNumber = new Intl.NumberFormat('vi-VN', { signDisplay: 'exceptZero' });

function LedgerPage({
  enrollmentId,
  role,
  revision,
}: {
  enrollmentId: string;
  role: 'admin' | 'student';
  revision: number;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  const path = listPath('/enrollments/' + enrollmentId + '/credit-ledger', {
    limit: '20',
    cursor: cursors.at(-1),
  });
  const { result, reload } = useLoad(path + ':' + revision, (signal) =>
    request<Ledger>(path, { signal }),
  );

  return (
    <>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : result.data.items.length ? (
        <ol className="history-events">
          {result.data.items.map((entry) => (
            <li key={entry.id}>
              <div className="history-event-heading">
                <h3>{movementLabels[entry.kind]}</h3>
                <time dateTime={entry.created_at}>
                  {calendarDate(entry.created_at)} · {timeLabel(entry.created_at)}
                </time>
              </div>
              <dl className="history-metadata">
                <div>
                  <dt>Buổi còn lại</dt>
                  <dd>{signedNumber.format(entry.available_delta)}</dd>
                </div>
                <div>
                  <dt>Buổi giữ chỗ</dt>
                  <dd>{signedNumber.format(entry.reserved_delta)}</dd>
                </div>
                <div>
                  <dt>Buổi đã dùng</dt>
                  <dd>{signedNumber.format(entry.consumed_delta)}</dd>
                </div>
              </dl>
              {entry.lesson_id && (
                <Link
                  className="text-link"
                  to={
                    role === 'admin'
                      ? '/admin/lich-su?ho-so=' +
                        enrollmentId +
                        '&loai=lesson&noi-dung=' +
                        entry.lesson_id
                      : '/student/lich-hoc/' + entry.lesson_id
                  }
                >
                  Xem buổi học
                </Link>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <Empty>Chưa có biến động số buổi trong trang này.</Empty>
      )}
      <div className="form-actions">
        {cursors.length > 0 && (
          <button className="button secondary" onClick={() => setCursors(cursors.slice(0, -1))}>
            Trang trước
          </button>
        )}
        {result.state === 'ready' && result.data.next_cursor && (
          <button
            className="button secondary"
            onClick={() => {
              const next = result.data.next_cursor;
              if (next && !cursors.includes(next)) setCursors([...cursors, next]);
            }}
          >
            Trang sau
          </button>
        )}
      </div>
    </>
  );
}

export function CreditLedger({
  enrollmentId,
  role,
  revision = 0,
}: {
  enrollmentId: string;
  role: 'admin' | 'student';
  revision?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="panel section-gap" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Lịch sử biến động số buổi học</summary>
      {open && <LedgerPage enrollmentId={enrollmentId} role={role} revision={revision} />}
    </details>
  );
}
