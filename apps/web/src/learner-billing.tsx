import { useEffect, useEffectEvent, useState } from 'react';
import { Link } from 'react-router';
import {
  IconArrowRight,
  IconCash,
  IconChevronDown,
  IconCopy,
  IconExternalLink,
  IconFileTypePdf,
  IconGift,
  IconQrcode,
  IconShieldCheck,
  IconTicket,
} from '@tabler/icons-react';
import {
  ApiError,
  collectPages,
  listPath,
  request,
  timeoutSignal,
  useAction,
  useLoad,
} from './api';
import type { Enrollment, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { calendarDate, fullDay } from './dates';
import { Empty, Field, LoadState, Modal, Notice, PageControls } from './ui';
import { useRealtimeStream } from './realtime';
import {
  billingErrorMessage,
  computeLotDisplayAllocations,
  formatPaymentReferenceLabel,
  formatVnd,
  gatewayProviderLabel,
  gatewaySubmitLabel,
  isBillingPauseCode,
  isFreeTrialBillingEnrollment,
  isVietQrGateway,
  resolveEnabledGateways,
} from './billing-types';
import type {
  CreditLotsResponse,
  GatewayProvider,
  OrderQuote,
  PaymentOrder,
  ReferralSummary,
  RefundQuote,
  RefundRequest,
  VoucherValidation,
} from './billing-types';
import { OrderStatusBadge, VietQrCard } from './billing-orders';
import { RefundStatusBadge } from './billing-refunds';
import { CreditLedgerTable } from './credit-ledger';
import { PaymentStatusBadge } from './status-badges';
import { usePageCursor } from './cursor-history';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { NativeSelect } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

type PaymentsPage = Output<'/api/v1/payment-records'>;
type CreditLedgerSnapshot = Output<'/api/v1/enrollments/{id}/credit-ledger'>;

const ORDER_POLL_MS = 5_000;
const BASE_PRESETS = [4, 8, 12, 16] as const;

function buildUnitPresets(min: number, max: number, defaultUnits: number): number[] {
  const filtered = BASE_PRESETS.filter((n) => n >= min && n <= max);
  if (
    !filtered.includes(defaultUnits as (typeof BASE_PRESETS)[number]) &&
    defaultUnits >= min &&
    defaultUnits <= max
  ) {
    return [...filtered.slice(0, 3), defaultUnits].sort((a, b) => a - b);
  }
  if (filtered.length > 0) return [...filtered];
  return [defaultUnits];
}

export function LearnerBillingConsole({
  enrollment,
  creditsLoad,
  revision,
  onBillingChanged,
  firstPurchase,
}: {
  enrollment: Enrollment;
  creditsLoad: ReturnType<typeof useLoad<CreditLedgerSnapshot>>;
  revision: number;
  onBillingChanged: () => void;
  firstPurchase?: { mentor_name: string } | undefined;
}) {
  // VietQR & Gateway + Voucher state
  const [units, setUnits] = useState<string>();
  const [gatewayProvider, setGatewayProvider] = useState<'default' | GatewayProvider>('default');
  const [voucherInput, setVoucherInput] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<
    (VoucherValidation & { credit_units: number; enrollment_id: string }) | null
  >(null);
  const [voucherFeedback, setVoucherFeedback] = useState<{ error?: string; ok?: string }>({});
  const validateVoucherAction = useAction();
  const [referralCodeInput, setReferralCodeInput] = useState('');
  const [referralNotice, setReferralNotice] = useState('');
  const [referralCopied, setReferralCopied] = useState(false);
  const applyReferralAction = useAction();
  const [selectedInlineId, setSelectedInlineId] = useState<string>();
  const [sheetOrderId, setSheetOrderId] = useState<string>();
  const [cancelOrderTarget, setCancelOrderTarget] = useState<PaymentOrder>();
  const [cancelOrderReason, setCancelOrderReason] = useState('');
  const [orderNotice, setOrderNotice] = useState('');
  const [polledOrders, setPolledOrders] = useState<Record<string, PaymentOrder>>({});
  const [failedPollId, setFailedPollId] = useState<string>();
  const createOrderAction = useAction();
  const cancelOrderAction = useAction();

  // History tabs & payment records cursor
  const [historyTab, setHistoryTab] = useState<'all' | 'vietqr' | 'refunds' | 'ledger'>('all');
  const recordPages = usePageCursor();
  const recordsPath = listPath('/payment-records', {
    enrollment_id: enrollment.id,
    limit: '10',
    cursor: recordPages.cursor,
  });

  // Refunds & Lots state
  const [quoteUnitsText, setQuoteUnitsText] = useState('1');
  const [requestReason, setRequestReason] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [cancelRefundTarget, setCancelRefundTarget] = useState<RefundRequest>();
  const [cancelRefundReason, setCancelRefundReason] = useState('');
  const [refundNotice, setRefundNotice] = useState('');
  const [refundPanelError, setRefundPanelError] = useState('');
  const [allocationsOpen, setAllocationsOpen] = useState(false);
  const createRefundAction = useAction();
  const cancelRefundAction = useAction();

  const ordersLoad = useLoad(`payment-orders:${enrollment.id}:${revision}`, (signal) =>
    collectPages<PaymentOrder>('/payment-orders', { enrollment_id: enrollment.id }, signal),
  );

  const isFreeTrial = isFreeTrialBillingEnrollment(enrollment);
  const quotePath = '/enrollments/' + enrollment.id + '/payment-order-quote';
  const defaults = useLoad(
    `${quotePath}:${enrollment.version}:${isFreeTrial ? 'trial' : 'paid'}:${revision}`,
    (signal) => (isFreeTrial ? Promise.resolve(null) : request<OrderQuote>(quotePath, { signal })),
  );

  const initialQuote =
    defaults.result.state === 'ready' ? (defaults.result.data ?? undefined) : undefined;
  const quantity = units === undefined ? initialQuote?.credit_units : Number(units);
  const customQuantity =
    !isFreeTrial &&
    initialQuote &&
    quantity !== undefined &&
    Number.isInteger(quantity) &&
    quantity >= initialQuote.min_credit_units &&
    quantity <= initialQuote.max_credit_units &&
    quantity !== initialQuote.credit_units
      ? quantity
      : undefined;

  const customQuote = useLoad(
    `${quotePath}:${enrollment.version}:${customQuantity}:${revision}`,
    (signal) =>
      isFreeTrial || customQuantity === undefined
        ? Promise.resolve(null)
        : request<OrderQuote>(`${quotePath}?credit_units=${customQuantity}`, { signal }),
  );

  const quote =
    quantity === initialQuote?.credit_units
      ? initialQuote
      : customQuote.result.state === 'ready'
        ? customQuote.result.data
        : undefined;

  const { collectionEnabled, gateways: enabledGateways } = resolveEnabledGateways(
    quote ?? initialQuote,
  );
  const selectedGateway: GatewayProvider | undefined =
    gatewayProvider !== 'default' && enabledGateways.includes(gatewayProvider)
      ? gatewayProvider
      : enabledGateways[0];
  const blockedQuoteCode =
    defaults.result.state === 'ready'
      ? (defaults.result.data?.blocked_code ??
        (!collectionEnabled
          ? 'BILLING_COLLECTION_DISABLED'
          : enabledGateways.length === 0
            ? 'BILLING_BANK_NOT_CONFIGURED'
            : 'REQUEST_FAILED'))
      : 'REQUEST_FAILED';

  const recordsLoad = useLoad(`${recordsPath}:${revision}`, (signal) =>
    request<PaymentsPage>(recordsPath, { signal }),
  );

  const referralsLoad = useLoad(`referrals:me:${revision}`, async (signal) => {
    const res = await request<ReferralSummary>('/referrals/me', { signal }).catch(() => null);
    return res && typeof res.code === 'string' && Array.isArray(res.rewards) ? res : null;
  });

  const refundsLoad = useLoad(`refunds:${enrollment.id}:${revision}`, async (signal) => {
    const [lotsData, refunds] = await Promise.all([
      request<CreditLotsResponse>(`/enrollments/${encodeURIComponent(enrollment.id)}/credit-lots`, {
        signal,
      }),
      collectPages<RefundRequest>('/refund-requests', { enrollment_id: enrollment.id }, signal),
    ]);
    let defaultQuote: RefundQuote | null = null;
    let defaultQuoteError: string | null = null;
    try {
      defaultQuote = await request<RefundQuote>(
        `/enrollments/${encodeURIComponent(enrollment.id)}/refund-quote`,
        { signal },
      );
    } catch (caught) {
      if (signal.aborted) throw caught;
      defaultQuoteError = errorMessage(caught);
    }
    return { lotsData, refunds, defaultQuote, defaultQuoteError };
  });

  const defaultQuote =
    refundsLoad.result.state === 'ready' ? refundsLoad.result.data.defaultQuote : null;
  const defaultQuoteError =
    refundsLoad.result.state === 'ready' ? refundsLoad.result.data.defaultQuoteError : null;
  const maxRefundable = defaultQuote ? defaultQuote.max_refundable_units : 0;
  const trimmedRefundUnits = quoteUnitsText.trim();
  const parsedRefundUnits = /^\d+$/.test(trimmedRefundUnits) ? Number(trimmedRefundUnits) : null;
  const validRefundUnits =
    parsedRefundUnits !== null && parsedRefundUnits >= 1 && parsedRefundUnits <= maxRefundable
      ? parsedRefundUnits
      : null;
  const unitsError =
    maxRefundable >= 1 && validRefundUnits === null
      ? `Nhập số buổi nguyên từ 1 đến ${maxRefundable}.`
      : undefined;

  const refundQuoteLoad = useLoad(
    `refund-quote:${enrollment.id}:${maxRefundable}:${validRefundUnits ?? 'invalid'}:${revision}`,
    async (signal) => {
      if (maxRefundable < 1 || validRefundUnits === null) return null;
      return request<RefundQuote>(
        `/enrollments/${encodeURIComponent(enrollment.id)}/refund-quote?units=${validRefundUnits}`,
        { signal },
      );
    },
  );

  const orders =
    ordersLoad.result.state === 'ready'
      ? ordersLoad.result.data.map((order) => {
          const latest = polledOrders[order.id];
          return latest && latest.version >= order.version ? latest : order;
        })
      : [];

  const pendingOrder = orders.find((order) => order.status === 'pending');
  const inlineOrder =
    (selectedInlineId ? orders.find((order) => order.id === selectedInlineId) : undefined) ??
    pendingOrder;
  const sheetOrder = sheetOrderId ? orders.find((order) => order.id === sheetOrderId) : undefined;
  const canCancelOrderTarget = orders.some(
    ({ id, can_cancel }) => id === cancelOrderTarget?.id && can_cancel,
  );
  const pendingId = inlineOrder?.status === 'pending' ? inlineOrder.id : undefined;

  const applyOrderStatus = useEffectEvent((order: PaymentOrder) => {
    setPolledOrders((previous) => ({ ...previous, [order.id]: order }));
    setSelectedInlineId(order.id);
    if (order.status === 'paid') onBillingChanged();
  });

  const { connected: sseConnected } = useRealtimeStream(
    {
      'payment_order.updated': (payload) => {
        const eventOrderId = typeof payload.order_id === 'string' ? payload.order_id : undefined;
        const targetId = eventOrderId ?? pendingId;
        if (targetId && (targetId === pendingId || payload.enrollment_id === enrollment.id)) {
          void request<PaymentOrder>('/payment-orders/' + encodeURIComponent(targetId), {
            signal: timeoutSignal(),
          })
            .then((order) => {
              if (order.status !== 'pending') {
                applyOrderStatus(order);
              } else {
                ordersLoad.reload();
              }
            })
            .catch(() => {
              ordersLoad.reload();
            });
          return;
        }
        ordersLoad.reload();
        if (payload.status === 'paid') onBillingChanged();
      },
    },
    { userId: enrollment.student_id },
  );

  useEffect(() => {
    if (!pendingId || sseConnected) return;
    const controller = new AbortController();
    let timer: number;
    let delay = ORDER_POLL_MS;

    async function checkStatus() {
      if (!document.hidden) {
        try {
          const order = await request<PaymentOrder>('/payment-orders/' + pendingId, {
            signal: AbortSignal.any([controller.signal, timeoutSignal()]),
          });
          if (controller.signal.aborted) return;
          setFailedPollId(undefined);
          if (order.status !== 'pending') {
            applyOrderStatus(order);
            return;
          }
          delay = ORDER_POLL_MS;
        } catch {
          if (controller.signal.aborted) return;
          setFailedPollId(pendingId);
          delay = Math.min(delay * 2, 30_000);
        }
      }
      timer = window.setTimeout(() => void checkStatus(), delay);
    }

    timer = window.setTimeout(() => void checkStatus(), delay);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [pendingId, sseConnected]);

  const effectiveAppliedVoucher =
    appliedVoucher?.valid &&
    appliedVoucher.enrollment_id === enrollment.id &&
    quote?.credit_units != null &&
    appliedVoucher.credit_units === quote.credit_units
      ? appliedVoucher
      : null;

  function handleValidateVoucher() {
    const code = voucherInput.trim().toUpperCase();
    if (!code || !quote?.available) return;
    const requestedUnits = quote.credit_units;
    const requestedEnrollmentId = enrollment.id;
    setVoucherFeedback({});
    void validateVoucherAction.run(
      async () => {
        const res = await validateVoucherAction.send<VoucherValidation>('/vouchers/validate', {
          method: 'POST',
          body: {
            code,
            enrollment_id: requestedEnrollmentId,
            credit_units: requestedUnits,
          },
        });
        if (!res.valid) {
          setAppliedVoucher(null);
          const msg = billingErrorMessage(
            new ApiError(res.blocked_code ?? 'VOUCHER_NOT_FOUND', 409),
            errorMessage,
          );
          setVoucherFeedback({ error: msg });
        } else {
          setAppliedVoucher({
            ...res,
            credit_units: requestedUnits,
            enrollment_id: requestedEnrollmentId,
          });
          setVoucherFeedback({
            ok: `Áp dụng mã ${res.code} thành công (-${formatVnd(res.discount_vnd)}).`,
          });
        }
      },
      (caught) => {
        setAppliedVoucher(null);
        return billingErrorMessage(caught, errorMessage);
      },
    );
  }

  function handleApplyReferral(event: React.FormEvent) {
    event.preventDefault();
    const code = referralCodeInput.trim().toUpperCase();
    if (!code) return;
    setReferralNotice('');
    void applyReferralAction.run(
      async () => {
        await applyReferralAction.send(
          '/referrals/apply',
          { method: 'POST', body: { code } },
          true,
        );
        setReferralCodeInput('');
        setReferralNotice('Đã áp dụng mã giới thiệu thành công.');
        referralsLoad.reload();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleCreateOrder(event: React.FormEvent) {
    event.preventDefault();
    if (
      !quote?.available ||
      !collectionEnabled ||
      !selectedGateway ||
      (firstPurchase && pendingOrder)
    ) {
      return;
    }
    const explicitGateway =
      Array.isArray(quote.available_gateways) && quote.available_gateways.includes(selectedGateway)
        ? selectedGateway
        : gatewayProvider !== 'default'
          ? gatewayProvider
          : undefined;
    setOrderNotice('');
    void createOrderAction.run(
      async () => {
        const created = await createOrderAction.send<PaymentOrder>(
          '/payment-orders',
          {
            method: 'POST',
            body: {
              enrollment_id: enrollment.id,
              credit_units: quote.credit_units,
              ...(effectiveAppliedVoucher ? { voucher_code: effectiveAppliedVoucher.code } : {}),
              ...(explicitGateway ? { gateway_provider: explicitGateway } : {}),
            },
          },
          true,
        );
        setSelectedInlineId(created.id);
        setAppliedVoucher(null);
        setVoucherInput('');
        setVoucherFeedback({});
        setOrderNotice(
          `Đã tạo lệnh ${gatewayProviderLabel(created.gateway_provider)} ${created.order_code}.`,
        );
        ordersLoad.reload();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleCancelOrderSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!cancelOrderTarget || !canCancelOrderTarget) return;
    void cancelOrderAction.run(
      async () => {
        await cancelOrderAction.send(
          `/payment-orders/${encodeURIComponent(cancelOrderTarget.id)}/cancellations`,
          {
            method: 'POST',
            body: { version: cancelOrderTarget.version, reason: cancelOrderReason.trim() },
          },
          true,
        );
        setCancelOrderTarget(undefined);
        setCancelOrderReason('');
        setOrderNotice('Đã hủy lệnh thanh toán.');
        ordersLoad.reload();
      },
      (caught) => {
        if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(caught))) ordersLoad.reload();
        return billingErrorMessage(caught, errorMessage);
      },
    );
  }

  function handleCreateRefund(event: React.FormEvent) {
    event.preventDefault();
    const trimmedBankName = bankName.trim();
    const trimmedBankAccount = bankAccountNumber.trim();
    const trimmedBankHolder = bankAccountHolder.trim();
    if (
      validRefundUnits === null ||
      refundQuoteLoad.result.state !== 'ready' ||
      !refundQuoteLoad.result.data ||
      !trimmedBankName ||
      !trimmedBankAccount ||
      !trimmedBankHolder
    ) {
      return;
    }
    setRefundNotice('');
    setRefundPanelError('');
    void createRefundAction.run(
      async () => {
        await createRefundAction.send(
          '/refund-requests',
          {
            method: 'POST',
            body: {
              enrollment_id: enrollment.id,
              units: validRefundUnits,
              reason: requestReason.trim(),
              bank_name: trimmedBankName,
              bank_account_number: trimmedBankAccount,
              bank_account_holder: trimmedBankHolder,
            },
          },
          true,
        );
        setRequestReason('');
        setBankName('');
        setBankAccountNumber('');
        setBankAccountHolder('');
        setQuoteUnitsText('1');
        setRefundNotice('Đã tạo yêu cầu hoàn tiền và tạm giữ số buổi tương ứng.');
        onBillingChanged();
      },
      (caught) => billingErrorMessage(caught, errorMessage),
    );
  }

  function handleCancelRefundSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!cancelRefundTarget) return;
    void cancelRefundAction.run(
      async () => {
        await cancelRefundAction.send(
          `/refund-requests/${encodeURIComponent(cancelRefundTarget.id)}/cancellations`,
          {
            method: 'POST',
            body: { version: cancelRefundTarget.version, reason: cancelRefundReason.trim() },
          },
          true,
        );
        setCancelRefundTarget(undefined);
        setCancelRefundReason('');
        setRefundNotice('Đã hủy yêu cầu và hoàn lại số buổi khả dụng.');
        onBillingChanged();
      },
      (caught) => {
        const code = errorCode(caught);
        const msg = billingErrorMessage(caught, errorMessage);
        if (code === 'VERSION_CONFLICT' || code === 'INVALID_STATE') {
          setCancelRefundTarget(undefined);
          setRefundPanelError(msg + ' Danh sách đã được tải lại với phiên bản mới nhất.');
          onBillingChanged();
        }
        return msg;
      },
    );
  }

  // Balance figures derived from creditsLoad + refundsLoad lots balance
  const creditsData = creditsLoad.result.state === 'ready' ? creditsLoad.result.data : undefined;
  const lotsBalance =
    refundsLoad.result.state === 'ready' ? refundsLoad.result.data.lotsData.balance : undefined;

  const available =
    lotsBalance?.available ??
    creditsData?.detailed_totals?.available ??
    creditsData?.totals.available ??
    0;
  const lessonReserved =
    lotsBalance?.lesson_reserved ??
    creditsData?.detailed_totals?.lesson_reserved ??
    creditsData?.totals.reserved ??
    0;
  const refundHeld = lotsBalance?.refund_held ?? creditsData?.detailed_totals?.refund_held ?? 0;
  const consumed =
    lotsBalance?.consumed ??
    creditsData?.detailed_totals?.consumed ??
    creditsData?.totals.consumed ??
    0;
  const refunded = lotsBalance?.refunded ?? 0;
  const totalPackage = available + lessonReserved + refundHeld + consumed;
  const availablePct = totalPackage > 0 ? Math.round((available / totalPackage) * 100) : 0;
  const consumedPct = totalPackage > 0 ? Math.round((consumed / totalPackage) * 100) : 0;

  const currentUnitsValue = units ?? (initialQuote ? String(initialQuote.credit_units) : '');
  const presets = initialQuote
    ? buildUnitPresets(
        initialQuote.min_credit_units,
        initialQuote.max_credit_units,
        initialQuote.credit_units,
      )
    : [];
  const activePreset = presets.some((n) => String(n) === currentUnitsValue.trim())
    ? currentUnitsValue.trim()
    : '';
  const unitPriceQuote = quote?.amount_vnd != null ? quote : initialQuote;
  const unitPrice =
    unitPriceQuote?.amount_vnd != null && unitPriceQuote.credit_units > 0
      ? Math.round(unitPriceQuote.amount_vnd / unitPriceQuote.credit_units)
      : undefined;

  const refundRequests =
    refundsLoad.result.state === 'ready' ? refundsLoad.result.data.refunds : [];
  const pendingRefunds = refundRequests.filter((r) => r.status === 'pending');
  const nextRecordCursor =
    recordsLoad.result.state === 'ready' ? recordsLoad.result.data.next_cursor : null;

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Unified 4-KPI Balance Strip */}
      {creditsLoad.result.state === 'error' ? (
        <LoadState message={creditsLoad.result.message} retry={creditsLoad.reload} />
      ) : creditsLoad.result.state === 'loading' ? (
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Card key={index} className="rounded-2xl p-4 shadow-none">
              <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-2 w-full" />
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {/* KPI 1: Còn lại (preserves aria-label="Số buổi học" + .balance-main dd) */}
          <Card
            aria-label="Số buổi học"
            className="balance justify-between gap-3 rounded-2xl p-4 shadow-none"
          >
            <div className="flex items-start justify-between gap-2">
              <dl className="m-0">
                <div className="balance-main flex flex-col gap-1">
                  <dt className="text-xs font-medium text-muted-foreground">Buổi còn lại</dt>
                  <dd className="text-3xl font-bold leading-none tracking-tight text-foreground tabular-nums">
                    {available}
                  </dd>
                </div>
              </dl>
              {totalPackage > 0 && (
                <span className="text-xs font-semibold text-primary tabular-nums">
                  {availablePct}%
                </span>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Progress value={availablePct} aria-hidden="true" className="h-1.5" />
              <p className="truncate text-[0.6875rem] text-muted-foreground tabular-nums">
                {totalPackage > 0 ? `Trên tổng ${totalPackage} buổi` : 'Chưa có gói buổi'}
              </p>
            </div>
          </Card>

          {/* KPI 2: Giữ chỗ học */}
          <Card
            aria-label="Giữ chỗ học"
            className="justify-between gap-3 rounded-2xl p-4 shadow-none"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">Giữ cho buổi học</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-bold leading-none tracking-tight text-foreground tabular-nums">
                    {lessonReserved}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">buổi</span>
                </div>
              </div>
              {refundHeld > 0 && <Badge variant="warning">+{refundHeld} chờ hoàn</Badge>}
            </div>
            <p className="truncate text-[0.6875rem] text-muted-foreground">Lịch 1–1 đã đặt</p>
          </Card>

          {/* KPI 3: Đã học */}
          <Card
            aria-label="Buổi đã sử dụng"
            className="justify-between gap-3 rounded-2xl p-4 shadow-none"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">Buổi đã sử dụng</span>
                <span className="text-3xl font-bold leading-none tracking-tight text-foreground tabular-nums">
                  {consumed}
                </span>
              </div>
              {totalPackage > 0 && (
                <span className="text-xs font-semibold text-status-success-fg tabular-nums">
                  {consumedPct}%
                </span>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Progress value={consumedPct} aria-hidden="true" className="h-1.5" />
              <p className="truncate text-[0.6875rem] text-muted-foreground tabular-nums">
                {totalPackage > 0 ? `${consumed}/${totalPackage} buổi gói` : 'Chưa học buổi nào'}
              </p>
            </div>
          </Card>

          {/* KPI 4: Đã hoàn */}
          <Card
            aria-label="Buổi đã hoàn tiền"
            className="justify-between gap-3 rounded-2xl p-4 shadow-none"
          >
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">Đã hoàn tiền</span>
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-bold leading-none tracking-tight text-foreground tabular-nums">
                  {refunded}
                </span>
                <span className="text-xs font-medium text-muted-foreground">buổi</span>
              </div>
            </div>
            <p className="truncate text-[0.6875rem] text-muted-foreground tabular-nums">
              {refundHeld > 0
                ? `${refundHeld} buổi chờ duyệt`
                : maxRefundable > 0
                  ? `Hoàn tối đa ${maxRefundable} buổi`
                  : 'Chưa có hoàn buổi'}
            </p>
          </Card>
        </div>
      )}

      {/* 2. Main 2-Column Bento Layout (Option A) */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_396px] xl:items-start">
        {/* Left Column: VietQR Checkout & Unified History Console */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* Card 1: Học phí & VietQR */}
          <Card
            aria-label="Học phí và mã VietQR"
            className="rounded-3xl border border-border bg-card shadow-xs"
          >
            <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Học phí &amp; VietQR
                  </h2>
                  <InfoTip label="Thông tin thanh toán VietQR">
                    Quét mã VietQR hoặc chuyển khoản đúng nội dung để hệ thống tự động cộng buổi
                    học.
                  </InfoTip>
                </div>
                {unitPrice != null && (
                  <Badge variant="outline" className="tabular-nums whitespace-nowrap">
                    {formatVnd(unitPrice)} / buổi
                  </Badge>
                )}
              </div>

              {orderNotice && <Notice>{orderNotice}</Notice>}
              {createOrderAction.error && <Notice error>{createOrderAction.error}</Notice>}
              {firstPurchase && (
                <p className="text-sm">
                  Giáo viên phụ trách <strong>{firstPurchase.mentor_name}</strong>. Bạn có thể đặt
                  lịch sau khi thanh toán được xác nhận.
                </p>
              )}

              {isFreeTrial ? (
                <div
                  data-testid="trial-billing-upgrade-card"
                  className="flex flex-col gap-3 rounded-2xl border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="info">Học thử 1-1 miễn phí (0 ₫)</Badge>
                    </div>
                    <p className="text-sm leading-relaxed text-foreground">
                      Hồ sơ hiện tại là gói học thử miễn phí nên chưa cần chuyển khoản. Sau buổi học
                      thử, bạn có thể chọn khóa học chính thức để đăng ký gói buổi và thanh toán
                      VietQR.
                    </p>
                  </div>
                  <Button asChild className="shrink-0 rounded-full">
                    <Link to="/student/khoa-hoc">
                      <span>Chọn khóa học chính thức</span>
                      <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              ) : defaults.result.state !== 'ready' ? (
                <LoadState
                  {...(defaults.result.state === 'error' && {
                    message: defaults.result.message,
                    retry: defaults.reload,
                  })}
                />
              ) : defaults.result.data?.can_choose_credit_units &&
                collectionEnabled &&
                enabledGateways.length > 0 &&
                selectedGateway ? (
                <form className="flex flex-col gap-4" onSubmit={handleCreateOrder}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    {presets.length > 0 && (
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-muted-foreground">
                          Chọn nhanh gói buổi
                        </span>
                        <ToggleGroup
                          type="single"
                          value={activePreset}
                          aria-label="Chọn nhanh gói buổi"
                          onValueChange={(next) => {
                            if (next) {
                              setUnits(next);
                              setAppliedVoucher(null);
                              setVoucherFeedback({});
                            }
                          }}
                        >
                          {presets.map((count) => (
                            <ToggleGroupItem key={count} value={String(count)}>
                              {count} buổi
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </div>
                    )}

                    <div className="w-full sm:max-w-[11rem]">
                      <Field id={`qr-units-${enrollment.id}`} label="Số buổi muốn mua">
                        <InputGroup>
                          <InputGroupInput
                            id={`qr-units-${enrollment.id}`}
                            type="number"
                            min={defaults.result.data.min_credit_units}
                            max={defaults.result.data.max_credit_units}
                            step={1}
                            value={currentUnitsValue}
                            onChange={(event) => {
                              setUnits(event.target.value);
                              setAppliedVoucher(null);
                              setVoucherFeedback({});
                            }}
                            required
                          />
                          <InputGroupAddon>buổi</InputGroupAddon>
                        </InputGroup>
                      </Field>
                    </div>
                  </div>

                  {/* Voucher + Gateway selector */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field id={`voucher-code-${enrollment.id}`} label="Mã giảm giá (nếu có)">
                      <div className="flex gap-2">
                        <Input
                          id={`voucher-code-${enrollment.id}`}
                          placeholder="Ví dụ: WELCOME20"
                          value={voucherInput}
                          maxLength={40}
                          onChange={(event) => {
                            setVoucherInput(event.target.value.toUpperCase());
                            if (appliedVoucher) {
                              setAppliedVoucher(null);
                              setVoucherFeedback({});
                            }
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={
                            validateVoucherAction.busy || !voucherInput.trim() || !quote?.available
                          }
                          onClick={handleValidateVoucher}
                        >
                          <IconTicket data-icon="inline-start" aria-hidden="true" />
                          <span>{validateVoucherAction.busy ? 'Đang kiểm tra…' : 'Áp dụng'}</span>
                        </Button>
                      </div>
                    </Field>

                    <Field id={`gateway-select-${enrollment.id}`} label="Cổng thanh toán">
                      <NativeSelect
                        id={`gateway-select-${enrollment.id}`}
                        value={selectedGateway}
                        onChange={(event) =>
                          setGatewayProvider(event.target.value as GatewayProvider)
                        }
                      >
                        {enabledGateways.map((provider) => (
                          <option key={provider} value={provider}>
                            {gatewayProviderLabel(provider)}
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                  </div>

                  {voucherFeedback.error && <Notice error>{voucherFeedback.error}</Notice>}
                  {validateVoucherAction.error && (
                    <Notice error>{validateVoucherAction.error}</Notice>
                  )}
                  {voucherFeedback.ok && <Notice>{voucherFeedback.ok}</Notice>}

                  {customQuantity !== undefined && customQuote.result.state === 'error' && (
                    <LoadState message={customQuote.result.message} retry={customQuote.reload} />
                  )}
                  {initialQuote?.can_choose_credit_units && quote?.blocked_code && (
                    <Notice error>
                      {billingErrorMessage(new ApiError(quote.blocked_code, 422), errorMessage)}
                    </Notice>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-muted/70 px-4 py-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        Tổng thanh toán
                      </span>
                      <div className="flex flex-wrap items-baseline gap-2">
                        {effectiveAppliedVoucher ? (
                          <>
                            <span className="text-sm text-muted-foreground line-through tabular-nums whitespace-nowrap">
                              {formatVnd(effectiveAppliedVoucher.gross_amount_vnd)}
                            </span>
                            <strong className="text-xl font-bold text-foreground tabular-nums whitespace-nowrap">
                              {formatVnd(effectiveAppliedVoucher.final_amount_vnd)}
                            </strong>
                            <Badge
                              variant="secondary"
                              className="font-mono text-xs whitespace-nowrap"
                            >
                              -{formatVnd(effectiveAppliedVoucher.discount_vnd)}
                            </Badge>
                          </>
                        ) : (
                          <strong className="text-xl font-bold text-foreground tabular-nums whitespace-nowrap">
                            {quote?.amount_vnd != null ? formatVnd(quote.amount_vnd) : 'Đang tính…'}
                          </strong>
                        )}
                        {quote?.credit_units != null && (
                          <span className="text-xs font-medium text-muted-foreground tabular-nums whitespace-nowrap">
                            {quote.credit_units} buổi
                          </span>
                        )}
                      </div>
                      {initialQuote?.qr_valid_minutes && (
                        <span className="text-xs text-muted-foreground">
                          Mã có hiệu lực {initialQuote.qr_valid_minutes} phút kể từ lúc tạo.
                        </span>
                      )}
                    </div>
                    <Button
                      type="submit"
                      className="rounded-full"
                      disabled={
                        createOrderAction.busy ||
                        !quote?.available ||
                        Boolean(firstPurchase && pendingOrder)
                      }
                    >
                      {isVietQrGateway(selectedGateway) ? (
                        <IconQrcode data-icon="inline-start" aria-hidden="true" />
                      ) : (
                        <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                      )}
                      <span>{gatewaySubmitLabel(selectedGateway, createOrderAction.busy)}</span>
                    </Button>
                  </div>
                </form>
              ) : (
                <Notice
                  tone={
                    isBillingPauseCode(blockedQuoteCode) || !collectionEnabled ? 'warning' : 'error'
                  }
                >
                  {billingErrorMessage(
                    new ApiError(
                      blockedQuoteCode,
                      isBillingPauseCode(blockedQuoteCode) || !collectionEnabled ? 503 : 409,
                    ),
                    errorMessage,
                  )}
                </Notice>
              )}

              {inlineOrder && (
                <div className="flex flex-col gap-2.5 border-t border-border pt-4">
                  {pendingId && (
                    <p className="text-xs text-muted-foreground" role="status">
                      {failedPollId === pendingId
                        ? 'Chưa thể kiểm tra trạng thái. Hệ thống sẽ thử lại hoặc bạn bấm Làm mới.'
                        : 'Trạng thái tự cập nhật khi bạn mở trang này.'}
                    </p>
                  )}
                  <VietQrCard
                    order={inlineOrder}
                    {...(inlineOrder.can_cancel && {
                      onCancel: () => {
                        cancelOrderAction.clearError();
                        setCancelOrderReason('');
                        setCancelOrderTarget(inlineOrder);
                      },
                    })}
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Card 2: Unified History Console */}
          <Card
            aria-label="Lịch sử thanh toán và biến động"
            className="rounded-3xl border border-border bg-card shadow-xs"
          >
            <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
              <Tabs
                value={historyTab}
                onValueChange={(val) =>
                  setHistoryTab(val as 'all' | 'vietqr' | 'refunds' | 'ledger')
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold tracking-tight text-foreground">
                      Lịch sử thanh toán
                    </h2>
                    {pendingRefunds.length > 0 && (
                      <Badge variant="warning">{pendingRefunds.length} chờ duyệt</Badge>
                    )}
                  </div>
                  <div className="max-w-full">
                    <TabsList
                      className="h-auto w-full flex-wrap justify-start rounded-2xl sm:w-fit sm:flex-nowrap sm:justify-center sm:rounded-full"
                      aria-label="Lọc lịch sử học phí"
                    >
                      <TabsTrigger value="all">Tất cả</TabsTrigger>
                      <TabsTrigger value="vietqr">VietQR</TabsTrigger>
                      <TabsTrigger value="refunds">Hoàn buổi</TabsTrigger>
                      <TabsTrigger value="ledger">Biến động</TabsTrigger>
                    </TabsList>
                  </div>
                </div>

                {/* Tab: Tất cả (Lệnh VietQR + Giao dịch ghi nhận) */}
                <TabsContent value="all" className="flex flex-col gap-5 pt-2">
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">Lệnh VietQR</h3>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {orders.length} lệnh
                      </span>
                    </div>
                    {ordersLoad.result.state !== 'ready' ? (
                      <LoadState
                        {...(ordersLoad.result.state === 'error' && {
                          message: ordersLoad.result.message,
                          retry: ordersLoad.reload,
                        })}
                      />
                    ) : orders.length === 0 ? (
                      <Empty>Chưa có lệnh chuyển khoản VietQR nào.</Empty>
                    ) : (
                      <div className="divide-y divide-border border-t border-border">
                        {orders.map((order) => (
                          <div
                            className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                            key={order.id}
                          >
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <strong className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold tabular-nums text-foreground">
                                <span className="font-mono whitespace-nowrap">
                                  {order.order_code}
                                </span>
                                <span className="whitespace-nowrap">
                                  {formatVnd(order.amount_vnd)}
                                </span>
                                <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
                                  ({order.credit_units} buổi)
                                </span>
                              </strong>
                              <span className="block text-xs text-muted-foreground tabular-nums">
                                {fullDay(order.created_at)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                              <OrderStatusBadge status={order.status} />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-full"
                                onClick={() => {
                                  if (order.status === 'pending') setSelectedInlineId(order.id);
                                  else setSheetOrderId(order.id);
                                }}
                              >
                                {order.status === 'pending' ? 'Xem mã' : 'Chi tiết'}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <Separator />

                  {/* Giao dịch ghi nhận (keeps #student-payment-records heading always visible on default tab) */}
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center gap-1.5">
                      <h2
                        id="student-payment-records"
                        className="text-sm font-semibold text-foreground"
                      >
                        Giao dịch ghi nhận
                      </h2>
                      <InfoTip label="Thông tin giao dịch ghi nhận">
                        Các khoản thu học phí do trung tâm ghi nhận trực tiếp.
                      </InfoTip>
                    </div>
                    {recordsLoad.result.state !== 'ready' ? (
                      <LoadState
                        {...(recordsLoad.result.state === 'error' && {
                          message: recordsLoad.result.message,
                          retry: recordsLoad.reload,
                        })}
                      />
                    ) : recordsLoad.result.data.items.length ? (
                      <div className="divide-y divide-border border-t border-border">
                        {recordsLoad.result.data.items.map((record) => (
                          <div
                            className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                            key={record.id}
                          >
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <strong className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold tabular-nums text-foreground">
                                <span className="whitespace-nowrap">
                                  {formatVnd(record.amount_vnd)}
                                </span>
                                <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
                                  {record.credit_units} buổi
                                </span>
                              </strong>
                              <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
                                <span className="whitespace-nowrap">
                                  {record.method === 'cash'
                                    ? 'Tiền mặt'
                                    : record.method === 'complimentary'
                                      ? 'Tặng / Miễn phí'
                                      : 'Chuyển khoản'}
                                </span>
                                <span className="whitespace-nowrap">
                                  · {calendarDate(record.created_at)}
                                </span>
                              </span>
                              <span
                                className={cn(
                                  'block truncate text-xs text-muted-foreground',
                                  !/^TRIAL-/i.test(record.reference) && 'font-mono',
                                )}
                              >
                                {formatPaymentReferenceLabel(record.reference)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                              <PaymentStatusBadge status={record.status} />
                              {record.status === 'confirmed' && (
                                <>
                                  <Button
                                    asChild
                                    variant="outline"
                                    size="sm"
                                    className="rounded-full"
                                  >
                                    <a
                                      href={`/api/v1/payment-records/${encodeURIComponent(record.id)}/invoice.pdf`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-describedby={`learner-invoice-tab-${record.id}`}
                                    >
                                      <IconFileTypePdf
                                        data-icon="inline-start"
                                        aria-hidden="true"
                                      />
                                      <span>Hóa đơn PDF</span>
                                    </a>
                                  </Button>
                                  <span id={`learner-invoice-tab-${record.id}`} className="sr-only">
                                    Mở hóa đơn PDF ở tab mới
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <Empty>Chưa có giao dịch ghi nhận.</Empty>
                    )}
                    <PageControls
                      label="Trang giao dịch"
                      previous={recordPages.previous}
                      next={nextRecordCursor ? () => recordPages.next(nextRecordCursor) : undefined}
                    />
                  </div>
                </TabsContent>

                {/* Tab: VietQR (Table view) */}
                <TabsContent value="vietqr" className="pt-2">
                  {ordersLoad.result.state !== 'ready' ? (
                    <LoadState
                      {...(ordersLoad.result.state === 'error' && {
                        message: ordersLoad.result.message,
                        retry: ordersLoad.reload,
                      })}
                    />
                  ) : orders.length === 0 ? (
                    <Empty>Chưa có lệnh chuyển khoản VietQR nào.</Empty>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Mã lệnh</TableHead>
                          <TableHead>Gói</TableHead>
                          <TableHead className="text-right">Số tiền</TableHead>
                          <TableHead>Trạng thái</TableHead>
                          <TableHead className="text-right">Thao tác</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {orders.map((order) => (
                          <TableRow key={order.id}>
                            <TableCell className="font-mono text-xs font-semibold">
                              <div>{order.order_code}</div>
                              <span className="font-sans font-normal text-muted-foreground tabular-nums">
                                {calendarDate(order.created_at)}
                              </span>
                            </TableCell>
                            <TableCell className="tabular-nums whitespace-nowrap">
                              {order.credit_units} buổi
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">
                              {formatVnd(order.amount_vnd)}
                            </TableCell>
                            <TableCell>
                              <OrderStatusBadge status={order.status} />
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-full"
                                onClick={() => {
                                  if (order.status === 'pending') {
                                    setSelectedInlineId(order.id);
                                    setHistoryTab('all');
                                  } else {
                                    setSheetOrderId(order.id);
                                  }
                                }}
                              >
                                {order.status === 'pending' ? 'Xem mã' : 'Chi tiết'}
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* Tab: Yêu cầu hoàn buổi */}
                <TabsContent value="refunds" className="pt-2">
                  {refundsLoad.result.state !== 'ready' ? (
                    <LoadState
                      {...(refundsLoad.result.state === 'error' && {
                        message: refundsLoad.result.message,
                        retry: refundsLoad.reload,
                      })}
                    />
                  ) : refundRequests.length === 0 ? (
                    <Empty>Chưa có yêu cầu hoàn buổi nào.</Empty>
                  ) : (
                    <div className="divide-y divide-border border-t border-border">
                      {refundRequests.map((refund) => (
                        <div
                          className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                          key={refund.id}
                        >
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <strong className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold tabular-nums text-foreground">
                              <span className="whitespace-nowrap">
                                {formatVnd(refund.amount_vnd)}
                              </span>
                              <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
                                {refund.units} buổi
                              </span>
                            </strong>
                            <span className="block text-xs text-muted-foreground">
                              {refund.reason} · {fullDay(refund.created_at)}
                            </span>
                            {refund.review_note && (
                              <span className="block text-xs text-muted-foreground">
                                Ghi chú: {refund.review_note}
                              </span>
                            )}
                            {(refund.bank_name ||
                              refund.bank_account_number ||
                              refund.bank_account_holder) && (
                              <span className="block text-xs text-muted-foreground">
                                Tài khoản nhận:{' '}
                                {[
                                  refund.bank_name,
                                  refund.bank_account_number,
                                  refund.bank_account_holder,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )}
                            {refund.payout_reference && (
                              <span className="block font-mono text-xs text-muted-foreground">
                                Mã chi trả: {refund.payout_reference}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <RefundStatusBadge status={refund.status} />
                            {refund.status === 'pending' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-full"
                                onClick={() => {
                                  cancelRefundAction.clearError();
                                  setCancelRefundReason('');
                                  setCancelRefundTarget(refund);
                                }}
                              >
                                Hủy yêu cầu
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </TabsContent>

                {/* Tab: Biến động số buổi */}
                <TabsContent value="ledger" className="pt-1">
                  <CreditLedgerTable
                    enrollmentId={enrollment.id}
                    role="student"
                    revision={revision}
                  />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>

        {/* Right Sticky Column (396px): Active Credit Lots + Compact Refund Form */}
        <div className="flex min-w-0 flex-col gap-5 xl:sticky xl:top-22">
          {/* Card 3: Gói buổi đang dùng */}
          <Card
            aria-label="Gói buổi đang dùng"
            className="rounded-3xl border border-border bg-card shadow-xs"
          >
            <CardContent className="flex flex-col gap-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Gói buổi đang dùng
                  </h2>
                  <InfoTip label="Thứ tự sử dụng gói buổi">
                    Hệ thống trừ buổi học và hoàn tiền theo thứ tự thanh toán từ cũ đến mới (FIFO).
                  </InfoTip>
                </div>
              </div>

              {refundsLoad.result.state !== 'ready' ? (
                <div className="flex flex-col gap-2.5" role="status">
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : refundsLoad.result.data.lotsData.lots.length === 0 ? (
                <Empty>Chưa có gói thanh toán đã xác nhận.</Empty>
              ) : (
                (() => {
                  const { lots, balance } = refundsLoad.result.data.lotsData;
                  const lotAllocations = computeLotDisplayAllocations(lots, balance);
                  return (
                    <div className="flex flex-col divide-y divide-border/70 border-t border-border/70">
                      {lots.map((lot) => {
                        const alloc = lotAllocations.get(lot.id) ?? {
                          available: lot.remaining_units,
                          reserved: 0,
                          consumed: 0,
                          held: lot.held_units,
                        };
                        const pct =
                          lot.total_units > 0
                            ? Math.round((alloc.available / lot.total_units) * 100)
                            : 0;
                        const lotRefLabel = formatPaymentReferenceLabel(lot.payment_reference);
                        const detailParts = [
                          alloc.reserved > 0 ? `Đang giữ lịch: ${alloc.reserved}` : '',
                          alloc.consumed > 0 ? `Đã học: ${alloc.consumed}` : '',
                          lot.held_units > 0 ? `Giữ hoàn: ${lot.held_units}` : '',
                          lot.refunded_units > 0 ? `Đã hoàn: ${lot.refunded_units}` : '',
                          lot.expired_units > 0 ? `Hết hạn: ${lot.expired_units}` : '',
                          lot.transferred_units > 0 ? `Đã chuyển: ${lot.transferred_units}` : '',
                        ].filter(Boolean);
                        return (
                          <div
                            key={lot.id}
                            className="flex flex-col gap-2 py-3.5 first:pt-3 last:pb-0"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={cn(
                                  'text-xs font-semibold text-foreground',
                                  !/^TRIAL-/i.test(lot.payment_reference) && 'font-mono',
                                )}
                              >
                                {lotRefLabel}
                              </span>
                              <Badge
                                variant={
                                  lot.lot_source === 'confirmed_payment' ? 'success' : 'warning'
                                }
                                className={cn(
                                  'pill',
                                  lot.lot_source === 'confirmed_payment' ? 'positive' : 'pending',
                                )}
                              >
                                {lot.lot_source === 'confirmed_payment' ? (
                                  <IconShieldCheck size={13} aria-hidden="true" />
                                ) : null}
                                <span>
                                  {lot.lot_source === 'confirmed_payment'
                                    ? 'Đã xác thực'
                                    : 'Chờ xác nhận'}
                                </span>
                              </Badge>
                            </div>
                            <Progress value={pct} aria-hidden="true" className="h-1.5" />
                            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                              <strong className="font-semibold text-foreground">
                                Còn {alloc.available}/{lot.total_units} buổi
                              </strong>
                              <span className="text-muted-foreground whitespace-nowrap">
                                {formatVnd(lot.amount_vnd)}
                              </span>
                            </div>
                            {lot.expires_at && (
                              <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
                                Hạn sử dụng: {fullDay(lot.expires_at)}
                              </p>
                            )}
                            {detailParts.length > 0 && (
                              <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
                                {detailParts.join(' · ')}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()
              )}
            </CardContent>
          </Card>

          {/* Card 4: Hoàn buổi chưa học (preserves role="region" aria-label="Hoàn tiền theo thứ tự FIFO" & .balance-chip selectors) */}
          <Card
            role="region"
            aria-label="Hoàn tiền theo thứ tự FIFO"
            className="rounded-3xl border border-border bg-card shadow-xs"
          >
            <CardContent className="flex flex-col gap-4 p-5">
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Hoàn buổi chưa học
                </h2>
                <InfoTip label="Thông tin hoàn buổi FIFO">
                  Hoàn lại các buổi khả dụng theo thứ tự thanh toán từ cũ đến mới.
                </InfoTip>
              </div>

              {refundNotice && <Notice>{refundNotice}</Notice>}
              {refundPanelError && <Notice error>{refundPanelError}</Notice>}

              {refundsLoad.result.state !== 'ready' ? (
                <LoadState
                  {...(refundsLoad.result.state === 'error' && {
                    message: refundsLoad.result.message,
                    retry: refundsLoad.reload,
                  })}
                />
              ) : (
                <div className="flex flex-col gap-4">
                  <dl
                    className="grid grid-cols-2 divide-x divide-border/70 border-y border-border/70 py-2.5"
                    aria-label="Số dư khả dụng cho hoàn buổi"
                  >
                    <div className="balance-chip pr-3">
                      <dt className="text-xs font-medium text-muted-foreground">Buổi còn lại</dt>
                      <dd className="mt-1 text-lg font-bold tabular-nums text-foreground">
                        {refundsLoad.result.data.lotsData.balance.available}
                      </dd>
                    </div>
                    <div className="balance-chip pl-3">
                      <dt className="text-xs font-medium text-muted-foreground">
                        Đang giữ chờ hoàn
                      </dt>
                      <dd className="mt-1 text-lg font-bold tabular-nums text-foreground">
                        {refundsLoad.result.data.lotsData.balance.refund_held}
                      </dd>
                    </div>
                  </dl>

                  {refundsLoad.result.data.lotsData.legacy_blocked && (
                    <Notice error>
                      Hồ sơ có giao dịch cũ chưa xác nhận nguồn thu nên tạm khóa tạo yêu cầu hoàn
                      tiền. Vui lòng liên hệ trung tâm để hỗ trợ.
                    </Notice>
                  )}

                  {defaultQuoteError ? (
                    <Notice error>{defaultQuoteError}</Notice>
                  ) : maxRefundable < 1 ? (
                    <Empty>Hiện không có buổi khả dụng để hoàn.</Empty>
                  ) : (
                    <form className="flex flex-col gap-3.5" onSubmit={handleCreateRefund}>
                      <Field
                        id={`refund-units-${enrollment.id}`}
                        label="Số buổi muốn hoàn"
                        error={unitsError}
                      >
                        <InputGroup>
                          <InputGroupInput
                            id={`refund-units-${enrollment.id}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={maxRefundable}
                            step={1}
                            value={quoteUnitsText}
                            onChange={(event) => setQuoteUnitsText(event.target.value)}
                            required
                          />
                          <InputGroupAddon>/ {maxRefundable} buổi</InputGroupAddon>
                        </InputGroup>
                      </Field>

                      {validRefundUnits !== null && refundQuoteLoad.result.state === 'loading' && (
                        <div
                          className="flex flex-col gap-2 rounded-xl bg-muted/50 px-3.5 py-2.5"
                          role="status"
                        >
                          <Skeleton className="h-5 w-40" />
                        </div>
                      )}

                      {validRefundUnits !== null && refundQuoteLoad.result.state === 'error' && (
                        <LoadState
                          message={refundQuoteLoad.result.message}
                          retry={refundQuoteLoad.reload}
                        />
                      )}

                      {refundQuoteLoad.result.state === 'ready' && refundQuoteLoad.result.data && (
                        <div
                          className="flex flex-col gap-2 rounded-xl border border-border bg-muted/35 px-3.5 py-2.5"
                          aria-live="polite"
                        >
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="text-muted-foreground">Hoàn dự kiến</span>
                            <strong className="font-semibold tabular-nums whitespace-nowrap text-foreground">
                              {formatVnd(refundQuoteLoad.result.data.amount_vnd)}
                            </strong>
                          </div>
                          {refundQuoteLoad.result.data.allocations.length > 0 && (
                            <Collapsible open={allocationsOpen} onOpenChange={setAllocationsOpen}>
                              <CollapsibleTrigger asChild>
                                <button
                                  type="button"
                                  className="inline-flex min-h-11 cursor-pointer items-center gap-1 px-1 text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  <span>Chi tiết phân bổ</span>
                                  <IconChevronDown
                                    size={14}
                                    stroke={1.75}
                                    aria-hidden="true"
                                    className={cn(
                                      'transition-transform',
                                      allocationsOpen && 'rotate-180',
                                    )}
                                  />
                                </button>
                              </CollapsibleTrigger>
                              <CollapsibleContent className="mt-1.5 flex flex-col gap-1 border-t border-border/60 pt-1.5">
                                {refundQuoteLoad.result.data.allocations.map((alloc) => (
                                  <span
                                    key={alloc.lot_id}
                                    className="block text-xs tabular-nums text-muted-foreground"
                                  >
                                    Lô {alloc.lot_id.slice(0, 8)}…: {alloc.units} buổi →{' '}
                                    {formatVnd(alloc.amount_vnd)}
                                  </span>
                                ))}
                              </CollapsibleContent>
                            </Collapsible>
                          )}
                        </div>
                      )}

                      <Field
                        id={`refund-bank-name-${enrollment.id}`}
                        label="Tên ngân hàng nhận hoàn tiền"
                      >
                        <Input
                          id={`refund-bank-name-${enrollment.id}`}
                          placeholder="Ví dụ: Vietcombank, MB Bank, Techcombank"
                          value={bankName}
                          maxLength={120}
                          required
                          onChange={(event) => setBankName(event.target.value)}
                        />
                      </Field>

                      <Field
                        id={`refund-bank-account-${enrollment.id}`}
                        label="Số tài khoản ngân hàng"
                      >
                        <Input
                          id={`refund-bank-account-${enrollment.id}`}
                          placeholder="Ví dụ: 0123456789"
                          value={bankAccountNumber}
                          maxLength={64}
                          required
                          onChange={(event) => setBankAccountNumber(event.target.value)}
                        />
                      </Field>

                      <Field id={`refund-bank-holder-${enrollment.id}`} label="Tên chủ tài khoản">
                        <Input
                          id={`refund-bank-holder-${enrollment.id}`}
                          placeholder="Ví dụ: NGUYEN VAN A"
                          value={bankAccountHolder}
                          maxLength={120}
                          required
                          onChange={(event) => setBankAccountHolder(event.target.value)}
                        />
                      </Field>

                      <Field id={`refund-reason-${enrollment.id}`} label="Lý do hoàn tiền">
                        <Textarea
                          id={`refund-reason-${enrollment.id}`}
                          rows={3}
                          placeholder="Ví dụ: Thay đổi lịch công tác cần bảo lưu buổi."
                          value={requestReason}
                          maxLength={2000}
                          required
                          onChange={(event) => setRequestReason(event.target.value)}
                        />
                      </Field>

                      {createRefundAction.error && (
                        <Notice error>{createRefundAction.error}</Notice>
                      )}

                      <Button
                        type="submit"
                        variant="outline"
                        className="w-full rounded-full"
                        disabled={
                          createRefundAction.busy ||
                          refundsLoad.result.data.lotsData.legacy_blocked ||
                          validRefundUnits === null ||
                          refundQuoteLoad.result.state !== 'ready' ||
                          !refundQuoteLoad.result.data ||
                          !bankName.trim() ||
                          !bankAccountNumber.trim() ||
                          !bankAccountHolder.trim() ||
                          !requestReason.trim()
                        }
                      >
                        <IconCash data-icon="inline-start" aria-hidden="true" />
                        <span>
                          {createRefundAction.busy ? 'Đang gửi…' : 'Gửi yêu cầu hoàn tiền'}
                        </span>
                      </Button>
                    </form>
                  )}

                  {pendingRefunds.length > 0 && (
                    <div className="flex flex-col gap-2 border-t border-border pt-3">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Yêu cầu đang chờ duyệt
                      </span>
                      <div className="flex flex-col divide-y divide-border/70">
                        {pendingRefunds.map((refund) => (
                          <div
                            key={refund.id}
                            className="flex flex-col gap-2 py-2.5 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0 flex-1">
                              <strong className="flex flex-wrap items-baseline gap-x-1.5 text-xs font-semibold tabular-nums text-foreground">
                                <span className="whitespace-nowrap">{refund.units} buổi</span>
                                <span className="whitespace-nowrap">
                                  {formatVnd(refund.amount_vnd)}
                                </span>
                              </strong>
                              <span className="block truncate text-xs text-muted-foreground">
                                {refund.reason}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <RefundStatusBadge status={refund.status} />
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="rounded-full"
                                onClick={() => {
                                  cancelRefundAction.clearError();
                                  setCancelRefundReason('');
                                  setCancelRefundTarget(refund);
                                }}
                              >
                                Hủy yêu cầu
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Card 5: Giới thiệu bạn bè (Referral) */}
          {referralsLoad.result.state === 'ready' &&
            referralsLoad.result.data &&
            (() => {
              const referralData = referralsLoad.result.data;
              return (
                <Card
                  aria-label="Giới thiệu bạn bè"
                  className="rounded-3xl border border-border bg-card shadow-xs"
                >
                  <CardContent className="flex flex-col gap-3.5 p-5">
                    <div className="flex items-center gap-2">
                      <IconGift
                        size={18}
                        stroke={1.75}
                        className="text-primary"
                        aria-hidden="true"
                      />
                      <h2 className="text-base font-semibold tracking-tight text-foreground">
                        Giới thiệu bạn bè
                      </h2>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Chia sẻ mã giới thiệu của bạn. Khi bạn bè hoàn tất thanh toán đầu tiên, bạn
                      {referralData.reward_policy &&
                      typeof referralData.reward_policy.discount_vnd === 'number' ? (
                        <>
                          {' '}
                          nhận ngay voucher ưu đãi{' '}
                          {formatVnd(referralData.reward_policy.discount_vnd)}
                          {typeof referralData.reward_policy.min_order_vnd === 'number' &&
                          referralData.reward_policy.min_order_vnd > 0
                            ? ` (áp dụng cho đơn từ ${formatVnd(referralData.reward_policy.min_order_vnd)}, hiệu lực ${referralData.reward_policy.valid_days} ngày)`
                            : typeof referralData.reward_policy.valid_days === 'number'
                              ? ` (hiệu lực ${referralData.reward_policy.valid_days} ngày)`
                              : ''}
                          .
                        </>
                      ) : (
                        ' nhận ngay voucher ưu đãi theo chính sách hiện hành.'
                      )}
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2">
                      <span className="font-mono text-sm font-bold tracking-wider text-foreground">
                        {referralData.code}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          void navigator.clipboard.writeText(referralData.code);
                          setReferralCopied(true);
                          window.setTimeout(() => setReferralCopied(false), 1800);
                        }}
                      >
                        <IconCopy data-icon="inline-start" aria-hidden="true" />
                        <span>{referralCopied ? 'Đã sao chép' : 'Sao chép'}</span>
                      </Button>
                    </div>

                    {referralData.applied_referral_code ? (
                      <p className="text-xs text-muted-foreground">
                        Đã áp dụng mã giới thiệu:{' '}
                        <strong className="font-mono text-foreground">
                          {referralData.applied_referral_code}
                        </strong>
                      </p>
                    ) : (
                      <form className="flex flex-col gap-2" onSubmit={handleApplyReferral}>
                        <Field
                          id={`referral-apply-${enrollment.id}`}
                          label="Nhập mã giới thiệu từ bạn bè"
                        >
                          <div className="flex gap-2">
                            <Input
                              id={`referral-apply-${enrollment.id}`}
                              placeholder="FDREF..."
                              value={referralCodeInput}
                              maxLength={32}
                              onChange={(e) => setReferralCodeInput(e.target.value.toUpperCase())}
                            />
                            <Button
                              type="submit"
                              variant="outline"
                              size="sm"
                              disabled={applyReferralAction.busy || !referralCodeInput.trim()}
                            >
                              {applyReferralAction.busy ? 'Đang gửi…' : 'Áp dụng'}
                            </Button>
                          </div>
                        </Field>
                        {referralNotice && <Notice>{referralNotice}</Notice>}
                        {applyReferralAction.error && (
                          <Notice error>{applyReferralAction.error}</Notice>
                        )}
                      </form>
                    )}

                    {Array.isArray(referralData.rewards) && referralData.rewards.length > 0 && (
                      <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
                        <span className="text-xs font-medium text-muted-foreground">
                          Lịch sử giới thiệu ({referralData.rewarded_count}/
                          {referralData.referral_count} thành công)
                        </span>
                        {referralData.rewards.map((rw) => (
                          <div
                            key={rw.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate text-foreground">
                              {rw.referred_display_name}
                            </span>
                            {rw.reward_voucher_code ? (
                              <Badge variant="success" className="font-mono">
                                {rw.reward_voucher_code}
                              </Badge>
                            ) : (
                              <Badge variant="outline">Chờ thanh toán</Badge>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })()}
        </div>
      </div>

      {/* Receipt Detail Sheet */}
      <Sheet
        open={Boolean(sheetOrder)}
        onOpenChange={(open) => {
          if (!open) setSheetOrderId(undefined);
        }}
      >
        <SheetContent
          side="right"
          workspaceShell="learner"
          className="w-full overflow-y-auto sm:max-w-[440px]"
        >
          <SheetHeader>
            <SheetTitle>Chi tiết lệnh VietQR</SheetTitle>
            <SheetDescription>{sheetOrder?.order_code ?? ''}</SheetDescription>
          </SheetHeader>
          {sheetOrder && (
            <div className="p-4">
              <VietQrCard order={sheetOrder} />
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Cancel VietQR Order Modal */}
      {cancelOrderTarget && (
        <Modal
          title={`Hủy lệnh ${cancelOrderTarget.order_code}`}
          close={() => setCancelOrderTarget(undefined)}
          busy={cancelOrderAction.busy}
          initialFocusId="cancel-order-reason"
        >
          <p className="text-sm text-muted-foreground">
            Lệnh thanh toán {formatVnd(cancelOrderTarget.amount_vnd)} cho{' '}
            {cancelOrderTarget.credit_units} buổi sẽ bị hủy và không thể tự động xác nhận nữa.
          </p>
          <form className="mt-4 flex flex-col gap-4" onSubmit={handleCancelOrderSubmit}>
            <Field id="cancel-order-reason" label="Lý do hủy">
              <Textarea
                id="cancel-order-reason"
                value={cancelOrderReason}
                maxLength={1000}
                required
                onChange={(event) => setCancelOrderReason(event.target.value)}
              />
            </Field>
            {!canCancelOrderTarget && ordersLoad.result.state === 'ready' && (
              <Notice error>
                Lệnh đã thay đổi trạng thái. Kiểm tra chi tiết lệnh trước khi tiếp tục.
              </Notice>
            )}
            {cancelOrderAction.error && <Notice error>{cancelOrderAction.error}</Notice>}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={cancelOrderAction.busy}
                onClick={() => setCancelOrderTarget(undefined)}
              >
                Quay lại
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={
                  cancelOrderAction.busy || !cancelOrderReason.trim() || !canCancelOrderTarget
                }
              >
                {cancelOrderAction.busy ? 'Đang hủy…' : 'Xác nhận hủy lệnh'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Cancel Refund Modal */}
      {cancelRefundTarget && (
        <Modal
          title="Hủy yêu cầu hoàn tiền"
          close={() => setCancelRefundTarget(undefined)}
          busy={cancelRefundAction.busy}
          initialFocusId="refund-cancel-reason"
        >
          <form className="flex flex-col gap-4" onSubmit={handleCancelRefundSubmit}>
            <Field id="refund-cancel-reason" label="Lý do / Ghi chú">
              <Textarea
                id="refund-cancel-reason"
                value={cancelRefundReason}
                maxLength={1000}
                required
                onChange={(event) => setCancelRefundReason(event.target.value)}
              />
            </Field>
            {cancelRefundAction.error && <Notice error>{cancelRefundAction.error}</Notice>}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={cancelRefundAction.busy}
                onClick={() => setCancelRefundTarget(undefined)}
              >
                Quay lại
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={cancelRefundAction.busy || !cancelRefundReason.trim()}
              >
                {cancelRefundAction.busy ? 'Đang xử lý…' : 'Xác nhận'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
