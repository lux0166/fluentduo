import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import {
  IconArchive,
  IconArchiveOff,
  IconArrowRight,
  IconCalendar,
  IconEdit,
  IconEyeOff,
  IconLock,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import { skillNames } from '@/assessment-data';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { Notice } from '@/ui';
import { ctaLabelForCard, originIcon } from './kanban-card';
import type { KanbanCard, KanbanPlanOption, KanbanSubtask } from './kanban-types';
import {
  COLUMN_META,
  KANBAN_COLUMNS,
  ORIGIN_META,
  formatCardDueChip,
  type KanbanColumnStatus,
} from './kanban-utils';

function authorityNote(card: KanbanCard): string | null {
  if (card.origin === 'roadmap') {
    if (card.stage_status === 'completed') {
      return 'Mục tiêu lộ trình này đã hoàn thành và khóa ở cột Hoàn thành.';
    }
    return 'Thẻ lộ trình chỉ sang Hoàn thành khi mục tiêu đủ minh chứng đạt yêu cầu.';
  }
  if (card.origin === 'teacher') {
    return 'Thẻ bài tập đồng bộ trạng thái nộp và chấm bài từ giáo viên.';
  }
  return null;
}

export function KanbanCardSheet({
  card,
  open,
  onOpenChange,
  canEdit,
  planItems,
  busy,
  error,
  onMoveCard,
  onEditCard,
  onDismissAiCard,
  onArchiveCard,
  onRestoreCard,
  onDeleteCard,
  onCreateSubtask,
  onToggleSubtask,
  onDeleteSubtask,
}: {
  card: KanbanCard | undefined;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  canEdit: boolean;
  planItems: readonly KanbanPlanOption[];
  busy: boolean;
  error: string;
  onMoveCard: (card: KanbanCard, targetColumn: KanbanColumnStatus) => Promise<void>;
  onEditCard: (card: KanbanCard) => void;
  onDismissAiCard: (card: KanbanCard) => Promise<void>;
  onArchiveCard: (card: KanbanCard) => Promise<void>;
  onRestoreCard: (card: KanbanCard) => Promise<void>;
  onDeleteCard: (card: KanbanCard) => Promise<void>;
  onCreateSubtask: (card: KanbanCard, title: string) => Promise<void>;
  onToggleSubtask: (card: KanbanCard, subtask: KanbanSubtask, nextDone: boolean) => Promise<void>;
  onDeleteSubtask: (card: KanbanCard, subtask: KanbanSubtask) => Promise<void>;
}) {
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (!card) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          workspaceShell="learner"
          closeLabel="Đóng chi tiết thẻ"
          className="w-[min(94vw,440px)]"
        >
          <SheetHeader>
            <SheetTitle>Chi tiết thẻ</SheetTitle>
            <SheetDescription>Chưa chọn thẻ học tập.</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>
    );
  }

  const originMeta = ORIGIN_META[card.origin];
  const dueChip = formatCardDueChip(card.due_date);
  const linkedPlan = card.linked_plan_item_id
    ? planItems.find((item) => item.id === card.linked_plan_item_id)
    : undefined;
  const note = authorityNote(card);
  const progressValue =
    card.subtask_total_count > 0
      ? Math.round((card.subtask_done_count / card.subtask_total_count) * 100)
      : 0;

  async function handleAddSubtask(event: FormEvent) {
    event.preventDefault();
    if (!card) return;
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) return;
    await onCreateSubtask(card, trimmed);
    setNewSubtaskTitle('');
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        workspaceShell="learner"
        closeLabel="Đóng chi tiết thẻ"
        className="w-[min(94vw,440px)] overflow-y-auto p-0"
      >
        <SheetHeader>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className={originMeta.badgeClassName}
              icon={originIcon(card.origin)}
            >
              {originMeta.label}
            </Badge>
            <Badge variant="secondary">{COLUMN_META[card.column_status].label}</Badge>
            {card.archived_at && <Badge variant="outline">Đã lưu trữ</Badge>}
          </div>
          <SheetTitle className="mt-1">{card.title}</SheetTitle>
          <SheetDescription>{originMeta.description}</SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 p-4">
          {error && <Notice error>{error}</Notice>}

          <div className="flex flex-wrap items-center gap-1.5">
            {card.skill && <Badge variant="outline">{skillNames[card.skill]}</Badge>}
            {card.priority === 'high' && <Badge variant="destructive">Ưu tiên cao</Badge>}
            {card.priority === 'low' && <Badge variant="outline">Ưu tiên thấp</Badge>}
            {dueChip && (
              <Badge
                variant={
                  dueChip.tone === 'overdue'
                    ? 'destructive'
                    : dueChip.tone === 'soon'
                      ? 'warning'
                      : 'outline'
                }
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
          </div>

          {card.notes && (
            <div className="rounded-xl bg-muted/45 p-3 text-sm leading-relaxed text-foreground">
              {card.notes}
            </div>
          )}

          {linkedPlan && (
            <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
              Mục tiêu lộ trình #{linkedPlan.sequence_no}:{' '}
              <strong className="font-semibold text-foreground">{linkedPlan.objective}</strong>
            </div>
          )}

          {card.cta_path && !card.archived_at && (
            <Button asChild>
              <Link to={card.cta_path}>
                <span>{ctaLabelForCard(card)}</span>
                <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
              </Link>
            </Button>
          )}

          {canEdit && !card.archived_at && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Chuyển cột</span>
              <div className="grid grid-cols-2 gap-2">
                {KANBAN_COLUMNS.map((target) => {
                  const isCurrent = target === card.column_status;
                  const allowed = card.allowed_target_columns.includes(target);
                  return (
                    <Button
                      key={target}
                      type="button"
                      size="sm"
                      variant={isCurrent ? 'default' : 'outline'}
                      disabled={busy || isCurrent || !allowed}
                      onClick={() => void onMoveCard(card, target)}
                    >
                      {!allowed && !isCurrent && (
                        <IconLock data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      )}
                      <span>{COLUMN_META[target].label}</span>
                    </Button>
                  );
                })}
              </div>
              {note && <p className="text-xs leading-relaxed text-muted-foreground">{note}</p>}
            </div>
          )}

          {!canEdit && note && (
            <p className="text-xs leading-relaxed text-muted-foreground">{note}</p>
          )}

          <Separator />

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">Việc nhỏ</h3>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {card.subtask_done_count}/{card.subtask_total_count}
              </span>
            </div>
            {card.subtask_total_count > 0 && (
              <Progress value={progressValue} className="h-2" aria-label="Tiến độ việc nhỏ" />
            )}

            {card.subtasks.length > 0 ? (
              <div className="flex flex-col gap-1">
                {card.subtasks.map((subtask) => (
                  <div
                    key={subtask.id}
                    className="flex items-center justify-between gap-1 rounded-lg bg-muted/40 px-2"
                  >
                    <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2.5 text-sm text-foreground">
                      <Checkbox
                        checked={subtask.is_done}
                        disabled={!canEdit || busy}
                        onCheckedChange={(checked) =>
                          void onToggleSubtask(card, subtask, checked === true)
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
                    {canEdit && !card.archived_at && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={busy}
                        aria-label={`Xóa việc nhỏ ${subtask.title}`}
                        onClick={() => void onDeleteSubtask(card, subtask)}
                      >
                        <IconTrash stroke={1.75} aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Chưa có việc nhỏ nào.</p>
            )}

            {canEdit && !card.archived_at && (
              <form onSubmit={handleAddSubtask} className="flex items-center gap-2 pt-1">
                <Input
                  value={newSubtaskTitle}
                  onChange={(event) => setNewSubtaskTitle(event.target.value)}
                  maxLength={200}
                  placeholder="Thêm việc nhỏ…"
                  aria-label="Tên việc nhỏ mới"
                />
                <Button type="submit" variant="outline" disabled={busy || !newSubtaskTitle.trim()}>
                  <IconPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                  <span>Thêm</span>
                </Button>
              </form>
            )}
          </div>

          {canEdit && (
            <>
              <Separator />
              <div className="flex flex-wrap items-center gap-2">
                {card.origin === 'personal' && !card.archived_at && (
                  <Button type="button" variant="outline" onClick={() => onEditCard(card)}>
                    <IconEdit data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    <span>Sửa thẻ</span>
                  </Button>
                )}

                {card.origin === 'ai' && !card.archived_at && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void onDismissAiCard(card)}
                  >
                    <IconEyeOff data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    <span>Ẩn gợi ý</span>
                  </Button>
                )}

                {card.archived_at ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void onRestoreCard(card)}
                  >
                    <IconArchiveOff data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    <span>Khôi phục</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void onArchiveCard(card)}
                  >
                    <IconArchive data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    <span>Lưu trữ</span>
                  </Button>
                )}

                {card.origin === 'personal' && (
                  <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                    <AlertDialogTrigger asChild>
                      <Button type="button" variant="destructive" disabled={busy}>
                        <IconTrash data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        <span>Xóa thẻ</span>
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent workspaceShell="learner">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Xóa thẻ học tập?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Thẻ “{card.title}” và các việc nhỏ bên trong sẽ bị xóa vĩnh viễn.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Hủy</AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          onClick={() => {
                            setDeleteOpen(false);
                            void onDeleteCard(card);
                          }}
                        >
                          Xóa thẻ
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
