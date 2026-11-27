import { useEffect, useRef } from 'react';
import {
  IconArchive,
  IconFilter,
  IconPlus,
  IconSearch,
  IconSparkles,
  IconX,
} from '@tabler/icons-react';
import { skillNames } from '@/assessment-data';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { NativeSelect } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  KANBAN_ORIGINS,
  ORIGIN_META,
  type KanbanOrigin,
  type KanbanSkill,
  type KanbanSortMode,
  type KanbanViewMode,
} from './kanban-utils';

export function KanbanToolbar({
  query,
  onQueryChange,
  hiddenOrigins,
  onToggleOrigin,
  onSoloOrigin,
  onShowAllOrigins,
  originCounts,
  skill,
  onSkillChange,
  sort,
  onSortChange,
  view,
  onViewChange,
  showArchived,
  archivedCount,
  onToggleArchived,
  aiReady,
  aiSyncBusy,
  onSyncAi,
  canEdit,
  onCreateClick,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  hiddenOrigins: readonly KanbanOrigin[];
  onToggleOrigin: (origin: KanbanOrigin) => void;
  onSoloOrigin: (origin: KanbanOrigin) => void;
  onShowAllOrigins: () => void;
  originCounts: Record<KanbanOrigin, number>;
  skill: KanbanSkill | 'all';
  onSkillChange: (value: KanbanSkill | 'all') => void;
  sort: KanbanSortMode;
  onSortChange: (value: KanbanSortMode) => void;
  view: KanbanViewMode;
  onViewChange: (value: KanbanViewMode) => void;
  showArchived: boolean;
  archivedCount: number;
  onToggleArchived: () => void;
  aiReady: boolean;
  aiSyncBusy: boolean;
  onSyncAi: () => void;
  canEdit: boolean;
  onCreateClick: () => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const visibleCount = KANBAN_ORIGINS.length - hiddenOrigins.length;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-[0_2px_10px_-2px_rgb(28_25_23_/_0.06),0_1px_3px_rgb(28_25_23_/_0.04)]"
      role="region"
      aria-label="Bộ lọc và thao tác bảng học"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-52 flex-1 sm:max-w-72">
          <InputGroup>
            <InputGroupAddon align="inline-start" aria-hidden="true" className="border-0 pr-0">
              <IconSearch size={16} stroke={1.75} />
            </InputGroupAddon>
            <InputGroupInput
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Tìm thẻ học tập…"
              aria-label="Tìm thẻ học tập"
              className="pl-2.5"
            />
            {query ? (
              <InputGroupAddon align="inline-end" className="border-0 p-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Xóa từ khóa tìm kiếm"
                  onClick={() => onQueryChange('')}
                >
                  <IconX stroke={1.75} aria-hidden="true" />
                </Button>
              </InputGroupAddon>
            ) : (
              <InputGroupAddon align="inline-end" aria-hidden="true" className="border-0 pl-0">
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[0.6875rem] font-semibold text-muted-foreground">
                  /
                </kbd>
              </InputGroupAddon>
            )}
          </InputGroup>
        </div>

        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline">
              <IconFilter data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Nguồn thẻ ({visibleCount}/4)</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent workspaceShell="learner" align="start" className="w-80 p-3">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <span className="text-xs font-semibold text-foreground">Lọc theo nguồn thẻ</span>
                <Button type="button" variant="ghost" size="sm" onClick={onShowAllOrigins}>
                  Hiện tất cả
                </Button>
              </div>
              <div className="flex flex-col gap-1">
                {KANBAN_ORIGINS.map((origin) => {
                  const checked = !hiddenOrigins.includes(origin);
                  return (
                    <div key={origin} className="flex items-center justify-between gap-1">
                      <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm text-foreground hover:bg-accent/60">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => onToggleOrigin(origin)}
                        />
                        <span className="flex-1 truncate font-medium">
                          {ORIGIN_META[origin].label}
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {originCounts[origin]}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => onSoloOrigin(origin)}
                        className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-lg px-2.5 text-xs font-semibold text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Chỉ hiện
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </PopoverContent>
        </Popover>

        <div className="w-40 min-w-36">
          <NativeSelect
            aria-label="Lọc theo kỹ năng"
            value={skill}
            onChange={(event) => onSkillChange(event.target.value as KanbanSkill | 'all')}
          >
            <option value="all">Tất cả kỹ năng</option>
            <option value="listening">{skillNames.listening}</option>
            <option value="speaking">{skillNames.speaking}</option>
            <option value="reading">{skillNames.reading}</option>
            <option value="writing">{skillNames.writing}</option>
          </NativeSelect>
        </div>

        <div className="w-40 min-w-36">
          <NativeSelect
            aria-label="Sắp xếp thẻ"
            value={sort}
            onChange={(event) => onSortChange(event.target.value as KanbanSortMode)}
          >
            <option value="position">Thứ tự bảng</option>
            <option value="due_date">Hạn sớm nhất</option>
            <option value="priority">Ưu tiên cao</option>
          </NativeSelect>
        </div>

        <ToggleGroup
          type="single"
          value={view}
          onValueChange={(value) => {
            if (value === 'columns' || value === 'swimlanes') onViewChange(value);
          }}
          aria-label="Chế độ hiển thị"
        >
          <ToggleGroupItem value="columns">Cột</ToggleGroupItem>
          <ToggleGroupItem value="swimlanes">Làn nguồn</ToggleGroupItem>
        </ToggleGroup>

        <Button
          type="button"
          variant={showArchived ? 'secondary' : 'outline'}
          aria-pressed={showArchived}
          onClick={onToggleArchived}
        >
          <IconArchive data-icon="inline-start" stroke={1.75} aria-hidden="true" />
          <span className="tabular-nums">
            Lưu trữ{archivedCount > 0 ? ` (${archivedCount})` : ''}
          </span>
        </Button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canEdit && aiReady && (
            <Button type="button" variant="outline" disabled={aiSyncBusy} onClick={onSyncAi}>
              <IconSparkles data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>{aiSyncBusy ? 'Đang đồng bộ…' : 'Đồng bộ AI'}</span>
            </Button>
          )}
          {canEdit && (
            <Button type="button" onClick={onCreateClick}>
              <IconPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Thêm thẻ</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
