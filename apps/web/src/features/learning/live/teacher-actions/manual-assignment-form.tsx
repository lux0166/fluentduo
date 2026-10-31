import { useId } from 'react';
import { ActionDialog } from '@/components/live/action-dialog';
import { TextField, instantValue, textValue } from '@/components/live/action-form';
import { Textarea } from '@/components/ui/textarea';

export function ManualAssignmentForm({
  enrollmentId,
  reload,
}: {
  enrollmentId: string;
  reload: () => void;
}) {
  const instructionsId = useId();
  return (
    <ActionDialog
      title="Giao bài tập"
      description="Bài tập sẽ xuất hiện trong việc học của học viên khi lưu."
      onSuccess={reload}
      action={(form, send) => {
        const dueAt = instantValue(form, 'due_at');
        if (new Date(dueAt).getTime() <= Date.now())
          throw new Error('Hạn nộp cần sau thời điểm hiện tại.');
        return send('POST', '/assignments', {
          enrollment_id: enrollmentId,
          title: textValue(form, 'title'),
          instructions: textValue(form, 'instructions'),
          due_at: dueAt,
        });
      }}
    >
      <TextField name="title" label="Tên bài tập" maxLength={250} />
      <label htmlFor={instructionsId} className="text-sm font-medium">
        Yêu cầu bài tập
      </label>
      <Textarea id={instructionsId} name="instructions" required maxLength={10000} />
      <TextField name="due_at" label="Hạn nộp (giờ Việt Nam)" type="datetime-local" />
    </ActionDialog>
  );
}
