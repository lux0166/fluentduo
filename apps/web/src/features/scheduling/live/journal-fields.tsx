import { useId } from 'react';
import { Textarea } from '@/components/ui/textarea';
export function JournalText({
  name,
  label,
  value,
  maxLength,
}: {
  name: string;
  label: string;
  value?: string | undefined;
  maxLength: number;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Textarea id={id} name={name} defaultValue={value} required maxLength={maxLength} rows={3} />
    </div>
  );
}
