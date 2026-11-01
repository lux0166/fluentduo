import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function AdminSearchInput({
  label,
  value,
  onChange,
  onSearch,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSearch: () => void;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <label htmlFor={id}>{label}</label>
      <div className="flex min-w-0 gap-2">
        <Input
          id={id}
          type="search"
          value={value}
          maxLength={100}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onSearch();
            }
          }}
        />
        <Button type="button" variant="outline" onClick={onSearch}>
          Tìm
        </Button>
      </div>
    </div>
  );
}
