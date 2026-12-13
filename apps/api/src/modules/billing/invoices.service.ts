import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { AppError, required } from '../../shared/errors/app-error';
import {
  buildPdf14Document,
  extractPdfActualText,
  renderUnicodePdfLine,
  wrapUnicodeLines,
} from '../../shared/pdf/vietnamese-pdf';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { appendAudit } from '../audit/audit.public';

export interface InvoicePdfData {
  invoiceNumber: string;
  issuedAt: string;
  buyerName: string;
  buyerTaxId?: string | null | undefined;
  buyerAddress?: string | null | undefined;
  courseTitle: string;
  creditUnits: number;
  grossAmountVnd: number;
  discountVnd: number;
  paidAmountVnd: number;
  voucherCode?: string | null | undefined;
  paymentMethod: string;
  paymentReference: string;
}

export const extractInvoicePdfActualText = extractPdfActualText;

const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';
const vietnamPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: VIETNAM_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function getVietnamDateParts(date: Date): {
  day: string;
  month: string;
  year: string;
  hour: string;
  minute: string;
  second: string;
} {
  const parts = vietnamPartsFormatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '00';
  return {
    day: pick('day'),
    month: pick('month'),
    year: pick('year'),
    hour: pick('hour'),
    minute: pick('minute'),
    second: pick('second'),
  };
}

export function formatVndLabel(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${digits} VND`;
}

export function formatIssuedDateVi(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const { day, month, year } = getVietnamDateParts(d);
  return `${day}/${month}/${year}`;
}

export function formatIssuedTimestampVi(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const { day, month, year, hour, minute, second } = getVietnamDateParts(d);
  return `${day}/${month}/${year} ${hour}:${minute}:${second} (GMT+7)`;
}

function formatPaymentMethodVi(method: string): string {
  switch (method) {
    case 'bank_transfer':
      return 'Chuyển khoản ngân hàng';
    case 'cash':
      return 'Tiền mặt';
    case 'complimentary':
      return 'Miễn phí / Tặng học phí';
    default:
      return method;
  }
}

/** Pure TypeScript PDF-1.4 Vietnamese Unicode receipt/invoice generator with exact xref byte offsets and zero external dependencies. */
export function buildInvoicePdfBuffer(data: InvoicePdfData): Buffer {
  const pageWidth = 595;
  const pageHeight = 842;
  const navy = '0.106 0.212 0.365';
  const coral = '0.847 0.349 0.290';
  const ink = '0.11 0.15 0.24';
  const muted = '0.38 0.44 0.53';
  const borderGray = '0.84 0.87 0.91';
  const cardBg = '0.969 0.976 0.988';

  const ops: string[] = [];

  // Header band + subtle page border
  ops.push(`q ${navy} rg 0 752 595 90 re f Q`);
  ops.push(`q ${coral} rg 0 748 595 4 re f Q`);
  ops.push(
    renderUnicodePdfLine({
      text: 'FLUENTDUO · BIÊN LAI / HÓA ĐƠN THANH TOÁN',
      x: 50,
      y: 802,
      fontSize: 10.5,
      bold: true,
      rgb: '0.90 0.94 1.0',
    }),
  );
  ops.push(
    renderUnicodePdfLine({
      text: 'HÓA ĐƠN HỌC PHÍ 1-1',
      x: 50,
      y: 772,
      fontSize: 20,
      bold: true,
      rgb: '1 1 1',
    }),
  );
  ops.push(
    renderUnicodePdfLine({
      text: `Số hóa đơn: ${data.invoiceNumber}`,
      x: 50,
      y: 798,
      fontSize: 10,
      bold: true,
      rgb: '1 1 1',
      align: 'right',
      rightX: 545,
    }),
  );
  ops.push(
    renderUnicodePdfLine({
      text: `Ngày lập: ${formatIssuedDateVi(data.issuedAt)}`,
      x: 50,
      y: 780,
      fontSize: 9.5,
      rgb: '0.88 0.92 0.98',
      align: 'right',
      rightX: 545,
    }),
  );

  // Buyer details
  let cursorY = 710;
  ops.push(
    renderUnicodePdfLine({
      text: 'THÔNG TIN HỌC VIÊN',
      x: 50,
      y: cursorY,
      fontSize: 9.5,
      bold: true,
      rgb: muted,
    }),
  );
  cursorY -= 20;
  for (const line of wrapUnicodeLines(`Họ và tên: ${data.buyerName}`, 495, 12, true, 2)) {
    ops.push(
      renderUnicodePdfLine({
        text: line,
        x: 50,
        y: cursorY,
        fontSize: 12,
        bold: true,
        rgb: ink,
      }),
    );
    cursorY -= 18;
  }
  if (data.buyerTaxId) {
    ops.push(
      renderUnicodePdfLine({
        text: `Mã số thuế: ${data.buyerTaxId}`,
        x: 50,
        y: cursorY,
        fontSize: 10.5,
        rgb: ink,
      }),
    );
    cursorY -= 17;
  }
  if (data.buyerAddress) {
    for (const line of wrapUnicodeLines(`Địa chỉ: ${data.buyerAddress}`, 495, 10.5, false, 2)) {
      ops.push(
        renderUnicodePdfLine({
          text: line,
          x: 50,
          y: cursorY,
          fontSize: 10.5,
          rgb: ink,
        }),
      );
      cursorY -= 16;
    }
  }

  cursorY -= 10;
  ops.push(`q ${borderGray} RG 0.8 w 50 ${cursorY} m 545 ${cursorY} l S Q`);
  cursorY -= 24;

  // Course & payment summary
  ops.push(
    renderUnicodePdfLine({
      text: 'CHI TIẾT GIAO DỊCH',
      x: 50,
      y: cursorY,
      fontSize: 9.5,
      bold: true,
      rgb: muted,
    }),
  );
  cursorY -= 22;

  const detailRows: Array<[string, string]> = [
    ['Khóa học', data.courseTitle],
    ['Số lượng buổi học', `${data.creditUnits} buổi`],
    ['Phương thức', formatPaymentMethodVi(data.paymentMethod)],
    ['Mã tham chiếu', data.paymentReference],
  ];
  for (const [label, value] of detailRows) {
    const isCourse = label === 'Khóa học';
    const wrappedValues = wrapUnicodeLines(value, 360, 10.5, isCourse, 2);
    ops.push(
      renderUnicodePdfLine({
        text: label,
        x: 50,
        y: cursorY,
        fontSize: 10.5,
        rgb: muted,
      }),
    );
    for (let i = 0; i < wrappedValues.length; i++) {
      ops.push(
        renderUnicodePdfLine({
          text: wrappedValues[i] ?? '',
          x: 185,
          y: cursorY,
          fontSize: 10.5,
          bold: isCourse,
          rgb: ink,
        }),
      );
      cursorY -= i < wrappedValues.length - 1 ? 16 : 20;
    }
  }

  cursorY -= 12;
  const boxHeight = data.discountVnd > 0 ? 104 : 80;
  const boxBottom = cursorY - boxHeight + 14;
  ops.push(`q ${cardBg} rg ${borderGray} RG 0.8 w 50 ${boxBottom} 495 ${boxHeight} re B Q`);

  let moneyY = cursorY - 12;
  ops.push(
    renderUnicodePdfLine({
      text: 'Học phí gốc',
      x: 68,
      y: moneyY,
      fontSize: 10.5,
      rgb: muted,
    }),
  );
  ops.push(
    renderUnicodePdfLine({
      text: formatVndLabel(data.grossAmountVnd),
      x: 68,
      y: moneyY,
      fontSize: 10.5,
      rgb: ink,
      align: 'right',
      rightX: 527,
    }),
  );
  moneyY -= 22;

  if (data.discountVnd > 0) {
    ops.push(
      renderUnicodePdfLine({
        text: `Ưu đãi${data.voucherCode ? ` (${data.voucherCode})` : ''}`,
        x: 68,
        y: moneyY,
        fontSize: 10.5,
        rgb: muted,
      }),
    );
    ops.push(
      renderUnicodePdfLine({
        text: `-${formatVndLabel(data.discountVnd)}`,
        x: 68,
        y: moneyY,
        fontSize: 10.5,
        rgb: coral,
        align: 'right',
        rightX: 527,
      }),
    );
    moneyY -= 22;
  }

  ops.push(`q ${borderGray} RG 0.6 w 68 ${moneyY + 12} m 527 ${moneyY + 12} l S Q`);
  ops.push(
    renderUnicodePdfLine({
      text: 'Tổng thanh toán',
      x: 68,
      y: moneyY - 8,
      fontSize: 12.5,
      bold: true,
      rgb: navy,
    }),
  );
  ops.push(
    renderUnicodePdfLine({
      text: formatVndLabel(data.paidAmountVnd),
      x: 68,
      y: moneyY - 8,
      fontSize: 13.5,
      bold: true,
      rgb: navy,
      align: 'right',
      rightX: 527,
    }),
  );

  // Footer
  ops.push(
    renderUnicodePdfLine({
      text: 'Cảm ơn bạn đã đồng hành học tiếng Anh 1-1 cùng FluentDuo.',
      x: 50,
      y: 88,
      fontSize: 9.5,
      rgb: muted,
      align: 'center',
      pageWidth,
    }),
  );
  ops.push(
    renderUnicodePdfLine({
      text: `Chứng từ điện tử · ${data.invoiceNumber} · ${formatIssuedTimestampVi(data.issuedAt)}`,
      x: 50,
      y: 70,
      fontSize: 8.5,
      rgb: muted,
      align: 'center',
      pageWidth,
    }),
  );

  return buildPdf14Document({
    ops,
    pageWidth,
    pageHeight,
    title: `Hóa đơn ${data.invoiceNumber} - ${data.buyerName}`,
    subject: `${data.courseTitle} (${data.creditUnits} buổi)`,
    creator: 'FluentDuo Billing Engine',
  });
}

@Injectable()
export class InvoicesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
  ) {}

  async getOrCreateInvoicePdf(
    actor: Actor,
    paymentId: string,
  ): Promise<{ invoiceNumber: string; filename: string; pdfBuffer: Buffer; r2Key: string | null }> {
    const canAdminRead = isAdminWithAnyPermission(
      actor,
      'billing.view',
      'billing.manage',
      'billing.refunds.approve',
    );
    if (!canAdminRead && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const row = required(
      (
        await this.db.query<{
          payment_id: string;
          enrollment_id: string;
          student_id: string;
          buyer_name: string;
          course_title: string;
          amount_vnd: number;
          credit_units: number;
          method: string;
          reference: string;
          status: string;
          confirmed_at: string | null;
          voucher_code: string | null;
          discount_vnd: number | null;
        }>(
          `SELECT
             p.id AS payment_id,
             p.enrollment_id,
             e.student_id,
             u.display_name AS buyer_name,
             e.course_title_snapshot AS course_title,
             p.amount_vnd,
             p.credit_units,
             p.method,
             p.reference,
             p.status,
             to_char(p.confirmed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS confirmed_at,
             po.voucher_code,
             po.discount_vnd
           FROM payment_records p
           JOIN enrollments e ON e.id = p.enrollment_id
           JOIN users u ON u.id = e.student_id
           LEFT JOIN payment_orders po ON po.payment_id = p.id
           WHERE p.id = $1`,
          [paymentId],
        )
      ).rows[0],
    );

    if (!canAdminRead && row.student_id !== actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (row.status !== 'confirmed') {
      throw new AppError(409, 'INVALID_STATE');
    }

    const now = this.clock.now();
    const { year, month, day } = getVietnamDateParts(now);
    const ymd = `${year}${month}${day}`;
    const suffix = row.payment_id.replace(/-/g, '').slice(0, 8).toUpperCase();
    const defaultNumber = `INV-${ymd}-${suffix}`;

    const invoice = await this.db.transaction(async (tx) => {
      const existing = (
        await tx.query<{
          id: string;
          invoice_number: string;
          buyer_name: string;
          buyer_tax_id: string | null;
          buyer_address: string | null;
          r2_pdf_key: string | null;
          issued_at: string;
        }>(
          `SELECT id, invoice_number, buyer_name, buyer_tax_id, buyer_address, r2_pdf_key,
                  to_char(issued_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS issued_at
           FROM payment_invoices
           WHERE payment_id = $1`,
          [paymentId],
        )
      ).rows[0];
      if (existing) return existing;

      const inserted = required(
        (
          await tx.query<{
            id: string;
            invoice_number: string;
            buyer_name: string;
            buyer_tax_id: string | null;
            buyer_address: string | null;
            r2_pdf_key: string | null;
            issued_at: string;
          }>(
            `INSERT INTO payment_invoices (
               id, invoice_number, payment_id, buyer_name, issued_at
             ) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (payment_id) DO UPDATE SET buyer_name = payment_invoices.buyer_name
             RETURNING id, invoice_number, buyer_name, buyer_tax_id, buyer_address, r2_pdf_key,
               to_char(issued_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS issued_at`,
            [randomUUID(), defaultNumber, paymentId, row.buyer_name, now],
          )
        ).rows[0],
      );
      await appendAudit(tx, actor, 'payment_invoice.issued', 'payment_invoice', inserted.id, {
        payment_id: paymentId,
        invoice_number: inserted.invoice_number,
      });
      return inserted;
    });

    const discountVnd = row.discount_vnd ?? 0;
    const pdfBuffer = buildInvoicePdfBuffer({
      invoiceNumber: invoice.invoice_number,
      issuedAt: invoice.issued_at,
      buyerName: invoice.buyer_name,
      buyerTaxId: invoice.buyer_tax_id,
      buyerAddress: invoice.buyer_address,
      courseTitle: row.course_title,
      creditUnits: row.credit_units,
      grossAmountVnd: row.amount_vnd + discountVnd,
      discountVnd,
      paidAmountVnd: row.amount_vnd,
      voucherCode: row.voucher_code,
      paymentMethod: row.method,
      paymentReference: row.reference,
    });

    let r2Key = invoice.r2_pdf_key;
    if (!r2Key && this.storage?.isEnabled()) {
      const stored = await this.storage.putObject({
        relativeKey: `invoices/${paymentId}/${invoice.invoice_number}.pdf`,
        body: pdfBuffer,
        contentType: 'application/pdf',
      });
      r2Key = stored.key;
      await this.db.query('UPDATE payment_invoices SET r2_pdf_key = $2 WHERE id = $1', [
        invoice.id,
        r2Key,
      ]);
    }

    return {
      invoiceNumber: invoice.invoice_number,
      filename: `${invoice.invoice_number}.pdf`,
      pdfBuffer,
      r2Key,
    };
  }
}
