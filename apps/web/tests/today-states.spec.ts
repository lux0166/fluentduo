import { expect, test } from '@playwright/test';
import type { Assignment, Enrollment, User } from '../src/api';

test('Today separates unassigned, awaiting review, reviewed, mixed, overdue and unreadable states across pages', async ({
  page,
}) => {
  const id = '00000000-0000-4000-8000-000000000001';
  const user: User = {
    id,
    display_name: 'Học viên',
    email: 'today@example.invalid',
    status: 'active',
    roles: ['student'],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
  const enrollment: Enrollment = {
    id,
    student_id: id,
    mentor_id: id,
    course_id: id,
    course_title_snapshot: 'Tiếng Anh giao tiếp',
    package_units_snapshot: 10,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at: user.created_at,
  };
  const assignments: Assignment[] = Array.from({ length: 25 }, (_, index) => ({
    id: String(index),
    enrollment_id: id,
    teacher_id: id,
    lesson_id: null,
    focus_skill: null,
    title: 'Bài tập ' + index,
    instructions: 'Viết câu trả lời.',
    submission_state: 'submitted',
    action_due_at: new Date(Date.now() + (index === 24 ? 1 : -1) * 86400000).toISOString(),
    due_at: new Date(Date.now() + (index === 24 ? 1 : -1) * 86400000).toISOString(),
    version: 1,
    created_at: user.created_at,
  }));
  let state: 'none' | 'submitted' | 'reviewed' | 'mixed' | 'pending' | 'failed' = 'none';
  const writes: string[] = [],
    submissionReads: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (req.method() !== 'GET') {
      writes.push(path);
      await route.abort();
      return;
    }
    if (path.endsWith('/auth/me')) await route.fulfill({ json: user });
    else if (path === '/api/v1/enrollments')
      await route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    else if (path === '/api/v1/lessons' || path === '/api/v1/teachers')
      await route.fulfill({ json: { items: [], next_cursor: null } });
    else if (path === '/api/v1/scheduling/limits')
      await route.fulfill({
        json: { min_availability_ms: 3_600_000, max_range_ms: 2_592_000_000 },
      });
    else if (path.endsWith('/credit-ledger'))
      await route.fulfill({
        json: { items: [], next_cursor: null, totals: { available: 10, reserved: 0, consumed: 0 } },
      });
    else if (path.endsWith('/learning-plans'))
      await route.fulfill({ json: { items: [], next_cursor: null } });
    else if (path.endsWith('/progress'))
      await route.fulfill({
        json: {
          assignments: {
            assigned: state === 'none' ? 0 : 25,
            submitted: state === 'submitted' ? 25 : state === 'none' ? 0 : 23,
            reviewed: 0,
          },
        },
      });
    else if (path === '/api/v1/assignments') {
      if (state === 'failed') return route.abort();
      const rows = assignments.map((row) => ({
        ...row,
        submission_state:
          state === 'reviewed' || (state === 'mixed' && row.id === '24')
            ? 'reviewed'
            : state === 'pending' && ['22', '24'].includes(row.id)
              ? 'not_submitted'
              : 'submitted',
      }));
      await route.fulfill({
        json: {
          items:
            state === 'none'
              ? []
              : url.searchParams.has('cursor')
                ? rows.slice(20)
                : rows.slice(0, 20),
          next_cursor: state !== 'none' && !url.searchParams.has('cursor') ? 'next' : null,
        },
      });
    } else if (path === '/api/v1/reassessment-checkpoints')
      await route.fulfill({ json: { items: [], next_cursor: null } });
    else if (path.endsWith('/submission')) {
      submissionReads.push(path);
      if (state === 'failed') await route.abort();
      else if (/assignments\/(22|24)\/submission$/.test(path))
        await route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      else await route.fulfill({ json: { id: 'submission', reviewed_at: null } });
    } else await route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
  await page.goto('/student');
  await expect(page.getByText('Bạn chưa có bài tập được giao.', { exact: true })).toBeVisible();
  state = 'submitted';
  await page.reload();
  await expect(
    page.getByText('Bạn đã nộp tất cả bài tập được giao. Các bài nộp đang chờ giáo viên chấm.', {
      exact: true,
    }),
  ).toBeVisible();
  state = 'reviewed';
  await page.reload();
  await expect(
    page.getByText('Bạn đã nộp tất cả bài tập được giao. Xem điểm và nhận xét trong Bài tập.', {
      exact: true,
    }),
  ).toBeVisible();
  state = 'mixed';
  await page.reload();
  await expect(
    page.getByText(
      'Bạn đã nộp tất cả bài tập được giao. Một số bài đã có nhận xét; các bài còn lại đang chờ chấm.',
      { exact: true },
    ),
  ).toBeVisible();
  expect(submissionReads).toEqual([]);
  state = 'pending';
  await page.reload();
  const tasks = page.locator('.task-link');
  await expect(tasks).toHaveCount(2);
  await expect(tasks.first()).toContainText('Bài tập 22');
  await expect(tasks.first()).toContainText('Quá hạn');
  await expect(tasks.last()).toContainText('Bài tập 24');
  await expect(tasks.last()).toContainText('Chưa nộp');
  state = 'failed';
  await page.reload();
  await expect(page.getByRole('button', { name: 'Thử lại' })).toBeVisible();
  await expect(page.getByText(/Bạn đã nộp tất cả bài tập được giao/)).toHaveCount(0);
  state = 'pending';
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(tasks).toHaveCount(2);
  expect(writes).toEqual([]);
});
