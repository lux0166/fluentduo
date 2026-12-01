import { useState, type FormEvent } from 'react';
import { IconCreditCard, IconShieldCheck } from '@tabler/icons-react';
import { useAction } from './api';
import { billingErrorMessage, formatVnd } from './billing-types';
import type { DemoCheckoutResponse, PaymentOrder } from './billing-types';
import { errorCode, errorMessage } from './copy';
import { Field, Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface DemoCardPreset {
  id: 'approved' | 'declined' | 'amount_mismatch';
  label: string;
  outcomeBadge: string;
  badgeVariant: 'success' | 'destructive' | 'warning';
  cardNumber: string;
  expiry: string;
  cvv: string;
  cardholderName: string;
}

export const DEMO_CARD_PRESETS: readonly DemoCardPreset[] = [
  {
    id: 'approved',
    label: 'Thẻ thành công',
    outcomeBadge: 'Cộng buổi ngay',
    badgeVariant: 'success',
    cardNumber: '4242 4242 4242 4242',
    expiry: '12/29',
    cvv: '123',
    cardholderName: 'NGUYEN VAN DEMO',
  },
  {
    id: 'declined',
    label: 'Thẻ bị từ chối',
    outcomeBadge: 'Mô phỏng lỗi',
    badgeVariant: 'destructive',
    cardNumber: '4000 0000 0000 0002',
    expiry: '12/29',
    cvv: '000',
    cardholderName: 'NGUYEN VAN DEMO',
  },
  {
    id: 'amount_mismatch',
    label: 'Thẻ lệch số tiền',
    outcomeBadge: 'Đẩy đối soát Admin',
    badgeVariant: 'warning',
    cardNumber: '4000 0000 0000 0099',
    expiry: '12/29',
    cvv: '999',
    cardholderName: 'NGUYEN VAN DEMO',
  },
];

function formatCardNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiry(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function formatCvv(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 3);
}

/** Sandbox-only demo card/CVV checkout form that triggers the real webhook reconciliation flow. */
export function DemoCardCheckoutPanel({
  order,
  onSettled,
  onErrorRefresh,
}: {
  order: PaymentOrder;
  onSettled: (response: DemoCheckoutResponse) => void;
  onErrorRefresh?: (() => void) | undefined;
}) {
  const [cardNumber, setCardNumber] = useState('');
  const [cardholderName, setCardholderName] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const action = useAction();

  function applyPreset(preset: DemoCardPreset) {
    action.clearError();
    setCardNumber(preset.cardNumber);
    setCardholderName(preset.cardholderName);
    setExpiry(preset.expiry);
    setCvv(preset.cvv);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void action.run(
      async () => {
        const res = await action.send<DemoCheckoutResponse>(
          `/payment-orders/${encodeURIComponent(order.id)}/demo-checkout`,
          {
            method: 'POST',
            body: {
              version: order.version,
              card_number: cardNumber.trim(),
              cardholder_name: cardholderName.trim(),
              expiry: expiry.trim(),
              cvv: cvv.trim(),
            },
          },
          true,
        );
        onSettled(res);
      },
      (caught) => {
        if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(caught))) {
          onErrorRefresh?.();
        }
        return billingErrorMessage(caught, errorMessage);
      },
    );
  }

  const ready =
    cardNumber.replace(/\s+/g, '').length === 16 &&
    cardholderName.trim().length >= 2 &&
    /^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry.trim()) &&
    /^\d{3}$/.test(cvv.trim());

  return (
    <section
      aria-label="Thanh toán thẻ Demo (Sandbox kiểm thử)"
      data-testid="demo-card-checkout"
      className="flex flex-col gap-3 rounded-xl border border-status-warning-border bg-status-warning-bg/40 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <IconCreditCard size={16} stroke={1.75} aria-hidden="true" />
              <span>Thanh toán thẻ Demo (Sandbox kiểm thử)</span>
            </h4>
            <Badge variant="warning">Không trừ tiền thật</Badge>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Dành cho giảng viên / QA kiểm thử nhanh đối soát tự động mà không cần chuyển khoản thật.
            Chọn nhanh 1 thẻ mẫu bên dưới hoặc tự nhập đúng số thẻ, hạn thẻ và CVV demo.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
          <IconShieldCheck size={14} aria-hidden="true" />
          <span>Chỉ dùng số thẻ test</span>
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Thẻ demo mẫu">
        {DEMO_CARD_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={action.busy}
            onClick={() => applyPreset(preset)}
            className="flex flex-col items-start gap-1 rounded-lg border border-border bg-card px-3 py-2 text-left transition-colors hover:border-primary/60 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 cursor-pointer"
          >
            <div className="flex w-full items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-foreground">{preset.label}</span>
              <Badge variant={preset.badgeVariant} className="px-1.5 py-0 text-[10px] leading-4">
                {preset.outcomeBadge}
              </Badge>
            </div>
            <span className="font-mono text-[11px] text-foreground tabular-nums">
              {preset.cardNumber}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              Hạn {preset.expiry} · CVV {preset.cvv}
            </span>
          </button>
        ))}
      </div>

      <p
        role="note"
        data-testid="demo-cvv-hint"
        className="m-0 text-xs leading-relaxed text-muted-foreground"
      >
        Quy ước CVV test: 123 = thành công cộng buổi ngay · 000 = từ chối giao dịch (422) · 999 = mô
        phỏng lệch số tiền (đẩy vào hàng đợi đối soát Admin).
      </p>

      {action.error && <Notice error>{action.error}</Notice>}

      <form className="grid gap-3 pt-1" onSubmit={handleSubmit}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={`demo-card-number-${order.id}`} label="Số thẻ demo (16 số)">
            <Input
              id={`demo-card-number-${order.id}`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="4242 4242 4242 4242"
              maxLength={19}
              value={cardNumber}
              onChange={(event) => setCardNumber(formatCardNumber(event.target.value))}
              required
            />
          </Field>
          <Field id={`demo-card-holder-${order.id}`} label="Tên chủ thẻ demo">
            <Input
              id={`demo-card-holder-${order.id}`}
              autoComplete="off"
              placeholder="NGUYEN VAN DEMO"
              maxLength={80}
              value={cardholderName}
              onChange={(event) => setCardholderName(event.target.value.toUpperCase())}
              required
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <Field id={`demo-card-expiry-${order.id}`} label="Hạn thẻ (MM/YY)">
            <Input
              id={`demo-card-expiry-${order.id}`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="12/29"
              maxLength={5}
              value={expiry}
              onChange={(event) => setExpiry(formatExpiry(event.target.value))}
              required
            />
          </Field>
          <Field id={`demo-card-cvv-${order.id}`} label="CVV demo (3 số)">
            <Input
              id={`demo-card-cvv-${order.id}`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="123"
              maxLength={3}
              value={cvv}
              onChange={(event) => setCvv(formatCvv(event.target.value))}
              required
            />
          </Field>
          <div className="col-span-2 sm:col-span-1">
            <Button type="submit" className="w-full" disabled={action.busy || !ready}>
              <IconCreditCard data-icon="inline-start" aria-hidden="true" />
              <span>
                {action.busy
                  ? 'Đang xử lý thẻ demo…'
                  : `Thanh toán thử ${formatVnd(order.amount_vnd)}`}
              </span>
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}
