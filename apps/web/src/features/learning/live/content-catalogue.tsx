import { useCallback, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DataStatus } from '@/components/live/data-state';
import { PageControls } from '@/components/live/page-controls';
import { useLiveData } from '@/lib/http/use-api-data';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';
import { parseContent, record, nullableString } from './live-model';
import type { Content } from './live-model';

function parsePage(input: unknown) {
  return { items: parseContent(input), nextCursor: nullableString(record(input)['next_cursor']) };
}
const CONTENT_PAGE_SIZE = 20;
export function parseContentDetail(input: unknown): Content {
  const result = parseContent({ items: [input] })[0];
  if (!result) throw new Error('Bài luyện không hợp lệ.');
  return result;
}
interface Filters {
  code?: string;
  status?: string;
  supportLevel?: string;
}
export function ContentCatalogue({
  revision,
  code,
  status,
  supportLevel,
  children,
  filterable = false,
}: Filters & {
  revision: number;
  children: (items: Content[], loading: boolean) => ReactNode;
  filterable?: boolean;
}) {
  const [draft, setDraft] = useState(''),
    [query, setQuery] = useState(''),
    [localRevision, setLocalRevision] = useState(0);
  const [statusFilter, setStatusFilter] = useState(''),
    [supportFilter, setSupportFilter] = useState('');
  const statusId = useId(),
    supportId = useId();
  const page = usePageCursor(),
    scope = useRef<HTMLDivElement>(null),
    confirm = useConfirmDiscard();
  const params = new URLSearchParams({ limit: String(CONTENT_PAGE_SIZE) });
  if (query) params.set('q', query);
  if (code) params.set('competency_code', code);
  if (status || statusFilter) params.set('status', status ?? statusFilter);
  if (supportLevel || supportFilter) params.set('support_level', supportLevel ?? supportFilter);
  const readRevision = revision + localRevision;
  const parse = useCallback(
    (input: unknown) => ({ ...parsePage(input), sourceRevision: readRevision }),
    [readRevision],
  );
  const data = useLiveData(`/learning-content?${params}${page.query}`, parse, readRevision);
  const search = () =>
    confirm(() => {
      page.reset();
      setQuery(draft.trim());
      setLocalRevision((n) => n + 1);
    }, scope.current);
  return (
    <div ref={scope} className="flex min-w-0 flex-col gap-3">
      {filterable && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            <label htmlFor={statusId}>Trạng thái bài luyện</label>
            <select
              id={statusId}
              value={statusFilter}
              className="min-h-11 rounded-lg border bg-background px-2"
              onChange={(e) => {
                const value = e.target.value;
                confirm(() => {
                  page.reset();
                  setStatusFilter(value);
                }, scope.current);
              }}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="draft">Bản nháp</option>
              <option value="published">Đã công bố</option>
              <option value="retired">Ngừng sử dụng</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5 text-sm font-medium">
            <label htmlFor={supportId}>Mức hỗ trợ bài luyện</label>
            <select
              id={supportId}
              value={supportFilter}
              className="min-h-11 rounded-lg border bg-background px-2"
              onChange={(e) => {
                const value = e.target.value;
                confirm(() => {
                  page.reset();
                  setSupportFilter(value);
                }, scope.current);
              }}
            >
              <option value="">Tất cả mức hỗ trợ</option>
              <option value="guided">Có hướng dẫn</option>
              <option value="independent">Độc lập</option>
              <option value="diagnostic">Chẩn đoán</option>
            </select>
          </div>
        </div>
      )}
      <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
        Tìm tên bài luyện
        <Input
          value={draft}
          maxLength={100}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              search();
            }
          }}
        />
      </label>
      <Button type="button" variant="outline" className="self-start" onClick={search}>
        Tìm bài luyện
      </Button>
      <DataStatus {...data} reload={() => setLocalRevision((n) => n + 1)} />
      {children(
        data.data?.items ?? [],
        data.loading || Boolean(data.error) || data.data?.sourceRevision !== readRevision,
      )}
      {!data.loading && !data.error && data.data?.items.length === 0 && (
        <p>Không có bài luyện phù hợp.</p>
      )}
      {(page.hasPrevious || data.data?.nextCursor) && (
        <PageControls
          page={{
            ...page,
            next: (cursor) => confirm(() => page.next(cursor), scope.current),
            back: () => confirm(page.back, scope.current),
          }}
          nextCursor={data.data?.nextCursor}
          loading={data.loading}
        />
      )}
    </div>
  );
}
export function ContentPicker({
  name,
  label,
  revision,
  onSelect,
  ...filters
}: Filters & {
  name: string;
  label: string;
  revision: number;
  onSelect: (content: Content | null) => void;
}) {
  const selectId = useId();
  const [opened, setOpened] = useState(false),
    [selected, setSelected] = useState<Content | null>(null);
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      {!opened ? (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => setOpened(true)}
        >
          Chọn {label.toLocaleLowerCase('vi')}
        </Button>
      ) : (
        <ContentCatalogue {...filters} revision={revision}>
          {(items, blocked) => {
            const pinned =
              selected && !items.some((item) => item.id === selected.id) ? selected : null;
            return (
              <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                <label htmlFor={selectId}>{label}</label>
                <select
                  id={selectId}
                  name={name}
                  required
                  value={selected?.id ?? ''}
                  aria-busy={blocked}
                  className="min-h-11 w-full min-w-0 rounded-lg border bg-background px-2"
                  onChange={(e) => {
                    const value =
                      items.find((item) => item.id === e.target.value) ??
                      (pinned?.id === e.target.value ? pinned : null);
                    setSelected(value);
                    onSelect(value);
                  }}
                >
                  <option value="">Chọn bài luyện</option>
                  {pinned && <option value={pinned.id}>Đang chọn · {pinned.title}</option>}
                  {items.map((item) => (
                    <option key={item.id} value={item.id} disabled={blocked}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </div>
            );
          }}
        </ContentCatalogue>
      )}
    </fieldset>
  );
}
