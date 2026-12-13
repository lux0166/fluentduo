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
    permissions: [],
    admin_roles: [],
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
  let limitsFail = false;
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
    else if (path === '/api/v1/scheduling/limits' && limitsFail)
      await route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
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
  await expect(page.getByText(/Bạn đã nộp tất cả bài tập được giao/)).toHaveCount(0);
  await page.getByRole('tab', { name: /Cần làm/ }).click();
  await expect(
    page.getByText('Bạn đã nộp tất cả bài tập được giao. Các bài nộp đang chờ giáo viên chấm.', {
      exact: true,
    }),
  ).toBeVisible();
  state = 'reviewed';
  await page.reload();
  await expect(page.getByText(/Bạn đã nộp tất cả bài tập được giao/)).toHaveCount(0);
  await page.getByRole('tab', { name: /Cần làm/ }).click();
  await expect(
    page.getByText('Bạn đã nộp tất cả bài tập được giao. Xem điểm và nhận xét trong Bài tập.', {
      exact: true,
    }),
  ).toBeVisible();
  state = 'mixed';
  await page.reload();
  await expect(page.getByText(/Bạn đã nộp tất cả bài tập được giao/)).toHaveCount(0);
  await page.getByRole('tab', { name: /Cần làm/ }).click();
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
  limitsFail = true;
  await page.reload();
  await expect(page.getByText(/Không tải được buổi học sắp tới/)).toBeVisible();
  await expect(page.locator('.task-link')).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Học phí & hoàn buổi' })).toBeVisible();
  await expect(page.getByText('Bạn chưa có buổi học sắp tới.')).toHaveCount(0);
  limitsFail = false;
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(page.getByText('Bạn chưa có buổi học sắp tới.')).toBeVisible();
  expect(writes).toEqual([]);
});

test('student refreshes the reschedule policy before opening the slot picker', async ({ page }) => {
  const id = '00000000-0000-4000-8000-000000000001';
  const lessonPath = '/api/v1/lessons/' + id;
  let detailReads = 0;
  let cutoffPassed = false;
  let slotReads = 0;
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: { id, roles: ['student'], display_name: 'Học viên', must_change_password: false },
      });
    if (path === lessonPath) {
      detailReads++;
      return route.fulfill({
        json: {
          id,
          teacher_id: id,
          student_id: id,
          enrollment_id: id,
          status: 'scheduled',
          version: 1,
          starts_at: '2026-10-25T10:00:00Z',
          ends_at: '2026-10-25T11:00:00Z',
          actions: {
            can_reschedule: !cutoffPassed,
            reschedule_block: !cutoffPassed ? null : 'RESCHEDULE_WINDOW_CLOSED',
            reschedule_notice_hours: 12,
            cancellation: !cutoffPassed ? 'release' : 'consume',
          },
        },
      });
    }
    if (path.endsWith('/lesson-slots')) slotReads++;
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
  await page.goto('/student/lich-hoc/' + id);
  const reschedule = page.getByRole('button', { name: 'Đổi giờ học' });
  await expect(reschedule).toBeEnabled();
  const before = detailReads;
  cutoffPassed = true;
  await reschedule.click();
  await expect(page.getByText(/Cần đổi giờ trước giờ bắt đầu ít nhất 12 giờ/)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(detailReads).toBe(before + 1);
  expect(slotReads).toBe(0);
});

test('student can retry booking eligibility without losing access to the lesson list', async ({
  page,
}) => {
  const id = '00000000-0000-4000-8000-000000000001';
  let creditsFail = true;
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: { id, roles: ['student'], display_name: 'Học viên', must_change_password: false },
      });
    if (path.endsWith('/enrollments'))
      return route.fulfill({
        json: {
          items: [{ id, status: 'active', onboarding_status: 'not_applicable' }],
          next_cursor: null,
        },
      });
    if (path.endsWith('/lessons')) return route.fulfill({ json: { items: [], next_cursor: null } });
    if (path.endsWith('/credit-ledger'))
      return creditsFail
        ? route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } })
        : route.fulfill({ json: { totals: { available: 0, reserved: 0, consumed: 0 } } });
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/student/lich-hoc');
  const booking = page.getByRole('link', { name: 'Đặt buổi học', exact: true });
  await expect(page.getByText('Tuần này chưa có buổi học.', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('Chưa kiểm tra được số buổi còn lại.');
  await expect(booking).toHaveAttribute('href', /[&?]dat=1$/);

  creditsFail = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(booking).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByText('Tuần này chưa có buổi học.', { exact: true })).toBeVisible();
});
