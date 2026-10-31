import { expect, test } from '@playwright/test';
import { enrollment, ids, operationsApi, pageOf } from './helpers/operations-api';

test('HTTP fixture: mentor roster distinguishes learners in one course and opens an educational profile', async ({
  page,
}) => {
  const api = await operationsApi(page, 'teacher', (call) => {
    if (call.path === '/enrollments')
      return {
        body: pageOf([
          enrollment,
          {
            ...enrollment,
            id: '20000000-0000-4000-8000-000000000002',
            student_id: '10000000-0000-4000-8000-000000000004',
            student_display_name: 'Thu Hà',
          },
        ]),
      };
    if (call.path === `/students/${ids.student}`)
      return {
        body: {
          user_id: ids.student,
          display_name: 'Minh Anh',
          contact: null,
          target_description: 'Trình bày dự án bằng tiếng Anh',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 2,
        },
      };
    if (call.path.endsWith('/learning-workspace'))
      return {
        body: {
          enrollment_id: ids.enrollment,
          plan: null,
          criteria: [],
          recommendations: [],
          observation_history_limit: 20,
        },
      };
    if (call.path.endsWith('/learning-plans')) return { body: [] };
    if (
      call.path.endsWith('/learning-errors') ||
      call.path === '/learning-content' ||
      call.path === '/assignments' ||
      call.path === '/assessments'
    )
      return { body: pageOf([]) };
    // Other read panels deliberately return their visible error state; this test owns roster/profile.
    if (call.method === 'GET') return { status: 404, body: { code: 'NOT_FOUND' } };
    return undefined;
  });
  await page.goto('/students');
  const table = page.getByRole('table', { name: 'Học viên và khóa học', exact: true });
  await expect(table).toContainText('Minh Anh');
  await expect(table).toContainText('Thu Hà');
  await page
    .getByRole('searchbox', { name: 'Tìm học viên hoặc khóa học', exact: true })
    .fill('Minh Anh');
  await expect(table).not.toContainText('Thu Hà');
  await table.getByRole('link', { name: 'Mở hồ sơ Minh Anh', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/teach/${ids.enrollment}$`));
  await expect(page.getByRole('heading', { name: 'Hồ sơ học viên', exact: true })).toBeVisible();
  await expect(page.getByText('Trình bày dự án bằng tiếng Anh', { exact: true })).toBeVisible();
  await expect(page.getByText('Thông tin liên hệ', { exact: true })).toHaveCount(0);
  expect(api.calls.some((call) => call.path === '/users' || call.path === '/audit-events')).toBe(
    false,
  );
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: student cannot open the staff roster', async ({ page }) => {
  const api = await operationsApi(page, 'student', () => undefined);
  await page.goto('/students');
  await expect(page.getByRole('alert')).toContainText('không có quyền');
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(api.calls.some((call) => call.path.startsWith('/students/'))).toBe(false);
});
