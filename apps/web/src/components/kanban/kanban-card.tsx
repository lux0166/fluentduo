import { useState } from 'react';
import type { ButtonHTMLAttributes } from 'react';
import { Link } from 'react-router';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  IconArchive,
  IconArchiveOff,
  IconArrowRight,
  IconArrowsExchange,
  IconCalendar,
  IconChartBar,
  IconChecklist,
  IconChevronDown,
  IconDotsVertical,
  IconEdit,
  IconEyeOff,
  IconGripVertical,
  IconLayoutSidebarRightExpand,
  IconLock,
  IconMap2,
  IconNote,
  IconSparkles,
  IconTrash,
  IconUserCheck,
} from '@tabler/icons-react';
import { skillNames } from '@/assessment-data';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import type { KanbanCard, KanbanSubtask } from './kanban-types';
import {
  COLUMN_META,
  KANBAN_COLUMNS,
  ORIGIN_META,
  formatCardDueChip,
  type KanbanColumnStatus,
  type KanbanOrigin,
} from './kanban-utils';

export function originIcon(origin: KanbanOrigin) {
  switch (origin) {
    case 'roadmap':
      return <IconMap2 size={13} stroke={2} aria-hidden="true" />;
    case 'teacher':
      return <IconUserCheck size={13} stroke={2} aria-hidden="true" />;
    case 'ai':
      return <IconSparkles size={13} stroke={2} aria-hidden="true" />;
    case 'personal':
      return <IconNote size={13} stroke={2} aria-hidden="true" />;
  }
}

export function ctaLabelForCard(card: KanbanCard): string {
  if (card.origin === 'teacher') return 'Mở bài tập';
  if (card.origin === 'ai' && card.source_ref_type === 'fsrs_due') return 'Ôn thẻ ngay';
  return 'Luyện ngay';
}

export interface KanbanCardActions {
  canEdit: boolean;
  onOpenDetail: (card: KanbanCard) => void;
  onMoveCard: (card: KanbanCard, targetColumn: KanbanColumnStatus) => void;
  onEditCard: (card: KanbanCard) => void;
  onDismissAiCard: (card: KanbanCard) => void;
  onArchiveCard: (card: KanbanCard) => void;
  onRestoreCard: (card: KanbanCard) => void;
  onRequestDeleteCard: (card: KanbanCard) => void;
  onToggleSubtask: (card: KanbanCard, subtask: KanbanSubtask, nextDone: boolean) => void;
}

export function KanbanCardItem({
  card,
  actions,
  isSelected = false,
  isDragging = false,
  isOverlay = false,
  dragHandleProps,
}: {
  card: KanbanCard;
  actions: KanbanCardActions;
  isSelected?: boolean;
  isDragging?: boolean;
  isOverlay?: boolean;
  dragHandleProps?: ButtonHTMLAttributes<HTMLButtonElement> | undefined;
}) {
  const [subtasksOpen, setSubtasksOpen] = useState(false);
  const dueChip = formatCardDueChip(card.due_date);
  const originMeta = ORIGIN_META[card.origin];
  const progressValue =
    card.subtask_total_count > 0
      ? Math.round((card.subtask_done_count / card.subtask_total_count) * 100)
      : 0;
  const otherColumns = KANBAN_COLUMNS.filter((col) => col !== card.column_status);

  return (
    <article
      data-card-id={card.id}
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-3 text-card-foreground shadow-[0_2px_10px_-2px_rgb(28_25_23_/_0.06),0_1px_3px_rgb(28_25_23_/_0.04)] transition-[color,background-color,border-color,box-shadow] hover:shadow-[0_6px_16px_-4px_rgb(28_25_23_/_0.09),0_2px_4px_-1px_rgb(28_25_23_/_0.05)]',
        isDragging && 'opacity-40',
        isOverlay && 'border-foreground/25 shadow-xl',
        isSelected && 'border-foreground/30 shadow-md',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            variant="outline"
            className={originMeta.badgeClassName}
            icon={originIcon(card.origin)}
          >
            {originMeta.label}
          </Badge>
          {card.priority === 'high' && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-status-danger-border bg-status-danger-bg px-2 py-0.5 text-[0.6875rem] font-semibold text-status-danger-fg"
              aria-label="Ưu tiên cao"
            >
              <IconChartBar size={12} stroke={2.2} aria-hidden="true" />
              <span>Cao</span>
            </span>
          )}
          {card.archived_at && <Badge variant="secondary">Đã lưu trữ</Badge>}
        </div>

        <div className="-mt-1 -mr-1 flex shrink-0 items-center">
          {actions.canEdit && dragHandleProps && !card.archived_at && (
            <button
              type="button"
              {...dragHandleProps}
              aria-label={`Kéo thẻ ${card.title}`}
              className="inline-flex size-11 cursor-grab items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
            >
              <IconGripVertical size={17} stroke={1.75} aria-hidden="true" />
            </button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Thao tác thẻ ${card.title}`}
              >
                <IconDotsVertical stroke={1.75} aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent workspaceShell="learner" align="end">
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => actions.onOpenDetail(card)}>
                  <IconLayoutSidebarRightExpand stroke={1.75} aria-hidden="true" />
                  <span>Chi tiết</span>
                </DropdownMenuItem>

                {actions.canEdit && !card.archived_at && otherColumns.length > 0 && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <IconArrowsExchange stroke={1.75} aria-hidden="true" />
                      <span>Chuyển sang…</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent workspaceShell="learner">
                      <DropdownMenuGroup>
                        {otherColumns.map((targetCol) => {
                          const allowed = card.allowed_target_columns.includes(targetCol);
                          return (
                            <DropdownMenuItem
                              key={targetCol}
                              disabled={!allowed}
                              onSelect={() => actions.onMoveCard(card, targetCol)}
                            >
                              {!allowed && <IconLock stroke={1.75} aria-hidden="true" />}
                              <span>{COLUMN_META[targetCol].label}</span>
                              {!allowed && (
                                <span className="ml-auto text-xs text-muted-foreground">Khóa</span>
                              )}
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}

                {actions.canEdit && card.origin === 'personal' && !card.archived_at && (
                  <DropdownMenuItem onSelect={() => actions.onEditCard(card)}>
                    <IconEdit stroke={1.75} aria-hidden="true" />
                    <span>Sửa</span>
                  </DropdownMenuItem>
                )}

                {actions.canEdit && card.origin === 'ai' && !card.archived_at && (
                  <DropdownMenuItem onSelect={() => actions.onDismissAiCard(card)}>
                    <IconEyeOff stroke={1.75} aria-hidden="true" />
                    <span>Ẩn gợi ý</span>
                  </DropdownMenuItem>
                )}

                {actions.canEdit &&
                  (card.archived_at ? (
                    <DropdownMenuItem onSelect={() => actions.onRestoreCard(card)}>
                      <IconArchiveOff stroke={1.75} aria-hidden="true" />
                      <span>Khôi phục</span>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onSelect={() => actions.onArchiveCard(card)}>
                      <IconArchive stroke={1.75} aria-hidden="true" />
                      <span>Lưu trữ</span>
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuGroup>

              {actions.canEdit && card.origin === 'personal' && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => actions.onRequestDeleteCard(card)}
                    >
                      <IconTrash stroke={1.75} aria-hidden="true" />
                      <span>Xóa</span>
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <button
        type="button"
        onClick={() => actions.onOpenDetail(card)}
        className="cursor-pointer rounded-md text-left text-sm font-semibold leading-snug text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
      >
        {card.title}
      </button>

      {(card.skill ||
        dueChip ||
        card.min_evidence_count != null ||
        card.due_review_count != null ||
        card.assignment_score != null) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {card.skill && <Badge variant="outline">{skillNames[card.skill]}</Badge>}
          {dueChip && (
            <Badge
              variant={
                dueChip.tone === 'overdue'
                  ? 'destructive'
                  : dueChip.tone === 'soon'
                    ? 'warning'
                    : 'outline'
              }
              className="tabular-nums"
              icon={<IconCalendar size={12} stroke={2} aria-hidden="true" />}
            >
              {dueChip.label}
            </Badge>
          )}
          {card.origin === 'roadmap' &&
            card.evidence_count != null &&
            card.min_evidence_count != null && (
              <Badge variant="secondary" className="tabular-nums">
                {card.evidence_count}/{card.min_evidence_count} minh chứng
              </Badge>
            )}
          {card.origin === 'teacher' && card.assignment_score != null && (
            <Badge variant="success" className="tabular-nums">
              {card.assignment_score} điểm
            </Badge>
          )}
          {card.origin === 'ai' && card.due_review_count != null && card.due_review_count > 0 && (
            <Badge variant="info" className="tabular-nums">
              {card.due_review_count} thẻ ôn
            </Badge>
          )}
        </div>
      )}

      {card.subtask_total_count > 0 && (
        <Collapsible
          open={subtasksOpen}
          onOpenChange={setSubtasksOpen}
          className="rounded-lg bg-muted/40 px-2.5 py-1.5"
        >
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md text-xs font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <IconChecklist size={15} stroke={1.75} aria-hidden="true" />
                <span>
                  {card.subtask_done_count}/{card.subtask_total_count} việc nhỏ
                </span>
              </span>
              <IconChevronDown
                size={15}
                stroke={1.75}
                aria-hidden="true"
                className={cn(
                  'text-muted-foreground transition-transform',
                  subtasksOpen && 'rotate-180',
                )}
              />
            </button>
          </CollapsibleTrigger>
          <Progress value={progressValue} className="mb-1 h-1.5" aria-label="Tiến độ việc nhỏ" />
          <CollapsibleContent className="flex flex-col gap-0.5 pt-1">
            {card.subtasks.map((subtask) => (
              <label
                key={subtask.id}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-1 text-xs text-foreground hover:bg-card/70"
              >
                <Checkbox
                  checked={subtask.is_done}
                  disabled={!actions.canEdit}
                  onCheckedChange={(checked) =>
                    actions.onToggleSubtask(card, subtask, checked === true)
                  }
                />
                <span
                  className={cn(
                    'min-w-0 flex-1',
                    subtask.is_done && 'text-muted-foreground line-through',
                  )}
                >
                  {subtask.title}
                </span>
              </label>
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}

      {card.cta_path && !card.archived_at && (
        <div className="flex items-center justify-between border-t border-border/70 pt-1.5">
          <Link
            to={card.cta_path}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>{ctaLabelForCard(card)}</span>
            <IconArrowRight size={14} stroke={1.75} aria-hidden="true" />
          </Link>
        </div>
      )}
    </article>
  );
}

export function SortableKanbanCard({
  card,
  actions,
  isSelected,
}: {
  card: KanbanCard;
  actions: KanbanCardActions;
  isSelected: boolean;
}) {
  const canDrag = actions.canEdit && !card.archived_at;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    disabled: !canDrag,
    data: { type: 'card', card },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} className="min-w-0">
      <KanbanCardItem
        card={card}
        actions={actions}
        isSelected={isSelected}
        isDragging={isDragging}
        dragHandleProps={canDrag ? { ...attributes, ...listeners } : undefined}
      />
    </div>
  );
}
