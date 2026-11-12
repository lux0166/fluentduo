import { useState } from 'react';
import { Field, useFormFocusVisibility } from './ui';
import { historyRange, historyTypes } from './history-data';
export function HistoryFilters({
  from,
  to,
  type,
  maxDays,
  apply,
}: {
  from: string;
  to: string;
  type?: string;
  maxDays: number;
  apply: (from: string, to: string, type: string) => void;
}) {
  const [error, setError] = useState('');
  const focus = useFormFocusVisibility();
  return (
    <form
      className="history-filters"
      {...focus}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const start = String(data.get('from')),
          end = String(data.get('to'));
        const checked = historyRange(start, end, maxDays);
        setError(checked.error);
        if (checked.error) {
          document.getElementById('history-to')?.focus();
          return;
        }
        apply(start, end, String(data.get('type') ?? ''));
      }}
    >
      <Field id="history-from" label="Từ ngày">
        <input id="history-from" name="from" type="date" defaultValue={from} required />
      </Field>
      <Field
        id="history-to"
        label="Đến ngày"
        error={error}
        help={'Giờ Việt Nam · Tối đa ' + maxDays + ' ngày.'}
      >
        <input
          id="history-to"
          name="to"
          type="date"
          defaultValue={to}
          required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'history-to-error' : 'history-to-help'}
          onChange={() => setError('')}
        />
      </Field>
      {type !== undefined && (
        <Field id="history-type" label="Nội dung">
          <select id="history-type" name="type" defaultValue={type}>
            <option value="">Tất cả nội dung</option>
            {Object.entries(historyTypes).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      )}
      <button className="button secondary" type="submit">
        Xem lịch sử
      </button>
    </form>
  );
}
