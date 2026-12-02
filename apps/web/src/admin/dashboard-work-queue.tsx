import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/admin/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/admin/ui/tabs';
import { shortDay, timeRange } from '../dates';
import { useAdminUser } from './admin-permissions';
import {
  countUniqueQueueLessons,
  formatVnd,
  resolveDashboardVisibility,
  type DashboardData,
} from './dashboard-utils';

type QueueKind = 'all' | 'payments' | 'refunds' | 'lessons' | 'credits';

type UnifiedQueueRow = {
  key: string;
  kind: Exclude<QueueKind, 'all'>;
  kindLabel: string;
  badgeVariant: 'success' | 'warning' | 'info' | 'danger' | 'secondary' | 'outline';
  subject: string;
  detail: string;
  statusLabel: string;
  actionLabel: string;
  actionTo: string;
};

const REFUND_STATUS_LABEL = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  reconciliation_required: 'Cần đối soát',
} as const;

const LESSON_STATUS_LABEL = {
  scheduled: 'Đã xếp lịch',
  completed: 'Hoàn thành',
  no_show: 'Vắng mặt',
} as const;

/** Unified actionable work queue table across pending payments, refunds, lessons, and low credits. */
export function DashboardWorkQueue({ data }: { data: DashboardData }) {
  const user = useAdminUser();
  const visibility = resolveDashboardVisibility(data, user);
  const [filter, setFilter] = useState<QueueKind>('all');

  const rows = useMemo<UnifiedQueueRow[]>(() => {
    const out: UnifiedQueueRow[] = [];

    if (visibility.scheduling) {
      for (const lesson of data.overdue_lessons.items) {
        out.push({
          key: `overdue:${lesson.id}`,
          kind: 'lessons',
          kindLabel: 'Buổi quá hạn',
          badgeVariant: 'danger',
          subject: lesson.student_name,
          detail: `${lesson.teacher_name} · ${shortDay(lesson.starts_at)} ${timeRange(lesson.starts_at, lesson.ends_at)}`,
          statusLabel: LESSON_STATUS_LABEL[lesson.status],
          actionLabel: 'Xem buổi học',
          actionTo: `/admin/buoi-hoc/${lesson.id}`,
        });
      }
    }

    if (visibility.billing) {
      for (const payment of data.pending_payments.items) {
        out.push({
          key: `payment:${payment.id}`,
          kind: 'payments',
          kindLabel: 'Chờ thu tiền',
          badgeVariant: 'warning',
          subject: payment.student_name,
          detail: formatVnd(payment.amount_vnd),
          statusLabel: 'Chờ xác nhận',
          actionLabel: `Xem thanh toán của ${payment.student_name}`,
          actionTo: `/admin/thanh-toan?ho-so=${payment.enrollment_id}`,
        });
      }

      for (const refund of data.pending_refunds.items) {
        out.push({
          key: `refund:${refund.id}`,
          kind: 'refunds',
          kindLabel: 'Hoàn tiền',
          badgeVariant: 'warning',
          subject: refund.student_name,
          detail: formatVnd(refund.amount_vnd),
          statusLabel: REFUND_STATUS_LABEL[refund.status],
          actionLabel: `Mở hoàn tiền của ${refund.student_name}`,
          actionTo: `/admin/thanh-toan?ho-so=${refund.enrollment_id}#hoan-tien`,
        });
      }

      for (const credit of data.low_credits.items) {
        out.push({
          key: `credit:${credit.enrollment_id}`,
          kind: 'credits',
          kindLabel: 'Sắp hết buổi',
          badgeVariant: 'info',
          subject: credit.student_name,
          detail: `${credit.course_title} · còn ${credit.available} buổi (${credit.reserved} giữ chỗ)`,
          statusLabel: 'Cần gia hạn',
          actionLabel: `Xem hồ sơ của ${credit.student_name}`,
          actionTo: `/admin/ho-so?ho-so=${credit.enrollment_id}`,
        });
      }
    }

    if (visibility.scheduling) {
      for (const lesson of data.lessons_today.items) {
        if (out.some((item) => item.key === `overdue:${lesson.id}`)) continue;
        out.push({
          key: `today:${lesson.id}`,
          kind: 'lessons',
          kindLabel: 'Lịch hôm nay',
          badgeVariant: 'secondary',
          subject: lesson.student_name,
          detail: `${lesson.teacher_name} · ${timeRange(lesson.starts_at, lesson.ends_at)}`,
          statusLabel: LESSON_STATUS_LABEL[lesson.status],
          actionLabel: 'Xem buổi học',
          actionTo: `/admin/buoi-hoc/${lesson.id}`,
        });
      }
    }

    return out;
  }, [data, visibility.billing, visibility.scheduling]);

  const counts = useMemo(
    () => ({
      all: rows.length,
      payments: visibility.billing ? data.pending_payments.count : 0,
      refunds: visibility.billing ? data.pending_refunds.count : 0,
      lessons: visibility.scheduling ? countUniqueQueueLessons(data) : 0,
      credits: visibility.billing ? data.low_credits.count : 0,
    }),
    [data, rows.length, visibility.billing, visibility.scheduling],
  );

  const effectiveFilter: QueueKind =
    (filter === 'payments' || filter === 'refunds' || filter === 'credits') && !visibility.billing
      ? 'all'
      : filter === 'lessons' && !visibility.scheduling
        ? 'all'
        : filter;

  const visibleRows = useMemo(
    () => (effectiveFilter === 'all' ? rows : rows.filter((row) => row.kind === effectiveFilter)),
    [effectiveFilter, rows],
  );

  if (!visibility.billing && !visibility.scheduling) {
    return null;
  }

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="flex flex-col gap-3 px-4 pb-0 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-base font-semibold">Việc cần xử lý & lịch hôm nay</CardTitle>
        <Tabs value={effectiveFilter} onValueChange={(next) => setFilter(next as QueueKind)}>
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="all" className="text-xs">
              Tất cả ({counts.all})
            </TabsTrigger>
            {visibility.billing && (
              <TabsTrigger value="payments" className="text-xs">
                Thanh toán ({counts.payments})
              </TabsTrigger>
            )}
            {visibility.billing && (
              <TabsTrigger value="refunds" className="text-xs">
                Hoàn tiền ({counts.refunds})
              </TabsTrigger>
            )}
            {visibility.scheduling && (
              <TabsTrigger value="lessons" className="text-xs">
                Buổi học ({counts.lessons})
              </TabsTrigger>
            )}
            {visibility.billing && (
              <TabsTrigger value="credits" className="text-xs">
                Ít buổi ({counts.credits})
              </TabsTrigger>
            )}
          </TabsList>
        </Tabs>
      </CardHeader>

      <CardContent className="px-4">
        {visibleRows.length === 0 ? (
          <div className="flex min-h-[120px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
            {effectiveFilter === 'all' ? (
              <>
                {visibility.scheduling && <p>Hôm nay chưa có buổi học.</p>}
                {visibility.billing && (
                  <>
                    <p>Không có thanh toán chờ xác nhận.</p>
                    <p>Không có yêu cầu hoàn tiền đang chờ xử lý.</p>
                  </>
                )}
              </>
            ) : effectiveFilter === 'lessons' ? (
              <p>Hôm nay chưa có buổi học.</p>
            ) : effectiveFilter === 'payments' ? (
              <p>Không có thanh toán chờ xác nhận.</p>
            ) : effectiveFilter === 'refunds' ? (
              <p>Không có yêu cầu hoàn tiền đang chờ xử lý.</p>
            ) : (
              <p>Không có học viên nào sắp hết buổi.</p>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-3">Nhóm</TableHead>
                  <TableHead className="px-3">Học viên</TableHead>
                  <TableHead className="px-3">Chi tiết</TableHead>
                  <TableHead className="hidden px-3 lg:table-cell">Trạng thái</TableHead>
                  <TableHead className="px-3 text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => (
                  <TableRow key={row.key} className="rounded-[10px]">
                    <TableCell className="px-3 py-2.5">
                      <Badge variant={row.badgeVariant}>{row.kindLabel}</Badge>
                    </TableCell>
                    <TableCell className="px-3 py-2.5 text-[14px] leading-[18px] font-medium whitespace-normal">
                      {row.subject}
                    </TableCell>
                    <TableCell className="max-w-[260px] px-3 py-2.5 text-[13px] leading-[18px] font-medium whitespace-normal text-muted-foreground tabular-nums">
                      <span>{row.detail}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground lg:hidden">
                        {row.statusLabel}
                      </span>
                    </TableCell>
                    <TableCell className="hidden px-3 py-2.5 text-[13px] leading-[18px] font-medium text-muted-foreground lg:table-cell">
                      {row.statusLabel}
                    </TableCell>
                    <TableCell className="px-3 py-2.5 text-right whitespace-normal">
                      <Link
                        to={row.actionTo}
                        className="text-[13px] leading-[18px] font-medium text-foreground underline-offset-4 hover:underline"
                      >
                        {row.actionLabel}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
