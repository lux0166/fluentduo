import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '@/admin/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/ui/card';
import { Empty, EmptyDescription, EmptyHeader } from '@/admin/ui/empty';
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
  actionSrSuffix?: string;
  actionTo: string;
};

const REFUND_STATUS_LABEL = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  reconciliation_required: 'Cần kiểm tra',
} as const;

const LESSON_STATUS_LABEL = {
  scheduled: 'Đã xếp lịch',
  completed: 'Hoàn thành',
  no_show: 'Vắng mặt',
  teacher_no_show: 'Giáo viên vắng',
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
          statusLabel: LESSON_STATUS_LABEL[lesson.status] ?? lesson.status,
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
          actionLabel: 'Xem thanh toán',
          actionSrSuffix: ` của ${payment.student_name}`,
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
          actionLabel: 'Mở hoàn tiền',
          actionSrSuffix: ` của ${refund.student_name}`,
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
          actionLabel: 'Xem hồ sơ',
          actionSrSuffix: ` của ${credit.student_name}`,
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
          statusLabel: LESSON_STATUS_LABEL[lesson.status] ?? lesson.status,
          actionLabel: 'Xem buổi học',
          actionTo: `/admin/buoi-hoc/${lesson.id}`,
        });
      }
    }

    return out;
  }, [data, visibility.billing, visibility.scheduling]);

  const counts = useMemo(() => {
    const payments = visibility.billing ? data.pending_payments.count : 0;
    const refunds = visibility.billing ? data.pending_refunds.count : 0;
    const lessons = visibility.scheduling ? countUniqueQueueLessons(data) : 0;
    const credits = visibility.billing ? data.low_credits.count : 0;
    return {
      all: payments + refunds + lessons + credits,
      payments,
      refunds,
      lessons,
      credits,
    };
  }, [data, visibility.billing, visibility.scheduling]);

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

  const admissionsPendingCount = visibility.admissions
    ? data.admissions.pending + data.admissions.needs_information
    : 0;
  const overdueCount = visibility.scheduling ? data.overdue_lessons.count : 0;
  const todayLessonsCount = visibility.scheduling ? data.lessons_today.count : 0;

  if (!visibility.billing && !visibility.scheduling) {
    return null;
  }

  return (
    <Card className="gap-4 p-5">
      <CardHeader className="flex flex-col gap-3 p-0 sm:flex-row sm:items-start sm:justify-between">
        <div className="grid gap-1">
          <CardTitle className="text-base font-semibold">
            Việc cần xử lý &amp; lịch hôm nay
          </CardTitle>
          {(visibility.scheduling || admissionsPendingCount > 0) && (
            <p className="text-xs text-muted-foreground">
              {visibility.scheduling &&
                `Gồm ${overdueCount} buổi quá hạn và ${todayLessonsCount} buổi lịch hôm nay`}
              {visibility.scheduling && admissionsPendingCount > 0 ? ' · ' : ''}
              {admissionsPendingCount > 0 && (
                <>
                  <span className="tabular-nums">{admissionsPendingCount}</span> hồ sơ đăng ký xử lý
                  riêng tại{' '}
                  <Link
                    to="/admin/dang-ky"
                    className="font-medium text-accent-brand hover:underline"
                  >
                    Hồ sơ đăng ký
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
        <Tabs
          value={effectiveFilter}
          onValueChange={(next) => setFilter(next as QueueKind)}
          className="max-w-full"
        >
          <TabsList className="max-w-full justify-start overflow-x-auto">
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

      <CardContent className="p-0">
        {visibleRows.length === 0 ? (
          <Empty className="min-h-[120px] border border-border p-6 md:p-6">
            <EmptyHeader className="gap-1">
              {effectiveFilter === 'all' ? (
                <>
                  {visibility.scheduling && (
                    <EmptyDescription>Hôm nay chưa có buổi học.</EmptyDescription>
                  )}
                  {visibility.billing && (
                    <>
                      <EmptyDescription>Không có thanh toán chờ xác nhận.</EmptyDescription>
                      <EmptyDescription>
                        Không có yêu cầu hoàn tiền đang chờ xử lý.
                      </EmptyDescription>
                    </>
                  )}
                </>
              ) : effectiveFilter === 'lessons' ? (
                <EmptyDescription>Hôm nay chưa có buổi học.</EmptyDescription>
              ) : effectiveFilter === 'payments' ? (
                <EmptyDescription>Không có thanh toán chờ xác nhận.</EmptyDescription>
              ) : effectiveFilter === 'refunds' ? (
                <EmptyDescription>Không có yêu cầu hoàn tiền đang chờ xử lý.</EmptyDescription>
              ) : (
                <EmptyDescription>Không có học viên nào sắp hết buổi.</EmptyDescription>
              )}
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-3 py-2.5">Nhóm</TableHead>
                <TableHead className="px-3 py-2.5">Học viên</TableHead>
                <TableHead className="px-3 py-2.5">Chi tiết</TableHead>
                <TableHead className="px-3 py-2.5">Trạng thái</TableHead>
                <TableHead className="px-3 py-2.5 text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleRows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="px-3 py-2.5 whitespace-nowrap">
                    <Badge variant={row.badgeVariant}>{row.kindLabel}</Badge>
                  </TableCell>
                  <TableCell className="max-w-[160px] px-3 py-2.5 text-sm font-medium leading-snug whitespace-normal">
                    {row.subject}
                  </TableCell>
                  <TableCell className="min-w-[180px] px-3 py-2.5 text-sm leading-snug text-muted-foreground whitespace-normal tabular-nums">
                    {row.detail}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-sm text-muted-foreground whitespace-nowrap">
                    {row.statusLabel}
                  </TableCell>
                  <TableCell className="px-3 py-2.5 text-right whitespace-nowrap">
                    <Link
                      to={row.actionTo}
                      className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
                    >
                      {row.actionLabel}
                      {row.actionSrSuffix && <span className="sr-only">{row.actionSrSuffix}</span>}
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {visibleRows.length > 0 && visibleRows.length < counts[effectiveFilter] && (
          <p className="mt-2 px-4 text-xs text-muted-foreground tabular-nums">
            Hiển thị {visibleRows.length}/{counts[effectiveFilter]} mục mới nhất.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
