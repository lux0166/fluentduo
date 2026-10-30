import { ActionForm, SelectField, TextField, textValue } from '@/components/live/action-form';
import type { Criterion } from './live-model';

export function SubmissionObservationForm({
  enrollmentId,
  submissionId,
  sourceVersion,
  criteria,
  onDone,
}: {
  enrollmentId: string;
  submissionId: string;
  sourceVersion: number;
  criteria: readonly Criterion[];
  onDone: () => void;
}) {
  return (
    <ActionForm
      label="Ghi nhận năng lực từ bài nộp"
      onSuccess={onDone}
      action={(form, send) =>
        send('POST', `/enrollments/${enrollmentId}/criterion-observations`, {
          criterion_id: textValue(form, 'criterion_id'),
          source_kind: 'submission',
          source_id: submissionId,
          source_version: sourceVersion,
          outcome: textValue(form, 'outcome'),
          reason: textValue(form, 'reason'),
        })
      }
    >
      <SelectField name="criterion_id" label="Tiêu chí của bài nộp">
        <option value="">Chọn tiêu chí được thể hiện trong bài làm…</option>
        {criteria.map((criterion) => (
          <option value={criterion.id} key={criterion.id}>
            {criterion.label}
          </option>
        ))}
      </SelectField>
      <SelectField name="outcome" label="Mức thực hiện trong bài nộp">
        <option value="needs_practice">Cần luyện thêm</option>
        <option value="with_support">Làm được khi hỗ trợ</option>
        <option value="independent">Thực hiện độc lập</option>
      </SelectField>
      <TextField name="reason" label="Bằng chứng năng lực trong bài nộp" />
    </ActionForm>
  );
}
