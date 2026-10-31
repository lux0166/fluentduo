import { useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ActionForm, TextField, textValue } from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useLiveData } from '@/lib/http/use-api-data';
import type { Workspace } from '../live-model';
import { CriteriaEditor } from './criteria-editor';
import { optionalTargetDate, optionalTargetScore, parsePlans, planSkill } from './plan-model';
import type { EditablePlan } from './plan-model';
import { StageFields, useStageRows } from './stage-fields';

export function PlanEditor({
  workspace,
  reload,
  draftScope,
}: {
  workspace: Workspace;
  reload: () => void;
  draftScope?: RefObject<HTMLElement | null>;
}) {
  const [revision, setRevision] = useState(0);
  const data = useLiveData(
    workspace.plan ? `/enrollments/${workspace.enrollmentId}/learning-plans` : null,
    parsePlans,
    (workspace.plan?.version ?? 0) + revision,
  );
  const source = data.data?.find((plan) => plan.id === workspace.plan?.id) ?? null;
  const retry = () => {
    setRevision((value) => value + 1);
    reload();
  };
  const ready = !workspace.plan || (source && source.version === workspace.plan.version);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Lộ trình và tiêu chí</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <DataStatus
          loading={data.loading}
          error={
            data.error ||
            (!data.loading && !ready
              ? 'Không tìm thấy phiên bản lộ trình hiện tại. Hãy tải lại.'
              : '')
          }
          reload={retry}
        />
        {ready && (
          <PlanEditing
            {...(draftScope ? { externalScope: draftScope } : {})}
            key={`${source?.id ?? 'new'}:${source?.version ?? 0}`}
            workspace={workspace}
            source={source}
            reload={reload}
          />
        )}
      </CardContent>
    </Card>
  );
}
function PlanEditing({
  workspace,
  source,
  reload,
  externalScope,
}: {
  workspace: Workspace;
  source: EditablePlan | null;
  reload: () => void;
  externalScope?: RefObject<HTMLElement | null>;
}) {
  const [rows, setRows] = useStageRows(source?.items ?? []);
  const draftScope = useRef<HTMLDivElement>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    reload();
  };
  const draft = source?.status === 'draft';
  // A successful write changes the version. The next form must use both the
  // refreshed workspace criteria and the matching plan, never the old fields.
  if (refreshing) return <p role="status">Đang tải lộ trình…</p>;
  return (
    <div ref={draftScope} className="flex flex-col gap-6">
      <div onInputCapture={() => setUnsaved(true)}>
        <ActionForm
          draftScope={externalScope ?? draftScope}
          label={draft ? 'Lưu bản nháp lộ trình' : 'Tạo bản nháp lộ trình'}
          onSuccess={refresh}
          action={(form, send) => {
            const items = rows.map(({ key }) => ({
              skill: planSkill(textValue(form, `skill_${key}`)),
              objective: textValue(form, `objective_${key}`),
              target_score: optionalTargetScore(form, `score_${key}`),
              target_date: optionalTargetDate(form, `date_${key}`),
            }));
            const body = { goal: textValue(form, 'goal'), items };
            return draft && source
              ? send('PATCH', `/learning-plans/${source.id}`, { ...body, version: source.version })
              : send('POST', `/enrollments/${workspace.enrollmentId}/learning-plans`, {
                  ...body,
                  base_plan_id: source?.id ?? null,
                  base_version: source?.version ?? 0,
                });
          }}
        >
          {source && !draft && (
            <p className="text-sm text-muted-foreground">
              Lưu sẽ tạo bản nháp mới. Lộ trình đã công bố được giữ nguyên.
            </p>
          )}
          <TextField name="goal" label="Mục tiêu" value={source?.goal} maxLength={5000} />
          <StageFields
            rows={rows}
            onRowsChange={(values) => {
              setUnsaved(true);
              setRows(values);
            }}
          />
        </ActionForm>
      </div>
      {draft && source && (
        <>
          <CriteriaEditor
            draftScope={externalScope ?? draftScope}
            workspace={workspace}
            version={source.version}
            onChange={() => setUnsaved(true)}
            reload={refresh}
          />
          <ActionForm
            label="Công bố lộ trình"
            disabled={unsaved}
            onSuccess={refresh}
            action={(_, send) =>
              send(
                'POST',
                `/learning-plans/${source.id}/publications`,
                { version: source.version },
                true,
              )
            }
          >
            <p className="text-sm text-muted-foreground">
              {unsaved
                ? 'Lưu các thay đổi trước khi công bố.'
                : 'Công bố mục tiêu, các chặng và tiêu chí để học viên xem. Phiên bản đã công bố được giữ lịch sử.'}
            </p>
          </ActionForm>
        </>
      )}
    </div>
  );
}
