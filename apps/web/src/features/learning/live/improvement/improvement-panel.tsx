import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DataStatus } from '@/components/live/data-state';
import { PageControls } from '@/components/live/page-controls';
import { useLiveData } from '@/lib/http/use-api-data';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';
import { parseWorkspace } from '../live-model';
import type { ContentState, Workspace } from '../live-model';
import { parseCycles, parsePublishedIds } from './improvement-model';
import { ImprovementCycleView } from './improvement-cycle';
import { StartImprovement } from './start-improvement';

interface ImprovementPanelProps {
  workspace: Workspace;
  mentor: boolean;
  revision: number;
  content: ContentState;
  reload: () => void;
  onChange?: (kind: 'tasks' | 'evidence' | 'cycle') => void;
}
export function ImprovementPanel(props: ImprovementPanelProps) {
  const [opened, setOpened] = useState(false);
  return (
    <section id="learning-improvements">
      {opened ? (
        <ImprovementContent {...props} />
      ) : (
        <Button variant="outline" aria-expanded={false} onClick={() => setOpened(true)}>
          Đợt cải thiện
        </Button>
      )}
    </section>
  );
}
function ImprovementContent({
  workspace,
  mentor,
  revision,
  content,
  reload,
  onChange,
}: ImprovementPanelProps) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const [localRevision, setLocalRevision] = useState(0);
  const readRevision = revision + localRevision;
  const changed = (kind: 'tasks' | 'evidence' | 'cycle' = 'cycle') => {
    setLocalRevision((value) => value + 1);
    if (onChange) onChange(kind);
    else reload();
  };
  const parse = useCallback(
    (input: unknown) => {
      const result = parseCycles(input);
      if (result.items.some((cycle) => cycle.enrollmentId !== workspace.enrollmentId))
        throw new Error('Đợt cải thiện không thuộc hồ sơ đang mở.');
      return result;
    },
    [workspace.enrollmentId],
  );
  const page = usePageCursor(),
    scope = useRef<HTMLDivElement>(null),
    confirm = useConfirmDiscard();
  const data = useLiveData(
    `/enrollments/${workspace.enrollmentId}/improvement-cycles?limit=10${page.query}`,
    parse,
    readRevision,
  );
  const published = useLiveData(
    mentor && workspace.plan?.status !== 'published'
      ? `/enrollments/${workspace.enrollmentId}/learning-plans?status=published`
      : null,
    parsePublishedIds,
    readRevision,
  );
  const publishedId = published.data?.[0];
  const evidence = useLiveData(
    mentor && publishedId
      ? `/enrollments/${workspace.enrollmentId}/goal-evidence?plan_id=${encodeURIComponent(publishedId)}`
      : null,
    parseWorkspace,
    readRevision,
  );
  const source = workspace.plan?.status === 'published' ? workspace : evidence.data;
  return (
    <Card role="region" aria-label="Đợt cải thiện">
      <CardHeader>
        <CardTitle>
          <h2 ref={title} tabIndex={-1}>
            Đợt cải thiện
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent ref={scope} className="flex flex-col gap-5">
        {mentor && (
          <>
            <DataStatus
              loading={published.loading || evidence.loading || content.loading}
              error={published.error || evidence.error || content.error}
              reload={reload}
            />
            {!published.loading &&
              !evidence.loading &&
              !content.loading &&
              !published.error &&
              !evidence.error &&
              !content.error &&
              (source ? (
                <div className="self-start">
                  <StartImprovement
                    key={source.plan?.id ?? 'none'}
                    workspace={source}
                    content={content.data ?? []}
                    reload={() => changed('tasks')}
                    draftScope={scope}
                  />
                </div>
              ) : (
                <p>Cần lộ trình đã công bố trước khi mở đợt cải thiện.</p>
              ))}
          </>
        )}
        <DataStatus
          {...data}
          reload={() => confirm(reload, scope.current, { retainDrafts: true })}
        />
        {data.data?.items.length === 0 && <p>Chưa có đợt cải thiện.</p>}
        {data.data?.items.map((cycle) => (
          <ImprovementCycleView
            key={`${cycle.id}:${cycle.version}`}
            cycle={cycle}
            mentor={mentor}
            revision={readRevision}
            reload={() => changed()}
            onAssigned={() => changed('tasks')}
            onObserved={() => changed('evidence')}
            draftScope={scope}
          />
        ))}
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
      </CardContent>
    </Card>
  );
}
