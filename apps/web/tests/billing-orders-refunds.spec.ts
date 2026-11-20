import { createHmac, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { Client } from 'pg';
import { learningFixture, required, signIn as login, write } from './learning-fixture';
import type { Account } from './learning-fixture';

let fixture: Awaited<ReturnType<typeof learningFixture>>;

async function signIn(page: Page, account: Account) {
  await page.context().clearCookies();
  await login(page, account);
}

async function openStudentBilling(page: Page, enrollmentId: string) {
  await page.goto(`/student/hoc-phi?ho-so=${enrollmentId}`);
  await expect(page.getByRole('heading', { name: 'Học phí & VietQR' })).toBeVisible();
}

test.beforeEach(async ({ browser, baseURL }) => {
  fixture = await learningFixture(browser, baseURL);
});

test('VietQR payment order, signed webhook settlement, admin inbox review, legacy verification and FIFO refund flow', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Explicit baseURL required.');
  const adminPage = await browser.newPage({ baseURL });
  const studentPage = await browser.newPage({ baseURL });

  try {
    await signIn(studentPage, fixture.student);
    await studentPage.route(
      '**/payment-order-quote',
      async (route) => {
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        await route.fulfill({
          response,
          json: {
            ...(await response.json()),
            available: false,
            blocked_code: 'INVALID_ORDER_AMOUNT',
            amount_vnd: null,
          },
        });
      },
      { times: 1 },
    );
    await openStudentBilling(studentPage, fixture.enrollmentId);
    await expect(
      studentPage.getByRole('button', { name: 'Tạo mã VietQR thanh toán' }),
    ).toBeDisabled();

    const quoteRoute = '**/payment-order-quote?credit_units=3';
    await studentPage.route(
      quoteRoute,
      async (route) => {
        const response = await route.fetch();
        expect(response.ok()).toBe(true);
        await route.fulfill({
          response,
          json: { ...(await response.json()), amount_vnd: 765_432 },
        });
      },
      { times: 1 },
    );
    await studentPage.getByLabel('Số buổi muốn mua').fill('3');
    await expect(studentPage.getByText(/Tạm tính 765\.432/)).toBeVisible();
    await expect(
      studentPage.getByRole('button', { name: 'Tạo mã VietQR thanh toán' }),
    ).toBeEnabled();

    // 1. Student creates VietQR payment order
    await openStudentBilling(studentPage, fixture.enrollmentId);
    await studentPage.getByLabel('Số buổi muốn mua').fill('4');
    await studentPage.getByRole('button', { name: 'Tạo mã VietQR thanh toán' }).click();
    const qrCard = studentPage.getByTestId('vietqr-card');
    await expect(qrCard).toBeVisible();
    await expect(qrCard.getByRole('img', { name: /Mã VietQR cho lệnh FD/ })).toBeVisible();
    const orderCode = (await qrCard.getByRole('heading', { level: 3 }).innerText()).trim();
    expect(orderCode).toMatch(/^FD[A-Z0-9]{12}$/);

    // 2. Deliver authenticated sandbox webhook matching the generated order code
    const secret = process.env.BILLING_WEBHOOK_SECRET ?? 'fluentduo-sandbox-webhook-secret';
    const provider = process.env.BILLING_WEBHOOK_PROVIDER ?? 'vietqr_sandbox';
    const bankAccount = process.env.BILLING_BANK_ACCOUNT ?? '0000123456789';
    const matchedPayload = {
      provider_tx_id: `PW-TX-${randomUUID()}`,
      account_number: bankAccount,
      transfer_direction: 'in',
      currency: 'VND',
      amount_vnd: 1_200_000,
      transfer_content: `CK ${orderCode}`,
      occurred_at: new Date().toISOString(),
    };
    const matchedBody = JSON.stringify(matchedPayload);
    const matchedSig = `sha256=${createHmac('sha256', secret).update(matchedBody).digest('hex')}`;
    const webhookResp = await studentPage.request.post(`/api/v1/billing/webhooks/${provider}`, {
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-signature': matchedSig,
      },
      data: matchedBody,
    });
    expect(webhookResp.status()).toBe(200);

    // The open order updates after settlement and stops offering its QR for transfer.
    await expect(qrCard).toContainText('Đã thanh toán', { timeout: 15_000 });
    await expect(qrCard.getByRole('img', { name: /Mã VietQR cho lệnh FD/ })).toHaveCount(0);
    const refundsSection = studentPage.getByRole('region', { name: 'Hoàn tiền theo thứ tự FIFO' });
    await expect(refundsSection).toContainText('Buổi còn lại');

    // 3. Send an unmatched webhook (no order code) and have Admin review in Inbox
    const unmatchedPayload = {
      provider_tx_id: `PW-EX-${randomUUID()}`,
      account_number: bankAccount,
      transfer_direction: 'in',
      currency: 'VND',
      amount_vnd: 600_000,
      transfer_content: 'Chuyen khoan khong ro ma don',
      occurred_at: new Date().toISOString(),
    };
    const unmatchedBody = JSON.stringify(unmatchedPayload);
    const unmatchedSig = `sha256=${createHmac('sha256', secret).update(unmatchedBody).digest('hex')}`;
    const exResp = await studentPage.request.post(`/api/v1/billing/webhooks/${provider}`, {
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-signature': unmatchedSig,
      },
      data: unmatchedBody,
    });
    expect(exResp.status()).toBe(200);

    await signIn(adminPage, fixture.admin);
    // Create a legacy payment & simulate legacy_unreconciled lot for verification test
    const payResp = await write(adminPage, '/payment-records', {
      enrollment_id: fixture.enrollmentId,
      amount_vnd: 600_000,
      credit_units: 2,
      method: 'cash',
      reference: `PW-LEG-${randomUUID()}`,
    });
    expect(payResp.status()).toBe(201);
    const createdPay = (await payResp.json()) as { id: string; version: number };
    const confirmResp = await write(adminPage, `/payment-records/${createdPay.id}/confirmations`, {
      version: createdPay.version,
      reason: 'Legacy cash confirmation',
    });
    expect(confirmResp.status()).toBe(200);

    const dbClient = new Client({ connectionString: required('MIGRATOR_DATABASE_URL') });
    await dbClient.connect();
    try {
      const removedLot = (
        await dbClient.query<{
          id: string;
          enrollment_id: string;
          total_units: number;
          remaining_units: number;
          held_units: number;
          refunded_units: number;
          amount_vnd: string;
          created_at: Date;
        }>(
          `DELETE FROM payment_credit_lots
           WHERE payment_id=$1
           RETURNING id, enrollment_id, total_units, remaining_units, held_units, refunded_units, amount_vnd, created_at`,
          [createdPay.id],
        )
      ).rows[0];
      if (!removedLot) throw new Error('Expected confirmed credit lot before legacy simulation');
      await dbClient.query(
        `INSERT INTO payment_credit_lots (
           id, payment_id, enrollment_id, total_units, remaining_units, held_units, refunded_units, amount_vnd, lot_source, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'legacy_unreconciled',$9)`,
        [
          removedLot.id,
          createdPay.id,
          removedLot.enrollment_id,
          removedLot.total_units,
          removedLot.remaining_units,
          removedLot.held_units,
          removedLot.refunded_units,
          removedLot.amount_vnd,
          removedLot.created_at,
        ],
      );
    } finally {
      await dbClient.end();
    }

    const otherEnrollment = await learningFixture(browser, baseURL);
    const otherOrderResponse = await write(adminPage, '/payment-orders', {
      enrollment_id: otherEnrollment.enrollmentId,
      credit_units: 2,
    });
    expect(otherOrderResponse.status()).toBe(201);
    const otherOrder = (await otherOrderResponse.json()) as { id: string; order_code: string };

    await adminPage.goto(`/admin/thanh-toan?ho-so=${fixture.enrollmentId}`);
    const inboxSection = adminPage.getByRole('region', { name: 'Hộp thư đối soát chuyển khoản' });
    const unmatchedRow = inboxSection.locator('.list-row', {
      hasText: unmatchedPayload.provider_tx_id,
    });
    await expect(unmatchedRow).toBeVisible();
    await unmatchedRow.getByRole('button', { name: 'Đối soát với lệnh', exact: true }).click();
    const reconcile = adminPage.getByRole('dialog', {
      name: 'Đối soát giao dịch với lệnh thanh toán',
    });
    const orderSelect = reconcile.getByLabel('Lệnh thanh toán mục tiêu');
    await expect(orderSelect).toHaveValue('');
    await expect(
      orderSelect.getByRole('option', { name: new RegExp(otherOrder.order_code) }),
    ).toHaveCount(1);
    await orderSelect.selectOption(otherOrder.id);
    await expect(orderSelect).toHaveValue(otherOrder.id);
    await reconcile.getByRole('button', { name: 'Quay lại' }).click();

    await unmatchedRow.getByRole('button', { name: 'Bỏ qua', exact: true }).click();
    const ignoreDialog = adminPage.getByRole('dialog', { name: 'Bỏ qua giao dịch webhook' });
    await ignoreDialog.getByLabel('Lý do bỏ qua').fill('Không thuộc học viên trên hệ thống.');
    await ignoreDialog.getByRole('button', { name: 'Xác nhận bỏ qua', exact: true }).click();
    await expect(ignoreDialog).toHaveCount(0);
    await expect(
      adminPage.getByRole('status').filter({ hasText: 'Đã đánh dấu bỏ qua' }),
    ).toBeVisible();

    // Admin verifies legacy lot -> unblocks student FIFO refund
    const adminRefunds = adminPage.getByRole('region', { name: 'Hoàn tiền theo thứ tự FIFO' });
    await expect(adminRefunds).toContainText('giao dịch cũ chưa đối soát nguồn thu');
    await adminRefunds.getByRole('button', { name: 'Xác minh lô', exact: true }).first().click();
    const verifyDialog = adminPage.getByRole('dialog', { name: 'Xác minh lô buổi học cũ' });
    await verifyDialog.getByLabel('Lý do / Ghi chú').fill('Đã đối chiếu sổ thu tiền mặt.');
    await verifyDialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(verifyDialog).toHaveCount(0);
    await expect(adminRefunds).not.toContainText('Dữ liệu cũ chưa đối soát');

    // 4. Student requests FIFO refund -> Admin approves -> settles
    await studentPage.reload();
    await openStudentBilling(studentPage, fixture.enrollmentId);
    await refundsSection.getByLabel('Số buổi muốn hoàn').fill('2');
    await refundsSection.getByLabel('Lý do hoàn tiền').fill('Thay đổi lịch học cá nhân.');
    await refundsSection
      .getByRole('button', { name: 'Gửi yêu cầu hoàn tiền', exact: true })
      .click();
    await expect(refundsSection).toContainText('Chờ duyệt');

    await adminPage.reload();
    await expect(adminRefunds).toContainText('Chờ duyệt');
    await adminRefunds
      .getByRole('button', { name: 'Duyệt hoàn tiền', exact: true })
      .first()
      .click();
    const approveDialog = adminPage.getByRole('dialog', { name: 'Duyệt yêu cầu hoàn tiền' });
    await approveDialog.getByLabel('Lý do / Ghi chú').fill('Đủ điều kiện hoàn tiền.');
    await approveDialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(approveDialog).toHaveCount(0);
    await expect(adminRefunds).toContainText('Đã duyệt');

    await adminRefunds
      .getByRole('button', { name: 'Xác nhận chi trả', exact: true })
      .first()
      .click();
    const settleDialog = adminPage.getByRole('dialog', { name: 'Xác nhận đã chi trả hoàn tiền' });
    await settleDialog.getByLabel('Mã giao dịch chi trả').fill(`POUT-${randomUUID().slice(0, 8)}`);
    await settleDialog.getByLabel('Lý do / Ghi chú').fill('Đã chuyển khoản hoàn tiền.');
    await settleDialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(settleDialog).toHaveCount(0);
    await expect(adminRefunds).toContainText('Đã hoàn tiền');

    // 5. Responsive layout check across desktop and mobile
    for (const width of [1440, 390, 320]) {
      await studentPage.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
      const overflow = await studentPage.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow at width ${width}`).toBe(false);
    }
  } finally {
    await adminPage.close();
    await studentPage.close();
  }
});
