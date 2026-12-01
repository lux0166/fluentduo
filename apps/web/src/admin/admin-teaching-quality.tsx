import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  IconCalendarOff,
  IconCheck,
  IconClockExclamation,
  IconInfoCircle,
  IconSearch,
  IconUserOff,
} from '@tabler/icons-react';
import { collectPages, request, useLoad } from '../api';
import type { Output, User } from '../api';
import { fullDay, timeLabel } from '../dates';
import { defaultHistoryRange, historyRange } from '../history-data';
import { focusField } from '../setup-forms';
import { keepFocusedControlVisible, LoadState, useFormFocusVisibility } from '../ui';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/admin/ui/tabs';
import { AdminQualityInboxTab, AdminQualityOverviewTab } from './admin-quality-tabs';
import { resolveAdminQualityTab } from './admin-quality-tab';
import { AdminSelect } from './admin-select';

type Report = Output<'/api/v1/reports/teaching-quality'>;
type Teacher = Output<'/api/v1/users'>['items'][number];

const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat('vi-VN', {
  style: 'percent',
  maximumFractionDigits: 1,
});

const LESSON_STAT_ITEMS = [
  { key: 'completed', label: 'Buổi đã học', icon: IconCheck, note: undefined },
  { key: 'no_show', label: 'Buổi vắng', icon: IconUserOff, note: undefined },
  { key: 'cancelled', label: 'Buổi đã hủy', icon: IconCalendarOff, note: undefined },
  {
    key: 'pending_overdue',
    label: 'Chưa ghi nhận kết quả',
    icon: IconClockExclamation,
    note: 'Đã đến giờ kết thúc, chưa ghi nhận đã học hoặc vắng.',
  },
] as const;

/** Admin-only Teaching Quality report view (/admin/chat-luong). */
export function AdminTeachingQuality({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const [defaults] = useState(defaultHistoryRange);
  const activeTab = resolveAdminQualityTab(params.get('tab'));
  const selected = params.get('giao-vien') ?? '';
  const from = params.get('tu') ?? defaults.from;
  const to = params.get('den') ?? defaults.to;
  const range = historyRange(from, to, 90);
  const [values, setValues] = useState({ teacher: selected, from, to });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const visibility = useFormFocusVisibility();
  const target = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);

  const teachers = useLoad(user.id + ':admin:quality-teachers', (signal) =>
    collectPages<Teacher>('/users', { role: 'teacher' }, signal),
  );
  const { result, reload } = useLoad(
    user.id + ':admin:quality:' + selected + ':' + from + ':' + to,
    async (signal) => {
      if (!selected || range.error || !range.from || !range.to) return null;
      const query = new URLSearchParams({
        teacher_id: selected,
        from: range.from,
        to: range.to,
        role: 'admin',
      });
      return request<Report>('/reports/teaching-quality?' + query, { signal });
    },
  );

  useEffect(() => {
    setValues({ teacher: selected, from, to });
  }, [selected, from, to]);

  useEffect(() => {
    if (returnFocus.current && result.state !== 'loading') {
      target.current?.focus();
      if (target.current) keepFocusedControlVisible(target.current);
      returnFocus.current = false;
    }
  }, [result.state]);

  const chosen =
    teachers.result.state === 'ready'
      ? teachers.result.data.find((row) => row.id === selected)
      : undefined;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Chất lượng giảng dạy</h1>
          <p className="text-sm text-muted-foreground">
            Xem kết quả buổi học, so sánh đội ngũ giảng viên và phản hồi sau buổi học.
          </p>
        </div>
        <Tabs
          value={activeTab}
          onValueChange={(next) => {
            const updated = new URLSearchParams(params);
            updated.set('tab', next);
            setParams(updated);
          }}
        >
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="teacher">Theo giảng viên</TabsTrigger>
            <TabsTrigger value="overview">So sánh đội ngũ</TabsTrigger>
            <TabsTrigger value="inbox">Hộp thư phản hồi</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {activeTab === 'overview' ? (
        <AdminQualityOverviewTab
          from={from}
          to={to}
          onSelectTeacher={(teacherId) =>
            setParams({ tab: 'teacher', 'giao-vien': teacherId, tu: from, den: to })
          }
        />
      ) : activeTab === 'inbox' ? (
        <AdminQualityInboxTab />
      ) : (
        <>
          <Card aria-label="Bộ lọc báo cáo" className="gap-4 py-4">
            <CardContent className="px-4">
              {teachers.result.state !== 'ready' ? (
                <LoadState
                  {...(teachers.result.state === 'error' && {
                    message: teachers.result.message,
                    retry: teachers.reload,
                  })}
                />
              ) : (
                <form
                  noValidate
                  {...visibility}
                  className="flex flex-col gap-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const invalid: Record<string, string> = {};
                    const checked = historyRange(values.from, values.to, 90);
                    if (!values.teacher) invalid.teacher = 'Chọn giáo viên để xem báo cáo.';
                    if (!values.from) invalid.from = 'Chọn ngày bắt đầu.';
                    if (!values.to) invalid.to = 'Chọn ngày kết thúc.';
                    else if (checked.error && !invalid.from) invalid.to = checked.error;

                    setErrors(invalid);
                    focusField('quality-', invalid);
                    if (Object.keys(invalid).length) return;

                    returnFocus.current = true;
                    const next = { 'giao-vien': values.teacher, tu: values.from, den: values.to };
                    if (values.teacher === selected && values.from === from && values.to === to) {
                      reload();
                    } else {
                      setParams(next);
                    }
                  }}
                >
                  <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
                      <Label
                        htmlFor="quality-teacher"
                        className="text-xs font-medium text-muted-foreground"
                      >
                        Giáo viên
                      </Label>
                      <AdminSelect
                        id="quality-teacher"
                        value={values.teacher}
                        onChange={(event) => setValues({ ...values, teacher: event.target.value })}
                        aria-invalid={Boolean(errors.teacher)}
                        aria-describedby={errors.teacher ? 'quality-teacher-error' : undefined}
                      >
                        <option value="">Chọn giáo viên</option>
                        {values.teacher &&
                          !teachers.result.data.some((row) => row.id === values.teacher) && (
                            <option value={values.teacher}>Giáo viên trong đường dẫn</option>
                          )}
                        {teachers.result.data.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.display_name}
                            {row.status === 'blocked' ? ' · Tài khoản đã khóa' : ''}
                          </option>
                        ))}
                      </AdminSelect>
                      {errors.teacher && (
                        <p
                          id="quality-teacher-error"
                          role="alert"
                          className="text-xs text-destructive"
                        >
                          {errors.teacher}
                        </p>
                      )}
                    </div>

                    {(['from', 'to'] as const).map((name) => (
                      <div key={name} className="flex min-w-0 flex-col gap-1.5">
                        <Label
                          htmlFor={'quality-' + name}
                          className="text-xs font-medium text-muted-foreground"
                        >
                          {name === 'from' ? 'Từ ngày' : 'Đến ngày'}
                        </Label>
                        <Input
                          id={'quality-' + name}
                          type="date"
                          value={values[name]}
                          onChange={(event) => setValues({ ...values, [name]: event.target.value })}
                          aria-invalid={Boolean(errors[name])}
                          aria-describedby={errors[name] ? 'quality-' + name + '-error' : undefined}
                        />
                        {errors[name] && (
                          <p
                            id={'quality-' + name + '-error'}
                            role="alert"
                            className="text-xs text-destructive"
                          >
                            {errors[name]}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-muted-foreground">
                      Tối đa 90 ngày, tính cả ngày bắt đầu và kết thúc. Giờ Việt Nam.
                    </p>
                    <Button type="submit" size="sm" disabled={result.state === 'loading'}>
                      <IconSearch data-icon="inline-start" />
                      {result.state === 'loading' ? 'Đang tải…' : 'Xem báo cáo'}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          <section
            aria-labelledby="quality-result-title"
            className="flex flex-col gap-4"
            {...visibility}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="quality-result-title"
                ref={target}
                tabIndex={-1}
                className="text-lg font-semibold tracking-tight outline-none"
              >
                Kết quả báo cáo
              </h2>
            </div>

            {range.error ? (
              <Empty className="border bg-card py-10">
                <EmptyHeader>
                  <EmptyTitle className="text-base font-medium">Khoảng ngày chưa hợp lệ</EmptyTitle>
                  <EmptyDescription>{range.error}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : !selected ? (
              <Empty className="border bg-card py-10">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <IconSearch />
                  </EmptyMedia>
                  <EmptyTitle className="text-base font-medium">Chưa chọn báo cáo</EmptyTitle>
                  <EmptyDescription>Chọn giáo viên và khoảng ngày để xem báo cáo.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : result.state !== 'ready' ? (
              <LoadState
                {...(result.state === 'error' && {
                  message: result.message,
                  retry: () => {
                    returnFocus.current = true;
                    reload();
                  },
                })}
              />
            ) : (
              result.data && <ReportContent report={result.data} name={chosen?.display_name} />
            )}
          </section>
        </>
      )}
    </div>
  );
}

function ReportContent({ report, name }: { report: Report; name: string | undefined }) {
  const [detailOpen, setDetailOpen] = useState(false);
  const ended = Object.values(report.lessons).some((value) => value > 0);
  const periodLabel = `Từ ${fullDay(report.from)} đến ${fullDay(
    new Date(Date.parse(report.to) - 1).toISOString(),
  )} · Giờ Việt Nam`;
  const asOfLabel = `Số liệu tính đến ${fullDay(report.as_of)} · ${timeLabel(
    report.as_of,
  )} · Giờ Việt Nam.`;

  const completionText =
    report.completion_rate === null
      ? 'Chưa có dữ liệu'
      : percentFormat.format(report.completion_rate);
  const feedbackCountText =
    report.feedback_count === null
      ? 'Ẩn (chưa đủ ' + report.minimum_feedback_count + ' học viên)'
      : numberFormat.format(report.feedback_count);
  const feedbackRateText =
    report.feedback_rate === null ? 'Chưa có dữ liệu' : percentFormat.format(report.feedback_rate);
  const satisfactionText =
    report.average_satisfaction === null
      ? 'Chưa có dữ liệu'
      : numberFormat.format(report.average_satisfaction) + ' / 5';
  const contentFitText =
    report.average_content_fit === null
      ? 'Chưa có dữ liệu'
      : numberFormat.format(report.average_content_fit) + ' / 5';

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3 py-4">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 px-4 pb-0">
          <div className="flex min-w-0 flex-col gap-1">
            {name && <CardTitle className="text-base font-semibold">{name}</CardTitle>}
            <p className="text-sm text-foreground">{periodLabel}</p>
            <p className="text-xs text-muted-foreground">{asOfLabel}</p>
            <p className="text-xs text-muted-foreground">
              Chỉ tính buổi có giờ bắt đầu trong khoảng ngày đã chọn (giờ Việt Nam) và đã đến giờ
              kết thúc tại thời điểm tính số liệu.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setDetailOpen(true)}>
            <IconInfoCircle data-icon="inline-start" />
            Xem chi tiết
          </Button>
        </CardHeader>
        {!ended && (
          <CardContent className="px-4 pt-1">
            <Alert>
              <AlertDescription>
                Chưa có buổi học đã đến giờ kết thúc trong khoảng này.
              </AlertDescription>
            </Alert>
          </CardContent>
        )}
      </Card>

      <dl className="quality-stats grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {LESSON_STAT_ITEMS.map(({ key, label, icon: Icon, note }) => (
          <div
            key={key}
            className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {label}
              </dt>
              <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Icon className="size-4" />
              </span>
            </div>
            <dd className="text-2xl font-semibold tracking-tight tabular-nums">
              {numberFormat.format(report.lessons[key])}
            </dd>
            {note && <p className="text-xs text-muted-foreground">{note}</p>}
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="gap-4 py-4">
          <CardHeader className="border-b px-4 pb-4">
            <CardTitle className="text-base font-semibold">
              Tỷ lệ hoàn thành &amp; phản hồi
            </CardTitle>
            <CardDescription className="text-xs">
              Tổng hợp tỷ lệ buổi đã học và phản hồi từ học viên.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4">
            <dl className="quality-stats grid gap-3 sm:grid-cols-3">
              <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/40 p-3">
                <dt className="text-xs font-medium text-muted-foreground">Tỷ lệ buổi đã học</dt>
                <dd className="text-lg font-semibold tracking-tight tabular-nums">
                  {completionText}
                </dd>
                <p className="text-xs text-muted-foreground">
                  Tính trên các buổi đã học, vắng và đã hủy.
                </p>
              </div>
              <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/40 p-3">
                <dt className="text-xs font-medium text-muted-foreground">Phản hồi đã nhận</dt>
                <dd className="text-lg font-semibold tracking-tight tabular-nums">
                  {feedbackCountText}
                </dd>
              </div>
              <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/40 p-3">
                <dt className="text-xs font-medium text-muted-foreground">Tỷ lệ phản hồi</dt>
                <dd className="text-lg font-semibold tracking-tight tabular-nums">
                  {feedbackRateText}
                </dd>
                <p className="text-xs text-muted-foreground">Trong các buổi đã học.</p>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card className="gap-4 py-4">
          <CardHeader className="border-b px-4 pb-4">
            <h3 className="text-base font-semibold leading-none">Điểm phản hồi trung bình</h3>
            <CardDescription className="text-xs">
              Thang điểm đánh giá của học viên sau buổi học.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4">
            {report.insufficient_data ? (
              <Alert>
                <AlertDescription>
                  Chưa đủ phản hồi để hiển thị điểm trung bình. Cần ít nhất{' '}
                  {report.minimum_feedback_count} phản hồi trong khoảng đã chọn.
                </AlertDescription>
              </Alert>
            ) : (
              <dl className="quality-stats grid gap-3 sm:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/40 p-3">
                  <dt className="text-xs font-medium text-muted-foreground">Mức độ hài lòng</dt>
                  <dd className="text-xl font-semibold tracking-tight tabular-nums">
                    {satisfactionText}
                  </dd>
                </div>
                <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/40 p-3">
                  <dt className="text-xs font-medium text-muted-foreground">
                    Mức độ phù hợp của nội dung
                  </dt>
                  <dd className="text-xl font-semibold tracking-tight tabular-nums">
                    {contentFitText}
                  </dd>
                </div>
              </dl>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b px-4 py-4">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="text-base font-semibold">Bảng tổng hợp chỉ số</CardTitle>
            <CardDescription className="text-xs">
              Đối chiếu nhanh các chỉ số trong kỳ báo cáo.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => setDetailOpen(true)}>
            Xem nội dung liên quan
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Chỉ số</TableHead>
                <TableHead>Giá trị</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead>Ghi chú</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">Tỷ lệ buổi đã học (chung)</TableCell>
                <TableCell className="tabular-nums">{completionText}</TableCell>
                <TableCell>
                  <Badge variant={report.completion_rate !== null ? 'success' : 'secondary'}>
                    {report.completion_rate !== null ? 'Có dữ liệu' : 'Chưa có dữ liệu'}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  Tính trên buổi đã học, vắng và toàn bộ buổi đã hủy (
                  {numberFormat.format(report.student_cancelled ?? 0)} buổi do học viên hủy).
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Tỷ lệ hoàn thành GV</TableCell>
                <TableCell className="tabular-nums">
                  {report.teacher_completion_rate == null
                    ? 'Chưa có dữ liệu'
                    : percentFormat.format(report.teacher_completion_rate)}
                </TableCell>
                <TableCell>
                  <Badge variant={report.teacher_completion_rate != null ? 'success' : 'secondary'}>
                    {report.teacher_completion_rate != null ? 'Có dữ liệu' : 'Chưa có dữ liệu'}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  Loại trừ các buổi do học viên chủ động hủy khỏi mẫu số của giảng viên.
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Phản hồi đã nhận</TableCell>
                <TableCell className="tabular-nums">{feedbackCountText}</TableCell>
                <TableCell>
                  <Badge variant={report.insufficient_data ? 'warning' : 'info'}>
                    {report.insufficient_data ? 'Chưa đủ ngưỡng' : 'Đủ ngưỡng'}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  Ngưỡng tối thiểu {report.minimum_feedback_count} phản hồi.
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Chưa ghi nhận kết quả</TableCell>
                <TableCell className="tabular-nums">
                  {numberFormat.format(report.lessons.pending_overdue)}
                </TableCell>
                <TableCell>
                  <Badge variant={report.lessons.pending_overdue > 0 ? 'warning' : 'success'}>
                    {report.lessons.pending_overdue > 0 ? 'Cần nhắc' : 'Đầy đủ'}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  Buổi đã quá giờ kết thúc nhưng chưa cập nhật.
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Nội dung liên quan</DialogTitle>
            <DialogDescription>
              Thông tin chi tiết về phạm vi và ngưỡng thống kê của báo cáo.
            </DialogDescription>
          </DialogHeader>

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            {name && (
              <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3">
                <dt className="text-xs text-muted-foreground">Giáo viên</dt>
                <dd className="font-medium text-foreground">{name}</dd>
              </div>
            )}
            <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3">
              <dt className="text-xs text-muted-foreground">Ngưỡng điểm trung bình</dt>
              <dd className="tabular-nums">{report.minimum_feedback_count} phản hồi</dd>
            </div>
            <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3 sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Khoảng thời gian</dt>
              <dd>{periodLabel}</dd>
            </div>
            <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3 sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Mốc dữ liệu</dt>
              <dd>{asOfLabel}</dd>
            </div>
          </dl>

          <DialogFooter showCloseButton />
        </DialogContent>
      </Dialog>
    </div>
  );
}
