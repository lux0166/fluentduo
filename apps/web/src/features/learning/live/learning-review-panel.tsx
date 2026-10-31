import { useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DataStatus } from '@/components/live/data-state';
import { useLiveData } from '@/lib/http/use-api-data';
import { LearningReviewAttention } from './learning-review-attention';
import { parseLearningReview, reviewDateTime } from './learning-review-model';

export function LearningReviewPanel({
  enrollmentId,
  mentor,
  revision = 0,
  displayedPlanId,
}: {
  enrollmentId: string;
  mentor: boolean;
  revision?: number;
  displayedPlanId?: string | null;
}) {
  return (
    <ReviewSheet
      key={`${enrollmentId}:${mentor}`}
      enrollmentId={enrollmentId}
      mentor={mentor}
      revision={revision}
      {...(displayedPlanId !== undefined ? { displayedPlanId } : {})}
    />
  );
}
function ReviewSheet({
  enrollmentId,
  mentor,
  revision,
  displayedPlanId,
}: {
  enrollmentId: string;
  mentor: boolean;
  revision: number;
  displayedPlanId?: string | null;
}) {
  const [opened, setOpened] = useState(false),
    [refresh, setRefresh] = useState(0);
  const parse = useCallback(
    (input: unknown) => parseLearningReview(input, enrollmentId),
    [enrollmentId],
  );
  const result = useLiveData(
    opened ? `/enrollments/${encodeURIComponent(enrollmentId)}/learning-review` : null,
    parse,
    revision + refresh,
  );
  if (!opened)
    return (
      <Button
        variant="outline"
        className="self-start"
        aria-expanded={false}
        onClick={() => setOpened(true)}
      >
        Rà soát việc học
      </Button>
    );
  const data = result.data;
  const reload = () => setRefresh((value) => value + 1);
  return (
    <Card role="region" aria-label="Rà soát việc học">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <h2>Rà soát việc học</h2>
        </CardTitle>
        <Button variant="outline" onClick={reload} disabled={result.loading}>
          Cập nhật rà soát
        </Button>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-5">
        <DataStatus {...result} reload={reload} />
        {data && (
          <>
            <div className="flex flex-col gap-1">
              <p className="text-xs text-muted-foreground">
                Dữ liệu đến <time dateTime={data.asOf}>{reviewDateTime(data.asOf)}</time> · Giờ Việt
                Nam
              </p>
              {data.plan && (
                <p className="text-sm">
                  Lộ trình đã công bố — bản {data.plan.revision}: {data.plan.goal}
                </p>
              )}
            </div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
              <div>
                <dt className="text-sm text-muted-foreground">Bài quá hạn chưa nộp</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{data.workload.overdue}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Bài nộp chờ chấm</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">
                  {data.workload.awaitingReview}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Bài ôn đến hạn</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">
                  {data.workload.reviewsDue}
                </dd>
              </div>
            </dl>
            <div className="flex flex-col gap-2 border-t pt-4">
              <h3 className="font-semibold">Bằng chứng theo mục tiêu</h3>
              {data.criteria.total === 0 ? (
                <p>Chưa có tiêu chí được công bố để rà soát.</p>
              ) : (
                <>
                  <p>
                    Mentor đã xác nhận đạt: {data.criteria.confirmed}/{data.criteria.total} tiêu chí
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Chưa có quan sát: {data.criteria.notObserved} · Sẵn sàng để mentor xem xét:{' '}
                    {data.criteria.ready} · Cần rà lại bằng chứng: {data.criteria.stale}
                  </p>
                </>
              )}
            </div>
            <LearningReviewAttention
              review={data}
              mentor={mentor}
              linkPlanResources={displayedPlanId === undefined || displayedPlanId === data.plan?.id}
            />
            {(data.baseline || data.latest) && (
              <div
                className="flex flex-wrap gap-x-6 gap-y-2 border-t pt-3 text-xs text-muted-foreground"
                aria-label="Nguồn điểm đánh giá"
              >
                <p>Bộ tiêu chí: {data.rubric}</p>
                {data.baseline && (
                  <p>
                    Đánh giá đầu:{' '}
                    <time dateTime={data.baseline.at}>{reviewDateTime(data.baseline.at)}</time>
                  </p>
                )}
                {data.latest && (
                  <p>
                    Gần nhất:{' '}
                    <time dateTime={data.latest.at}>{reviewDateTime(data.latest.at)}</time>
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
