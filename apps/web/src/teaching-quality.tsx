import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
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
import { TeacherMonthlySummary } from './teacher-monthly-summary';
import {
  Empty,
  Field,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  useFormFocusVisibility,
} from './ui';
import './quality.css';

type Report = Output<'/api/v1/reports/teaching-quality'>;
type QualityPulse = Output<'/api/v1/teacher/quality-pulse'>;
type Teacher = Output<'/api/v1/users'>['items'][number];
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });

function TeacherQualityPulseCard({ userId }: { userId: string }) {
  const pulse = useLoad(`teacher:quality-pulse:${userId}`, (signal) =>
    request<QualityPulse>('/teacher/quality-pulse', { signal }),
  );
  const data = pulse.result.state === 'ready' ? pulse.result.data : null;

  return (
    <section
      className="panel section-gap"
      aria-labelledby="quality-pulse-title"
      data-testid="teacher-quality-pulse"
    >
      <div className="panel-heading">
        <div>
          <h2 id="quality-pulse-title">Nhịp độ hài lòng 30 ngày (ẩn danh)</h2>
          <p className="muted">
            Tổng hợp trượt 30 ngày gần nhất; chỉ hiển thị điểm khi đạt tối thiểu 5 phản hồi từ ít
            nhất 3 học viên khác nhau và không bao giờ lộ tên hay nhận xét riêng lẻ.
          </p>
        </div>
      </div>
      {pulse.result.state !== 'ready' ? (
        <LoadState
          {...(pulse.result.state === 'error' && {
            message: pulse.result.message,
            retry: pulse.reload,
          })}
        />
      ) : (
        data &&
        (data.insufficient_data ? (
          <p className="quality-info">
            Chưa đủ ngưỡng ẩn danh để hiển thị điểm 30 ngày (cần ít nhất{' '}
            {data.minimum_feedback_count} phản hồi từ tối thiểu {data.minimum_distinct_students} học
            viên khác nhau). Tỷ lệ hoàn thành hiện tại:{' '}
            {data.teacher_completion_rate === null
              ? 'Chưa có dữ liệu'
              : percent.format(data.teacher_completion_rate)}
            .
          </p>
        ) : (
          <dl className="quality-stats">
            <div>
              <dt>Mức độ hài lòng (30 ngày)</dt>
              <dd>
                {data.average_satisfaction === null
                  ? 'Chưa có dữ liệu'
                  : number.format(data.average_satisfaction) + ' / 5'}
              </dd>
            </div>
            <div>
              <dt>Phù hợp nội dung (30 ngày)</dt>
              <dd>
                {data.average_content_fit === null
                  ? 'Chưa có dữ liệu'
                  : number.format(data.average_content_fit) + ' / 5'}
              </dd>
            </div>
            <div>
              <dt>Số phản hồi ẩn danh</dt>
              <dd>{data.feedback_count === null ? '—' : number.format(data.feedback_count)}</dd>
            </div>
            <div>
              <dt>Tỷ lệ hoàn thành dạy</dt>
              <dd>
                {data.teacher_completion_rate === null
                  ? 'Chưa có dữ liệu'
                  : percent.format(data.teacher_completion_rate)}
              </dd>
            </div>
          </dl>
        ))
      )}
    </section>
  );
}
export function TeachingQuality({ user, role }: { user: User; role?: 'admin' | 'teacher' }) {
  const [params, setParams] = useSearchParams();
  const [defaults] = useState(defaultHistoryRange);
  const [defaultMonth] = useState(() => defaultQualityMonth());
  const admin = (role ?? (user.roles.includes('admin') ? 'admin' : 'teacher')) === 'admin';
  const scopeRole = admin ? 'admin' : 'teacher';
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
  const teachers = useLoad(user.id + ':' + scopeRole + ':quality-teachers', (signal) =>
    admin ? collectPages<Teacher>('/users', { role: 'teacher' }, signal) : Promise.resolve([user]),
  );
  const { result, reload } = useLoad(
    user.id + ':' + scopeRole + ':quality:' + selected + ':' + (admin ? from + ':' + to : month),
    async (signal) => {
      if (!selected || range.error || !range.from || !range.to) return null;
      const query = new URLSearchParams({
        teacher_id: selected,
        from: range.from,
        to: range.to,
        role: scopeRole,
      });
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
        description={
          admin
            ? 'Xem kết quả buổi học và phản hồi theo giáo viên, trong khoảng ngày bạn chọn.'
            : 'Xem kết quả buổi học và phản hồi theo tháng dương lịch UTC đã chốt (sau khi kết thúc tháng hơn 30 ngày).'
        }
      />
      {!admin && (
        <>
          <TeacherMonthlySummary />
          <TeacherQualityPulseCard userId={user.id} />
          <div
            className="quality-section-boundary"
            role="separator"
            aria-label="Chất lượng giảng dạy đã chốt"
          >
            <span>Chất lượng giảng dạy (tháng UTC đã chốt &gt; 30 ngày · từ 3 học viên)</span>
          </div>
        </>
      )}
      <section className="panel" aria-label="Bộ lọc báo cáo">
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
                const next = { 'giao-vien': values.teacher || user.id, thang: values.month.trim() };
                if (values.teacher === selected && values.month.trim() === month) reload();
                else setParams(next);
              }
            }}
          >
            <div className="quality-filters">
              {admin && (
                <Field id="quality-teacher" label="Giáo viên" error={errors.teacher}>
                  <select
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
                  </select>
                </Field>
              )}
              {admin ? (
                (['from', 'to'] as const).map((name) => (
                  <Field
                    key={name}
                    id={'quality-' + name}
                    label={name === 'from' ? 'Từ ngày' : 'Đến ngày'}
                    error={errors[name]}
                  >
                    <input
                      id={'quality-' + name}
                      type="date"
                      value={values[name]}
                      onChange={(event) => setValues({ ...values, [name]: event.target.value })}
                      aria-invalid={Boolean(errors[name])}
                      aria-describedby={errors[name] ? 'quality-' + name + '-error' : undefined}
                    />
                  </Field>
                ))
              ) : (
                <Field
                  id="quality-month"
                  label="Tháng (UTC)"
                  help={
                    /^\d{4}-\d{2}$/.test(values.month)
                      ? `Đang chọn: Tháng ${values.month.slice(5, 7)}/${values.month.slice(0, 4)} (UTC)`
                      : undefined
                  }
                  error={errors.month}
                >
                  <input
                    id="quality-month"
                    type="month"
                    value={values.month}
                    onChange={(event) => setValues({ ...values, month: event.target.value })}
                    aria-invalid={Boolean(errors.month)}
                    aria-describedby={errors.month ? 'quality-month-error' : undefined}
                  />
                </Field>
              )}
            </div>
            <p className="muted">
              {admin
                ? 'Tối đa 90 ngày, tính cả ngày bắt đầu và kết thúc. Giờ Việt Nam.'
                : 'Giáo viên xem từng tháng dương lịch UTC sau khi kết thúc tháng hơn 30 ngày. Số liệu phản hồi hiển thị khi có ít nhất 3 học viên khác nhau gửi phản hồi.'}
            </p>
            <div className="form-actions">
              <button className="button primary" disabled={result.state === 'loading'}>
                {result.state === 'loading' ? 'Đang tải…' : 'Xem báo cáo'}
              </button>
            </div>
          </form>
        )}
      </section>
      <section
        className="panel section-gap quality-report"
        aria-labelledby="quality-result-title"
        {...visibility}
      >
        <div className="panel-heading">
          <h2 id="quality-result-title" ref={target} tabIndex={-1}>
            Kết quả báo cáo
          </h2>
        </div>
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
      </section>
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
    <>
      {name && <h3>{name}</h3>}
      <p className="muted">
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
      <p className="muted">
        Số liệu tính đến {fullDay(report.as_of)} · {timeLabel(report.as_of)} · Giờ Việt Nam.
      </p>
      <p className="muted">
        Chỉ tính buổi có giờ bắt đầu{' '}
        {admin ? 'trong khoảng ngày đã chọn (giờ Việt Nam)' : 'trong tháng đã chọn (giờ UTC)'} và đã
        đến giờ kết thúc tại thời điểm tính số liệu.
      </p>
      {!ended && <Empty>Chưa có buổi học đã đến giờ kết thúc trong khoảng này.</Empty>}
      <dl className="quality-stats quality-counts">
        {(
          [
            ['completed', 'Buổi đã học'],
            ['no_show', 'Buổi vắng'],
            ['cancelled', 'Buổi đã hủy'],
            ['pending_overdue', 'Chưa ghi nhận kết quả'],
          ] as const
        ).map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{number.format(report.lessons[key])}</dd>
            {key === 'pending_overdue' && (
              <p>Đã đến giờ kết thúc, chưa ghi nhận đã học hoặc vắng.</p>
            )}
          </div>
        ))}
      </dl>
      <dl className="quality-stats quality-ratios">
        <div>
          <dt>Tỷ lệ buổi đã học</dt>
          <dd>
            {report.completion_rate === null
              ? 'Chưa có dữ liệu'
              : percent.format(report.completion_rate)}
          </dd>
          <p>Tính trên các buổi đã học, vắng và đã hủy.</p>
        </div>
        <div>
          <dt>Phản hồi đã nhận</dt>
          <dd>
            {report.feedback_count === null
              ? 'Ẩn (chưa đủ ' + report.minimum_feedback_count + ' học viên)'
              : number.format(report.feedback_count)}
          </dd>
        </div>
        <div>
          <dt>Tỷ lệ phản hồi</dt>
          <dd>
            {report.feedback_rate === null
              ? 'Chưa có dữ liệu'
              : percent.format(report.feedback_rate)}
          </dd>
          <p>Trong các buổi đã học.</p>
        </div>
      </dl>
      <h3>Điểm phản hồi trung bình</h3>
      {report.insufficient_data ? (
        <p className="quality-info">
          Chưa đủ phản hồi để hiển thị điểm trung bình. Cần ít nhất {report.minimum_feedback_count}{' '}
          {admin
            ? 'phản hồi trong khoảng đã chọn.'
            : 'học viên khác nhau gửi phản hồi trong tháng.'}
        </p>
      ) : (
        <dl className="quality-stats">
          <div>
            <dt>Mức độ hài lòng</dt>
            <dd>
              {report.average_satisfaction === null
                ? 'Chưa có dữ liệu'
                : number.format(report.average_satisfaction) + ' / 5'}
            </dd>
          </div>
          <div>
            <dt>Mức độ phù hợp của nội dung</dt>
            <dd>
              {report.average_content_fit === null
                ? 'Chưa có dữ liệu'
                : number.format(report.average_content_fit) + ' / 5'}
            </dd>
          </div>
        </dl>
      )}
    </>
  );
}
