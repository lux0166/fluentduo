import { useState } from 'react';
import { IconChevronDown, IconEyeOff } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { KanbanCardItem, originIcon, type KanbanCardActions } from './kanban-card';
import type { KanbanCard } from './kanban-types';
import {
  COLUMN_META,
  KANBAN_COLUMNS,
  KANBAN_ORIGINS,
  ORIGIN_META,
  groupCardsByColumn,
  groupCardsByOrigin,
  type KanbanOrigin,
} from './kanban-utils';

export function KanbanSwimlanes({
  cards,
  hiddenOrigins,
  selectedCardId,
  actions,
  onHideOrigin,
}: {
  cards: readonly KanbanCard[];
  hiddenOrigins: readonly KanbanOrigin[];
  selectedCardId?: string | undefined;
  actions: KanbanCardActions;
  onHideOrigin: (origin: KanbanOrigin) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<KanbanOrigin, boolean>>({
    roadmap: false,
    teacher: false,
    ai: false,
    personal: false,
  });

  const byOrigin = groupCardsByOrigin(cards);
  const visibleOrigins = KANBAN_ORIGINS.filter((origin) => !hiddenOrigins.includes(origin));

  return (
    <div className="flex flex-col gap-3" data-view="swimlanes">
      {visibleOrigins.map((origin) => {
        const originCards = byOrigin[origin];
        const byCol = groupCardsByColumn(originCards);
        const isOpen = !collapsed[origin];

        return (
          <Collapsible
            key={origin}
            open={isOpen}
            onOpenChange={(nextOpen) => setCollapsed((prev) => ({ ...prev, [origin]: !nextOpen }))}
            data-swimlane={origin}
            className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-left focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <IconChevronDown
                    size={16}
                    stroke={1.75}
                    aria-hidden="true"
                    className={cn(
                      'text-muted-foreground transition-transform',
                      !isOpen && '-rotate-90',
                    )}
                  />
                  <Badge
                    variant="outline"
                    className={ORIGIN_META[origin].badgeClassName}
                    icon={originIcon(origin)}
                  >
                    {ORIGIN_META[origin].label}
                  </Badge>
                  <span className="text-xs font-medium text-muted-foreground">
                    {ORIGIN_META[origin].description}
                  </span>
                  <Badge variant="secondary" className="tabular-nums">
                    {originCards.length}
                  </Badge>
                </button>
              </CollapsibleTrigger>

              <Button type="button" variant="ghost" size="sm" onClick={() => onHideOrigin(origin)}>
                <IconEyeOff data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                <span>Ẩn làn</span>
              </Button>
            </div>

            <CollapsibleContent>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-4">
                {KANBAN_COLUMNS.map((col) => {
                  const colCards = byCol[col];
                  return (
                    <section
                      key={col}
                      aria-label={`${ORIGIN_META[origin].label} — ${COLUMN_META[col].label}`}
                      className="flex min-w-0 flex-col gap-2 rounded-xl bg-muted/45 p-2.5"
                    >
                      <header className="flex items-center justify-between gap-2 px-1">
                        <h3 className="text-xs font-semibold text-foreground">
                          {COLUMN_META[col].label}
                        </h3>
                        <Badge variant="secondary" className="tabular-nums">
                          {colCards.length}
                        </Badge>
                      </header>
                      <div className="flex flex-col gap-2">
                        {colCards.length > 0 ? (
                          colCards.map((card) => (
                            <KanbanCardItem
                              key={card.id}
                              card={card}
                              actions={actions}
                              isSelected={selectedCardId === card.id}
                            />
                          ))
                        ) : (
                          <div className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                            Trống
                          </div>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            </CollapsibleContent>
          </Collapsible>
        );
      })}
    </div>
  );
}
