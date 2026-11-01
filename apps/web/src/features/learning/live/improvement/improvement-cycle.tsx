import { useState } from 'react';
import type { RefObject } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ActionDialog } from '@/components/live/action-dialog';
import { TextField, textValue } from '@/components/live/action-form';
import { InPageLink } from '@/components/live/in-page-link';
import { localTime } from '../live-model';
import { cycleLabels, outcomeLabels, staleLabels } from './improvement-model';
import type { ImprovementCycle, CycleObservation } from './improvement-model';
import { ReassessmentForm } from './reassessment-form';
import { ConclusionForm } from './conclusion-form';

function Observation({ title, observation }: { title: string; observation: CycleObservation }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <h4 className="font-semibold">
        {title}: {outcomeLabels[observation.outcome]}
      </h4>
      <p className="whitespace-pre-wrap break-words">{observation.reason}</p>
      <p className="text-muted-foreground">
        {observation.sourceKind === 'assessment' ? 'Nguồn đánh giá' : 'Nguồn bài nộp'} · phiên bản{' '}
        {observation.sourceVersion} · {localTime(observation.createdAt)} ·{' '}
        {observation.valid ? 'Nguồn còn hiệu lực' : 'Nguồn đã thay đổi'}
      </p>
    </div>
  );
}
export function ImprovementCycleView({
  cycle,
  mentor,
  revision,
  reload,
  onAssigned,
  onObserved,
  draftScope: scope,
}: {
  cycle: ImprovementCycle;
  mentor: boolean;
  revision: number;
  reload: () => void;
  onAssigned: () => void;
  onObserved: () => void;
  draftScope: RefObject<HTMLElement | null>;
}) {
  const [candidates, setCandidates] = useState(false);
  const practice = cycle.tasks.find((task) => task.phase === 'practice'),
    reassessment = cycle.tasks.find((task) => task.phase === 'reassessment');
  const writable = mentor && cycle.staleReasons.length === 0 && !cycle.closure;
  return (
    <article
      data-improvement-id={cycle.id}
      className="flex min-w-0 flex-col gap-4 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{cycle.criterionLabel}</h3>
        <Badge variant="secondary">{cycleLabels[cycle.status]}</Badge>
      </div>
      <p className="whitespace-pre-wrap text-sm">{cycle.reason}</p>
      {cycle.staleReasons.length > 0 && (
        <div role="alert" className="flex flex-col gap-1 text-sm text-destructive">
          {cycle.staleReasons.map((reason) => (
            <p key={reason}>{staleLabels[reason]}</p>
          ))}
          <p>Giữ lịch sử; cần mentor rà lại nguồn trước khi tiếp tục.</p>
        </div>
      )}
      <Observation title="Trước luyện tập" observation={cycle.baseline} />
      <ol className="flex flex-col gap-3">
        {cycle.tasks.map((task) => (
          <li key={task.assignmentId} className="flex flex-col gap-1 border-l-2 pl-3 text-sm">
            <p className="font-medium">
              {task.phase === 'practice' ? '1. Luyện có hướng dẫn' : '2. Tái đánh giá'} ·{' '}
              {task.title}
            </p>
            <p>
              Hạn: {localTime(task.dueAt)} ·{' '}
              {task.reviewed ? 'Đã chấm' : task.submissionId ? 'Chờ chấm' : 'Chưa nộp'}
            </p>
            <InPageLink
              className="self-start text-primary underline underline-offset-4"
              href={`#assignment-${task.assignmentId}`}
            >
              Mở {task.phase === 'practice' ? 'bài luyện' : 'bài tái đánh giá'}
            </InPageLink>
          </li>
        ))}
      </ol>
      {cycle.closure && (
        <div className="flex flex-col gap-3 border-t pt-3">
          {cycle.closure.after && (
            <Observation title="Sau tái đánh giá" observation={cycle.closure.after} />
          )}
          <p className="font-semibold">
            {cycle.closure.result === 'improved'
              ? 'Có cải thiện'
              : cycle.closure.result === 'not_improved'
                ? 'Chưa cải thiện'
                : 'Đã hủy đợt cải thiện'}
          </p>
          <p className="whitespace-pre-wrap text-sm">{cycle.closure.reason}</p>
          <p className="text-xs text-muted-foreground">{localTime(cycle.closure.createdAt)}</p>
          {cycle.closure.result !== 'cancelled' && (
            <p className="text-sm text-muted-foreground">
              Kết luận không tự xác nhận đạt tiêu chí.
            </p>
          )}
        </div>
      )}
      {mentor && !cycle.closure && (
        <div className="flex flex-col gap-4 border-t pt-3">
          {writable &&
            cycle.status === 'practicing' &&
            (!practice?.reviewed ? (
              <p className="text-sm">Chờ học viên nộp và giáo viên chấm bài luyện.</p>
            ) : candidates ? (
              <ReassessmentForm
                cycle={cycle}
                reload={onAssigned}
                draftScope={scope}
                revision={revision}
              />
            ) : (
              <Button className="self-start" variant="outline" onClick={() => setCandidates(true)}>
                Chọn bài tái đánh giá
              </Button>
            ))}
          {writable &&
            cycle.status === 'reassessing' &&
            (reassessment?.reviewed ? (
              <ConclusionForm
                cycle={cycle}
                revision={revision}
                reload={reload}
                onObserved={onObserved}
                draftScope={scope}
              />
            ) : (
              <p className="text-sm">Chờ học viên nộp và giáo viên chấm bài tái đánh giá.</p>
            ))}
          <div className="self-start">
            <ActionDialog
              title="Hủy đợt cải thiện"
              description="Giữ lại các bài đã giao và lịch sử. Chỉ dừng theo dõi đợt; bài đã giao vẫn được nộp và chấm theo hạn hiện có."
              draftScope={scope}
              onSuccess={reload}
              action={(form, send) =>
                send(
                  'POST',
                  `/improvement-cycles/${cycle.id}/cancellations`,
                  { version: cycle.version, reason: textValue(form, 'reason') },
                  true,
                )
              }
            >
              <TextField name="reason" label="Lý do hủy đợt cải thiện" maxLength={2000} />
            </ActionDialog>
          </div>
        </div>
      )}
    </article>
  );
}
