import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconArrowRight, IconRefresh } from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Output } from './api';
import { dateKey, calendarDate, fullDay, timeLabel, timeRange } from './dates';
import { historyRange } from './history-data';
import { Empty, Field, Heading, LoadState, Notice, TextLink } from './ui';
import './admin-dashboard.css';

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
    <ul className="dashboard-list">
      {items.map((lesson) => (
        <li key={lesson.id}>
          <div>
            <strong>{lesson.student_name}</strong>
            <p className="muted">
              {overdue && calendarDate(lesson.starts_at) + ' · '}
              {timeRange(lesson.starts_at, lesson.ends_at)} · {lesson.teacher_name}
            </p>
          </div>
          <div className="dashboard-row-action">
            <span className={'pill ' + (overdue ? 'pending' : '')}>
              {overdue ? 'Chưa ghi nhận kết quả' : lessonStatus[lesson.status]}
            </span>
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
    <p className="muted dashboard-limit">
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
        description="Theo dõi hoạt động và những việc cần xử lý."
        aside={
          <div className="form-actions">
            <TextLink to="/admin/lich-hoc">Lịch học trung tâm</TextLink>
            <TextLink to="/admin/tac-vu-ai">Giám sát AI</TextLink>
            <TextLink to="/admin/kiem-toan">Nhật ký kiểm toán</TextLink>
            <TextLink to="/admin/chat-luong">Chất lượng giảng dạy</TextLink>
            <button
              className="button secondary"
              onClick={reload}
              disabled={result.state === 'loading'}
            >
              <IconRefresh size={18} aria-hidden="true" />
              Làm mới
            </button>
          </div>
        }
      />
      <section className="panel dashboard-period" aria-labelledby="dashboard-period-title">
        <div>
          <h2 id="dashboard-period-title">Kỳ thu và hoàn tiền</h2>
          <p className="muted">
            Tính cả ngày đầu và ngày cuối, tối đa 90 ngày. Ngày giờ theo Việt Nam.
          </p>
        </div>
        <form
          key={from + ':' + to}
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const nextFrom = String(fields.get('from'));
            const nextTo = String(fields.get('to'));
            if (nextFrom === from && nextTo === to) reload();
            else setParams({ tu: nextFrom, den: nextTo });
          }}
        >
          <Field id="dashboard-from" label="Từ ngày">
            <input id="dashboard-from" name="from" type="date" required defaultValue={from} />
          </Field>
          <Field id="dashboard-to" label="Đến ngày">
            <input id="dashboard-to" name="to" type="date" required defaultValue={to} />
          </Field>
          <button className="button primary">
            Xem theo kỳ
            <IconArrowRight size={18} aria-hidden="true" />
          </button>
        </form>
      </section>
      {range.error ? (
        <Notice error>{range.error}</Notice>
      ) : result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        data && (
          <>
            <p className="muted dashboard-updated">
              Cập nhật {calendarDate(data.as_of)} · {timeLabel(data.as_of)} (giờ Việt Nam). Bộ lọc
              ngày áp dụng cho tiền đã thu và đã hoàn.
            </p>
            <dl className="dashboard-metrics" aria-label="Quy mô đang hoạt động">
              {[
                [
                  'Tài khoản học viên',
                  data.counts.active_students,
                  '/admin/tai-khoan?vai-tro=student&trang-thai=active',
                ],
                [
                  'Tài khoản giáo viên',
                  data.counts.active_teachers,
                  '/admin/tai-khoan?vai-tro=teacher&trang-thai=active',
                ],
                ['Hồ sơ đang học', data.counts.active_enrollments, '/admin/ho-so'],
                ['Khóa học đang mở', data.counts.active_courses, '/admin/khoa-hoc'],
              ].map(([label, value, path]) => (
                <div className="panel" key={label}>
                  <dt>{label}</dt>
                  <dd>{number.format(Number(value))}</dd>
                  <Link
                    className="text-link"
                    to={String(path)}
                    aria-label={'Xem danh sách ' + label}
                  >
                    Xem danh sách
                    <IconArrowRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </dl>
            <div className="dashboard-columns">
              <section
                className="panel dashboard-receipts"
                aria-labelledby="dashboard-receipts-title"
              >
                <p className="eyebrow">
                  {calendarDate(data.from)} – {calendarDate(data.to)}
                </p>
                <h2 id="dashboard-receipts-title">Tiền đã thu</h2>
                <p className="dashboard-amount">{money.format(data.receipts.amount_vnd)}</p>
                <p>{number.format(data.receipts.count)} giao dịch đã xác nhận trong kỳ.</p>
                <p className="muted">
                  Tính theo ngày xác nhận thanh toán, gồm tiền mặt và chuyển khoản.
                </p>
                <TextLink to="/admin/thanh-toan">Xem thanh toán</TextLink>
              </section>
              <section
                className="panel dashboard-receipts"
                aria-labelledby="dashboard-refunds-title"
              >
                <p className="eyebrow">
                  {calendarDate(data.from)} – {calendarDate(data.to)}
                </p>
                <h2 id="dashboard-refunds-title">Tiền đã hoàn</h2>
                <p className="dashboard-amount">{money.format(data.refunds.amount_vnd)}</p>
                <p>{number.format(data.refunds.count)} yêu cầu đã chi trả trong kỳ.</p>
                <p className="muted">Tính theo ngày xác nhận chi trả.</p>
                <TextLink to="/admin/thanh-toan">Xem hoàn tiền theo hồ sơ</TextLink>
              </section>
            </div>
            <div className="dashboard-columns dashboard-section">
              <section className="panel" aria-labelledby="dashboard-admissions-title">
                <h2 id="dashboard-admissions-title">Hồ sơ đăng ký cần xem</h2>
                <ul className="dashboard-list">
                  <li>
                    <div>
                      <strong>{number.format(data.admissions.pending)} chờ xem xét</strong>
                      <p className="muted">Đăng ký học và ứng tuyển giáo viên.</p>
                    </div>
                    <TextLink to="/admin/dang-ky?trang-thai=pending">Xem hồ sơ chờ</TextLink>
                  </li>
                  <li>
                    <div>
                      <strong>
                        {number.format(data.admissions.needs_information)} cần bổ sung
                      </strong>
                      <p className="muted">Theo dõi thông tin còn thiếu.</p>
                    </div>
                    <TextLink to="/admin/dang-ky?trang-thai=needs_information">
                      Xem hồ sơ bổ sung
                    </TextLink>
                  </li>
                </ul>
              </section>
              <section className="panel" aria-labelledby="dashboard-reconciliation-title">
                <h2 id="dashboard-reconciliation-title">
                  Chuyển khoản cần rà soát · {number.format(data.bank_exceptions)}
                </h2>
                <p className="muted">
                  Kiểm tra các giao dịch chưa tự động khớp với lệnh thanh toán.
                </p>
                <TextLink to="/admin/thanh-toan/doi-soat">Mở hộp thư đối soát</TextLink>
              </section>
            </div>
            <section className="panel dashboard-section" aria-labelledby="dashboard-lessons-title">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">{fullDay(data.today)}</p>
                  <h2 id="dashboard-lessons-title">
                    Buổi học hôm nay · {number.format(data.lessons_today.count)}
                  </h2>
                </div>
                <span className="muted">Không gồm buổi đã hủy</span>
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
            <div className="dashboard-columns dashboard-section">
              <section className="panel" aria-labelledby="dashboard-payments-title">
                <TextLink to="/admin/thanh-toan/cho-xu-ly">Xem toàn bộ hàng đợi học phí</TextLink>
                <h2 id="dashboard-payments-title">
                  Thanh toán chờ xác nhận · {number.format(data.pending_payments.count)}
                </h2>
                {data.pending_payments.items.length ? (
                  <ul className="dashboard-list">
                    {data.pending_payments.items.map((payment) => (
                      <li key={payment.id}>
                        <div>
                          <strong>{payment.student_name}</strong>
                          <p className="muted">
                            {money.format(payment.amount_vnd)} · {calendarDate(payment.created_at)}
                          </p>
                        </div>
                        <Link
                          className="text-link"
                          aria-label={'Xem thanh toán của ' + payment.student_name}
                          to={'/admin/thanh-toan?ho-so=' + payment.enrollment_id}
                        >
                          Kiểm tra giao dịch
                          <IconArrowRight size={16} aria-hidden="true" />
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
              <section className="panel" aria-labelledby="dashboard-credits-title">
                <h2 id="dashboard-credits-title">
                  Hồ sơ còn ít buổi · {number.format(data.low_credits.count)}
                </h2>
                <p className="muted">Hồ sơ đang học có tối đa 2 buổi còn lại để đặt lịch.</p>
                {data.low_credits.items.length ? (
                  <ul className="dashboard-list">
                    {data.low_credits.items.map((enrollment) => (
                      <li key={enrollment.enrollment_id}>
                        <div>
                          <strong>{enrollment.student_name}</strong>
                          <p className="muted">{enrollment.course_title}</p>
                          <p>
                            Còn {enrollment.available} buổi · Đã giữ chỗ {enrollment.reserved} buổi
                          </p>
                        </div>
                        <Link
                          className="text-link"
                          aria-label={'Xem hồ sơ của ' + enrollment.student_name}
                          to={'/admin/ho-so?ho-so=' + enrollment.enrollment_id}
                        >
                          Mở hồ sơ
                          <IconArrowRight size={16} aria-hidden="true" />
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
              className="panel dashboard-section"
              aria-labelledby="dashboard-refund-queue-title"
            >
              <h2 id="dashboard-refund-queue-title">
                Yêu cầu hoàn tiền cần xử lý · {number.format(data.pending_refunds.count)}
              </h2>
              {data.pending_refunds.items.length ? (
                <ul className="dashboard-list">
                  {data.pending_refunds.items.map((refund) => (
                    <li key={refund.id}>
                      <div>
                        <strong>{refund.student_name}</strong>
                        <p className="muted">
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
            <section className="panel dashboard-section" aria-labelledby="dashboard-overdue-title">
              <h2 id="dashboard-overdue-title">
                Buổi học quá giờ chưa có kết quả · {number.format(data.overdue_lessons.count)}
              </h2>
              <p className="muted">
                Buổi đã qua giờ kết thúc nhưng vẫn đang lên lịch. Mở chi tiết để kiểm tra và trao
                đổi với giáo viên phụ trách.
              </p>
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
          </>
        )
      )}
    </>
  );
}
