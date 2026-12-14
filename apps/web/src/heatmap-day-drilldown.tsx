import { Link } from 'react-router';
import { IconArrowRight, IconChevronRight, IconRefresh, IconX } from '@tabler/icons-react';
import { useLoad } from './api';
import { timeLabel } from './dates';
import {
  loadStudyActivities,
  resolveStudyActivityHref,
  STUDY_ACTIVITY_BADGE_VARIANTS,
  STUDY_ACTIVITY_KIND_LABELS,
} from './study-activity-utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

const MAX_INLINE_DRILLDOWN_ITEMS = 6;

export function HeatmapDayDrilldown({
  enrollmentId,
  date,
  labelVi,
  expectedCount,
  role,
  onClose,
  onOpenConversations,
  variant = 'inline',
}: {
  enrollmentId: string;
  date: string;
  labelVi: string;
  expectedCount: number;
  role: 'student' | 'teacher';
  onClose: () => void;
  onOpenConversations?: (() => void) | undefined;
  variant?: 'inline' | 'panel' | undefined;
}) {
  const { result, reload } = useLoad(`heatmap-day-drilldown:${enrollmentId}:${date}`, (signal) =>
    loadStudyActivities(
      {
        enrollmentId,
        date,
        limit: 50,
      },
      signal,
    ),
  );

  const data = result.state === 'ready' ? result.data : null;
  const items = data?.items ?? [];
  const totalCount = data ? data.total_count : expectedCount;
  const visibleItems = items.slice(0, MAX_INLINE_DRILLDOWN_ITEMS);
  const fullHistoryHref =
    role === 'student'
      ? `/student/lich-su-hoc?ho-so=${encodeURIComponent(enrollmentId)}&tu=${encodeURIComponent(date)}&den=${encodeURIComponent(date)}`
      : `/teacher/hoc-vien/lich-su?ho-so=${encodeURIComponent(enrollmentId)}&tu=${encodeURIComponent(date)}&den=${encodeURIComponent(date)}`;

  const isPanel = variant === 'panel';

  return (
    <section
      aria-label={`Hoạt động ngày ${labelVi}`}
      data-testid="heatmap-day-drilldown"
      className={
        isPanel
          ? 'flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] px-4 py-3'
          : 'mt-1 flex min-w-0 flex-col gap-2.5 rounded-xl border border-border/80 bg-muted/25 p-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <strong className="text-xs font-semibold text-foreground">{labelVi}</strong>
          <Badge variant="secondary" className="tabular-nums">
            {totalCount} hoạt động
          </Badge>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Đóng chi tiết ngày"
          className="-my-1.5 -mr-1.5 rounded-full text-muted-foreground hover:text-foreground"
        >
          <IconX stroke={1.85} aria-hidden="true" />
        </Button>
      </div>

      {result.state === 'loading' ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      ) : result.state === 'error' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Chưa tải được chi tiết hoạt động trong ngày này.</span>
          <Button type="button" variant="outline" size="sm" onClick={reload}>
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>Thử lại</span>
          </Button>
        </div>
      ) : visibleItems.length === 0 ? (
        <p className="m-0 text-xs text-muted-foreground">
          {expectedCount > 0
            ? 'Đã ghi nhận hoạt động trong ngày này. Mở lịch sử học tập để đối chiếu chi tiết.'
            : 'Chưa có hoạt động học tập nào được ghi nhận trong ngày này.'}
        </p>
      ) : (
        <ol
          className={
            isPanel
              ? 'm-0 grid list-none grid-cols-1 gap-2 p-0 md:grid-cols-2'
              : 'm-0 flex list-none flex-col gap-1.5 p-0'
          }
        >
          {visibleItems.map((item) => {
            const href = resolveStudyActivityHref(item, enrollmentId, role);
            const openConversationTab =
              role === 'teacher' && item.kind === 'ai_conversation' && onOpenConversations;
            return (
              <li
                key={item.id}
                className={
                  isPanel
                    ? 'flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/25 px-3 py-2 text-xs'
                    : 'flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-3 py-2 text-xs'
                }
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <time
                      dateTime={item.occurred_at}
                      className="shrink-0 font-medium text-muted-foreground tabular-nums"
                    >
                      {timeLabel(item.occurred_at)}
                    </time>
                    <Badge
                      variant={STUDY_ACTIVITY_BADGE_VARIANTS[item.kind]}
                      className="px-2 py-0 text-[11px]"
                    >
                      {STUDY_ACTIVITY_KIND_LABELS[item.kind]}
                    </Badge>
                    {item.result_label && (
                      <span className="font-medium text-foreground tabular-nums">
                        {item.result_label}
                      </span>
                    )}
                  </div>
                  <p className="m-0 line-clamp-2 break-words text-xs font-medium text-foreground">
                    {item.title}
                  </p>
                </div>

                {href ? (
                  <Link
                    to={href}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>Xem</span>
                    <IconChevronRight size={14} stroke={2} aria-hidden="true" />
                  </Link>
                ) : openConversationTab ? (
                  <button
                    type="button"
                    onClick={openConversationTab}
                    className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-transparent px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>Xem hội thoại</span>
                    <IconChevronRight size={14} stroke={2} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {(items.length > MAX_INLINE_DRILLDOWN_ITEMS || totalCount > visibleItems.length) && (
        <div className="flex items-center justify-end border-t border-border/60 pt-1.5">
          <Link
            to={fullHistoryHref}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Xem toàn bộ {totalCount} hoạt động</span>
            <IconArrowRight size={14} stroke={2} aria-hidden="true" />
          </Link>
        </div>
      )}
    </section>
  );
}
