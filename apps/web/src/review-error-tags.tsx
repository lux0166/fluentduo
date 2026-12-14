import { useState } from 'react';
import { IconBook2 } from '@tabler/icons-react';
import { GrammarGuideSheet } from '@/components/grammar-guide-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import {
  COMMON_ERROR_TAGS,
  findGrammarGuideForTag,
  type GrammarGuide,
} from '@/lib/grammar-guide-catalog';
import { cn } from '@/lib/utils';

export { COMMON_ERROR_TAGS };

export function ClickableErrorTagChips({
  tags,
  enrollmentId,
  workspaceShell = 'learner',
  onCardSaved,
  className,
}: {
  tags: readonly string[];
  enrollmentId?: string | null | undefined;
  workspaceShell?: '' | 'learner' | 'teacher' | 'admin' | undefined;
  onCardSaved?: (() => void) | undefined;
  className?: string | undefined;
}) {
  const [activeGuide, setActiveGuide] = useState<{
    guide: GrammarGuide;
    sourceTag: string;
  } | null>(null);

  if (tags.length === 0) return null;

  return (
    <>
      <div
        className={cn('flex flex-wrap items-center gap-1.5', className)}
        data-testid="error-tag-chip-list"
      >
        {tags.map((tag) => {
          const matchedGuide = findGrammarGuideForTag(tag);
          if (!matchedGuide) {
            return (
              <Badge key={tag} variant="secondary">
                {tag}
              </Badge>
            );
          }
          return (
            <button
              key={tag}
              type="button"
              data-testid="error-tag-guide-chip"
              aria-label={`Mở thẻ ngữ pháp cho nhãn ${tag}`}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition-colors duration-150 hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              onClick={() => setActiveGuide({ guide: matchedGuide, sourceTag: tag })}
            >
              <IconBook2 size={14} aria-hidden="true" />
              <span>{tag}</span>
            </button>
          );
        })}
      </div>

      <GrammarGuideSheet
        guide={activeGuide?.guide ?? null}
        sourceTag={activeGuide?.sourceTag ?? null}
        open={Boolean(activeGuide)}
        onClose={() => setActiveGuide(null)}
        enrollmentId={enrollmentId}
        workspaceShell={workspaceShell}
        onSaved={onCardSaved}
      />
    </>
  );
}

export function ReviewErrorTagsField({
  inputId = 'custom-error-tag',
  value,
  onChange,
  disabled = false,
  enrollmentId,
  workspaceShell = 'teacher',
}: {
  inputId?: string | undefined;
  value: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean | undefined;
  enrollmentId?: string | null | undefined;
  workspaceShell?: '' | 'learner' | 'teacher' | 'admin' | undefined;
}) {
  const [customTag, setCustomTag] = useState('');
  const [activeGuide, setActiveGuide] = useState<{
    guide: GrammarGuide;
    sourceTag: string;
  } | null>(null);

  function addCustomTag() {
    const trimmed = customTag.trim();
    if (!trimmed || value.length >= 10) return;
    if (!value.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      onChange([...value, trimmed].slice(0, 10));
    }
    setCustomTag('');
  }

  const matchedSelectedTags = value
    .map((tag) => ({ tag, guide: findGrammarGuideForTag(tag) }))
    .filter((entry): entry is { tag: string; guide: GrammarGuide } => Boolean(entry.guide));

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border/80 bg-muted/25 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">Nhãn lỗi</span>
        <span className="text-xs text-muted-foreground tabular-nums">{value.length}/10</span>
      </div>
      <p className="text-xs text-muted-foreground">Tự tạo thẻ ôn tập khi lưu điểm.</p>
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
            .map((tag) => {
              const matchedGuide = findGrammarGuideForTag(tag);
              return (
                <Badge key={tag} variant="secondary" className="gap-1.5 pr-1">
                  {matchedGuide ? (
                    <button
                      type="button"
                      className="inline-flex cursor-pointer items-center gap-1 underline-offset-2 hover:underline"
                      aria-label={`Xem thẻ ngữ pháp cho ${tag}`}
                      onClick={() => setActiveGuide({ guide: matchedGuide, sourceTag: tag })}
                    >
                      <IconBook2 size={13} aria-hidden="true" />
                      <span>{tag}</span>
                    </button>
                  ) : (
                    <span>{tag}</span>
                  )}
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
              );
            })}
        </div>
      )}
      {matchedSelectedTags.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-border/70 pt-2">
          <span className="text-xs font-medium text-muted-foreground">Thẻ ngữ pháp gắn kèm</span>
          <div className="flex flex-wrap gap-1.5">
            {matchedSelectedTags.map(({ tag, guide }) => (
              <button
                key={tag}
                type="button"
                data-testid="error-tag-guide-chip"
                aria-label={`Xem thẻ ngữ pháp: ${tag}`}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                onClick={() => setActiveGuide({ guide, sourceTag: tag })}
              >
                <IconBook2 size={14} aria-hidden="true" />
                <span>{tag}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <TextInput
          id={inputId}
          type="text"
          value={customTag}
          maxLength={180}
          disabled={disabled || value.length >= 10}
          placeholder="Nhập nhãn lỗi…"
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

      <GrammarGuideSheet
        guide={activeGuide?.guide ?? null}
        sourceTag={activeGuide?.sourceTag ?? null}
        open={Boolean(activeGuide)}
        onClose={() => setActiveGuide(null)}
        enrollmentId={enrollmentId}
        workspaceShell={workspaceShell}
      />
    </div>
  );
}
