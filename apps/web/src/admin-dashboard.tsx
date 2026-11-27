import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconArrowUpRight,
  IconBooks,
  IconBuildingBank,
  IconCalendarEvent,
  IconCash,
  IconClipboardText,
  IconClock,
  IconLayoutList,
  IconReceiptRefund,
  IconRefresh,
  IconSchool,
  IconUsers,
} from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Output } from './api';
import { dateKey, calendarDate, fullDay, timeLabel, timeRange } from './dates';
import { historyRange } from './history-data';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { InfoTip } from './components/ui/info-tip';
import { Input } from './components/ui/input';
import { Empty, Field, Heading, LoadState, Notice, TextLink } from './ui';

type Dashboard = Output<'/api/v1/admin/dashboard'>;
const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
const number = new Intl.NumberFormat('vi-VN');
const lessonStatus = { scheduled: 'Đã lên lịch', completed: 'Đã hoàn thành', no_show: 'Vắng mặt' };
const refundStatus = {
  pending: 'Chờ duyệt',
  approved: 'Chờ chi trả',
  reconciliation_required: 'Cần đối soát chi trả',
};

function LessonRows({
  items,
  overdue = false,
}: {
  items: Dashboard['lessons_today']['items'];
  overdue?: boolean;
}) {
  return (
    <ul className="m-0 list-none divide-y divide-border p-0">
      {items.map((lesson) => (
        <li
          key={lesson.id}
          className="flex flex-wrap items-center justify-between gap-2.5 py-3 first:pt-0 last:pb-0"
        >
          <div className="min-w-0">
            <strong className="block truncate text-sm font-semibold text-foreground">
              {lesson.student_name}
            </strong>
            <p className="text-xs text-muted-foreground tabular-nums">
              {overdue && calendarDate(lesson.starts_at) + ' · '}
              {timeRange(lesson.starts_at, lesson.ends_at)} · {lesson.teacher_name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={overdue ? 'warning' : 'secondary'}
              className={cn('pill', overdue && 'pending')}
              icon={
                overdue ? (
                  <IconAlertTriangle size={13} stroke={2} aria-hidden="true" />
                ) : (
                  <IconCalendarEvent size={13} stroke={2} aria-hidden="true" />
                )
              }
            >
              {overdue ? 'Chưa ghi nhận kết quả' : lessonStatus[lesson.status]}
            </Badge>
            <TextLink
              to={
                '/admin/lich-su?ho-so=' +
                lesson.enrollment_id +
                '&loai=lesson&noi-dung=' +
                lesson.id
              }
            >
              Xem buổi học
            </TextLink>
          </div>
        </li>
      ))}
    </ul>
  );
}

function PreviewCount({ count, shown }: { count: number; shown: number }) {
  return count > shown ? (
    <p className="mt-3 text-xs text-muted-foreground tabular-nums">
      Đang hiển thị {shown} trên {number.format(count)} mục.
    </p>
  ) : null;
}

export function AdminDashboard() {
  const [params, setParams] = useSearchParams();
  const [defaultDay] = useState(dateKey);
  const from = params.get('tu') ?? defaultDay.slice(0, 8) + '01',
    to = params.get('den') ?? defaultDay;
  const range = historyRange(from, to, 90);
  const { result, reload } = useLoad(from + ':' + to, (signal) =>
    range.error
      ? Promise.resolve(null)
      : request<Dashboard>('/admin/dashboard?' + new URLSearchParams({ from, to }), { signal }),
  );
  const data = result.state === 'ready' ? result.data : null;

  return (
    <>
      <Heading
        title="Tổng quan trung tâm"
        aside={
          <Button
            type="button"
            variant="outline"
            onClick={reload}
            disabled={result.state === 'loading'}
          >
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            Làm mới
          </Button>
        }
      />

      <Card className="mb-5" aria-labelledby="dashboard-period-title">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-5">
          <div className="flex items-center gap-1.5">
            <h2 id="dashboard-period-title" className="text-sm font-semibold text-foreground">
              Kỳ thu và hoàn tiền
            </h2>
            <Badge variant="outline">UTC+7 · ≤ 90 ngày</Badge>
            <InfoTip label="Giải thích bộ lọc kỳ báo cáo">
              Tính cả ngày đầu và ngày cuối, tối đa 90 ngày theo giờ Việt Nam. Bộ lọc ngày áp dụng
              cho tiền đã thu và tiền đã hoàn.
            </InfoTip>
          </div>
          <form
            key={from + ':' + to}
            className="flex flex-wrap items-end gap-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              const nextFrom = String(fields.get('from'));
              const nextTo = String(fields.get('to'));
              if (nextFrom === from && nextTo === to) reload();
              else setParams({ tu: nextFrom, den: nextTo });
            }}
          >
            <div className="w-40">
              <Field id="dashboard-from" label="Từ ngày">
                <Input id="dashboard-from" name="from" type="date" required defaultValue={from} />
              </Field>
            </div>
            <div className="w-40">
              <Field id="dashboard-to" label="Đến ngày">
                <Input id="dashboard-to" name="to" type="date" required defaultValue={to} />
              </Field>
            </div>
            <Button type="submit">
              Xem theo kỳ
              <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
            </Button>
          </form>
        </CardContent>
      </Card>

      {range.error ? (
        <Notice error>{range.error}</Notice>
      ) : result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        data && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground tabular-nums">
              <IconClock size={14} stroke={1.75} aria-hidden="true" />
              <span>
                Cập nhật {calendarDate(data.as_of)} · {timeLabel(data.as_of)}
              </span>
            </div>

            <div
              className="grid grid-cols-2 gap-3 xl:grid-cols-4"
              role="list"
              aria-label="Quy mô đang hoạt động"
            >
              {(
                [
                  [
                    'Tài khoản học viên',
                    data.counts.active_students,
                    '/admin/tai-khoan?vai-tro=student&trang-thai=active',
                    IconUsers,
                  ],
                  [
                    'Tài khoản giáo viên',
                    data.counts.active_teachers,
                    '/admin/tai-khoan?vai-tro=teacher&trang-thai=active',
                    IconSchool,
                  ],
                  [
                    'Hồ sơ đang học',
                    data.counts.active_enrollments,
                    '/admin/ho-so',
                    IconLayoutList,
                  ],
                  ['Khóa học đang mở', data.counts.active_courses, '/admin/khoa-hoc', IconBooks],
                ] as const
              ).map(([label, value, path, Icon]) => (
                <Card key={label} role="listitem" className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="flex items-center gap-1.5 pt-1 text-xs font-medium text-muted-foreground">
                      <Icon size={15} stroke={1.75} aria-hidden="true" />
                      <span>{label}</span>
                    </span>
                    <Link
                      to={path}
                      aria-label={'Xem danh sách ' + label}
                      className="-mt-1.5 -mr-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <IconArrowUpRight size={16} stroke={1.75} aria-hidden="true" />
                    </Link>
                  </div>
                  <p className="mt-1 text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-3xl">
                    {number.format(value)}
                  </p>
                </Card>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section
                aria-labelledby="dashboard-receipts-title"
                className="flex min-w-0 flex-col justify-between rounded-xl border border-border bg-card p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconCash
                      size={18}
                      stroke={1.75}
                      className="text-muted-foreground"
                      aria-hidden="true"
                    />
                    <h2
                      id="dashboard-receipts-title"
                      className="text-sm font-semibold text-foreground"
                    >
                      Tiền đã thu
                    </h2>
                    <InfoTip label="Cách tính tiền đã thu">
                      Tính theo ngày xác nhận thanh toán, gồm tiền mặt và chuyển khoản.
                    </InfoTip>
                  </div>
                  <Badge variant="outline" className="tabular-nums">
                    {calendarDate(data.from)} – {calendarDate(data.to)}
                  </Badge>
                </div>
                <p className="my-3 text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-3xl">
                  {money.format(data.receipts.amount_vnd)}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <Badge variant="success">{number.format(data.receipts.count)} giao dịch</Badge>
                  <TextLink to="/admin/thanh-toan">Xem thanh toán</TextLink>
                </div>
              </section>

              <section
                aria-labelledby="dashboard-refunds-title"
                className="flex min-w-0 flex-col justify-between rounded-xl border border-border bg-card p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconReceiptRefund
                      size={18}
                      stroke={1.75}
                      className="text-muted-foreground"
                      aria-hidden="true"
                    />
                    <h2
                      id="dashboard-refunds-title"
                      className="text-sm font-semibold text-foreground"
                    >
                      Tiền đã hoàn
                    </h2>
                    <InfoTip label="Cách tính tiền đã hoàn">
                      Tính theo ngày xác nhận chi trả yêu cầu hoàn tiền.
                    </InfoTip>
                  </div>
                  <Badge variant="outline" className="tabular-nums">
                    {calendarDate(data.from)} – {calendarDate(data.to)}
                  </Badge>
                </div>
                <p className="my-3 text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-3xl">
                  {money.format(data.refunds.amount_vnd)}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <Badge variant="secondary">{number.format(data.refunds.count)} yêu cầu</Badge>
                  <TextLink to="/admin/thanh-toan">Xem hoàn tiền theo hồ sơ</TextLink>
                </div>
              </section>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section
                aria-labelledby="dashboard-admissions-title"
                className="rounded-xl border border-border bg-card p-5"
              >
                <div className="mb-3 flex items-center gap-2">
                  <IconClipboardText
                    size={18}
                    stroke={1.75}
                    className="text-muted-foreground"
                    aria-hidden="true"
                  />
                  <h2
                    id="dashboard-admissions-title"
                    className="text-base font-semibold text-foreground"
                  >
                    Hồ sơ đăng ký cần xem
                  </h2>
                </div>
                <ul className="m-0 list-none divide-y divide-border p-0">
                  <li className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0">
                    <div className="flex items-center gap-2">
                      <Badge variant={data.admissions.pending > 0 ? 'warning' : 'secondary'}>
                        {number.format(data.admissions.pending)}
                      </Badge>
                      <strong className="text-sm font-semibold text-foreground">Chờ xem xét</strong>
                    </div>
                    <TextLink to="/admin/dang-ky?trang-thai=pending">Xem hồ sơ chờ</TextLink>
                  </li>
                  <li className="flex flex-wrap items-center justify-between gap-2 py-3 last:pb-0">
                    <div className="flex items-center gap-2">
                      <Badge variant={data.admissions.needs_information > 0 ? 'info' : 'secondary'}>
                        {number.format(data.admissions.needs_information)}
                      </Badge>
                      <strong className="text-sm font-semibold text-foreground">Cần bổ sung</strong>
                    </div>
                    <TextLink to="/admin/dang-ky?trang-thai=needs_information">
                      Xem hồ sơ bổ sung
                    </TextLink>
                  </li>
                </ul>
              </section>

              <section
                aria-labelledby="dashboard-reconciliation-title"
                className="flex flex-col justify-between rounded-xl border border-border bg-card p-5"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <IconBuildingBank
                        size={18}
                        stroke={1.75}
                        className="text-muted-foreground"
                        aria-hidden="true"
                      />
                      <h2
                        id="dashboard-reconciliation-title"
                        className="text-base font-semibold text-foreground tabular-nums"
                      >
                        Chuyển khoản cần rà soát · {number.format(data.bank_exceptions)}
                      </h2>
                    </div>
                    {data.bank_exceptions > 0 && (
                      <Badge
                        variant="warning"
                        icon={<IconAlertTriangle size={13} stroke={2} aria-hidden="true" />}
                      >
                        Cần rà soát
                      </Badge>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Giao dịch ngân hàng chưa tự động khớp lệnh thanh toán.
                  </p>
                </div>
                <div className="mt-4 border-t border-border pt-3">
                  <TextLink to="/admin/thanh-toan/doi-soat">Mở hộp thư đối soát</TextLink>
                </div>
              </section>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section
                aria-labelledby="dashboard-lessons-title"
                className="rounded-xl border border-border bg-card p-5"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id="dashboard-lessons-title"
                    className="text-base font-semibold text-foreground tabular-nums"
                  >
                    Buổi học hôm nay · {number.format(data.lessons_today.count)}
                  </h2>
                  <Badge variant="outline">{fullDay(data.today)}</Badge>
                </div>
                {data.lessons_today.items.length ? (
                  <LessonRows items={data.lessons_today.items} />
                ) : (
                  <Empty>Hôm nay chưa có buổi học.</Empty>
                )}
                <PreviewCount
                  count={data.lessons_today.count}
                  shown={data.lessons_today.items.length}
                />
              </section>

              <section
                aria-labelledby="dashboard-overdue-title"
                className="rounded-xl border border-border bg-card p-5"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <h2
                      id="dashboard-overdue-title"
                      className="text-base font-semibold text-foreground tabular-nums"
                    >
                      Buổi học quá giờ chưa có kết quả · {number.format(data.overdue_lessons.count)}
                    </h2>
                    <InfoTip label="Giải thích buổi học quá giờ">
                      Buổi đã qua giờ kết thúc nhưng vẫn đang lên lịch. Mở chi tiết để kiểm tra và
                      trao đổi với giáo viên phụ trách.
                    </InfoTip>
                  </div>
                </div>
                {data.overdue_lessons.items.length ? (
                  <LessonRows items={data.overdue_lessons.items} overdue />
                ) : (
                  <Empty>Không có buổi học quá giờ chưa ghi nhận kết quả.</Empty>
                )}
                <PreviewCount
                  count={data.overdue_lessons.count}
                  shown={data.overdue_lessons.items.length}
                />
              </section>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section
                aria-labelledby="dashboard-payments-title"
                className="rounded-xl border border-border bg-card p-5"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id="dashboard-payments-title"
                    className="text-base font-semibold text-foreground tabular-nums"
                  >
                    Thanh toán chờ xác nhận · {number.format(data.pending_payments.count)}
                  </h2>
                  <TextLink to="/admin/thanh-toan/cho-xu-ly">Xem toàn bộ hàng đợi học phí</TextLink>
                </div>
                {data.pending_payments.items.length ? (
                  <ul className="m-0 list-none divide-y divide-border p-0">
                    {data.pending_payments.items.map((payment) => (
                      <li
                        key={payment.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <strong className="block truncate text-sm font-semibold text-foreground">
                            {payment.student_name}
                          </strong>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {money.format(payment.amount_vnd)} · {calendarDate(payment.created_at)}
                          </p>
                        </div>
                        <Link
                          className="text-link inline-flex min-h-11 items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline"
                          aria-label={'Xem thanh toán của ' + payment.student_name}
                          to={'/admin/thanh-toan?ho-so=' + payment.enrollment_id}
                        >
                          Xem thanh toán
                          <IconArrowRight size={15} stroke={1.75} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>Không có thanh toán chờ xác nhận.</Empty>
                )}
                <PreviewCount
                  count={data.pending_payments.count}
                  shown={data.pending_payments.items.length}
                />
              </section>

              <section
                aria-labelledby="dashboard-credits-title"
                className="rounded-xl border border-border bg-card p-5"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id="dashboard-credits-title"
                    className="text-base font-semibold text-foreground tabular-nums"
                  >
                    Hồ sơ còn ít buổi · {number.format(data.low_credits.count)}
                  </h2>
                  <Badge variant="outline">≤ 2 buổi còn lại</Badge>
                </div>
                {data.low_credits.items.length ? (
                  <ul className="m-0 list-none divide-y divide-border p-0">
                    {data.low_credits.items.map((enrollment) => (
                      <li
                        key={enrollment.enrollment_id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <strong className="block truncate text-sm font-semibold text-foreground">
                            {enrollment.student_name}
                          </strong>
                          <p className="text-xs text-muted-foreground">{enrollment.course_title}</p>
                          <p className="mt-0.5 text-xs font-medium text-foreground tabular-nums">
                            Còn {enrollment.available} buổi · Đã giữ chỗ {enrollment.reserved} buổi
                          </p>
                        </div>
                        <Link
                          className="text-link inline-flex min-h-11 items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline"
                          aria-label={'Xem hồ sơ của ' + enrollment.student_name}
                          to={'/admin/ho-so?ho-so=' + enrollment.enrollment_id}
                        >
                          Xem hồ sơ
                          <IconArrowRight size={15} stroke={1.75} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>Không có hồ sơ cần bổ sung số buổi.</Empty>
                )}
                <PreviewCount
                  count={data.low_credits.count}
                  shown={data.low_credits.items.length}
                />
              </section>
            </div>

            <section
              aria-labelledby="dashboard-refund-queue-title"
              className="rounded-xl border border-border bg-card p-5"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2
                  id="dashboard-refund-queue-title"
                  className="text-base font-semibold text-foreground tabular-nums"
                >
                  Yêu cầu hoàn tiền cần xử lý · {number.format(data.pending_refunds.count)}
                </h2>
              </div>
              {data.pending_refunds.items.length ? (
                <ul className="m-0 list-none divide-y divide-border p-0">
                  {data.pending_refunds.items.map((refund) => (
                    <li
                      key={refund.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <strong className="block truncate text-sm font-semibold text-foreground">
                          {refund.student_name}
                        </strong>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {money.format(refund.amount_vnd)} · {refundStatus[refund.status]}
                        </p>
                      </div>
                      <TextLink to={'/admin/thanh-toan?ho-so=' + refund.enrollment_id}>
                        Xem hồ sơ hoàn tiền
                      </TextLink>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Không có yêu cầu hoàn tiền đang chờ xử lý.</Empty>
              )}
              <PreviewCount
                count={data.pending_refunds.count}
                shown={data.pending_refunds.items.length}
              />
            </section>
          </div>
        )
      )}
    </>
  );
}
