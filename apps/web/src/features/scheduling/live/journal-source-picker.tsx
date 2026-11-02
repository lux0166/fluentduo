import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataStatus } from '@/components/live/data-state';
import { PageControls } from '@/components/live/page-controls';
import { useLiveData } from '@/lib/http/use-api-data';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { parseSourcePage, sourceLabels } from './journal-model';
import type { JournalSource, SourceKind } from './journal-model';

export function JournalSourcePicker({
  lessonId,
  kind,
  selected,
  canChoose,
  onChange,
}: {
  lessonId: string;
  kind: SourceKind;
  selected: JournalSource | null;
  canChoose: boolean;
  onChange: (source: JournalSource | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <fieldset
      className="flex min-w-0 flex-col gap-2 rounded-lg border p-3"
      aria-label={sourceLabels[kind]}
    >
      <legend className="px-1 text-sm font-medium">{sourceLabels[kind]}</legend>
      {selected ? (
        <div className="flex min-w-0 items-start justify-between gap-2">
          <p className="min-w-0 break-words">
            {selected.label} <span className="text-muted-foreground">· Bản {selected.version}</span>
            {!selected.isCurrent && (
              <span className="block text-sm text-muted-foreground">Nguồn không còn hiện hành</span>
            )}
          </p>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onChange(null)}
            aria-label={`Bỏ ${sourceLabels[kind].toLocaleLowerCase('vi')}`}
          >
            Bỏ
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Chưa gắn nguồn.</p>
      )}
      {canChoose && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Thu gọn' : `Chọn ${sourceLabels[kind].toLocaleLowerCase('vi')}`}
        </Button>
      )}
      {open && canChoose && (
        <SourceResults lessonId={lessonId} kind={kind} selected={selected} onChange={onChange} />
      )}
    </fieldset>
  );
}
function sourceKey(source: JournalSource) {
  return `${source.id}:${source.version}`;
}
function SourceResults({
  lessonId,
  kind,
  selected,
  onChange,
}: {
  lessonId: string;
  kind: SourceKind;
  selected: JournalSource | null;
  onChange: (source: JournalSource | null) => void;
}) {
  const [draft, setDraft] = useState(''),
    [query, setQuery] = useState(''),
    [revision, setRevision] = useState(0);
  const page = usePageCursor(),
    id = useId();
  const parse = useMemo(() => (input: unknown) => parseSourcePage(input, kind), [kind]);
  const data = useLiveData(
    `/lessons/${lessonId}/agenda-sources?kind=${kind}&limit=20${query ? `&q=${encodeURIComponent(query)}` : ''}${page.query}`,
    parse,
    revision,
  );
  const items = data.data?.items ?? [],
    pinned =
      selected && !items.some((item) => sourceKey(item) === sourceKey(selected)) ? selected : null;
  const apply = () => {
    page.reset();
    setQuery(draft.trim());
    setRevision((value) => value + 1);
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <label htmlFor={`${id}-search`} className="text-sm">
        Tìm {sourceLabels[kind].toLocaleLowerCase('vi')}
      </label>
      <div className="flex min-w-0 gap-2">
        <Input
          id={`${id}-search`}
          type="search"
          value={draft}
          maxLength={100}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              apply();
            }
          }}
        />
        <Button type="button" variant="outline" onClick={apply}>
          Tìm
        </Button>
      </div>
      <DataStatus {...data} reload={() => setRevision((value) => value + 1)} />
      <label htmlFor={id} className="text-sm">
        Nguồn {sourceLabels[kind].toLocaleLowerCase('vi')}
      </label>
      <select
        id={id}
        value={selected ? sourceKey(selected) : ''}
        className="min-h-11 min-w-0 w-full rounded-lg border border-input bg-background px-2.5 text-base"
        aria-busy={data.loading}
        onChange={(event) =>
          onChange(
            items.find((item) => sourceKey(item) === event.target.value) ??
              (pinned && sourceKey(pinned) === event.target.value ? pinned : null),
          )
        }
      >
        <option value="">Không gắn nguồn</option>
        {pinned && (
          <option value={sourceKey(pinned)}>
            Đang chọn · {pinned.label} · Bản {pinned.version}
          </option>
        )}
        {items.map((item) => (
          <option key={sourceKey(item)} value={sourceKey(item)}>
            {item.label} · Bản {item.version}
          </option>
        ))}
      </select>
      {!data.loading && !data.error && items.length === 0 && (
        <p className="text-sm">Không có nguồn phù hợp.</p>
      )}
      {(page.hasPrevious || data.data?.nextCursor) && (
        <PageControls page={page} nextCursor={data.data?.nextCursor} loading={data.loading} />
      )}
    </div>
  );
}
