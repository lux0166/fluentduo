import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { AppError, required } from '../../shared/errors/app-error';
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

function toAsciiPdfText(value: string): string {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, ' ');
  return normalized.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function formatVndAscii(amount: number): string {
  return `${amount.toLocaleString('en-US')} VND`;
}

/** Pure TypeScript PDF-1.4 receipt/invoice generator with exact xref byte offsets and zero external dependencies. */
export function buildInvoicePdfBuffer(data: InvoicePdfData): Buffer {
  const lines: Array<{ size: number; y: number; text: string }> = [
    { size: 18, y: 780, text: 'FLUENTDUO - PAYMENT RECEIPT / INVOICE' },
    { size: 10, y: 758, text: `Invoice No: ${data.invoiceNumber}` },
    { size: 10, y: 742, text: `Issued At:  ${data.issuedAt}` },
    { size: 11, y: 714, text: `Buyer:      ${data.buyerName}` },
  ];
  let cursorY = 698;
  if (data.buyerTaxId) {
    lines.push({ size: 10, y: cursorY, text: `Tax ID:     ${data.buyerTaxId}` });
    cursorY -= 16;
  }
  if (data.buyerAddress) {
    lines.push({ size: 10, y: cursorY, text: `Address:    ${data.buyerAddress}` });
    cursorY -= 16;
  }
  cursorY -= 10;
  lines.push({ size: 11, y: cursorY, text: `Course:     ${data.courseTitle}` });
  cursorY -= 18;
  lines.push({ size: 11, y: cursorY, text: `Credits:    ${data.creditUnits} lessons` });
  cursorY -= 18;
  lines.push({ size: 11, y: cursorY, text: `Method:     ${data.paymentMethod}` });
  cursorY -= 18;
  lines.push({ size: 10, y: cursorY, text: `Reference:  ${data.paymentReference}` });
  cursorY -= 26;
  lines.push({
    size: 11,
    y: cursorY,
    text: `Gross Amount: ${formatVndAscii(data.grossAmountVnd)}`,
  });
  cursorY -= 18;
  if (data.discountVnd > 0) {
    lines.push({
      size: 11,
      y: cursorY,
      text: `Discount${data.voucherCode ? ` (${data.voucherCode})` : ''}: -${formatVndAscii(data.discountVnd)}`,
    });
    cursorY -= 18;
  }
  lines.push({
    size: 13,
    y: cursorY - 6,
    text: `Total Paid:   ${formatVndAscii(data.paidAmountVnd)}`,
  });
  lines.push({ size: 9, y: 80, text: 'Thank you for learning 1-on-1 with FluentDuo.' });

  const streamBody = lines
    .map((line) => `BT /F1 ${line.size} Tf 50 ${line.y} Td (${toAsciiPdfText(line.text)}) Tj ET`)
    .join('\n');
  const streamBytes = Buffer.byteLength(streamBody, 'latin1');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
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
    const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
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
