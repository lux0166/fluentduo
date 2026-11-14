import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { hash } from 'argon2';
import { Client } from 'pg';
import { expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';

export type Account = { id: string; email: string };
const sessionTokens = new WeakMap<Page, string>();
export async function advanceQaClock(milliseconds: number) {
  if (!process.env.FLUENTDUO_QA_CLOCK) return;
  const path = resolve(process.env.FLUENTDUO_QA_CLOCK);
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated QA clock required');
  const previous = Date.parse((await readFile(path, 'utf8')).trim());
  if (!Number.isFinite(previous) || milliseconds <= 0)
    throw new Error('Valid forward clock movement required');
  await writeFile(path, new Date(previous + milliseconds).toISOString());
}
export function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Missing test environment variable ' + name);
  return value;
}
export async function signIn(page: Page, account: Account) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Email', { exact: true }).fill(account.email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(required('DEMO_PASSWORD'));
  const response = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/auth/sessions') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const login = await response;
  expect(login.status()).toBe(201);
  const body = (await login.json()) as { csrf_token: string };
  if (!body.csrf_token) throw new Error('Login did not return a CSRF token');
  sessionTokens.set(page, body.csrf_token);
  page.on('response', (response) => {
    if (!response.url().endsWith('/api/v1/auth/csrf') || response.status() !== 200) return;
    void response
      .json()
      .then((body: { csrf_token?: string }) => {
        if (body.csrf_token) sessionTokens.set(page, body.csrf_token);
      })
      .catch(() => undefined);
  });
  await expect(page).toHaveURL(/\/(admin|student|teacher)(?:\?|\/|$)/);
}
export async function write(
  page: Page,
  path: string,
  body: object,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE' = 'POST',
) {
  const token = sessionTokens.get(page);
  if (!token) throw new Error('Sign in before writing through the API');
  return page.request.fetch('/api/v1' + path, {
    method,
    data: body,
    headers: {
      Origin: required('APP_ORIGIN'),
      'X-CSRF-Token': token,
      'Idempotency-Key': randomUUID(),
    },
  });
}
export async function identityFixture(baseURL: string | undefined) {
  if (!baseURL) throw new Error('Explicit browser baseURL required.');
  const database = new URL(required('MIGRATOR_DATABASE_URL'));
  const origin = new URL(baseURL);
  if (
    process.env.ALLOW_HANDOVER_JOURNEY !== 'true' ||
    !['localhost', '127.0.0.1'].includes(database.hostname) ||
    !/^\/fluentduo_[a-z0-9_]+_demo$/.test(database.pathname) ||
    origin.protocol !== 'https:' ||
    !['localhost', '127.0.0.1'].includes(origin.hostname)
  )
    throw new Error('A fresh dedicated loopback demo is required.');
  const account = (name: string) => ({
    id: randomUUID(),
    email: `learning-${name}-${randomUUID()}@example.invalid`,
  });
  const admin = account('admin'),
    teacher = account('teacher'),
    student = account('student'),
    outsider = account('outsider'),
    stranger = account('stranger');
  const client = new Client({ connectionString: database.href });
  await client.connect();
  try {
    const password = await hash(required('DEMO_PASSWORD'));
    await client.query('BEGIN');
    for (const [person, role, name] of [
      [admin, 'admin', 'Quản trị kiểm thử'],
      [teacher, 'teacher', 'Trần Lan'],
      [student, 'student', 'Nguyễn Hà'],
      [outsider, 'teacher', 'Phạm Nam'],
      [stranger, 'student', 'Lê Hoa'],
    ] as const) {
      await client.query(
        'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
        [person.id, person.email, password, name],
      );
      await client.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [person.id, role]);
      if (role === 'teacher')
        await client.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [person.id]);
      if (role === 'student')
        await client.query(
          'INSERT INTO student_profiles(user_id,target_description) VALUES($1,$2)',
          [person.id, 'Trình bày ý kiến trong cuộc họp bằng tiếng Anh.'],
        );
    }
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
  return { admin, teacher, student, outsider, stranger };
}
export async function learningFixture(browser: Browser, baseURL: string | undefined) {
  if (!baseURL) throw new Error('Explicit browser baseURL required.');
  const { admin, teacher, student, outsider, stranger } = await identityFixture(baseURL);
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    await signIn(page, admin);
    const course = await write(page, '/courses', {
      code: 'LEARN-' + randomUUID().slice(0, 8),
      title: 'Tiếng Anh trong công việc',
      package_units: 8,
      price_vnd: 2400000,
    });
    expect(course.status()).toBe(201);
    const saved = await write(page, '/enrollments', {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: ((await course.json()) as { id: string }).id,
    });
    expect(saved.status()).toBe(201);
    return {
      admin,
      teacher,
      student,
      outsider,
      stranger,
      enrollmentId: ((await saved.json()) as { id: string }).id,
    };
  } finally {
    await context.close();
  }
}
