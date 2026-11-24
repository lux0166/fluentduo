import { useRef, useState } from 'react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { calendarDate, timeLabel } from './dates';
import { defaultHistoryRange, historyRange } from './history-data';
import { Empty, Field, Heading, LoadState, Notice, TextLink } from './ui';
import './learning-history.css';

type AuditPage = Output<'/api/v1/audit-events'>;
const MAX_AUDIT_DAYS = 90;
const entityLabels: Record<string, string> = {
  user: 'Tài khoản',
  admission: 'Hồ sơ đăng ký',
  enrollment: 'Hồ sơ học',
  course: 'Khóa học',
  payment: 'Giao dịch',
  payment_order: 'Lệnh VietQR',
};
const actionLabels: Record<string, string> = {
  user_created: 'Tạo tài khoản',
  user_updated: 'Cập nhật tài khoản',
  password_reset: 'Đặt lại mật khẩu',
  admission_reviewed: 'Xét duyệt hồ sơ đăng ký',
  'course.created': 'Tạo khóa học',
  'course.updated': 'Cập nhật khóa học',
  'payment.created': 'Ghi nhận giao dịch',
  'payment.confirmed': 'Xác nhận thanh toán',
  'payment.voided': 'Hủy giao dịch',
  'ai.consent.updated': 'Cập nhật quyền đồng thuận AI',
};

export function AdminAudit() {
  const [initialRange] = useState(defaultHistoryRange);
  const [filters, setFilters] = useState({ ...initialRange, entityType: '', entityId: '' });
  const [cursors, setCursors] = useState<string[]>([]);
  const [validation, setValidation] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const range = historyRange(filters.from, filters.to, MAX_AUDIT_DAYS);
  const path = listPath('/audit-events', {
    from: range.from,
    to: range.to,
    entity_type: filters.entityType || undefined,
    entity_id: filters.entityId || undefined,
    limit: '25',
    cursor: cursors.at(-1),
  });
  const { result, reload } = useLoad(path, (signal) => request<AuditPage>(path, { signal }));

  return (
    <>
      <Heading
        title="Nhật ký kiểm toán"
        description="Tra cứu các sự kiện quản trị trên toàn hệ thống."
        aside={<TextLink to="/admin">Về tổng quan</TextLink>}
      />
      <section className="panel" aria-labelledby="audit-filter-title">
        <h2 id="audit-filter-title">Lọc sự kiện</h2>
        <p className="muted">Tính cả hai ngày đã chọn theo giờ Việt Nam.</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const from = String(fields.get('from'));
            const to = String(fields.get('to'));
            const entityType = String(fields.get('entityType')).trim();
            const entityId = String(fields.get('entityId')).trim();
            const dateError = historyRange(from, to, MAX_AUDIT_DAYS).error;
            if (dateError) {
              setValidation(dateError);
              return;
            }
            setValidation('');
            setFilters({ from, to, entityType, entityId });
            setCursors([]);
            reload();
            heading.current?.focus();
          }}
        >
          <div className="form-grid">
            <Field id="audit-from" label="Từ ngày">
              <input
                id="audit-from"
                name="from"
                type="date"
                required
                defaultValue={initialRange.from}
              />
            </Field>
            <Field id="audit-to" label="Đến ngày">
              <input id="audit-to" name="to" type="date" required defaultValue={initialRange.to} />
            </Field>
            <Field id="audit-type" label="Loại đối tượng">
              <input
                id="audit-type"
                name="entityType"
                list="audit-entity-types"
                pattern="[a-z_]{1,64}"
                maxLength={64}
              />
              <datalist id="audit-entity-types">
                {Object.entries(entityLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </datalist>
            </Field>
            <Field id="audit-entity" label="Mã đối tượng (UUID)">
              <input
                id="audit-entity"
                name="entityId"
                pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                maxLength={36}
              />
            </Field>
          </div>
          {validation && <Notice error>{validation}</Notice>}
          <div className="form-actions">
            <button className="button primary">Áp dụng bộ lọc</button>
          </div>
        </form>
      </section>
      <section className="panel section-gap" aria-labelledby="audit-results">
        <h2 id="audit-results" tabIndex={-1} ref={heading}>
          Sự kiện kiểm toán
        </h2>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.items.length ? (
          <ol className="history-events">
            {result.data.items.map((event) => (
              <li key={event.id}>
                <div className="history-event-heading">
                  <h3>{actionLabels[event.action] ?? event.action}</h3>
                  <time dateTime={event.created_at}>
                    {calendarDate(event.created_at)} · {timeLabel(event.created_at)}
                  </time>
                </div>
                <p className="muted">{entityLabels[event.entity_type] ?? event.entity_type}</p>
                {event.safe_metadata.reason && (
                  <p className="prose">{event.safe_metadata.reason}</p>
                )}
                <details>
                  <summary>Mã đối chiếu</summary>
                  <dl className="history-metadata">
                    <div>
                      <dt>Mã đối tượng</dt>
                      <dd className="audit-identifier">{event.entity_id ?? 'Không có'}</dd>
                    </div>
                    <div>
                      <dt>Mã người thực hiện</dt>
                      <dd className="audit-identifier">{event.actor_id ?? 'Hệ thống'}</dd>
                    </div>
                    <div>
                      <dt>Mã truy vết</dt>
                      <dd className="audit-identifier">{event.trace_id}</dd>
                    </div>
                  </dl>
                </details>
              </li>
            ))}
          </ol>
        ) : (
          <Empty>Không có sự kiện khớp với bộ lọc.</Empty>
        )}
        {(cursors.length > 0 || (result.state === 'ready' && result.data.next_cursor)) && (
          <div className="form-actions">
            {cursors.length > 0 && (
              <button
                className="button secondary"
                onClick={() => {
                  setCursors((previous) => previous.slice(0, -1));
                  heading.current?.focus();
                }}
              >
                Trang trước
              </button>
            )}
            {result.state === 'ready' && result.data.next_cursor && (
              <button
                className="button secondary"
                onClick={() => {
                  const cursor = result.data.next_cursor;
                  if (cursor && !cursors.includes(cursor)) setCursors([...cursors, cursor]);
                  heading.current?.focus();
                }}
              >
                Trang sau
              </button>
            )}
          </div>
        )}
      </section>
    </>
  );
}
