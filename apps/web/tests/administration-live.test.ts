import { expect, test } from '@playwright/test';
import {
  ids,
  enrollment,
  payment,
  paymentRead,
  operationsApi,
  pageOf,
} from './helpers/operations-api';
test('HTTP fixture: admin enrollment creation uses selectors and server identifiers', async ({
  page,
}) => {
  let created = false;
  const api = await operationsApi(page, 'admin', (call) => {
    if (call.path === '/enrollments' && call.method === 'POST') {
      expect(call.body).toEqual({
        student_id: ids.student,
        mentor_id: ids.teacher,
        course_id: ids.course,
      });
      created = true;
      return { status: 201, body: enrollment };
    }
    return undefined;
  });
  await page.goto('/admin/enrollments');
  await page.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Học viên', { exact: true }).selectOption(ids.student);
  await dialog.getByLabel('Giáo viên', { exact: true }).selectOption(ids.teacher);
  await dialog.getByLabel('Khóa học', { exact: true }).selectOption(ids.course);
  await dialog.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
  await expect.poll(() => created).toBe(true);
  await expect(dialog).toBeHidden();
  expect(api.unexpected).toEqual([]);
});
test('HTTP fixture: payment confirmation shows consequence and retries same intent with same idempotency key', async ({
  page,
}) => {
  let confirmed = false,
    attempts = 0;
  const api = await operationsApi(page, 'admin', (call) => {
    if (call.path === '/payment-records')
      return {
        body: pageOf([
          {
            ...paymentRead,
            status: confirmed ? 'confirmed' : 'pending',
            version: confirmed ? 2 : 1,
          },
        ]),
      };
    if (call.path === `/payment-records/${ids.payment}/confirmations`) {
      attempts++;
      expect(call.body).toEqual({ version: 1, reason: 'Đã đối chiếu ngân hàng' });
      if (attempts === 1) return { status: 503, body: { code: 'TEMPORARY_UNAVAILABLE' } };
      confirmed = true;
      return { body: { ...payment, status: 'confirmed', version: 2 } };
    }
    return undefined;
  });
  await page.goto('/admin/payments');
  await page.getByRole('button', { name: `Xác nhận ${payment.reference}`, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('12 buổi');
  await dialog.getByLabel('Nội dung xác nhận', { exact: true }).fill('Đã đối chiếu ngân hàng');
  await dialog.getByRole('button', { name: 'Xác nhận khoản thu', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button', { name: 'Xác nhận khoản thu', exact: true }).click();
  await expect.poll(() => confirmed).toBe(true);
  await expect(page.getByText('Chỉ đọc', { exact: true })).toBeVisible();
  const writes = api.calls.filter((c) => c.path.endsWith('/confirmations'));
  expect(writes).toHaveLength(2);
  expect(writes[0]?.key).toBe(writes[1]?.key);
  expect(writes[0]?.key).toBeTruthy();
  expect(api.calls.filter((c) => c.path === '/users')).toHaveLength(0);
  expect(api.calls.filter((c) => c.path === '/enrollments')).toHaveLength(0);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: admin lists request the next server cursor only after navigation', async ({
  page,
}) => {
  const user = {
    id: ids.student,
    display_name: 'Minh Anh',
    email: 'student@example.test',
    roles: ['student'],
    status: 'active',
    version: 1,
    must_change_password: false,
  };
  const api = await operationsApi(page, 'admin', (call) => {
    if (call.path === '/users')
      return {
        body: {
          items: [
            {
              ...user,
              display_name: call.query.has('cursor') ? 'Học viên trang sau' : 'Học viên trang đầu',
            },
          ],
          next_cursor: call.query.has('cursor') ? null : 'signed-server-cursor',
        },
      };
    return undefined;
  });
  await page.goto('/admin/users');
  await expect(page.getByRole('table')).toContainText('Học viên trang đầu');
  expect(api.calls.filter((call) => call.path === '/users')).toHaveLength(1);
  await page
    .getByRole('navigation', { name: 'Phân trang' })
    .getByRole('button', { name: 'Trang sau', exact: true })
    .click();
  await expect(page.getByRole('table')).toContainText('Học viên trang sau');
  expect(
    api.calls
      .filter((call) => call.path === '/users')
      .at(-1)
      ?.query.get('cursor'),
  ).toBe('signed-server-cursor');
  await page
    .getByRole('navigation', { name: 'Phân trang' })
    .getByRole('button', { name: 'Trang trước', exact: true })
    .click();
  await expect(page.getByRole('table')).toContainText('Học viên trang đầu');
  expect(api.unexpected).toEqual([]);
});
