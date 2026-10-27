import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function PreviewSaveForm({
  children,
  label = 'Lưu',
}: {
  children: ReactNode;
  label?: string;
}) {
  const [submitted, setSubmitted] = useState(false);
  return (
    <form
      className="flex flex-col gap-5"
      onChange={() => setSubmitted(false)}
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
      }}
    >
      {children}
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit">{label}</Button>
        <p role="status" className="text-sm text-muted-foreground">
          {submitted ? 'Bản thử: thay đổi chưa được lưu.' : ''}
        </p>
      </div>
    </form>
  );
}

export function StaffSearch({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <Input
      className="max-w-sm"
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
