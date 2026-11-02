import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { DataStatus } from '@/components/live/data-state';
import { PageControls } from '@/components/live/page-controls';
import { useLiveData } from '@/lib/http/use-api-data';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import {
  actionLabels,
  dateTime,
  displayScore,
  entityLabels,
  parseLearningHistory,
  vietnamDate,
} from './evidence-model';

const stageLabels = {
  not_started: 'Chưa bắt đầu',
  in_progress: 'Đang học',
  completed: 'Hoàn thành',
};
function windowQuery(from: string, to: string) {
  const start = new Date(`${from}T00:00:00+07:00`),
    end = new Date(`${to}T00:00:00+07:00`);
  end.setTime(end.getTime() + 86400000);
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    end <= start ||
    end.getTime() - start.getTime() > 90 * 86400000
  )
    throw new Error('Chọn khoảng thời gian từ 1 đến 90 ngày.');
  return { from: start.toISOString(), to: end.toISOString() };
}
export function LearningHistoryPanel({
  enrollmentId,
  revision = 0,
}: {
  enrollmentId: string;
  revision?: number;
}) {
  const [from, setFrom] = useState(() => vietnamDate(new Date(Date.now() - 29 * 86400000)));
  const [to, setTo] = useState(vietnamDate),
    [entity, setEntity] = useState(''),
    [resource, setResource] = useState('');
  const [query, setQuery] = useState(() => new URLSearchParams(windowQuery(from, to)).toString());
  const [refresh, setRefresh] = useState(0),
    [error, setError] = useState('');
  const page = usePageCursor();
  const data = useLiveData(
    `/enrollments/${encodeURIComponent(enrollmentId)}/learning-history?limit=20&${query}${page.query}`,
    parseLearningHistory,
    revision + refresh,
  );
  const reload = () => setRefresh((value) => value + 1);
  return (
    <Card role="region" aria-label="Lịch sử học tập">
      <CardHeader>
        <CardTitle>
          <h2>Lịch sử học tập</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-5">
        <p className="text-sm text-muted-foreground">Giờ Việt Nam</p>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            try {
              if (
                resource.trim() &&
                !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                  resource.trim(),
                )
              )
                throw new Error('Mã đối tượng phải là UUID hợp lệ.');
              const next = new URLSearchParams(windowQuery(from, to));
              if (entity) next.set('entity_type', entity);
              if (resource.trim()) next.set('entity_id', resource.trim());
              setError('');
              page.reset();
              setQuery(next.toString());
              reload();
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : 'Bộ lọc chưa hợp lệ.');
            }
          }}
        >
          <label className="flex flex-col gap-1.5 text-sm">
            Từ ngày
            <Input
              type="date"
              required
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            Đến ngày
            <Input
              type="date"
              required
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            Nhóm dữ liệu
            <select
              className="min-h-11 rounded-lg border border-input bg-card px-3"
              value={entity}
              onChange={(event) => setEntity(event.target.value)}
            >
              <option value="">Tất cả</option>
              {Object.entries(entityLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm">
            Mã đối tượng
            <Input
              value={resource}
              onChange={(event) => setResource(event.target.value)}
              maxLength={36}
            />
          </label>
          <Button type="submit">Lọc lịch sử</Button>
        </form>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DataStatus {...data} reload={reload} />
        {data.data?.items.length === 0 && <p>Chưa có lịch sử trong khoảng đã chọn.</p>}
        {data.data && (
          <ol className="flex flex-col divide-y divide-border" aria-label="Các thay đổi học tập">
            {data.data.items.map((item) => (
              <li key={item.id} className="flex min-w-0 flex-col gap-2 py-4 first:pt-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-medium">{actionLabels[item.action]}</h3>
                  <time className="text-sm text-muted-foreground" dateTime={item.createdAt}>
                    {dateTime(item.createdAt)}
                  </time>
                </div>
                <p className="break-words text-sm">
                  {item.actorName ?? 'Không có thông tin người thực hiện'} ·{' '}
                  {entityLabels[item.entityType]}
                </p>
                {item.metadata.reason && (
                  <p className="whitespace-pre-wrap break-words text-sm">{item.metadata.reason}</p>
                )}
                {item.metadata.version !== undefined && (
                  <p className="text-sm">
                    {item.metadata.previousVersion === undefined
                      ? `Phiên bản ${item.metadata.version}`
                      : `Phiên bản ${item.metadata.previousVersion} → ${item.metadata.version}`}
                  </p>
                )}
                {item.metadata.revision !== undefined && (
                  <p className="text-sm">Bản lộ trình {item.metadata.revision}</p>
                )}
                {item.metadata.preparationVersion != null && (
                  <p className="text-sm">
                    Dựa trên chuẩn bị bản {item.metadata.preparationVersion}
                  </p>
                )}
                {item.metadata.ownerRole && (
                  <p className="text-sm">
                    Người phụ trách:{' '}
                    {item.metadata.ownerRole === 'student' ? 'Học viên' : 'Giáo viên'}
                  </p>
                )}
                {item.metadata.followUpStatus && (
                  <p className="text-sm">
                    {item.metadata.followUpStatus === 'open'
                      ? 'Cần làm'
                      : item.metadata.followUpStatus === 'completed'
                        ? 'Đã hoàn thành'
                        : 'Đã hủy'}
                  </p>
                )}
                {item.metadata.newScore !== undefined && (
                  <p className="text-sm">
                    Điểm:{' '}
                    {item.metadata.previousScore === undefined ||
                    item.metadata.previousScore === null
                      ? 'Chưa có'
                      : displayScore(item.metadata.previousScore)}{' '}
                    →{' '}
                    {item.metadata.newScore === null
                      ? 'Chưa có'
                      : displayScore(item.metadata.newScore)}
                  </p>
                )}
                {item.metadata.status !== undefined && (
                  <p className="text-sm">
                    {item.metadata.previousStatus === undefined
                      ? stageLabels[item.metadata.status]
                      : `${stageLabels[item.metadata.previousStatus]} → ${stageLabels[item.metadata.status]}`}
                  </p>
                )}
                {item.metadata.attendance && (
                  <p className="text-sm">
                    {item.metadata.attendance === 'attended'
                      ? 'Học viên có mặt'
                      : 'Học viên vắng mặt'}
                  </p>
                )}
                {item.metadata.policy && (
                  <p className="text-sm">
                    {item.metadata.policy === 'refundable'
                      ? 'Hoàn buổi theo chính sách hủy'
                      : 'Trừ buổi do hủy muộn'}
                  </p>
                )}
                {item.metadata.shiftDays !== undefined && (
                  <p className="text-sm">Dời mốc học {item.metadata.shiftDays} ngày</p>
                )}
                {item.entityType === 'lesson' &&
                  !item.action.startsWith('lesson_preparation.') &&
                  !item.action.startsWith('lesson_agenda.') &&
                  !item.action.startsWith('lesson_follow_up.') && (
                    <Link
                      className="self-start text-sm underline underline-offset-4"
                      to={`/schedule?lesson_id=${encodeURIComponent(item.entityId)}`}
                    >
                      Xem buổi học
                    </Link>
                  )}
              </li>
            ))}
          </ol>
        )}
        <PageControls page={page} nextCursor={data.data?.nextCursor} loading={data.loading} />
      </CardContent>
    </Card>
  );
}
