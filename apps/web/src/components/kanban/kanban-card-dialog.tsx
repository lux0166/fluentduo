import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { skillNames } from '@/assessment-data';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { Field, Notice } from '@/ui';
import type {
  CreateKanbanCardPayload,
  KanbanCard,
  KanbanPlanOption,
  UpdateKanbanCardPayload,
} from './kanban-types';
import {
  COLUMN_META,
  KANBAN_COLUMNS,
  type KanbanColumnStatus,
  type KanbanPriority,
  type KanbanSkill,
} from './kanban-utils';

export function KanbanCardDialog({
  open,
  onOpenChange,
  editingCard,
  initialColumn = 'todo',
  planItems,
  busy,
  error,
  onCreate,
  onUpdate,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  editingCard?: KanbanCard | undefined;
  initialColumn?: KanbanColumnStatus | undefined;
  planItems: readonly KanbanPlanOption[];
  busy: boolean;
  error: string;
  onCreate: (payload: CreateKanbanCardPayload) => Promise<void>;
  onUpdate: (card: KanbanCard, payload: Omit<UpdateKanbanCardPayload, 'version'>) => Promise<void>;
}) {
  const [title, setTitle] = useState(editingCard?.title ?? '');
  const [notes, setNotes] = useState(editingCard?.notes ?? '');
  const [skill, setSkill] = useState<KanbanSkill | ''>(editingCard?.skill ?? '');
  const [priority, setPriority] = useState<KanbanPriority>(editingCard?.priority ?? 'normal');
  const [dueDate, setDueDate] = useState(editingCard?.due_date ?? '');
  const [linkedPlanItemId, setLinkedPlanItemId] = useState(editingCard?.linked_plan_item_id ?? '');
  const [columnStatus, setColumnStatus] = useState<KanbanColumnStatus>(
    editingCard?.column_status ?? initialColumn,
  );
  const [titleError, setTitleError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(editingCard?.title ?? '');
    setNotes(editingCard?.notes ?? '');
    setSkill(editingCard?.skill ?? '');
    setPriority(editingCard?.priority ?? 'normal');
    setDueDate(editingCard?.due_date ?? '');
    setLinkedPlanItemId(editingCard?.linked_plan_item_id ?? '');
    setColumnStatus(editingCard?.column_status ?? initialColumn);
    setTitleError('');
  }, [open, editingCard, initialColumn]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setTitleError('Vui lòng nhập tiêu đề thẻ.');
      return;
    }
    setTitleError('');
    if (editingCard) {
      await onUpdate(editingCard, {
        title: trimmed,
        notes: notes.trim(),
        skill: skill || null,
        priority,
        due_date: dueDate || null,
        linked_plan_item_id: linkedPlanItemId || null,
      });
    } else {
      await onCreate({
        title: trimmed,
        notes: notes.trim(),
        column_status: columnStatus,
        skill: skill || null,
        priority,
        due_date: dueDate || null,
        linked_plan_item_id: linkedPlanItemId || null,
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent workspaceShell="learner">
        <DialogHeader>
          <DialogTitle>{editingCard ? 'Sửa thẻ học tập' : 'Thêm thẻ học tập'}</DialogTitle>
          <DialogDescription>
            {editingCard
              ? 'Cập nhật nội dung, mức ưu tiên hoặc hạn hoàn thành cho thẻ tự thêm.'
              : 'Tạo thẻ học tập cá nhân để theo dõi cùng lộ trình và bài tập.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5" noValidate>
          {error && <Notice error>{error}</Notice>}

          <Field id="kanban-card-title" label="Tiêu đề" error={titleError || undefined}>
            <Input
              id="kanban-card-title"
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ví dụ: Ôn 20 từ vựng chủ đề môi trường"
              autoFocus
            />
          </Field>

          <Field id="kanban-card-notes" label="Ghi chú">
            <Textarea
              id="kanban-card-notes"
              value={notes}
              maxLength={2000}
              rows={3}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Mục tiêu hoặc lưu ý ngắn…"
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id="kanban-card-skill" label="Kỹ năng">
              <NativeSelect
                id="kanban-card-skill"
                value={skill}
                onChange={(event) => setSkill(event.target.value as KanbanSkill | '')}
              >
                <option value="">Chung (không gắn kỹ năng)</option>
                <option value="listening">{skillNames.listening}</option>
                <option value="speaking">{skillNames.speaking}</option>
                <option value="reading">{skillNames.reading}</option>
                <option value="writing">{skillNames.writing}</option>
              </NativeSelect>
            </Field>

            <Field id="kanban-card-priority" label="Ưu tiên">
              <NativeSelect
                id="kanban-card-priority"
                value={priority}
                onChange={(event) => setPriority(event.target.value as KanbanPriority)}
              >
                <option value="low">Thấp</option>
                <option value="normal">Bình thường</option>
                <option value="high">Cao</option>
              </NativeSelect>
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id="kanban-card-due" label="Hạn hoàn thành">
              <Input
                id="kanban-card-due"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </Field>

            {!editingCard && (
              <Field id="kanban-card-column" label="Cột ban đầu">
                <NativeSelect
                  id="kanban-card-column"
                  value={columnStatus}
                  onChange={(event) => setColumnStatus(event.target.value as KanbanColumnStatus)}
                >
                  {KANBAN_COLUMNS.map((col) => (
                    <option key={col} value={col}>
                      {COLUMN_META[col].label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}
          </div>

          {planItems.length > 0 && (
            <Field id="kanban-card-plan-item" label="Gắn mục tiêu lộ trình (tùy chọn)">
              <NativeSelect
                id="kanban-card-plan-item"
                value={linkedPlanItemId}
                onChange={(event) => setLinkedPlanItemId(event.target.value)}
              >
                <option value="">Không gắn mục tiêu</option>
                {planItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    #{item.sequence_no} · {skillNames[item.skill]}: {item.objective}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang lưu…' : editingCard ? 'Lưu thay đổi' : 'Tạo thẻ'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
