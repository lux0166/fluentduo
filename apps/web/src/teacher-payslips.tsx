import { useState } from 'react';
import { Link } from 'react-router';
import { IconCashBanknote } from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Output, User } from './api';
import { formatVnd } from './billing-types';
import { fullDay, timeRange } from './dates';
import { Empty, Heading, LoadState } from './ui';

type PayslipList = Output<'/api/v1/teacher/payslips'>;
type PayslipSummary = PayslipList['items'][number];
type PayslipDetail = Output<'/api/v1/teacher/payslips/{runId}'>;
type TeacherPayoutAccount = Output<'/api/v1/teachers/me/payout-account'>;

const CATEGORY_LABELS: Record<PayslipDetail['lessons'][number]['payout_category'], string> = {
  completed: 'Hoàn thành',
  student_noshow: 'Học viên vắng',
  late_cancel: 'Hủy muộn',
};

const PAYOUT_LABELS: Record<PayslipSummary['payout_status'], string> = {
  pending: 'Chờ chi trả',
  paid: 'Đã chi trả',
};

export function TeacherPayslips({ user }: { user: User }) {
  const [selectedRunId, setSelectedRunId] = useState('');

  const listLoad = useLoad(`teacher-payslips:${user.id}`, (signal) =>
    request<PayslipList>('/teacher/payslips', { signal }),
  );
  const payoutAccountLoad = useLoad(`teacher-payslips-payout-account:${user.id}`, (signal) =>
    request<TeacherPayoutAccount>('/teachers/me/payout-account', { signal }).catch(() => null),
  );
  const payoutAccount =
    payoutAccountLoad.result.state === 'ready' ? payoutAccountLoad.result.data : null;
  const hasBankAccount = Boolean(payoutAccount?.bank_account_number?.trim());
  const items = listLoad.result.state === 'ready' ? listLoad.result.data.items : [];
  const activeRunId = selectedRunId || items[0]?.run_id || '';

  const detailLoad = useLoad(
    activeRunId
      ? `teacher-payslip-detail:${user.id}:${activeRunId}`
      : 'teacher-payslip-detail:none',
    (signal) =>
      activeRunId
        ? request<PayslipDetail>(`/teacher/payslips/${activeRunId}`, { signal })
        : Promise.resolve(null),
  );
  const detail = detailLoad.result.state === 'ready' ? detailLoad.result.data : null;

  return (
    <div className="teacher-payslips-page">
      <Heading
        title="Thu nhập & Phiếu lương"
        description="Theo dõi phiếu lương đã chốt hàng tháng và bảng kê chi tiết từng buổi dạy."
        aside={
          <Link className="button secondary" to="/teacher/thong-tin">
            {hasBankAccount ? 'Tài khoản nhận lương' : 'Cập nhật tài khoản nhận lương'}
          </Link>
        }
      />

      {listLoad.result.state !== 'ready' ? (
        <LoadState
          {...(listLoad.result.state === 'error' && {
            message: listLoad.result.message,
            retry: listLoad.reload,
          })}
        />
      ) : items.length === 0 ? (
        <section className="panel">
          <Empty>
            <IconCashBanknote size={24} aria-hidden="true" />{' '}
            {hasBankAccount ? (
              <>
                Chưa có phiếu lương nào được phê duyệt. Tài khoản nhận lương (
                {payoutAccount?.bank_name ? `${payoutAccount.bank_name} · ` : ''}
                {payoutAccount?.bank_account_number}) đã sẵn sàng.
              </>
            ) : (
              <>
                Chưa có phiếu lương nào được phê duyệt. Hãy cập nhật tài khoản ngân hàng nhận lương
                trong <Link to="/teacher/thong-tin">Thông tin cá nhân</Link>.
              </>
            )}
          </Empty>
        </section>
      ) : (
        <div className="section-gap">
          <section className="panel" aria-label="Danh sách phiếu lương theo tháng">
            <div className="panel-heading">
              <h2>Các kỳ lương đã chốt</h2>
            </div>
            <div className="list-stack">
              {items.map((item) => {
                const isSelected = item.run_id === activeRunId;
                return (
                  <button
                    key={item.item_id}
                    type="button"
                    className={'list-row' + (isSelected ? ' is-selected' : '')}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedRunId(item.run_id)}
                  >
                    <span className="row-copy">
                      <strong>Kỳ {item.period_month}</strong>
                      <span>
                        {item.completed_lessons} buổi dạy · {item.student_noshow_lessons} HV vắng ·{' '}
                        {item.late_cancel_lessons} hủy muộn
                      </span>
                    </span>
                    <span className="row-meta">
                      <strong>{formatVnd(item.final_payout_vnd)}</strong>
                      <span className="badge">{PAYOUT_LABELS[item.payout_status]}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {detailLoad.result.state !== 'ready' ? (
            <LoadState
              {...(detailLoad.result.state === 'error' && {
                message: detailLoad.result.message,
                retry: detailLoad.reload,
              })}
            />
          ) : (
            detail && (
              <>
                <section
                  className="panel section-gap"
                  aria-label={`Chi tiết phiếu lương ${detail.period_month}`}
                >
                  <div className="panel-heading">
                    <div>
                      <h2>Phiếu lương tháng {detail.period_month}</h2>
                      <p className="muted">
                        Đơn giá chốt: {formatVnd(detail.hourly_rate_snapshot_vnd)} / giờ · Trạng
                        thái: {PAYOUT_LABELS[detail.payout_status]}
                        {detail.payout_reference ? ` · Mã GD: ${detail.payout_reference}` : ''}
                      </p>
                    </div>
                    <strong>{formatVnd(detail.final_payout_vnd)}</strong>
                  </div>

                  <dl className="divide-y divide-border text-sm">
                    <div className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[220px_1fr]">
                      <dt className="text-muted-foreground">Giờ dạy hoàn thành</dt>
                      <dd className="tabular-nums">
                        {detail.taught_hours}g ({detail.completed_lessons} buổi) ·{' '}
                        {formatVnd(detail.base_payout_vnd)}
                      </dd>
                    </div>
                    <div className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[220px_1fr]">
                      <dt className="text-muted-foreground">Phụ cấp vắng / hủy muộn</dt>
                      <dd className="tabular-nums">
                        {detail.student_noshow_lessons} HV vắng (
                        {Math.round(detail.no_show_pay_ratio * 100)}%), {detail.late_cancel_lessons}{' '}
                        hủy muộn ({Math.round(detail.late_cancel_pay_ratio * 100)}%) ·{' '}
                        {formatVnd(detail.noshow_payout_vnd)}
                      </dd>
                    </div>
                    <div className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[220px_1fr]">
                      <dt className="text-muted-foreground">Thưởng / Khấu trừ</dt>
                      <dd className="tabular-nums">
                        +{formatVnd(detail.bonus_vnd)} / -{formatVnd(detail.deduction_vnd)}
                        {detail.adjustment_note ? ` (${detail.adjustment_note})` : ''}
                      </dd>
                    </div>
                    <div className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[220px_1fr]">
                      <dt className="text-muted-foreground">Tài khoản nhận lương</dt>
                      <dd>
                        {detail.bank_account_number
                          ? `${detail.bank_name ?? ''} · ${detail.bank_account_number} · ${detail.bank_account_holder ?? ''}`
                          : 'Chưa cập nhật'}
                      </dd>
                    </div>
                    {detail.paid_at && (
                      <div className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[220px_1fr]">
                        <dt className="text-muted-foreground">Thời điểm chi trả</dt>
                        <dd>{fullDay(detail.paid_at)}</dd>
                      </div>
                    )}
                  </dl>
                </section>

                <section className="panel section-gap" aria-label="Bảng kê buổi dạy trong kỳ">
                  <div className="panel-heading">
                    <h2>Bảng kê buổi dạy trong kỳ ({detail.lessons.length})</h2>
                  </div>
                  {detail.lessons.length === 0 ? (
                    <p className="muted">Không có buổi dạy tính công trong kỳ này.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b text-left">
                            <th className="py-2 pr-3">Thời gian</th>
                            <th className="py-2 pr-3">Học viên</th>
                            <th className="py-2 pr-3">Khóa học</th>
                            <th className="py-2 pr-3">Loại công</th>
                            <th className="py-2 text-right">Thù lao</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.lessons.map((lesson) => (
                            <tr key={lesson.lesson_id} className="border-b">
                              <td className="py-2 pr-3 tabular-nums">
                                {fullDay(lesson.starts_at)} ·{' '}
                                {timeRange(lesson.starts_at, lesson.ends_at)}
                              </td>
                              <td className="py-2 pr-3">{lesson.student_display_name}</td>
                              <td className="py-2 pr-3">{lesson.course_title}</td>
                              <td className="py-2 pr-3">
                                {CATEGORY_LABELS[lesson.payout_category]}
                              </td>
                              <td className="py-2 text-right font-medium tabular-nums">
                                {formatVnd(lesson.payout_vnd)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}
