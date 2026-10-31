import { ActionForm, TextField, textValue } from '@/components/live/action-form';
import { localTime, stateLabels } from './live-model';
import type { Criterion } from './live-model';

export function CriteriaPanel({
  criteria,
  mentor,
  reload,
}: {
  criteria: Criterion[];
  mentor: boolean;
  reload: () => void;
}) {
  if (!criteria.length) return <p>Chưa có tiêu chí học tập được cấu hình cho lộ trình này.</p>;
  return (
    <div className="flex flex-col gap-4">
      {criteria.map((criterion) => (
        <article
          id={`criterion-${criterion.id}`}
          tabIndex={-1}
          className="flex scroll-mt-6 flex-col gap-3 rounded-xl border p-4"
          key={criterion.id}
        >
          <div>
            <h3 className="font-semibold">{criterion.label}</h3>
            <p className="mt-1 text-sm">
              {criterion.achieved
                ? 'Mentor đã xác nhận đạt'
                : (stateLabels[criterion.state] ?? criterion.state)}
            </p>
            {criterion.decisionState === 'stale' && (
              <p className="mt-1 text-sm text-destructive">
                Bằng chứng đã thay đổi, cần xác nhận lại.
              </p>
            )}
          </div>
          {!criterion.observations.length && (
            <p className="text-sm text-muted-foreground">Chưa có bằng chứng đánh giá.</p>
          )}
          {criterion.observations.map((observation) => (
            <div key={observation.id} className="rounded-lg bg-muted p-3 text-sm">
              <p>
                {stateLabels[observation.outcome] ?? observation.outcome} ·{' '}
                {localTime(observation.createdAt)}
              </p>
              <p className="mt-1 whitespace-pre-wrap">{observation.reason}</p>
              <p className="mt-1 text-muted-foreground">
                {observation.sourceKind === 'assessment' ? 'Đánh giá' : 'Bài nộp'} ·{' '}
                {observation.valid ? 'Nguồn còn hiệu lực' : 'Nguồn đã thay đổi'}
              </p>
            </div>
          ))}
          {mentor && criterion.ready && !criterion.achieved && (
            <ActionForm
              label="Xác nhận đạt tiêu chí"
              onSuccess={reload}
              action={(form, send) => {
                const sources = new Set<string>();
                const observations = criterion.observations
                  .filter((o) => {
                    const key = `${o.sourceKind}:${o.sourceId}`;
                    if (!o.valid || o.outcome !== 'independent' || sources.has(key)) return false;
                    sources.add(key);
                    return true;
                  })
                  .slice(0, 2);
                if (observations.length !== 2)
                  throw new Error('Cần hai bằng chứng độc lập từ hai nhiệm vụ khác nhau.');
                return send(
                  'POST',
                  `/learning-criteria/${criterion.id}/confirmations`,
                  {
                    observation_ids: observations.map((o) => o.id),
                    reason: textValue(form, 'reason'),
                  },
                  true,
                );
              }}
            >
              <TextField name="reason" label="Lý do xác nhận dựa trên bằng chứng" />
            </ActionForm>
          )}
        </article>
      ))}
    </div>
  );
}
