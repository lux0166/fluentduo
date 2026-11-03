import { ActionForm, instantValue, TextField, textValue } from '@/components/live/action-form';
import { reasonLabels, stateLabels } from './live-model';
import type { Workspace } from './live-model';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useLiveData } from '@/lib/http/use-api-data';
import { parseContentDetail } from './content-catalogue';
import type { RefObject } from 'react';

export function RecommendationsPanel({
  workspace,
  mentor,
  contentRevision,
  reload,
  draftScope,
}: {
  workspace: Workspace;
  mentor: boolean;
  contentRevision: number;
  reload: () => void;
  draftScope?: RefObject<HTMLElement | null>;
}) {
  return (
    <div className="flex flex-col gap-4">
      {mentor && (
        <div className="grid gap-4 sm:grid-cols-2">
          <ActionForm
            label="Đề xuất bài luyện theo bằng chứng"
            onSuccess={reload}
            action={(_, send) =>
              send('POST', `/enrollments/${workspace.enrollmentId}/task-recommendations`, {}, true)
            }
          >
            <p className="text-sm text-muted-foreground">
              Chọn nhiệm vụ từ tiêu chí và bằng chứng hiện tại.
            </p>
          </ActionForm>
          <ActionForm
            label="Đề xuất điều chỉnh lộ trình"
            onSuccess={reload}
            action={(_, send) =>
              send('POST', `/enrollments/${workspace.enrollmentId}/plan-recommendations`, {}, true)
            }
          >
            <p className="text-sm text-muted-foreground">
              Tạo đề xuất để mentor xem và duyệt thành bản nháp.
            </p>
          </ActionForm>
        </div>
      )}
      {!workspace.recommendations.length && <p>Chưa có đề xuất trong lộ trình này.</p>}
      {workspace.recommendations.map((item) => (
        <RecommendationCard
          key={item.id}
          item={item}
          mentor={mentor}
          contentRevision={contentRevision}
          reload={reload}
          {...(draftScope ? { draftScope } : {})}
        />
      ))}
    </div>
  );
}

function RecommendationCard({
  item,
  mentor,
  contentRevision,
  reload,
  draftScope,
}: {
  item: Workspace['recommendations'][number];
  mentor: boolean;
  contentRevision: number;
  reload: () => void;
  draftScope?: RefObject<HTMLElement | null>;
}) {
  const [opened, setOpened] = useState(false),
    [revision, setRevision] = useState(0);
  const content = useLiveData(
    opened && mentor && item.kind === 'task' && item.contentId
      ? `/learning-content/${item.contentId}`
      : null,
    parseContentDetail,
    contentRevision + revision,
  );
  const detail = content.data?.id === item.contentId ? content.data : null;
  return (
    <article
      key={item.id}
      data-recommendation-id={item.id}
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <h3 className="font-semibold">
        {item.kind === 'plan' ? 'Điều chỉnh lộ trình' : 'Nhiệm vụ luyện tập'}
      </h3>
      <p>{reasonLabels[item.reason] ?? item.reason}</p>
      <p className="text-sm text-muted-foreground">
        {stateLabels[item.status] ?? item.status}
        {item.assignmentId ? ' · Đã giao bài tập' : ''}
        {item.draftPlanId ? ' · Đã tạo bản nháp' : ''}
      </p>
      {mentor && item.kind === 'task' && (
        <div className="flex flex-col gap-2">
          <h4 className="font-medium">Bài tập dự kiến giao</h4>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => {
              setOpened(true);
              setRevision((n) => n + 1);
            }}
          >
            Xem bài dự kiến
          </Button>
          {content.loading && <p role="status">Đang tải nội dung bài tập…</p>}
          {content.error && <p role="alert">{content.error}</p>}
          {item.contentId && detail !== null ? (
            <>
              <p className="font-medium">{detail?.title}</p>
              <p className="whitespace-pre-wrap">{detail?.prompt}</p>
              <ol className="list-decimal space-y-1 pl-5">
                {detail?.options.map((option, index) => (
                  <li key={index}>{option}</li>
                ))}
              </ol>
              {detail?.status !== 'published' && (
                <p role="alert">Bài luyện đã ngừng sử dụng. Cần tạo lại đề xuất trước khi giao.</p>
              )}
            </>
          ) : opened && !content.loading && !content.error ? (
            <p role="alert">Chưa đọc được nội dung của bài tập. Hãy tải lại trước khi duyệt.</p>
          ) : null}
        </div>
      )}
      {item.proposedItems.length > 0 && (
        <div>
          <h4 className="font-medium">Nội dung đề xuất</h4>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            {item.proposedItems.map((proposed, index) => (
              <li key={index}>
                <p>{proposed.objective}</p>
                {proposed.targetScore !== null && (
                  <p className="text-sm text-muted-foreground">
                    Điểm mục tiêu nội bộ: {proposed.targetScore}
                  </p>
                )}
                {proposed.targetDate && (
                  <p className="text-sm text-muted-foreground">
                    Ngày mục tiêu: {proposed.targetDate}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {item.evidence.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Bằng chứng của đề xuất ({item.evidence.length})
          </summary>
          <ul className="mt-2 space-y-2 text-sm">
            {item.evidence.map((source) => (
              <li key={`${source.kind}:${source.id}`} className="break-words">
                {source.kind === 'observation'
                  ? 'Quan sát năng lực'
                  : source.kind === 'practice_attempt'
                    ? 'Kết quả luyện tập'
                    : 'Phiên bản lộ trình'}
                {source.outcome ? ` · ${stateLabels[source.outcome] ?? source.outcome}` : ''} ·{' '}
                {source.id}
              </li>
            ))}
          </ul>
        </details>
      )}
      {mentor && item.status === 'pending' && (
        <ActionForm
          label={item.kind === 'plan' ? 'Duyệt thành bản nháp' : 'Duyệt và giao bài'}
          {...(item.kind === 'plan' && draftScope ? { draftScope } : {})}
          disabled={
            item.kind === 'task' &&
            (content.loading ||
              Boolean(content.error) ||
              !item.contentId ||
              detail?.status !== 'published')
          }
          onSuccess={reload}
          action={(form, send) =>
            send(
              'POST',
              `/learning-recommendations/${item.id}/decisions`,
              {
                version: item.version,
                decision: 'approve',
                reason: textValue(form, 'reason'),
                ...(item.kind === 'task' ? { due_at: instantValue(form, 'due_at') } : {}),
              },
              true,
            )
          }
        >
          <TextField name="reason" label="Lý do duyệt đề xuất" />
          {item.kind === 'task' && (
            <TextField name="due_at" label="Hạn nộp bài (giờ Việt Nam)" type="datetime-local" />
          )}
        </ActionForm>
      )}
      {mentor && item.status === 'pending' && (
        <details>
          <summary className="cursor-pointer text-sm">Từ chối đề xuất</summary>
          <div className="mt-3">
            <ActionForm
              label="Ghi nhận từ chối"
              onSuccess={reload}
              action={(form, send) =>
                send(
                  'POST',
                  `/learning-recommendations/${item.id}/decisions`,
                  {
                    version: item.version,
                    decision: 'reject',
                    reason: textValue(form, 'reason'),
                  },
                  true,
                )
              }
            >
              <TextField name="reason" label="Lý do từ chối" />
            </ActionForm>
          </div>
        </details>
      )}
    </article>
  );
}
