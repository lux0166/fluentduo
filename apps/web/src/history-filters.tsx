import { useState } from 'react';
import { IconFilter } from '@tabler/icons-react';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { cn } from './lib/utils';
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
  const hasType = type !== undefined;
  return (
    <form
      className={cn(
        'history-filters grid grid-cols-1 items-start gap-3 border-b border-border/70 pb-5 sm:grid-cols-2',
        hasType
          ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]'
          : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]',
      )}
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
      <div className="min-w-0">
        <Field id="history-from" label="Từ ngày">
          <Input id="history-from" name="from" type="date" defaultValue={from} required />
        </Field>
      </div>
      <div className="min-w-0">
        <Field
          id="history-to"
          label="Đến ngày"
          error={error}
          help={'UTC+7 · ≤ ' + maxDays + ' ngày'}
        >
          <Input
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
      </div>
      {hasType && (
        <div className="min-w-0">
          <Field id="history-type" label="Nội dung">
            <NativeSelect id="history-type" name="type" defaultValue={type}>
              <option value="">Tất cả nội dung</option>
              {Object.entries(historyTypes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      )}
      <div className="grid content-start gap-1.5 sm:col-span-2 lg:col-span-1">
        <span aria-hidden="true" className="hidden text-sm font-medium lg:block lg:invisible">
          Lọc
        </span>
        <Button variant="outline" type="submit" className="w-full justify-center lg:w-auto">
          <IconFilter data-icon="inline-start" stroke={1.75} aria-hidden="true" />
          Xem lịch sử
        </Button>
      </div>
    </form>
  );
}
