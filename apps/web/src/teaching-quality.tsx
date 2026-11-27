import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { IconChartBar, IconFilter } from '@tabler/icons-react';
import { collectPages, request, useLoad } from './api';
import type { Output, User } from './api';
import { fullDay, timeLabel } from './dates';
import {
  defaultHistoryRange,
  defaultQualityMonth,
  historyRange,
  qualityMonthRange,
} from './history-data';
import { focusField } from './setup-forms';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { InfoTip } from './components/ui/info-tip';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import {
  Empty,
  Field,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  useFormFocusVisibility,
} from './ui';

type Report = Output<'/api/v1/reports/teaching-quality'>;
type Teacher = Output<'/api/v1/users'>['items'][number];
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });

export function TeachingQuality({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const [defaults] = useState(defaultHistoryRange);
  const [defaultMonth] = useState(() => defaultQualityMonth());
  const admin = user.roles.includes('admin');
  const selected = params.get('giao-vien') ?? (admin ? '' : user.id);
  const from = params.get('tu') ?? defaults.from,
    to = params.get('den') ?? defaults.to;
  const month = params.get('thang') ?? defaultMonth;
  const range = admin ? historyRange(from, to, 90) : qualityMonthRange(month);
  const [values, setValues] = useState({ teacher: selected, from, to, month });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const visibility = useFormFocusVisibility();
  const target = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);
  const teachers = useLoad(user.id + ':quality-teachers', (signal) =>
    admin ? collectPages<Teacher>('/users', { role: 'teacher' }, signal) : Promise.resolve([user]),
  );
  const { result, reload } = useLoad(
    user.id + ':quality:' + selected + ':' + (admin ? from + ':' + to : month),
    async (signal) => {
      if (!selected || range.error || !range.from || !range.to) return null;
      const query = new URLSearchParams({ teacher_id: selected, from: range.from, to: range.to });
      return request<Report>('/reports/teaching-quality?' + query, { signal });
    },
  );
  useEffect(() => {
    setValues({ teacher: selected, from, to, month });
  }, [selected, from, to, month]);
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
    <>
      <Heading
        title="Chất lượng giảng dạy"
        hint={
          admin
            ? 'Tối đa 90 ngày, tính cả ngày bắt đầu và kết thúc theo giờ Việt Nam.'
            : 'Giáo viên xem từng tháng dương lịch UTC sau khi kết thúc tháng hơn 30 ngày. Số liệu phản hồi hiển thị khi có ít nhất 3 học viên khác nhau gửi phản hồi.'
        }
      />
      <Card aria-label="Bộ lọc báo cáo">
        <CardContent className="pt-5">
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
              className="grid grid-cols-1 items-end gap-3 md:flex md:flex-wrap"
              {...visibility}
              onSubmit={(event) => {
                event.preventDefault();
                const invalid: Record<string, string> = {};
                if (admin) {
                  const checked = historyRange(values.from, values.to, 90);
                  if (!values.teacher) invalid.teacher = 'Chọn giáo viên để xem báo cáo.';
                  if (!values.from) invalid.from = 'Chọn ngày bắt đầu.';
                  if (!values.to) invalid.to = 'Chọn ngày kết thúc.';
                  else if (checked.error && !invalid.from) invalid.to = checked.error;
                } else {
                  const checked = qualityMonthRange(values.month);
                  if (!values.month.trim()) invalid.month = 'Chọn tháng cần xem báo cáo.';
                  else if (checked.error) invalid.month = checked.error;
                }
                setErrors(invalid);
                focusField('quality-', invalid);
                if (Object.keys(invalid).length) return;
                returnFocus.current = true;
                if (admin) {
                  const next = { 'giao-vien': values.teacher, tu: values.from, den: values.to };
                  if (values.teacher === selected && values.from === from && values.to === to)
                    reload();
                  else setParams(next);
                } else {
                  const next = {
                    'giao-vien': values.teacher || user.id,
                    thang: values.month.trim(),
                  };
                  if (values.teacher === selected && values.month.trim() === month) reload();
                  else setParams(next);
                }
              }}
            >
              {admin && (
                <div className="w-full min-w-0 md:min-w-[200px] md:flex-1">
                  <Field id="quality-teacher" label="Giáo viên" error={errors.teacher}>
                    <NativeSelect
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
                    </NativeSelect>
                  </Field>
                </div>
              )}
              {admin ? (
                (['from', 'to'] as const).map((name) => (
                  <div key={name} className="w-full min-w-0 md:min-w-[150px] md:flex-1">
                    <Field
                      id={'quality-' + name}
                      label={name === 'from' ? 'Từ ngày' : 'Đến ngày'}
                      error={errors[name]}
                    >
                      <Input
                        id={'quality-' + name}
                        type="date"
                        className="min-w-0"
                        value={values[name]}
                        onChange={(event) => setValues({ ...values, [name]: event.target.value })}
                        aria-invalid={Boolean(errors[name])}
                        aria-describedby={errors[name] ? 'quality-' + name + '-error' : undefined}
                      />
                    </Field>
                  </div>
                ))
              ) : (
                <div className="w-full min-w-0 md:max-w-xs md:flex-1">
                  <Field
                    id="quality-month"
                    label="Tháng (UTC)"
                    help={
                      /^\d{4}-\d{2}$/.test(values.month)
                        ? `Tháng ${values.month.slice(5, 7)}/${values.month.slice(0, 4)} (UTC)`
                        : undefined
                    }
                    error={errors.month}
                  >
                    <Input
                      id="quality-month"
                      type="month"
                      className="min-w-0"
                      value={values.month}
                      onChange={(event) => setValues({ ...values, month: event.target.value })}
                      aria-invalid={Boolean(errors.month)}
                      aria-describedby={errors.month ? 'quality-month-error' : undefined}
                    />
                  </Field>
                </div>
              )}
              <Button type="submit" disabled={result.state === 'loading'}>
                <IconFilter data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                {result.state === 'loading' ? 'Đang tải…' : 'Xem báo cáo'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card className="mt-5" aria-labelledby="quality-result-title" {...visibility}>
        <CardHeader className="items-center">
          <div className="flex items-center gap-2">
            <IconChartBar
              size={18}
              stroke={1.75}
              className="text-muted-foreground"
              aria-hidden="true"
            />
            <CardTitle id="quality-result-title" ref={target} tabIndex={-1}>
              Kết quả báo cáo
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          {range.error ? (
            <Empty>{range.error}</Empty>
          ) : !selected ? (
            <Empty>Chọn giáo viên và khoảng ngày để xem báo cáo.</Empty>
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
            result.data && (
              <ReportContent report={result.data} name={chosen?.display_name} admin={admin} />
            )
          )}
        </CardContent>
      </Card>
    </>
  );
}

function ReportContent({
  report,
  name,
  admin,
}: {
  report: Report;
  name: string | undefined;
  admin: boolean;
}) {
  const ended = Object.values(report.lessons).some((value) => value > 0);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          {name && <h3 className="text-base font-semibold text-foreground">{name}</h3>}
          <p className="text-xs text-muted-foreground tabular-nums">
            {admin ? (
              <>
                Từ {fullDay(report.from)} đến{' '}
                {fullDay(new Date(Date.parse(report.to) - 1).toISOString())} · Giờ Việt Nam
              </>
            ) : (
              <>
                Tháng {report.from.slice(5, 7)}/{report.from.slice(0, 4)} · UTC
              </>
            )}
          </p>
        </div>
        <div className="flex min-w-0 items-center gap-1.5">
          <p className="text-xs text-muted-foreground tabular-nums">
            Số liệu tính đến {fullDay(report.as_of)} · {timeLabel(report.as_of)} · Giờ Việt Nam.
          </p>
          <InfoTip label="Quy tắc tính số liệu">
            Chỉ tính buổi có giờ bắt đầu{' '}
            {admin ? 'trong khoảng ngày đã chọn (giờ Việt Nam)' : 'trong tháng đã chọn (giờ UTC)'}{' '}
            và đã đến giờ kết thúc tại thời điểm tính số liệu.
          </InfoTip>
        </div>
      </div>

      {!ended && <Empty>Chưa có buổi học đã đến giờ kết thúc trong khoảng này.</Empty>}

      <dl className="quality-stats grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ['completed', 'Buổi đã học'],
            ['no_show', 'Buổi vắng'],
            ['cancelled', 'Buổi đã hủy'],
            ['pending_overdue', 'Chưa ghi nhận kết quả'],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="rounded-xl border border-border bg-muted/30 p-4">
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
              {number.format(report.lessons[key])}
            </dd>
          </div>
        ))}
      </dl>

      <dl className="quality-stats grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <dt className="text-xs font-medium text-muted-foreground">Tỷ lệ buổi đã học</dt>
          <dd className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
            {report.completion_rate === null
              ? 'Chưa có dữ liệu'
              : percent.format(report.completion_rate)}
          </dd>
        </div>
        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <dt className="text-xs font-medium text-muted-foreground">Phản hồi đã nhận</dt>
          <dd className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
            {report.feedback_count === null
              ? 'Ẩn (chưa đủ ' + report.minimum_feedback_count + ' học viên)'
              : number.format(report.feedback_count)}
          </dd>
        </div>
        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <dt className="text-xs font-medium text-muted-foreground">Tỷ lệ phản hồi</dt>
          <dd className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
            {report.feedback_rate === null
              ? 'Chưa có dữ liệu'
              : percent.format(report.feedback_rate)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <h3 className="text-sm font-semibold text-foreground">Điểm phản hồi trung bình</h3>
        {report.insufficient_data ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            Chưa đủ phản hồi để hiển thị điểm trung bình. Cần ít nhất{' '}
            {report.minimum_feedback_count}{' '}
            {admin
              ? 'phản hồi trong khoảng đã chọn.'
              : 'học viên khác nhau gửi phản hồi trong tháng.'}
          </p>
        ) : (
          <dl className="quality-stats grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-muted/30 p-4">
              <dt className="text-xs font-medium text-muted-foreground">Mức độ hài lòng</dt>
              <dd className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
                {report.average_satisfaction === null
                  ? 'Chưa có dữ liệu'
                  : number.format(report.average_satisfaction) + ' / 5'}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-4">
              <dt className="text-xs font-medium text-muted-foreground">
                Mức độ phù hợp của nội dung
              </dt>
              <dd className="mt-1.5 text-2xl font-bold text-foreground tabular-nums">
                {report.average_content_fit === null
                  ? 'Chưa có dữ liệu'
                  : number.format(report.average_content_fit) + ' / 5'}
              </dd>
            </div>
          </dl>
        )}
      </div>
    </div>
  );
}
