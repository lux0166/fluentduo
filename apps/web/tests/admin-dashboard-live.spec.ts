import { expect, test } from '@playwright/test';
import { learningFixture, signIn, write } from './learning-fixture';
import type { Output } from '../src/api';
import { dateKey } from '../src/dates';

test('admin dashboard reads real confirmed receipts and opens payments, files, lessons and legacy links', async ({
  page,
  browser,
  baseURL,
}) => {
  const fixture = await learningFixture(browser, baseURL);
  await signIn(page, fixture.admin);
  const record = await write(page, '/payment-records', {
    enrollment_id: fixture.enrollmentId,
    amount_vnd: 1800000,
    credit_units: 6,
    method: 'bank_transfer',
    reference: crypto.randomUUID(),
  });
  expect(record.status()).toBe(201);
  const payment = (await record.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/payment-records/' + payment.id + '/confirmations', {
        version: payment.version,
        reason: 'Đã nhận tiền chuyển khoản.',
      })
    ).status(),
  ).toBe(200);
  const pending = await write(page, '/payment-records', {
    enrollment_id: fixture.enrollmentId,
    amount_vnd: 300000,
    credit_units: 1,
    method: 'cash',
    reference: crypto.randomUUID(),
  });
  expect(pending.status()).toBe(201);
  const starts = new Date(Date.now() + 3 * 3600000);
  starts.setUTCMinutes(0, 0, 0);
  const availability = await write(page, '/teacher-availabilities', {
    teacher_id: fixture.teacher.id,
    starts_at: starts.toISOString(),
    ends_at: new Date(starts.getTime() + 3600000).toISOString(),
  });
  expect(availability.status()).toBe(201);
  const slot = (await availability.json()) as { id: string };
  const booked = await write(page, '/lessons', {
    enrollment_id: fixture.enrollmentId,
    availability_id: slot.id,
    starts_at: starts.toISOString(),
  });
  expect(booked.status()).toBe(201);
  const lesson = (await booked.json()) as { id: string };
  const day = dateKey();
  const response = await page.request.get('/api/v1/admin/dashboard?from=' + day + '&to=' + day);
  expect(response.status()).toBe(200);
  const dashboard = (await response.json()) as Output<'/api/v1/admin/dashboard'>;
  expect(dashboard.receipts.amount_vnd).toBeGreaterThanOrEqual(1800000);
  expect(
    dashboard.pending_payments.items.some((row) => row.enrollment_id === fixture.enrollmentId),
  ).toBe(true);
  await page.goto('/admin?tu=' + day + '&den=' + day);
  await expect(
    page.getByRole('heading', { name: 'Tổng quan trung tâm', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tiền đã thu', exact: true })).toBeVisible();
  await page.locator('a[href="/admin/thanh-toan?ho-so=' + fixture.enrollmentId + '"]').click();
  await expect(page.getByRole('heading', { name: 'Thanh toán', exact: true })).toBeVisible();
  await expect(page.getByText('Chờ xác nhận', { exact: true })).toBeVisible();
  await page.goto('/admin?ho-so=' + fixture.enrollmentId);
  await expect(page.getByRole('heading', { name: 'Hồ sơ học', exact: true })).toBeVisible();
  await page.goto('/admin/ho-so?ho-so=' + fixture.enrollmentId);
  await expect(page.getByRole('heading', { name: 'Hồ sơ học', exact: true })).toBeVisible();
  await page.goto(
    '/admin/lich-su?ho-so=' + fixture.enrollmentId + '&loai=lesson&noi-dung=' + lesson.id,
  );
  await expect(page.getByRole('dialog', { name: 'Nội dung liên quan', exact: true })).toBeVisible();
  await expect(
    page.getByText('Giáo viên chưa ghi nhận xét cho buổi học này.', { exact: true }),
  ).toBeVisible();
});
