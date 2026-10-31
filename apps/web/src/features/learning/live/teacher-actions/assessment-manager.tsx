import { InPageLink } from '@/components/live/in-page-link';
import { useId } from 'react';
import { ActionDialog } from '@/components/live/action-dialog';
import { ActionForm, TextField, optionalTextValue, textValue } from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useLiveData } from '@/lib/http/use-api-data';
import { localTime } from '../live-model';
import { parseAssessments, readScores, skills, skillLabels } from './assessment-model';
import type { Assessment } from './assessment-model';

export function AssessmentManager({
  enrollmentId,
  revision,
  reload,
}: {
  enrollmentId: string;
  revision: number;
  reload: () => void;
}) {
  const data = useLiveData(
    `/assessments?enrollment_id=${enrollmentId}&limit=100`,
    parseAssessments,
    revision,
    true,
  );
  return (
    <div className="flex flex-col gap-5">
      <ActionDialog
        title="Tạo đánh giá nháp"
        description="Có thể lưu điểm chưa đầy đủ. Cần đủ bốn kỹ năng trước khi công bố."
        onSuccess={reload}
        action={(form, send) =>
          send('POST', '/assessments', {
            enrollment_id: enrollmentId,
            rubric_version: 'internal-v1',
            scores: readScores(form),
            comment: optionalTextValue(form, 'comment'),
          })
        }
      >
        <ScoreFields />
      </ActionDialog>
      <DataStatus {...data} reload={reload} />
      {data.data?.length === 0 && <p>Chưa có đánh giá kỹ năng.</p>}
      {data.data?.map((assessment) => (
        <article
          key={`${assessment.id}:${assessment.version}`}
          id={`assessment-${assessment.id}`}
          data-assessment-id={assessment.id}
          className="flex flex-col gap-4 rounded-lg border p-4"
        >
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="font-semibold">Đánh giá ngày {localTime(assessment.date)}</h3>
            <Badge variant="secondary">
              {assessment.status === 'draft' ? 'Bản nháp' : 'Đã công bố'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">Rubric: {assessment.rubric}</p>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {skills.map((skill) => {
              const entry = assessment.scores.find((s) => s.skill === skill);
              return (
                <div key={skill}>
                  <dt className="text-sm text-muted-foreground">{skillLabels[skill]}</dt>
                  <dd className="font-medium tabular-nums">
                    {entry
                      ? `${new Intl.NumberFormat('vi-VN').format(entry.score)}/100`
                      : 'Chưa đánh giá'}
                  </dd>
                  {entry?.rationale && (
                    <dd className="text-sm whitespace-pre-wrap">{entry.rationale}</dd>
                  )}
                </div>
              );
            })}
          </dl>
          {assessment.comment && <p className="whitespace-pre-wrap">{assessment.comment}</p>}
          {assessment.supersedesId && (
            <p className="text-sm">
              Đính chính cho{' '}
              <InPageLink
                className="underline underline-offset-4"
                href={`#assessment-${assessment.supersedesId}`}
              >
                đánh giá gốc
              </InPageLink>
              .
            </p>
          )}
          {assessment.correctionReason && (
            <p className="whitespace-pre-wrap text-sm">
              Lý do đính chính: {assessment.correctionReason}
            </p>
          )}
          {assessment.status === 'draft' ? (
            <DraftActions assessment={assessment} reload={reload} />
          ) : data.data?.some((candidate) => candidate.supersedesId === assessment.id) ? (
            <p className="text-sm text-muted-foreground">Đã có bản đính chính.</p>
          ) : (
            <ActionDialog
              title="Tạo bản đính chính"
              description="Bản đã công bố được giữ nguyên. Bản đính chính cần được công bố riêng."
              onSuccess={reload}
              action={(form, send) =>
                send('POST', `/assessments/${assessment.id}/corrections`, {
                  reason: textValue(form, 'reason'),
                  scores: readScores(form),
                  comment: optionalTextValue(form, 'comment'),
                })
              }
            >
              <TextField name="reason" label="Lý do đính chính" maxLength={2000} />
              <ScoreFields assessment={assessment} />
            </ActionDialog>
          )}
        </article>
      ))}
    </div>
  );
}
function DraftActions({ assessment, reload }: { assessment: Assessment; reload: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <ActionDialog
        title="Lưu đánh giá nháp"
        label="Sửa đánh giá nháp"
        description="Chỉ sửa bản nháp. Nội dung đã công bố được giữ lịch sử."
        onSuccess={reload}
        action={(form, send) =>
          send('PATCH', `/assessments/${assessment.id}`, {
            scores: readScores(form),
            comment: optionalTextValue(form, 'comment'),
            version: assessment.version,
          })
        }
      >
        <ScoreFields assessment={assessment} />
      </ActionDialog>
      <ActionForm
        label="Công bố đánh giá"
        onSuccess={reload}
        disabled={assessment.scores.length !== 4}
        action={(_, send) =>
          send(
            'POST',
            `/assessments/${assessment.id}/publications`,
            { version: assessment.version },
            true,
          )
        }
      >
        <p className="text-sm text-muted-foreground">
          {assessment.scores.length === 4
            ? 'Công bố điểm và nhận xét cho học viên. Đánh giá đã công bố không bị ghi đè.'
            : 'Bổ sung đủ điểm bốn kỹ năng trước khi công bố.'}
        </p>
      </ActionForm>
    </div>
  );
}
function ScoreFields({ assessment }: { assessment?: Assessment }) {
  const id = useId();
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        {skills.map((skill) => {
          const score = assessment?.scores.find((entry) => entry.skill === skill);
          return (
            <fieldset className="flex min-w-0 flex-col gap-2" key={skill}>
              <legend className="mb-2 text-sm font-medium">{skillLabels[skill]}</legend>
              <label className="text-sm" htmlFor={`${id}-${skill}-score`}>
                Điểm {skillLabels[skill]} (0–100)
              </label>
              <Input
                id={`${id}-${skill}-score`}
                name={`score_${skill}`}
                type="number"
                min={0}
                max={100}
                step="0.01"
                defaultValue={score?.score ?? ''}
              />
              <label className="text-sm" htmlFor={`${id}-${skill}-reason`}>
                Nhận xét {skillLabels[skill]}
              </label>
              <Textarea
                id={`${id}-${skill}-reason`}
                name={`rationale_${skill}`}
                defaultValue={score?.rationale ?? ''}
                maxLength={2000}
              />
            </fieldset>
          );
        })}
      </div>
      <label className="flex flex-col gap-2 text-sm font-medium" htmlFor={`${id}-comment`}>
        Nhận xét đánh giá
      </label>
      <Textarea
        id={`${id}-comment`}
        name="comment"
        defaultValue={assessment?.comment ?? ''}
        maxLength={5000}
      />
    </>
  );
}
