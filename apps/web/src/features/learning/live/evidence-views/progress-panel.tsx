import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { DataStatus } from '@/components/live/data-state';
import { useLiveData } from '@/lib/http/use-api-data';
import { dateTime, displayScore, parseProgress, skillLabels } from './evidence-model';

export function ProgressPanel({
  enrollmentId,
  revision = 0,
}: {
  enrollmentId: string;
  revision?: number;
}) {
  const [refresh, setRefresh] = useState(0);
  const data = useLiveData(
    `/enrollments/${encodeURIComponent(enrollmentId)}/progress?rubric_version=internal-v1`,
    parseProgress,
    revision + refresh,
  );
  const reload = () => setRefresh((value) => value + 1);
  return (
    <Card role="region" aria-label="Tiến bộ bốn kỹ năng">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <h2>Tiến bộ bốn kỹ năng</h2>
        </CardTitle>
        <Button variant="outline" onClick={reload}>
          Cập nhật tiến bộ
        </Button>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-4">
        <DataStatus {...data} reload={reload} />
        {data.data && (
          <>
            <p className="text-sm text-muted-foreground">
              Thang điểm 100 · Bộ tiêu chí {data.data.rubric}
            </p>
            {!data.data.latest ? (
              <p>Chưa có đánh giá đã công bố.</p>
            ) : (
              <>
                <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
                  {data.data.baseline && (
                    <div>
                      <dt className="text-muted-foreground">Lần đầu</dt>
                      <dd>
                        <time dateTime={data.data.baseline.assessedAt}>
                          {dateTime(data.data.baseline.assessedAt)}
                        </time>
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-muted-foreground">Gần nhất</dt>
                    <dd>
                      <time dateTime={data.data.latest.assessedAt}>
                        {dateTime(data.data.latest.assessedAt)}
                      </time>
                    </dd>
                  </div>
                </dl>
                {!data.data.comparisonAvailable && (
                  <p className="text-sm text-muted-foreground">
                    Cần ít nhất hai lần đánh giá cùng rubric để so sánh.
                  </p>
                )}
              </>
            )}
            <Table aria-label="Điểm bốn kỹ năng">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Kỹ năng</TableHead>
                  <TableHead scope="col">Lần đầu</TableHead>
                  <TableHead scope="col">Gần nhất</TableHead>
                  <TableHead scope="col">Chênh lệch</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.data.skills.map((skill) => (
                  <TableRow key={skill.skill}>
                    <TableHead scope="row">{skillLabels[skill.skill]}</TableHead>
                    <TableCell className="tabular-nums">
                      {skill.baseline === null ? 'Chưa đo' : displayScore(skill.baseline)}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {skill.latest === null ? 'Chưa đo' : displayScore(skill.latest)}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {!data.data?.comparisonAvailable ||
                      skill.baseline === null ||
                      skill.latest === null ||
                      skill.delta === null
                        ? '—'
                        : `${skill.delta > 0 ? '+' : ''}${displayScore(skill.delta)} điểm`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-sm text-muted-foreground">
              Buổi đã hoàn thành: {data.data.completed} · Bài đã nộp: {data.data.submitted}/
              {data.data.assigned} · Đã chấm: {data.data.reviewed}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
