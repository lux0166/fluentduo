import type { RefObject } from 'react';
import { ActionForm, SelectField, TextField, textValue } from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { useLiveData } from '@/lib/http/use-api-data';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';
import { localTime, parseWorkspace } from '../live-model';
import { outcomeLabels } from './improvement-model';
import type { ImprovementCycle } from './improvement-model';

export function ConclusionForm({
  cycle,
  revision,
  reload,
  onObserved,
  draftScope,
}: {
  cycle: ImprovementCycle;
  revision: number;
  reload: () => void;
  onObserved: () => void;
  draftScope: RefObject<HTMLElement | null>;
}) {
  const confirm = useConfirmDiscard();
  const task = cycle.tasks.find((task) => task.phase === 'reassessment');
  const evidence = useLiveData(
    `/enrollments/${cycle.enrollmentId}/goal-evidence?plan_id=${encodeURIComponent(cycle.planId)}`,
    parseWorkspace,
    revision,
  );
  const observations =
    evidence.data?.criteria
      .find((item) => item.id === cycle.criterionId)
      ?.observations.filter(
        (o) =>
          o.valid &&
          o.sourceKind === 'submission' &&
          o.sourceId === task?.submissionId &&
          o.sourceVersion === task?.submissionVersion,
      ) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <DataStatus
        {...evidence}
        reload={() => confirm(reload, draftScope.current, { retainDrafts: true })}
      />
      {evidence.data && !evidence.error && observations.length === 0 && (
        <ActionForm
          label="Ghi nhận sau tái đánh giá"
          draftScope={draftScope}
          onSuccess={onObserved}
          disabled={evidence.loading}
          action={(form, send) => {
            if (!task?.reviewed || !task.submissionId || !task.submissionVersion)
              throw new Error('Bài tái đánh giá cần được chấm trước.');
            return send('POST', `/enrollments/${cycle.enrollmentId}/criterion-observations`, {
              criterion_id: cycle.criterionId,
              source_kind: 'submission',
              source_id: task.submissionId,
              source_version: task.submissionVersion,
              outcome: textValue(form, 'outcome'),
              reason: textValue(form, 'reason'),
            });
          }}
        >
          <p className="text-sm">Nguồn: bài nộp tái đánh giá đã được chấm.</p>
          <SelectField name="outcome" label="Mức thực hiện sau tái đánh giá">
            {Object.entries(outcomeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <TextField name="reason" label="Nhận xét từ bài tái đánh giá" maxLength={2000} />
        </ActionForm>
      )}
      {evidence.data && !evidence.error && observations.length > 0 && (
        <ActionForm
          label="Lưu kết luận đợt cải thiện"
          draftScope={draftScope}
          onSuccess={reload}
          disabled={evidence.loading}
          action={(form, send) =>
            send(
              'POST',
              `/improvement-cycles/${cycle.id}/conclusions`,
              {
                version: cycle.version,
                after_observation_id: textValue(form, 'after_observation_id'),
                result: textValue(form, 'result'),
                reason: textValue(form, 'reason'),
              },
              true,
            )
          }
        >
          <SelectField name="after_observation_id" label="Bằng chứng sau tái đánh giá">
            <option value="">Chọn quan sát từ bài tái đánh giá</option>
            {observations.map((o) => (
              <option key={o.id} value={o.id}>
                {outcomeLabels[o.outcome as keyof typeof outcomeLabels]} · {localTime(o.createdAt)}{' '}
                · {o.reason}
              </option>
            ))}
          </SelectField>
          <SelectField name="result" label="Kết luận của mentor">
            <option value="improved">Có cải thiện</option>
            <option value="not_improved">Chưa cải thiện</option>
          </SelectField>
          <TextField name="reason" label="Lý do kết luận" maxLength={2000} />
          <p className="text-sm text-muted-foreground">
            Đối chiếu mức thực hiện trước và sau. Kết luận không tự xác nhận đạt tiêu chí.
          </p>
        </ActionForm>
      )}
    </div>
  );
}
