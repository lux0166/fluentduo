import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  IconAdjustments,
  IconArrowLeft,
  IconCash,
  IconCashBanknote,
  IconCheck,
  IconDownload,
  IconRefresh,
} from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from '../../api';
import type { Input, Output } from '../../api';
import { formatVnd } from '../../billing-types';
import { errorMessage } from '../../copy';
import { dateKey, fullDay } from '../../dates';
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
import { Field, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { Textarea } from '@/admin/ui/textarea';
import { LoadState } from '../../ui';
import { hasAdminPermission, hasAnyAdminPermission, useAdminUser } from '../admin-permissions';
import { AdminFinanceSubnav } from '../admin-subnav';

type AdminPayrollSummary = Output<'/api/v1/admin/payroll/teaching-summary'>;
type PayrollRun = Output<'/api/v1/admin/payroll/runs'>['items'][number];
type PayrollRunDetail = Output<'/api/v1/admin/payroll/runs/{id}'>;
type PayrollItem = PayrollRunDetail['items'][number];

const RUN_STATUS_LABELS: Record<PayrollRun['status'], string> = {
  draft: 'Bảng nháp',
  approved: 'Đã duyệt',
  paid: 'Đã chi trả',
};

const RUN_STATUS_VARIANTS: Record<PayrollRun['status'], 'warning' | 'secondary' | 'success'> = {
  draft: 'warning',
  approved: 'secondary',
  paid: 'success',
};

const PAYOUT_STATUS_LABELS: Record<PayrollItem['payout_status'], string> = {
  pending: 'Chờ chi trả',
  paid: 'Đã chi trả',
};

function parseRatioInput(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 100) return null;
  return Math.round(num) / 100;
}

export function AdminPayrollPage() {
  const adminUser = useAdminUser();
  const canManagePayroll =
    adminUser === undefined || hasAdminPermission(adminUser, 'payroll.manage');
  const canViewPayrollRuns =
    adminUser === undefined ||
    hasAnyAdminPermission(adminUser, ['payroll.manage', 'billing.view', 'billing.manage']);
  const canViewBilling =
    adminUser === undefined ||
    hasAnyAdminPermission(adminUser, ['billing.view', 'billing.manage', 'billing.refunds.approve']);

  const [month, setMonth] = useState(() => dateKey().slice(0, 7));
  const [noShowPercent, setNoShowPercent] = useState('50');
  const [lateCancelPercent, setLateCancelPercent] = useState('50');
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [notice, setNotice] = useState('');
  const [panelError, setPanelError] = useState('');

  const [adjustItem, setAdjustItem] = useState<PayrollItem>();
  const [bonusInput, setBonusInput] = useState('0');
  const [deductionInput, setDeductionInput] = useState('0');
  const [noteInput, setNoteInput] = useState('');

  const [settleItem, setSettleItem] = useState<PayrollItem>();
  const [payoutRefInput, setPayoutRefInput] = useState('');

  const runAction = useAction();
  const modalAction = useAction();

  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

  const runsLoad = useLoad(`admin:payroll-runs:${canViewPayrollRuns}`, (signal) =>
    canViewPayrollRuns
      ? collectPages<PayrollRun>('/admin/payroll/runs', {}, signal)
      : Promise.resolve<PayrollRun[]>([]),
  );
  const runs = runsLoad.result.state === 'ready' ? runsLoad.result.data : [];
  const activeRunId = selectedRunId || runs[0]?.id || '';

  const detailLoad = useLoad(
    canViewPayrollRuns && activeRunId
      ? `admin:payroll-run:${activeRunId}`
      : 'admin:payroll-run:none',
    (signal) =>
      canViewPayrollRuns && activeRunId
        ? request<PayrollRunDetail>(`/admin/payroll/runs/${activeRunId}`, { signal })
        : Promise.resolve(null),
  );
  const activeDetail = detailLoad.result.state === 'ready' ? detailLoad.result.data : null;

  const { result: summaryResult, reload: reloadSummary } = useLoad(
    'admin:payroll:' + (validMonth ? month : 'invalid'),
    (signal) => {
      if (!validMonth) return Promise.resolve(null);
      return request<AdminPayrollSummary>(
        '/admin/payroll/teaching-summary?' + new URLSearchParams({ month }),
        { signal },
      );
    },
  );
  const summaryData = summaryResult.state === 'ready' ? summaryResult.data : null;

  async function handleGenerateDraft(event: FormEvent) {
    event.preventDefault();
    setNotice('');
    setPanelError('');
    if (!validMonth) {
      setPanelError('Vui lòng chọn tháng hợp lệ theo định dạng YYYY-MM.');
      return;
    }
    const noShowRatio = parseRatioInput(noShowPercent);
    const lateCancelRatio = parseRatioInput(lateCancelPercent);
    if (noShowRatio === null || lateCancelRatio === null) {
      setPanelError('Tỉ lệ trả lương phải từ 0% đến 100%.');
      return;
    }
    await runAction.run(async () => {
      const body: Input<'/api/v1/admin/payroll/runs', 'post'> = {
        period_month: month,
        no_show_pay_ratio: noShowRatio,
        late_cancel_pay_ratio: lateCancelRatio,
      };
      const created = await runAction.send<PayrollRunDetail>(
        '/admin/payroll/runs',
        { method: 'POST', body },
        true,
      );
      setSelectedRunId(created.id);
      setNotice(`Đã tạo/tính lại bảng lương nháp tháng ${created.period_month}.`);
      runsLoad.reload();
      detailLoad.reload();
    });
  }

  async function handleApproveRun() {
    if (!activeDetail) return;
    setNotice('');
    setPanelError('');
    await runAction.run(async () => {
      const body: Input<'/api/v1/admin/payroll/runs/{id}/approve', 'post'> = {
        version: activeDetail.version,
      };
      const approved = await runAction.send<PayrollRunDetail>(
        `/admin/payroll/runs/${activeDetail.id}/approve`,
        { method: 'POST', body },
        true,
      );
      setNotice(`Đã phê duyệt kỳ lương tháng ${approved.period_month} và khóa đơn giá.`);
      runsLoad.reload();
      detailLoad.reload();
    });
  }

  async function handleExportCsv() {
    if (!activeDetail) return;
    setPanelError('');
    try {
      const response = await fetch(`/api/v1/admin/payroll/runs/${activeDetail.id}/export.csv`, {
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const csvText = await response.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `payroll-${activeDetail.period_month}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setPanelError(errorMessage(error));
    }
  }

  async function handleSaveAdjustment(event: FormEvent) {
    event.preventDefault();
    if (!adjustItem) return;
    const bonus = Number.parseInt(bonusInput.trim() || '0', 10);
    const deduction = Number.parseInt(deductionInput.trim() || '0', 10);
    if (!Number.isFinite(bonus) || bonus < 0 || !Number.isFinite(deduction) || deduction < 0) {
      setPanelError('Tiền thưởng và khấu trừ phải là số nguyên không âm.');
      return;
    }
    await modalAction.run(async () => {
      const body: Input<'/api/v1/admin/payroll/items/{itemId}', 'patch'> = {
        bonus_vnd: bonus,
        deduction_vnd: deduction,
        adjustment_note: noteInput.trim() || null,
        version: adjustItem.version,
      };
      await request<PayrollItem>(`/admin/payroll/items/${adjustItem.id}`, {
        method: 'PATCH',
        body,
      });
      setNotice(`Đã cập nhật điều chỉnh lương cho ${adjustItem.teacher_display_name}.`);
      setAdjustItem(undefined);
      runsLoad.reload();
      detailLoad.reload();
    });
  }

  async function handleSettleItem(event: FormEvent) {
    event.preventDefault();
    if (!settleItem) return;
    const ref = payoutRefInput.trim();
    if (!ref) return;
    await modalAction.run(async () => {
      const body: Input<'/api/v1/admin/payroll/items/{itemId}/settle', 'post'> = {
        payout_reference: ref,
        version: settleItem.version,
      };
      await modalAction.send<PayrollItem>(
        `/admin/payroll/items/${settleItem.id}/settle`,
        { method: 'POST', body },
        true,
      );
      setNotice(`Đã xác nhận chi trả thù lao cho ${settleItem.teacher_display_name}.`);
      setSettleItem(undefined);
      setPayoutRefInput('');
      runsLoad.reload();
      detailLoad.reload();
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <AdminFinanceSubnav active="payroll" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Thù lao giảng viên</h1>
          <p className="text-sm text-muted-foreground">
            Quản lý chu kỳ tính lương, điều chỉnh thưởng phạt, phê duyệt, chi trả và xuất bảng kê.
          </p>
        </div>
        {canViewBilling && (
          <Button asChild variant="outline" size="sm" className="self-start sm:self-auto">
            <Link to="/admin/thanh-toan">
              <IconArrowLeft data-icon="inline-start" />
              Về quản lý thanh toán
            </Link>
          </Button>
        )}
      </div>

      {notice && (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {(panelError || runAction.error) && (
        <Alert variant="destructive">
          <AlertDescription>{panelError || runAction.error}</AlertDescription>
        </Alert>
      )}

      {canManagePayroll && (
        <Card className="gap-0 py-0" aria-label="Tạo hoặc tính lại kỳ lương">
          <CardHeader className="border-b px-4 py-4">
            <CardTitle className="text-base font-semibold">
              Tạo / Tính lại bảng lương nháp
            </CardTitle>
            <CardDescription>
              Tính công buổi hoàn thành, học viên vắng và hủy muộn (bao gồm giáo viên đã khóa có
              buổi dạy trong kỳ).
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4">
            <form
              onSubmit={handleGenerateDraft}
              className="grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="admin-payroll-month" className="text-xs">
                  Tháng kỳ lương (giờ VN)
                </Label>
                <TextInput
                  id="admin-payroll-month"
                  type="month"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="payroll-noshow-ratio" className="text-xs">
                  Tỉ lệ HV vắng (%)
                </Label>
                <TextInput
                  id="payroll-noshow-ratio"
                  type="number"
                  min={0}
                  max={100}
                  value={noShowPercent}
                  onChange={(event) => setNoShowPercent(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="payroll-late-ratio" className="text-xs">
                  Tỉ lệ hủy muộn (%)
                </Label>
                <TextInput
                  id="payroll-late-ratio"
                  type="number"
                  min={0}
                  max={100}
                  value={lateCancelPercent}
                  onChange={(event) => setLateCancelPercent(event.target.value)}
                />
              </div>
              <Button type="submit" disabled={runAction.busy || !validMonth}>
                <IconRefresh data-icon="inline-start" />
                {runAction.busy ? 'Đang tính…' : 'Tạo / Tính lại nháp'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {canViewPayrollRuns && (
        <Card className="gap-0 py-0" aria-label="Danh sách kỳ lương">
          <CardHeader className="border-b px-4 py-4">
            <CardTitle className="text-base font-semibold">Các kỳ lương</CardTitle>
            <CardDescription>
              {runs.length > 0 ? `${runs.length} kỳ lương đã lập` : 'Chưa có kỳ lương nào'}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-4">
            {runsLoad.result.state !== 'ready' ? (
              <LoadState
                {...(runsLoad.result.state === 'error' && {
                  message: runsLoad.result.message,
                  retry: runsLoad.reload,
                })}
              />
            ) : runs.length === 0 ? (
              <Empty className="border border-dashed p-6">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <IconCashBanknote />
                  </EmptyMedia>
                  <EmptyTitle className="text-sm font-medium">Chưa có kỳ lương</EmptyTitle>
                  <EmptyDescription className="text-xs">
                    Tạo bảng lương nháp theo tháng ở biểu mẫu phía trên để bắt đầu chốt công.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <div className="flex flex-wrap gap-2">
                {runs.map((run) => {
                  const selected = run.id === activeRunId;
                  return (
                    <Button
                      key={run.id}
                      type="button"
                      variant={selected ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setSelectedRunId(run.id)}
                    >
                      <span>Kỳ {run.period_month}</span>
                      <Badge variant={RUN_STATUS_VARIANTS[run.status]}>
                        {RUN_STATUS_LABELS[run.status]}
                      </Badge>
                      <span className="tabular-nums">{formatVnd(run.total_payout_vnd)}</span>
                    </Button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activeDetail && (
        <Card className="gap-0 py-0" aria-label={`Chi tiết kỳ lương ${activeDetail.period_month}`}>
          <CardHeader className="flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base font-semibold">
                  Chi tiết kỳ lương {activeDetail.period_month}
                </CardTitle>
                <Badge variant={RUN_STATUS_VARIANTS[activeDetail.status]}>
                  {RUN_STATUS_LABELS[activeDetail.status]}
                </Badge>
              </div>
              <CardDescription>
                Tổng chi trả:{' '}
                <strong className="text-foreground">
                  {formatVnd(activeDetail.total_payout_vnd)}
                </strong>
                {' · '}Tỉ lệ vắng {Math.round(activeDetail.no_show_pay_ratio * 100)}%{' · '}Tỉ lệ
                hủy muộn {Math.round(activeDetail.late_cancel_pay_ratio * 100)}%
                {activeDetail.approved_at ? ` · Duyệt ${fullDay(activeDetail.approved_at)}` : ''}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleExportCsv()}
              >
                <IconDownload data-icon="inline-start" />
                Xuất CSV
              </Button>
              {canManagePayroll && activeDetail.status === 'draft' && (
                <Button
                  type="button"
                  size="sm"
                  disabled={runAction.busy}
                  onClick={() => void handleApproveRun()}
                >
                  <IconCheck data-icon="inline-start" />
                  Phê duyệt kỳ lương
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-4">
            {activeDetail.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Không có giảng viên phát sinh buổi dạy tính công trong kỳ này.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Giảng viên</TableHead>
                      <TableHead className="text-right">Buổi (HT / Vắng / Hủy)</TableHead>
                      <TableHead className="text-right">Đơn giá</TableHead>
                      <TableHead className="text-right">Lương + Vắng</TableHead>
                      <TableHead className="text-right">Thưởng / Phạt</TableHead>
                      <TableHead className="text-right">Thực nhận</TableHead>
                      <TableHead>Tài khoản nhận</TableHead>
                      <TableHead>Chi trả</TableHead>
                      {canManagePayroll && <TableHead className="text-right">Thao tác</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeDetail.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-foreground">
                              {item.teacher_display_name}
                            </span>
                            {item.teacher_status !== 'active' && (
                              <Badge variant="secondary" className="w-fit text-[11px]">
                                Đã khóa
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {item.completed_lessons} / {item.student_noshow_lessons} /{' '}
                          {item.late_cancel_lessons}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatVnd(item.hourly_rate_snapshot_vnd)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div>{formatVnd(item.base_payout_vnd)}</div>
                          {item.noshow_payout_vnd > 0 && (
                            <div className="text-xs text-muted-foreground">
                              +{formatVnd(item.noshow_payout_vnd)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div>
                            +{formatVnd(item.bonus_vnd)} / -{formatVnd(item.deduction_vnd)}
                          </div>
                          {item.adjustment_note && (
                            <div className="text-xs text-muted-foreground">
                              {item.adjustment_note}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatVnd(item.final_payout_vnd)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.bank_account_number ? (
                            <div className="flex flex-col">
                              <span className="font-medium text-foreground">
                                {item.bank_name}
                                {item.bank_bin ? ` (${item.bank_bin})` : ''}
                              </span>
                              <span className="tabular-nums">{item.bank_account_number}</span>
                              <span className="text-muted-foreground">
                                {item.bank_account_holder}
                              </span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">Chưa cập nhật STK</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <Badge
                              variant={item.payout_status === 'paid' ? 'success' : 'secondary'}
                              className="w-fit"
                            >
                              {PAYOUT_STATUS_LABELS[item.payout_status]}
                            </Badge>
                            {item.payout_reference && (
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {item.payout_reference}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        {canManagePayroll && (
                          <TableCell className="text-right">
                            {activeDetail.status === 'draft' ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  modalAction.clearError();
                                  setAdjustItem(item);
                                  setBonusInput(String(item.bonus_vnd));
                                  setDeductionInput(String(item.deduction_vnd));
                                  setNoteInput(item.adjustment_note ?? '');
                                }}
                              >
                                <IconAdjustments data-icon="inline-start" />
                                Điều chỉnh
                              </Button>
                            ) : item.payout_status === 'pending' ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                  modalAction.clearError();
                                  setSettleItem(item);
                                  setPayoutRefInput('');
                                }}
                              >
                                <IconCash data-icon="inline-start" />
                                Chi trả
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">Hoàn tất</span>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="gap-0 py-0" aria-label="Bảng tổng hợp thù lao giảng viên">
        <CardHeader className="flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="text-base font-semibold">
              Bảng công tạm tính tháng {validMonth ? month : '—'}
            </CardTitle>
            <CardDescription>
              {summaryData
                ? `${summaryData.items.length} giảng viên trong bảng tạm tính (giờ Việt Nam)`
                : 'Chọn tháng cần tra cứu'}
            </CardDescription>
          </div>
          {!canManagePayroll && (
            <div className="flex flex-col gap-1.5 sm:w-52">
              <Label htmlFor="admin-payroll-month" className="text-xs">
                Tháng (giờ Việt Nam)
              </Label>
              <TextInput
                id="admin-payroll-month"
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
              />
            </div>
          )}
        </CardHeader>

        <CardContent className="p-4">
          {!validMonth ? (
            <p className="text-sm text-muted-foreground">
              Chọn tháng hợp lệ theo định dạng YYYY-MM.
            </p>
          ) : summaryResult.state !== 'ready' ? (
            <LoadState
              {...(summaryResult.state === 'error' && {
                message: summaryResult.message,
                retry: reloadSummary,
              })}
            />
          ) : summaryData && summaryData.items.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Giảng viên</TableHead>
                    <TableHead className="text-right">Buổi hoàn thành</TableHead>
                    <TableHead className="text-right">Giờ dạy</TableHead>
                    <TableHead className="text-right">Đơn giá / giờ</TableHead>
                    <TableHead className="text-right">Thù lao tạm tính</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summaryData.items.map((item) => (
                    <TableRow key={item.teacher_id}>
                      <TableCell className="font-medium text-foreground">
                        {item.display_name}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.completed_lessons}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.taught_hours}g
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.hourly_rate_vnd !== null ? (
                          formatVnd(item.hourly_rate_vnd)
                        ) : (
                          <span className="text-muted-foreground">Chưa cấu hình</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {item.estimated_payout_vnd !== null ? (
                          formatVnd(item.estimated_payout_vnd)
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <Empty className="border border-dashed p-6">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconCashBanknote />
                </EmptyMedia>
                <EmptyTitle className="text-sm font-medium">Chưa có giảng viên</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Chưa có tài khoản giảng viên có công trong kỳ đã chọn.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(adjustItem)} onOpenChange={(open) => !open && setAdjustItem(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Điều chỉnh thù lao</DialogTitle>
            <DialogDescription>
              {adjustItem ? `Cập nhật thưởng/khấu trừ cho ${adjustItem.teacher_display_name}.` : ''}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveAdjustment}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="payroll-bonus-input">Thưởng thêm (VND)</FieldLabel>
                <TextInput
                  id="payroll-bonus-input"
                  type="number"
                  min={0}
                  value={bonusInput}
                  onChange={(event) => setBonusInput(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="payroll-deduction-input">Khấu trừ (VND)</FieldLabel>
                <TextInput
                  id="payroll-deduction-input"
                  type="number"
                  min={0}
                  value={deductionInput}
                  onChange={(event) => setDeductionInput(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="payroll-note-input">Lý do điều chỉnh</FieldLabel>
                <Textarea
                  id="payroll-note-input"
                  rows={3}
                  value={noteInput}
                  onChange={(event) => setNoteInput(event.target.value)}
                  placeholder="Ví dụ: Thưởng chuyên cần tháng"
                />
              </Field>
            </FieldGroup>
            {modalAction.error && (
              <Alert variant="destructive" className="mt-3">
                <AlertDescription>{modalAction.error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setAdjustItem(undefined)}>
                Hủy
              </Button>
              <Button type="submit" disabled={modalAction.busy}>
                {modalAction.busy ? 'Đang lưu…' : 'Lưu điều chỉnh'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(settleItem)} onOpenChange={(open) => !open && setSettleItem(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Xác nhận chi trả thù lao</DialogTitle>
            <DialogDescription>
              {settleItem
                ? `Xác nhận đã chuyển khoản ${formatVnd(settleItem.final_payout_vnd)} cho ${settleItem.teacher_display_name}.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {settleItem && (
            <div className="rounded-md border bg-muted/40 p-3 text-xs">
              <div className="font-medium text-foreground">Tài khoản nhận lương giảng viên</div>
              {settleItem.bank_account_number ? (
                <div className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
                  <span>
                    Ngân hàng: <strong className="text-foreground">{settleItem.bank_name}</strong>
                    {settleItem.bank_bin ? ` · BIN ${settleItem.bank_bin}` : ''}
                  </span>
                  <span>
                    Số tài khoản:{' '}
                    <strong className="text-foreground tabular-nums">
                      {settleItem.bank_account_number}
                    </strong>
                  </span>
                  <span>
                    Chủ tài khoản:{' '}
                    <strong className="text-foreground">{settleItem.bank_account_holder}</strong>
                  </span>
                </div>
              ) : (
                <p className="mt-1 text-muted-foreground">
                  Giảng viên chưa khai báo tài khoản ngân hàng.
                </p>
              )}
            </div>
          )}
          <form onSubmit={handleSettleItem}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="payroll-settle-ref">Mã tham chiếu giao dịch *</FieldLabel>
                <TextInput
                  id="payroll-settle-ref"
                  value={payoutRefInput}
                  onChange={(event) => setPayoutRefInput(event.target.value)}
                  placeholder="Ví dụ: VCB-202612-001"
                  required
                />
              </Field>
            </FieldGroup>
            {modalAction.error && (
              <Alert variant="destructive" className="mt-3">
                <AlertDescription>{modalAction.error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setSettleItem(undefined)}>
                Hủy
              </Button>
              <Button type="submit" disabled={modalAction.busy || !payoutRefInput.trim()}>
                {modalAction.busy ? 'Đang xác nhận…' : 'Xác nhận đã chi trả'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
