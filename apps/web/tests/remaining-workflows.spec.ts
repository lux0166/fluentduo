import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';

const id = (part: number) => '00000000-0000-4000-8000-' + String(part).padStart(12, '0');
const time = '2026-11-01T08:00:00Z';
const empty = { items: [], next_cursor: null };
const account = {
  id: id(1),
  display_name: 'Minh',
  email: 'fixture@example.invalid',
  status: 'active',
  version: 1,
  must_change_password: false,
};
const enrollment = {
  id: id(2),
  student_id: account.id,
  mentor_id: id(3),
  student_display_name: 'Minh',
  course_title_snapshot: 'Lớp giao tiếp',
  status: 'active',
  version: 1,
  package_units_snapshot: 8,
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'not_applicable',
};
const assignment = {
  id: id(4),
  enrollment_id: enrollment.id,
  teacher_id: enrollment.mentor_id,
  title: 'Bài viết về công việc',
  instructions: 'Viết một đoạn.',
  submission_state: 'reviewed',
  status: 'assigned',
  version: 1,
  due_at: new Date(Date.now() + 86_400_000).toISOString(),
  action_due_at: new Date(Date.now() + 86_400_000).toISOString(),
};
const answerUrl = 'https://example.invalid/work';
const submitted = {
  id: id(5),
  answer_text: 'This is my assignment.',
  answer_url: answerUrl,
  version: 2,
  submitted_at: time,
  reviewed_at: time,
  score: 8,
  feedback: 'Bài làm rõ ràng.',
};
const reviewCard = (number: number, prompt: string) => ({
  id: id(number),
  enrollment_id: enrollment.id,
  student_id: account.id,
  source_type: 'lesson_error',
  source_id: id(number + 100),
  skill: 'writing',
  category: 'grammar',
  prompt_front: prompt,
  answer_back: 'Câu trả lời.',
  example_sentence: null,
  leitner_box: 1,
  due_at: time,
  last_reviewed_at: null,
  repetitions: 0,
  lapses: 0,
  status: 'active',
  is_due: true,
  created_at: time,
  updated_at: time,
});

async function mockApi(
  page: Page,
  role: 'admin' | 'student' | 'teacher',
  handle: (route: Route, url: URL, path: string) => Promise<void> | undefined,
) {
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: { ...account, roles: [role] } });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/enrollments') return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path === '/enrollments/' + enrollment.id) return route.fulfill({ json: enrollment });
    return handle(route, url, path) ?? route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
}

test('admin opens a reviewed assignment from the selected enrollment in read-only mode', async ({
  page,
}) => {
  await mockApi(page, 'admin', (route, url, path) => {
    if (path === '/assignments') {
      expect(url.searchParams.get('enrollment_id')).toBe(enrollment.id);
      return route.fulfill({ json: { ...empty, items: [assignment] } });
    }
    if (path === '/assignments/' + assignment.id) return route.fulfill({ json: assignment });
    if (path === '/assignments/' + assignment.id + '/submission')
      return route.fulfill({ json: submitted });
  });

  await page.goto('/admin/bai-tap?ho-so=' + enrollment.id);
  await page.getByRole('link', { name: 'Xem bài tập' }).click();
  await expect(page.getByRole('heading', { name: assignment.title })).toBeVisible();
  await expect(page.getByText(submitted.feedback)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mở liên kết bài làm' })).toHaveAttribute(
    'href',
    answerUrl,
  );
  await expect(page.getByRole('button', { name: /Nộp bài|Lưu điểm|Yêu cầu sửa bài/ })).toHaveCount(
    0,
  );
  await expect(page.getByRole('link', { name: 'Về bài tập' })).toHaveAttribute(
    'href',
    '/admin/bai-tap?ho-so=' + enrollment.id,
  );
});

test('admin clears the selected plan when switching enrollment but preserves invalid direct links', async ({
  page,
}) => {
  const nextEnrollment = {
    ...enrollment,
    id: id(20),
    student_display_name: 'Lan',
  };
  const plans: Record<
    string,
    {
      items: { id: string; revision: number; status: 'draft'; goal: string; items: never[] }[];
      next_cursor: null;
    }
  > = {
    [enrollment.id]: {
      items: [{ id: id(21), revision: 1, status: 'draft', goal: 'Lộ trình hồ sơ Minh', items: [] }],
      next_cursor: null,
    },
    [nextEnrollment.id]: {
      items: [{ id: id(22), revision: 1, status: 'draft', goal: 'Lộ trình hồ sơ Lan', items: [] }],
      next_cursor: null,
    },
  };
  const initialPlanId = plans[enrollment.id]?.items[0]?.id;
  if (!initialPlanId) throw new Error('Plan fixture is missing');
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: { ...account, roles: ['admin'] } });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/enrollments')
      return route.fulfill({ json: { ...empty, items: [enrollment, nextEnrollment] } });
    if (path === '/enrollments/' + enrollment.id) return route.fulfill({ json: enrollment });
    if (path === '/enrollments/' + nextEnrollment.id)
      return route.fulfill({ json: nextEnrollment });
    if (path.endsWith('/learning-plans')) {
      const selectedEnrollment = path.includes(nextEnrollment.id) ? nextEnrollment : enrollment;
      return route.fulfill({ json: plans[selectedEnrollment.id] });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/lo-trinh?ho-so=' + enrollment.id + '&lo-trinh=' + initialPlanId);
  await expect(page.getByText('Lộ trình hồ sơ Minh')).toBeVisible();
  await page.getByLabel('Hồ sơ học', { exact: true }).selectOption(nextEnrollment.id);
  await expect(page.getByText('Lộ trình hồ sơ Lan')).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.has('lo-trinh')).toBe(false);
  await expect(page.getByText('Phiên bản đã chọn không có trong hồ sơ này.')).toHaveCount(0);

  await page.goto('/admin/lo-trinh?ho-so=' + nextEnrollment.id + '&lo-trinh=' + id(99));
  await expect(page.getByText('Phiên bản đã chọn không có trong hồ sơ này.')).toBeVisible();
});

test('student preserves the draft after an attachment validation error and submits the HTTPS link', async ({
  page,
}) => {
  let savedBody: unknown;
  await mockApi(page, 'student', (route, _url, path) => {
    if (path === '/assignments/' + assignment.id)
      return route.fulfill({ json: { ...assignment, submission_state: 'not_submitted' } });
    if (
      path === '/assignments/' + assignment.id + '/submission' &&
      route.request().method() === 'PUT'
    ) {
      const body = route.request().postDataJSON();
      if (body.answer_url !== answerUrl)
        return route.fulfill({
          status: 422,
          json: {
            code: 'VALIDATION_FAILED',
            errors: [{ path: ['answer_url'], code: 'INVALID_FORMAT' }],
          },
        });
      savedBody = body;
      return route.fulfill({
        json: { ...submitted, answer_text: body.answer_text, reviewed_at: null },
      });
    }
  });
  await page.goto('/student/bai-tap/' + assignment.id);
  await page.getByLabel('Nội dung bài làm').fill('My draft answer.');
  const input = page.getByLabel('Liên kết bài làm (không bắt buộc)');
  await input.fill('http://example.invalid/work');
  await page.getByRole('button', { name: 'Nộp bài' }).click();
  await expect(input).toBeFocused();
  await expect(page.getByText(/Nhập liên kết HTTPS hợp lệ/)).toBeVisible();
  await expect(page.getByLabel('Nội dung bài làm')).toHaveValue('My draft answer.');
  await input.fill(answerUrl);
  await page.getByRole('button', { name: 'Nộp bài' }).click();
  await expect(page.getByRole('link', { name: 'Mở liên kết bài làm' })).toHaveAttribute(
    'href',
    answerUrl,
  );
  expect(savedBody).toEqual({ answer_text: 'My draft answer.', answer_url: answerUrl, version: 0 });
});

async function checkReviewRefreshAfterPageChange(page: Page, beginOnSecondPage: boolean) {
  const firstCard = reviewCard(30, 'Thẻ ở trang một');
  const secondCard = reviewCard(31, 'Thẻ ở trang hai');
  const listCursors: (string | null)[] = [];
  let resolveReviewStarted: (() => void) | undefined;
  let finishReview: (() => void) | undefined;
  const reviewStarted = new Promise<void>((resolve) => {
    resolveReviewStarted = resolve;
  });

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: { ...account, roles: ['student'] } });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/enrollments') return route.fulfill({ json: { ...empty, items: [enrollment] } });
    if (path === '/enrollments/' + enrollment.id) return route.fulfill({ json: enrollment });
    if (path.endsWith('/ai-consent'))
      return route.fulfill({ json: { allowed: true, can_update: true, version: 1 } });
    if (path.endsWith('/recommendations')) {
      return route.fulfill({
        json: {
          audio_mode: 'browser_only',
          ai_enabled: true,
          ai_consent_allowed: true,
          ai_consent_version: 1,
          practice_access: 'full',
          execution_mode: 'provider',
          resolved_rubric: { version: 'general-comm-v1', title: 'Giao tiếp' },
          daily_limit: 10,
          daily_used: 0,
          due_review_count: 2,
          recommendations: [],
          weakest_skills: [],
        },
      });
    }
    if (path.endsWith('/review-cards')) {
      const cursor = url.searchParams.get('cursor');
      listCursors.push(cursor);
      return route.fulfill({
        json: {
          items: cursor ? [secondCard] : [firstCard],
          next_cursor: cursor ? null : 'review-page-two',
          summary: {
            due_count: 2,
            active_count: 2,
            mastered_count: 0,
            box_counts: { box_1: 2, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    }
    const reviewedCard = beginOnSecondPage ? secondCard : firstCard;
    if (path.endsWith('/review-cards/' + reviewedCard.id + '/reviews')) {
      resolveReviewStarted?.();
      await new Promise<void>((resolve) => {
        finishReview = resolve;
      });
      return route.fulfill({
        json: {
          card: reviewedCard,
          previous_box: 1,
          next_box: 2,
          interval_days: 3,
        },
      });
    }
    if (path.endsWith('/sessions')) return route.fulfill({ json: empty });
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/student/tu-luyen?ho-so=' + enrollment.id);
  const deck = page.getByTestId('practice-review-deck');
  const navigation = deck.getByRole('navigation', { name: 'Trang bộ thẻ ôn tập' });
  if (beginOnSecondPage) {
    await navigation.getByRole('button', { name: 'Trang sau' }).click();
    await expect(deck.getByText(secondCard.prompt_front)).toBeVisible();
  }
  await deck.getByRole('button', { name: 'Lật xem đáp án' }).click();
  await deck.getByRole('button', { name: 'Đã nhớ (Tăng hộp)' }).click();
  await reviewStarted;

  if (beginOnSecondPage) {
    await navigation.getByRole('button', { name: 'Trang trước' }).click();
    await expect(deck.getByText(firstCard.prompt_front)).toBeVisible();
  } else {
    await navigation.getByRole('button', { name: 'Trang sau' }).click();
    await expect(deck.getByText(secondCard.prompt_front)).toBeVisible();
  }

  const displayedCursor = beginOnSecondPage ? null : 'review-page-two';
  const previousReads = listCursors.filter((cursor) => cursor === displayedCursor).length;
  if (!finishReview) throw new Error('Review request did not start');
  finishReview();
  await expect
    .poll(() => listCursors.filter((cursor) => cursor === displayedCursor).length)
    .toBe(previousReads + 1);
}

test('review completion refreshes page one when navigation returns there during the request', async ({
  page,
}) => {
  await checkReviewRefreshAfterPageChange(page, true);
});

test('review completion refreshes page two when navigation moves there during the request', async ({
  page,
}) => {
  await checkReviewRefreshAfterPageChange(page, false);
});

test('teacher can change their password and browse previous rubric versions', async ({ page }) => {
  let changes = 0;
  const rubric = {
    active: true,
    version: 'current-v1',
    title: 'Thang hiện tại',
    scale_min: 0,
    scale_max: 10,
    unit_label: 'điểm',
    criteria: [],
    review_status: 'approved',
    aggregation_rule: 'direct_skill',
  };
  await mockApi(page, 'teacher', (route, url, path) => {
    if (path === '/teachers')
      return route.fulfill({
        json: {
          ...empty,
          items: [{ ...account, timezone: 'Asia/Ho_Chi_Minh', bio: 'Fixture teacher' }],
        },
      });
    if (path === '/auth/password-changes') {
      changes++;
      return route.fulfill({ status: 204 });
    }
    if (path === '/rubrics') {
      expect(url.searchParams.get('include_inactive')).toBe('true');
      return route.fulfill({
        json: {
          items: [
            rubric,
            { ...rubric, version: 'previous-v1', title: 'Thang phiên bản cũ', active: false },
          ],
        },
      });
    }
  });
  await page.goto('/teacher/thong-tin');
  await expect(page.getByRole('heading', { name: 'Thông tin cá nhân' })).toBeVisible();
  await page.getByRole('link', { name: 'Đổi mật khẩu' }).click();
  await expect(page.getByRole('link', { name: 'Quay lại' })).toHaveAttribute(
    'href',
    '/teacher/thong-tin',
  );
  await page.locator('#password').fill('Fixture-previous-password');
  await page.locator('#new-password').fill('Fixture-replacement-password');
  await page.getByRole('button', { name: 'Lưu mật khẩu' }).click();
  await expect(page).toHaveURL(/\/teacher\/thong-tin$/);
  await expect(page.getByText('Đã đổi mật khẩu.')).toBeVisible();
  expect(changes).toBe(1);
  await page.goto('/teacher/thang-danh-gia');
  await page
    .getByRole('combobox', { name: 'Thang đánh giá', exact: true })
    .selectOption('previous-v1');
  await expect(page.getByRole('heading', { name: 'Thang phiên bản cũ' })).toBeVisible();
});

test('admin sends audit entity filters and AI job status to the API', async ({ page }) => {
  let entity: string | null = null;
  let status: string | null = null;
  await mockApi(page, 'admin', (route, url, path) => {
    if (path === '/audit-events') {
      entity = url.searchParams.get('entity_id');
      return route.fulfill({
        json: {
          ...empty,
          items: entity
            ? [
                {
                  id: id(8),
                  entity_type: 'payment',
                  entity_id: entity,
                  actor_id: account.id,
                  trace_id: id(9),
                  action: 'payment.confirmed',
                  safe_metadata: {},
                  created_at: time,
                },
              ]
            : [],
        },
      });
    }
    if (path === '/ai-jobs') {
      status = url.searchParams.get('status');
      return route.fulfill({ json: { ...empty, ai_enabled: true, used_today: 0, daily_limit: 5 } });
    }
  });
  await page.goto('/admin/kiem-toan');
  await page.getByLabel('Mã đối tượng (UUID)').fill(id(7));
  await page.getByRole('button', { name: 'Áp dụng bộ lọc' }).click();
  await expect(page.getByText('Xác nhận thanh toán')).toBeVisible();
  expect(entity).toBe(id(7));
  await page.goto('/admin/tac-vu-ai');
  await page.getByLabel('Trạng thái').selectOption('failed');
  await expect.poll(() => status).toBe('failed');
  await expect(page.getByText('Không có tác vụ khớp với bộ lọc.')).toBeVisible();
});

test('admin changes consent with the latest enrollment version', async ({ page }) => {
  let consent = {
    allowed: true,
    version: 2,
    can_update: true,
    explicitly_set: true,
    ai_enabled: true,
  };
  let changed: unknown;
  await mockApi(page, 'admin', (route, _url, path) => {
    if (path === '/students/' + account.id) return route.fulfill({ json: account });
    if (path.endsWith('/ai-consent')) {
      if (route.request().method() === 'PUT') {
        changed = route.request().postDataJSON();
        consent = { ...consent, allowed: false, version: 3 };
      }
      return route.fulfill({ json: consent });
    }
  });
  await page.goto('/admin/ho-so?ho-so=' + enrollment.id);
  await page.getByRole('button', { name: 'Tắt đồng thuận AI' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tắt đồng thuận AI' }).click();
  await expect(page.getByText('Đã tắt đồng thuận AI.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bật đồng thuận AI' })).toBeVisible();
  expect(changed).toEqual({ allowed: false, version: 2 });
});

test('unread badge reconciles after an uncertain read and links admins to the lesson', async ({
  page,
}) => {
  const message = {
    id: id(11),
    lesson_id: id(12),
    title: 'Nhắc buổi học',
    body: 'Nội dung thông báo',
    due_at: time,
  };
  let read = false;
  await mockApi(page, 'admin', (route, url, path) => {
    if (path === '/notifications') {
      const badge = url.searchParams.get('include_unread') === 'true';
      return route.fulfill({
        json: {
          ...empty,
          items: [{ ...message, status: read ? 'read' : 'delivered', read_at: read ? time : null }],
          ...(badge && { unread_count: read ? 0 : 1 }),
        },
      });
    }
    if (path === '/notifications/' + message.id + '/reads') {
      read = true;
      return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } });
    }
  });
  await page.goto('/admin/thong-bao');
  const bell = page.getByRole('link', { name: 'Thông báo' });
  await expect(bell).toHaveAccessibleDescription('1 thông báo chưa đọc');
  await expect(page.getByRole('link', { name: 'Xem buổi học' })).toHaveAttribute(
    'href',
    '/admin/buoi-hoc/' + message.lesson_id,
  );
  await page.getByRole('button', { name: 'Đánh dấu đã đọc' }).click();
  await expect(page.getByText(/Chưa xác nhận được trạng thái đã đọc/)).toBeVisible();
  await expect(bell).toHaveAccessibleDescription('1 thông báo chưa đọc');
  await page.getByRole('button', { name: 'Kiểm tra trạng thái' }).click();
  await expect(page.getByText('Đã đọc', { exact: true })).toBeVisible();
  await expect(bell).not.toHaveAttribute('aria-describedby');
});
