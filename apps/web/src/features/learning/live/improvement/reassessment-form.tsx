import { useRef } from 'react';
import type { RefObject } from 'react';
import { ActionForm, TextField, textValue, instantValue } from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { PageControls } from '@/components/live/page-controls';
import { useLiveData } from '@/lib/http/use-api-data';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';
import type { ImprovementCycle } from './improvement-model';
import { parseCandidates } from './improvement-model';

export function ReassessmentForm({
  cycle,
  reload,
  draftScope,
  revision,
}: {
  cycle: ImprovementCycle;
  reload: () => void;
  draftScope: RefObject<HTMLElement | null>;
  revision: number;
}) {
  const page = usePageCursor(),
    confirm = useConfirmDiscard(),
    scope = useRef<HTMLDivElement>(null);
  const data = useLiveData(
    `/improvement-cycles/${cycle.id}/reassessment-candidates?limit=5${page.query}`,
    parseCandidates,
    revision,
  );
  return (
    <div ref={scope} className="flex flex-col gap-4">
      <DataStatus {...data} reload={reload} />
      {data.data?.items.length === 0 && (
        <p>
          Chưa có nhiệm vụ tái đánh giá chưa gặp cho năng lực này. Cần bổ sung nội dung mới; không
          dùng lại bài cũ.
        </p>
      )}
      {data.data && data.data.items.length > 0 && (
        <ActionForm
          label="Giao bài tái đánh giá"
          draftScope={draftScope}
          onSuccess={reload}
          disabled={data.loading || Boolean(data.error)}
          action={(form, send) =>
            send(
              'POST',
              `/improvement-cycles/${cycle.id}/reassessments`,
              {
                version: cycle.version,
                content_id: textValue(form, 'content_id'),
                due_at: instantValue(form, 'due_at'),
              },
              true,
            )
          }
        >
          <fieldset className="flex min-w-0 flex-col gap-3">
            <legend className="mb-3 font-medium">Nhiệm vụ chưa gặp theo dữ liệu hệ thống</legend>
            {data.data.items.map((item) => (
              <label key={item.id} className="flex min-w-0 gap-3 rounded-lg border p-3">
                <input
                  type="radio"
                  name="content_id"
                  value={item.id}
                  required
                  className="mt-1 size-4 shrink-0"
                />
                <span className="flex min-w-0 flex-col gap-2 text-sm">
                  <span className="font-medium">
                    {item.title} · {item.minutes} phút
                  </span>
                  <span className="whitespace-pre-wrap break-words">{item.prompt}</span>
                  <span>{item.options.join(' / ')}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <TextField name="due_at" label="Hạn tái đánh giá (giờ Việt Nam)" type="datetime-local" />
        </ActionForm>
      )}
      {(page.hasPrevious || data.data?.nextCursor) && (
        <PageControls
          page={{
            ...page,
            next: (cursor) => confirm(() => page.next(cursor), scope.current),
            back: () => confirm(page.back, scope.current),
          }}
          nextCursor={data.data?.nextCursor}
          loading={data.loading}
        />
      )}
    </div>
  );
}
