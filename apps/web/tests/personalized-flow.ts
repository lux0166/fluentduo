import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Assessment } from '../src/assessment-data';
import { required } from './learning-fixture';

export async function secret(page: Page, label: string, value: string) {
  await page
    .getByLabel(label, { exact: true })
    .fill(value)
    .catch(() => {
      throw new Error('Unable to fill credential input');
    });
}
export async function fillCustomStudyPreferences(page: Page, goal: string, time: string) {
  await page.getByLabel('Bạn muốn cải thiện điều gì? *', { exact: true }).selectOption('other');
  await page.getByLabel('Mục tiêu học của bạn *', { exact: true }).fill(goal);
  await page.getByLabel('Thời gian có thể học *', { exact: true }).selectOption('other');
  await page.getByLabel('Khung giờ bạn có thể học *', { exact: true }).fill(time);
}

export async function login(page: Page, email: string, password: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await secret(page, 'Mật khẩu', password);
  const pending = page.waitForResponse(
    (res) => res.url().endsWith('/auth/sessions') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  expect((await pending).status()).toBe(201);
}
export async function changePassword(page: Page, before: string, after: string) {
  await expect(page.getByRole('heading', { name: 'Đổi mật khẩu', exact: true })).toBeVisible();
  await secret(page, 'Mật khẩu hiện tại', before);
  await secret(page, 'Mật khẩu mới', after);
  const response = page.waitForResponse((res) => res.url().endsWith('/auth/password-changes'));
  await page.getByRole('button', { name: 'Lưu mật khẩu', exact: true }).click();
  expect((await response).status()).toBe(204);
}
export async function openSignupEmail(page: Page, receiptCode?: string) {
  const id = receiptCode ?? (await page.locator('.registration-receipt code').innerText());
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Expected a local signup receipt');
  const email = JSON.parse(
    await readFile(resolve(required('SIGNUP_EMAIL_LOCAL_DIR'), id + '.json'), 'utf8'),
  ) as { link: string };
  const target = new URL(email.link);
  if (
    target.origin !== required('APP_ORIGIN') ||
    !['localhost', '127.0.0.1'].includes(target.hostname) ||
    target.pathname !== '/xac-minh-email' ||
    !target.hash.startsWith('#token=')
  )
    throw new Error('Expected a local verification link');
  await page.goto(email.link).catch(() => {
    throw new Error('Could not open the local verification link');
  });
}
export async function activateSignup(page: Page, password: string, receiptCode?: string) {
  await openSignupEmail(page, receiptCode);
  await confirmSignup(page, password);
}
export async function confirmSignup(page: Page, password: string) {
  await secret(page, 'Mật khẩu', password);
  await page.getByRole('button', { name: 'Xác minh và bắt đầu', exact: true }).click();
  await expect(page).toHaveURL(/\/student(?:\/|$)/);
}
export async function get<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get('/api/v1' + path);
  expect(response.status()).toBe(200);
  return (await response.json()) as T;
}
export async function save<T>(
  page: Page,
  path: string,
  action: () => Promise<unknown>,
  status = 201,
): Promise<T> {
  const response = page.waitForResponse(
    (res) =>
      res.url().endsWith('/api/v1' + path) && !['GET', 'HEAD'].includes(res.request().method()),
  );
  await action();
  const result = await response;
  expect(result.status()).toBe(status);
  return (await result.json()) as T;
}
export async function clock(time: number) {
  const path = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated browser QA clock required');
  await writeFile(path, new Date(time).toISOString());
}
export async function loseFirstResponse(page: Page, path: string, status: number) {
  const keys: string[] = [],
    bodies: unknown[] = [];
  const pattern = '**/api/v1' + path;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key'] ?? '');
    bodies.push(route.request().postDataJSON());
    if (keys.length === 1) {
      expect((await route.fetch()).status()).toBe(status);
      return route.abort('failed');
    }
    return route.continue();
  });
  return async () => {
    expect(keys.length).toBe(2);
    expect(Boolean(keys[0])).toBe(true);
    expect(keys[1]).toBe(keys[0]);
    expect(bodies[1]).toEqual(bodies[0]);
    await page.unroute(pattern);
  };
}
export async function publishAssessment(
  page: Page,
  enrollmentId: string,
  score: string,
  comment: string,
) {
  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
  await page.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
  for (const skill of ['Nghe', 'Nói', 'Đọc', 'Viết']) {
    await page.getByLabel('Điểm ' + skill, { exact: true }).fill(score);
    await page
      .getByLabel('Nhận xét ' + skill, { exact: true })
      .fill('Đã đánh giá qua trao đổi và bài làm.');
  }
  await page.getByLabel('Nhận xét chung', { exact: true }).fill(comment);
  const row = await save<Assessment>(page, '/assessments', () =>
    page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click(),
  );
  await page.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  await save(
    page,
    '/assessments/' + row.id + '/publications',
    () =>
      page
        .getByRole('dialog')
        .getByRole('button', { name: 'Công bố đánh giá', exact: true })
        .click(),
    200,
  );
  await expect(page.getByRole('status').filter({ hasText: 'Đã công bố đánh giá.' })).toBeVisible();
  return row;
}
