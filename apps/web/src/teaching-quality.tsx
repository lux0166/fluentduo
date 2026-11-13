import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { collectPages, request, useLoad } from './api';
import type { Output, User } from './api';
import { fullDay, timeLabel } from './dates';
import { defaultHistoryRange, historyRange } from './history-data';
import { focusField } from './setup-forms';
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
type Teacher = Output<'/api/v1/users'>['items'][number];
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
export function TeachingQuality({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const [defaults] = useState(defaultHistoryRange);
  const admin = user.roles.includes('admin');
  const selected = params.get('giao-vien') ?? (admin ? '' : user.id);
  const from = params.get('tu') ?? defaults.from,
    to = params.get('den') ?? defaults.to;
  const range = historyRange(from, to, 90);
  const [values, setValues] = useState({ teacher: selected, from, to });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const visibility = useFormFocusVisibility();
  const target = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);
  const teachers = useLoad(user.id + ':quality-teachers', (signal) =>
    admin ? collectPages<Teacher>('/users', { role: 'teacher' }, signal) : Promise.resolve([user]),
  );
  const { result, reload } = useLoad(
    user.id + ':quality:' + selected + ':' + from + ':' + to,
    async (signal) => {
      if (!selected || range.error || !range.from || !range.to) return null;
      const query = new URLSearchParams({ teacher_id: selected, from: range.from, to: range.to });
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
    <>
      <Heading
        title="Chất lượng giảng dạy"
        description="Xem kết quả buổi học và phản hồi theo giáo viên, trong khoảng ngày bạn chọn."
      />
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
              const checked = historyRange(values.from, values.to, 90);
              const invalid: Record<string, string> = {};
              if (!values.teacher) invalid.teacher = 'Chọn giáo viên để xem báo cáo.';
              if (!values.from) invalid.from = 'Chọn ngày bắt đầu.';
              if (!values.to) invalid.to = 'Chọn ngày kết thúc.';
              else if (checked.error && !invalid.from) invalid.to = checked.error;
              setErrors(invalid);
              focusField('quality-', invalid);
              if (Object.keys(invalid).length) return;
              returnFocus.current = true;
              const next = { 'giao-vien': values.teacher, tu: values.from, den: values.to };
              if (values.teacher === selected && values.from === from && values.to === to) reload();
              else setParams(next);
            }}
          >
            <div className="quality-filters">
              <Field id="quality-teacher" label="Giáo viên" error={errors.teacher}>
                <select
                  id="quality-teacher"
                  value={values.teacher}
                  onChange={(event) => setValues({ ...values, teacher: event.target.value })}
                  aria-invalid={Boolean(errors.teacher)}
                  aria-describedby={errors.teacher ? 'quality-teacher-error' : undefined}
                >
                  {admin && <option value="">Chọn giáo viên</option>}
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
              {(['from', 'to'] as const).map((name) => (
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
              ))}
            </div>
            <p className="muted">Tối đa 90 ngày, tính cả ngày bắt đầu và kết thúc. Giờ Việt Nam.</p>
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
          result.data && <ReportContent report={result.data} name={chosen?.display_name} />
        )}
      </section>
    </>
  );
}
function ReportContent({ report, name }: { report: Report; name: string | undefined }) {
  const ended = Object.values(report.lessons).some((value) => value > 0);
  return (
    <>
      {name && <h3>{name}</h3>}
      <p className="muted">
        Từ {fullDay(report.from)} đến {fullDay(new Date(Date.parse(report.to) - 1).toISOString())} ·
        Giờ Việt Nam
      </p>
      <p className="muted">
        Số liệu tính đến {fullDay(report.as_of)} · {timeLabel(report.as_of)}.
      </p>
      <p className="muted">
        Chỉ tính buổi có giờ bắt đầu trong khoảng đã chọn và đã đến giờ kết thúc tại thời điểm tính
        số liệu.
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
          <dd>{number.format(report.feedback_count)}</dd>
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
          phản hồi trong khoảng đã chọn.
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
