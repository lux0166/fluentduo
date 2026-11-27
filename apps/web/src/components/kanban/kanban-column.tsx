import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { IconPlus } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { SortableKanbanCard, type KanbanCardActions } from './kanban-card';
import type { KanbanCard } from './kanban-types';
import { COLUMN_META, computeWipStatus, type KanbanColumnStatus } from './kanban-utils';

export function KanbanColumn({
  column,
  cards,
  wipLimit,
  canEdit,
  selectedCardId,
  isDropTarget = false,
  actions,
  onQuickAdd,
}: {
  column: KanbanColumnStatus;
  cards: readonly KanbanCard[];
  wipLimit: number;
  canEdit: boolean;
  selectedCardId?: string | undefined;
  isDropTarget?: boolean;
  actions: KanbanCardActions;
  onQuickAdd: (column: KanbanColumnStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `col:${column}`,
    data: { type: 'column', column },
  });
  const wip = column === 'in_progress' ? computeWipStatus(cards.length, wipLimit) : null;
  const highlighted = isOver || isDropTarget;

  return (
    <section
      aria-label={COLUMN_META[column].label}
      data-column={column}
      className={cn(
        'flex min-w-0 flex-col gap-2.5 rounded-xl border border-transparent bg-muted/45 p-2.5 transition-colors',
        highlighted && 'border-foreground/20 bg-muted/75 shadow-xs',
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 px-1 py-0.5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            {COLUMN_META[column].label}
          </h2>
          <Badge variant="secondary" className="tabular-nums">
            {cards.length}
          </Badge>
        </div>
        {wip && (
          <Badge variant={wip.overloaded ? 'warning' : 'outline'} className="tabular-nums">
            {wip.label}
          </Badge>
        )}
      </header>

      <div ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2">
        <SortableContext
          items={cards.map((card) => card.id)}
          strategy={verticalListSortingStrategy}
        >
          {cards.length > 0 ? (
            cards.map((card) => (
              <SortableKanbanCard
                key={card.id}
                card={card}
                actions={actions}
                isSelected={selectedCardId === card.id}
              />
            ))
          ) : (
            <div
              className={cn(
                'flex flex-1 items-center justify-center rounded-lg border border-dashed border-border p-4 text-center text-xs leading-relaxed text-muted-foreground',
                highlighted && 'border-foreground/25 bg-muted/60 text-foreground',
              )}
            >
              {highlighted ? 'Thả thẻ vào đây' : COLUMN_META[column].emptyCopy}
            </div>
          )}
        </SortableContext>
        {highlighted && cards.length > 0 && (
          <div className="rounded-lg border border-dashed border-foreground/25 bg-muted/60 p-2 text-center text-xs font-medium text-foreground">
            Thả vào {COLUMN_META[column].label}
          </div>
        )}
      </div>

      {canEdit && (
        <Button
          type="button"
          variant="ghost"
          className="justify-start text-muted-foreground hover:text-foreground"
          onClick={() => onQuickAdd(column)}
        >
          <IconPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
          <span>Thêm thẻ</span>
        </Button>
      )}
    </section>
  );
}
