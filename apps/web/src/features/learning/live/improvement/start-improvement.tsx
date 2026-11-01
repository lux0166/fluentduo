import { useState } from 'react';
import type { RefObject } from 'react';
import { ActionDialog } from '@/components/live/action-dialog';
import { SelectField, TextField, instantValue, textValue } from '@/components/live/action-form';
import type { Content, Workspace } from '../live-model';
import { localTime } from '../live-model';
import { outcomeLabels } from './improvement-model';

export function StartImprovement({
  workspace,
  content,
  reload,
  draftScope,
}: {
  workspace: Workspace;
  content: Content[];
  reload: () => void;
  draftScope: RefObject<HTMLElement | null>;
}) {
  const baselines = workspace.criteria.flatMap((criterion) =>
    criterion.observations
      .filter((o) => o.valid && (o.outcome === 'needs_practice' || o.outcome === 'with_support'))
      .map((observation) => ({ criterion, observation })),
  );
  const [selected, setSelected] = useState('');
  const baseline = baselines.find((item) => item.observation.id === selected);
  const guided = content.filter(
    (item) =>
      item.status === 'published' &&
      item.supportLevel === 'guided' &&
      item.code === baseline?.criterion.code,
  );
  if (!baselines.length)
    return <p>Chưa có quan sát hợp lệ cần luyện thêm trên lộ trình đang học.</p>;
  return (
    <ActionDialog
      title="Mở đợt cải thiện"
      description="Chọn bằng chứng ban đầu và một bài luyện có hướng dẫn. Bài luyện sẽ được giao cho học viên."
      onSuccess={reload}
      draftScope={draftScope}
      action={(form, send) => {
        const observationId = textValue(form, 'baseline_observation_id'),
          contentId = textValue(form, 'practice_content_id');
        const before = baselines.find((item) => item.observation.id === observationId);
        if (
          !before ||
          !guided.some((item) => item.id === contentId && item.code === before.criterion.code)
        )
          throw new Error('Chọn bằng chứng và bài luyện cùng năng lực.');
        return send(
          'POST',
          `/enrollments/${workspace.enrollmentId}/improvement-cycles`,
          {
            baseline_observation_id: observationId,
            practice_content_id: contentId,
            due_at: instantValue(form, 'due_at'),
            reason: textValue(form, 'reason'),
          },
          true,
        );
      }}
    >
      <div
        className="flex flex-col gap-3"
        onChange={(event) => {
          if (
            event.target instanceof HTMLSelectElement &&
            event.target.name === 'baseline_observation_id'
          )
            setSelected(event.target.value);
        }}
      >
        <SelectField name="baseline_observation_id" label="Bằng chứng ban đầu">
          <option value="">Chọn quan sát</option>
          {baselines.map(({ criterion, observation }) => (
            <option key={observation.id} value={observation.id}>
              {criterion.label} · {outcomeLabels[observation.outcome as keyof typeof outcomeLabels]}{' '}
              · {localTime(observation.createdAt)}
            </option>
          ))}
        </SelectField>
        {baseline && <p className="whitespace-pre-wrap text-sm">{baseline.observation.reason}</p>}
        <SelectField name="practice_content_id" label="Bài luyện có hướng dẫn">
          <option value="">Chọn bài luyện</option>
          {guided.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </SelectField>
        {baseline && !guided.length && (
          <p>Chưa có bài luyện có hướng dẫn đã công bố cho năng lực này.</p>
        )}
      </div>
      <TextField name="due_at" label="Hạn bài luyện (giờ Việt Nam)" type="datetime-local" />
      <TextField name="reason" label="Lý do mở đợt cải thiện" maxLength={2000} />
    </ActionDialog>
  );
}
