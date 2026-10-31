import { useState } from 'react';
import { ActionForm, SelectField, TextField, textValue } from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useLiveData } from '@/lib/http/use-api-data';
import { calendarDate, parseStageProgress, stageStatusLabels } from './plan-model';

export function StageProgressPanel({
  planId,
  editable,
  revision = 0,
  onChanged,
}: {
  planId: string;
  editable: boolean;
  revision?: number;
  onChanged?: () => void;
}) {
  const [localRevision, setLocalRevision] = useState(0);
  const data = useLiveData(
    `/learning-plans/${planId}/stage-progress`,
    parseStageProgress,
    revision + localRevision,
  );
  const reload = () => {
    setLocalRevision((value) => value + 1);
    onChanged?.();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Các chặng học tập</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <DataStatus {...data} reload={reload} />
        {data.data && (
          <>
            <p className="text-sm">
              Đã hoàn thành {data.data.completed}/{data.data.total} chặng ·{' '}
              {new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(
                data.data.percent,
              )}
              %
            </p>
            <ol className="flex flex-col gap-4">
              {data.data.items.map((stage) => (
                <li
                  key={stage.id}
                  id={`stage-${stage.id}`}
                  tabIndex={-1}
                  data-stage-id={stage.id}
                  className="flex min-w-0 flex-col gap-3 border-t pt-4"
                >
                  <h3 className="font-semibold">
                    {stage.sequence}. {stage.objective}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{stageStatusLabels[stage.status]}</Badge>
                    {stage.overdue && <Badge variant="outline">Quá hạn</Badge>}
                  </div>
                  {stage.date && <p className="text-sm">Mốc: {calendarDate(stage.date)}</p>}
                  {stage.reason && <p className="whitespace-pre-wrap text-sm">{stage.reason}</p>}
                  {editable && (
                    <ActionForm
                      key={`${stage.id}:${stage.version}`}
                      label="Lưu tiến độ"
                      onSuccess={reload}
                      action={(form, send) =>
                        send('PUT', `/learning-plans/${planId}/stage-progress/${stage.id}`, {
                          status: textValue(form, 'status'),
                          reason: textValue(form, 'reason'),
                          version: stage.version,
                        })
                      }
                    >
                      <SelectField
                        name="status"
                        label="Trạng thái chặng"
                        defaultValue={stage.status}
                      >
                        {Object.entries(stageStatusLabels).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </SelectField>
                      <TextField name="reason" label="Lý do cập nhật tiến độ" maxLength={2000} />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ol>
            <p className="text-xs text-muted-foreground">
              Cập nhật theo ngày {calendarDate(data.data.asOfDate)} · Giờ Việt Nam
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
