import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';

export const COMMON_ERROR_TAGS = [
  'Thì động từ',
  'Mạo từ (a/an/the)',
  'Giới từ',
  'Cấu trúc câu',
  'Từ vựng',
  'Phát âm',
  'Mạch lạc & liên kết',
] as const;

export function ReviewErrorTagsField({
  inputId = 'custom-error-tag',
  value,
  onChange,
  disabled = false,
}: {
  inputId?: string;
  value: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const [customTag, setCustomTag] = useState('');

  function addCustomTag() {
    const trimmed = customTag.trim();
    if (!trimmed || value.length >= 10) return;
    if (!value.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      onChange([...value, trimmed].slice(0, 10));
    }
    setCustomTag('');
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/80 bg-muted/25 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">
          Nhãn lỗi cần khắc phục (không bắt buộc)
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">{value.length}/10 nhãn</span>
      </div>
      <p className="text-xs text-muted-foreground">
        Gắn nhãn lỗi để tự động tạo thẻ ôn tập FSRS cho học viên sau khi lưu điểm.
      </p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Nhãn lỗi phổ biến">
        {COMMON_ERROR_TAGS.map((tag) => {
          const selected = value.includes(tag);
          return (
            <Button
              key={tag}
              type="button"
              size="sm"
              variant={selected ? 'default' : 'outline'}
              aria-pressed={selected}
              disabled={disabled || (!selected && value.length >= 10)}
              onClick={() =>
                onChange(
                  selected
                    ? value.filter((item) => item !== tag)
                    : value.length < 10
                      ? [...value, tag]
                      : [...value],
                )
              }
            >
              {tag}
            </Button>
          );
        })}
      </div>
      {value.some((tag) => !(COMMON_ERROR_TAGS as readonly string[]).includes(tag)) && (
        <div className="flex flex-wrap gap-1.5">
          {value
            .filter((tag) => !(COMMON_ERROR_TAGS as readonly string[]).includes(tag))
            .map((tag) => (
              <Badge key={tag} variant="secondary" className="gap-1.5 pr-1">
                <span>{tag}</span>
                <button
                  type="button"
                  className="cursor-pointer rounded px-1 text-xs hover:bg-muted"
                  aria-label={`Bỏ nhãn ${tag}`}
                  disabled={disabled}
                  onClick={() => onChange(value.filter((item) => item !== tag))}
                >
                  ×
                </button>
              </Badge>
            ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <TextInput
          id={inputId}
          type="text"
          value={customTag}
          maxLength={180}
          disabled={disabled || value.length >= 10}
          placeholder="Thêm nhãn lỗi cụ thể (vd: Dùng sai thì quá khứ đơn)…"
          aria-label="Thêm nhãn lỗi cụ thể"
          className="min-w-0 flex-1"
          onChange={(event) => setCustomTag(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            addCustomTag();
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || !customTag.trim() || value.length >= 10}
          onClick={addCustomTag}
        >
          Thêm nhãn
        </Button>
      </div>
    </div>
  );
}
