import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page, Route } from '@playwright/test';
import { ADMIN_PERMISSION_GROUPS, ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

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
  learning_plan_item_id: null,
  leitner_box: 1,
  due_at: time,
  last_reviewed_at: null,
  repetitions: 0,
  lapses: 0,
  status: 'active',
  is_due: true,
  version: 1,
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

  await page.goto('/student/on-tap?ho-so=' + enrollment.id);
  const deck = page.getByTestId('practice-review-deck');
  const navigation = deck.getByRole('navigation', { name: 'Trang bộ thẻ ôn tập' });
  if (beginOnSecondPage) {
    await navigation.getByRole('button', { name: 'Trang sau' }).click();
    await expect(deck.getByText(secondCard.prompt_front)).toBeVisible();
  }
  await deck.getByRole('button', { name: 'Lật xem đáp án' }).click();
  await deck.getByRole('button', { name: /3 · Tốt/ }).click();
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
  const bell = page.getByRole('link', { name: 'Thông báo', exact: true });
  await expect(bell).toHaveAccessibleDescription('1 thông báo chưa đọc');
  await expect(page.getByRole('link', { name: 'Xem buổi học' })).toHaveAttribute(
    'href',
    '/admin/buoi-hoc/' + message.lesson_id,
  );
  await page.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
  await expect(page.getByText(/Chưa xác nhận được trạng thái đã đọc/)).toBeVisible();
  await expect(bell).toHaveAccessibleDescription('1 thông báo chưa đọc');
  await page.getByRole('button', { name: 'Kiểm tra trạng thái' }).click();
  await expect(page.getByText('Đã đọc', { exact: true })).toBeVisible();
  await expect(bell).not.toHaveAttribute('aria-describedby');
});

test('lesson mutations preserve false has_notes/has_feedback flags without calling notes or feedback', async ({
  page,
}) => {
  const start = new Date(Date.now() + 48 * 3_600_000).toISOString();
  const end = new Date(Date.now() + 49 * 3_600_000).toISOString();
  const latest = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const baseLesson = {
    id: id(60),
    enrollment_id: enrollment.id,
    student_id: account.id,
    teacher_id: enrollment.mentor_id,
    availability_id: id(61),
    lesson_kind: 'regular',
    status: 'scheduled',
    starts_at: start,
    ends_at: end,
    meeting_url: null as string | null,
    reschedule_count: 0,
    rescheduled_from_id: null,
    ended_at: null,
    cancellation_policy: null as string | null,
    version: 1,
    created_at: time,
    has_notes: false,
    has_feedback: false,
    actions: {
      cancellation: 'release',
      can_reschedule: true,
      reschedule_block: null,
      reschedule_limit: 2,
      reschedule_notice_hours: 12,
      reschedule_teacher_id: null,
      can_edit_meeting: false,
      reason_max_length: 500,
      earliest_slot: start,
      latest_slot: latest,
    },
  };
  let notesGets = 0;
  let feedbackGets = 0;

  await mockApi(page, 'student', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/teachers') {
      return route.fulfill({
        json: {
          ...empty,
          items: [
            {
              id: enrollment.mentor_id,
              display_name: 'Cô Lan',
              bio: null,
              timezone: 'Asia/Ho_Chi_Minh',
            },
          ],
        },
      });
    }
    if (path === '/enrollments/' + enrollment.id + '/credit-ledger') {
      return route.fulfill({
        json: { ...empty, totals: { available: 4, reserved: 2, consumed: 0 } },
      });
    }
    if (path === '/lessons/' + baseLesson.id && route.request().method() === 'GET') {
      return route.fulfill({ json: baseLesson });
    }
    if (path === '/lessons/' + baseLesson.id + '/agenda') {
      return route.fulfill({
        json: {
          version: 0,
          focus_prompt: '',
          warmup_tasks: '',
          student_questions: '',
          can_edit_focus: false,
          can_edit_questions: false,
          updated_at: null,
        },
      });
    }
    if (path === '/lessons/' + baseLesson.id + '/learning-goals') {
      return route.fulfill({
        json: { version: 0, items: [], available_items: [], can_edit: false },
      });
    }
    if (path === '/lessons/' + baseLesson.id + '/notes') {
      notesGets += 1;
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === '/lessons/' + baseLesson.id + '/feedback') {
      feedbackGets += 1;
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === '/lessons/' + baseLesson.id + '/cancellations') {
      // Raw mutation responses intentionally omit has_notes / has_feedback.
      return route.fulfill({
        json: {
          id: baseLesson.id,
          enrollment_id: baseLesson.enrollment_id,
          student_id: baseLesson.student_id,
          teacher_id: baseLesson.teacher_id,
          availability_id: baseLesson.availability_id,
          lesson_kind: baseLesson.lesson_kind,
          starts_at: baseLesson.starts_at,
          ends_at: baseLesson.ends_at,
          meeting_url: baseLesson.meeting_url,
          reschedule_count: baseLesson.reschedule_count,
          rescheduled_from_id: baseLesson.rescheduled_from_id,
          ended_at: baseLesson.ended_at,
          created_at: baseLesson.created_at,
          status: 'cancelled',
          cancellation_policy: 'refundable',
          version: 2,
          credits: { available: 5, reserved: 1, consumed: 0 },
        },
      });
    }
  });

  await page.goto('/student/lich-hoc/' + baseLesson.id + '?ho-so=' + enrollment.id);
  await page.getByRole('button', { name: 'Hủy buổi học' }).click();
  await page.getByRole('dialog').getByLabel('Lý do hủy').fill('Bận lịch đột xuất');
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy buổi học' }).click();
  await expect(page.getByText('Đã hủy buổi học.')).toBeVisible();
  await expect(page.getByText('Giáo viên chưa ghi nhận xét cho buổi học này.')).toBeVisible();
  expect(notesGets).toBe(0);
  expect(feedbackGets).toBe(0);

  let teacherNotesGets = 0;
  let teacherLesson = {
    ...baseLesson,
    id: id(62),
    student_id: id(63),
    teacher_id: account.id,
    has_feedback: undefined,
    actions: {
      ...baseLesson.actions,
      can_edit_meeting: true,
      can_reschedule: false,
      cancellation: null,
    },
  };
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await mockApi(page, 'teacher', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/students/' + teacherLesson.student_id) {
      return route.fulfill({
        json: { ...account, id: teacherLesson.student_id, display_name: 'Minh' },
      });
    }
    if (path === '/lessons/' + teacherLesson.id && route.request().method() === 'GET') {
      return route.fulfill({ json: teacherLesson });
    }
    if (path === '/lessons/' + teacherLesson.id + '/agenda') {
      return route.fulfill({
        json: {
          version: 0,
          focus_prompt: '',
          warmup_tasks: '',
          student_questions: '',
          can_edit_focus: true,
          can_edit_questions: false,
          updated_at: null,
        },
      });
    }
    if (path === '/lessons/' + teacherLesson.id + '/learning-goals') {
      return route.fulfill({
        json: { version: 0, items: [], available_items: [], can_edit: true },
      });
    }
    if (path === '/enrollments/' + enrollment.id + '/teaching-context') {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === '/lessons/' + teacherLesson.id + '/notes') {
      teacherNotesGets += 1;
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (
      path === '/lessons/' + teacherLesson.id + '/meeting-link' &&
      route.request().method() === 'PATCH'
    ) {
      const body = route.request().postDataJSON() as { meeting_url: string };
      teacherLesson = { ...teacherLesson, meeting_url: body.meeting_url, version: 2 };
      return route.fulfill({
        json: {
          id: teacherLesson.id,
          enrollment_id: teacherLesson.enrollment_id,
          student_id: teacherLesson.student_id,
          teacher_id: teacherLesson.teacher_id,
          availability_id: teacherLesson.availability_id,
          lesson_kind: teacherLesson.lesson_kind,
          starts_at: teacherLesson.starts_at,
          ends_at: teacherLesson.ends_at,
          reschedule_count: teacherLesson.reschedule_count,
          rescheduled_from_id: teacherLesson.rescheduled_from_id,
          ended_at: teacherLesson.ended_at,
          cancellation_policy: teacherLesson.cancellation_policy,
          created_at: teacherLesson.created_at,
          status: teacherLesson.status,
          meeting_url: teacherLesson.meeting_url,
          version: teacherLesson.version,
        },
      });
    }
  });

  await page.goto('/teacher/buoi-hoc/' + teacherLesson.id);
  await page.getByRole('button', { name: 'Thêm liên kết học' }).click();
  await page.getByLabel('Liên kết phòng học').fill('https://meet.google.com/abc-defg-hij');
  await page.getByRole('button', { name: 'Lưu liên kết' }).click();
  await expect(page.getByText('Đã lưu liên kết học.')).toBeVisible();
  expect(teacherNotesGets).toBe(0);
});

test('writing practice updates pending grading notice cleanly when polling succeeds', async ({
  page,
}) => {
  const sessionId = id(70);
  const attemptId = id(71);
  let attemptDone = false;
  let queuedPosted = false;
  const writingRubric = {
    version: 'general-comm-v1',
    title: 'Giao tiếp thực tế',
    scale_min: 0,
    scale_max: 100,
    unit_label: 'điểm',
  };
  const baseSession = {
    id: sessionId,
    enrollment_id: enrollment.id,
    skill: 'writing',
    mode: 'skill_practice',
    difficulty_band: 'core',
    writing_task_type: 'general_writing',
    speaking_part_kind: null,
    topic_title: 'Luyện viết email công việc',
    status: 'ready',
    resolved_rubric: writingRubric,
    prompt_payload: {
      skill: 'writing',
      topic_title: 'Luyện viết email công việc',
      difficulty_band: 'core',
      writing_task_type: 'general_writing',
      prompt_title: 'Weekly Team Sync Proposal',
      prompt_text: 'Write a short response proposing a weekly communication improvement.',
      chart_notes: null,
      checklist_hints: ['Nêu rõ đề xuất chính.'],
      target_word_range: { min: 10, max: 120 },
    },
    version: 1,
    created_at: time,
    attempts: [],
  };
  const queuedAttempt = {
    id: attemptId,
    attempt_number: 1,
    status: 'queued',
    submission_payload: {
      essay_text: 'We should hold a short team check-in every Tuesday morning.',
    },
    ai_feedback_payload: null,
    error_code: null,
    created_at: time,
    updated_at: time,
  };
  const succeededAttempt = {
    ...queuedAttempt,
    status: 'succeeded',
    ai_feedback_payload: {
      kind: 'writing_feedback',
      rubric_version: 'general-comm-v1',
      writing_task_type: 'general_writing',
      overall_score: 85,
      score_percent: 85,
      unit_label: 'điểm',
      scale_min: 0,
      scale_max: 100,
      criterion_scores: [
        {
          criterion_code: 'task_response',
          title: 'Hoàn thành yêu cầu',
          score: 85,
          rationale: 'Rõ ý.',
          evidence_quote: 'weekly check-in',
        },
      ],
      strengths: ['Trình bày mạch lạc.'],
      errors: [],
      next_steps: ['Bổ sung ví dụ cụ thể.'],
      overall_comment: 'Tốt.',
      previous_score: null,
      delta_from_previous: null,
    },
  };

  await mockApi(page, 'student', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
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
          execution_mode: 'fixture',
          resolved_rubric: writingRubric,
          daily_limit: 10,
          daily_used: 0,
          due_review_count: 0,
          recommendations: [],
          weakest_skills: [],
        },
      });
    }
    if (path === '/ai-practice/sessions') {
      return route.fulfill({ json: { ...empty, items: [baseSession] } });
    }
    if (path === '/ai-practice/sessions/' + sessionId) {
      const current = attemptDone
        ? { ...baseSession, status: 'in_progress', version: 3, attempts: [succeededAttempt] }
        : { ...baseSession, status: 'in_progress', version: 2, attempts: [queuedAttempt] };
      if (!attemptDone && queuedPosted) attemptDone = true;
      return route.fulfill({ json: queuedPosted ? current : baseSession });
    }
    if (path === '/ai-practice/sessions/' + sessionId + '/attempts') {
      queuedPosted = true;
      return route.fulfill({
        status: 201,
        json: {
          session: { ...baseSession, status: 'in_progress', version: 2, attempts: [queuedAttempt] },
          attempt: queuedAttempt,
        },
      });
    }
    if (path.endsWith('/review-cards')) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          summary: {
            due_count: 0,
            active_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    }
  });

  await page.goto(`/student/tu-luyen/viet?ho-so=${enrollment.id}&phien=${sessionId}`);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await page
    .getByLabel('Bài viết của bạn')
    .fill('We should hold a short team check-in every Tuesday morning.');
  await page.getByRole('button', { name: 'Nộp bài Viết (lượt 1/3)' }).click();
  await expect(page.getByText('Đã nhận phản hồi cho lượt 1/3.')).toBeVisible();
  await expect(page.getByText(/Hệ thống đang chấm theo rubric/)).toHaveCount(0);
  await expect(page.getByText(/AI đang chấm bài viết theo từng tiêu chí rubric/)).toHaveCount(0);
});

test('explicit logout does not leak previous user returnTo while deep links keep returnTo', async ({
  page,
}) => {
  const teacherA = { ...account, id: id(80), display_name: 'Giáo viên Lan', roles: ['teacher'] };
  const teacherB = { ...account, id: id(81), display_name: 'Giáo viên Nam', roles: ['teacher'] };
  let activeActor: typeof teacherA | null = teacherA;
  let logoutStatus = 204;

  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/me') {
      return activeActor
        ? route.fulfill({ json: activeActor })
        : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    }
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/auth/sessions/current' && route.request().method() === 'DELETE') {
      activeActor = null;
      return logoutStatus === 401
        ? route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } })
        : route.fulfill({ status: 204 });
    }
    if (path === '/auth/sessions' && route.request().method() === 'POST') {
      activeActor = teacherB;
      return route.fulfill({
        status: 201,
        json: { user: teacherB, csrf_token: 'fixture-session-csrf' },
      });
    }
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/lessons' || path === '/enrollments' || path === '/reassessment-checkpoints') {
      return route.fulfill({ json: empty });
    }
    return route.fulfill({ json: empty });
  });

  await page.goto('/teacher/thong-bao');
  await expect(page.getByRole('heading', { level: 1, name: 'Thông báo' })).toBeVisible();
  await page.locator('details.account summary').click();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);

  await page.getByLabel('Email', { exact: true }).fill('nam@example.invalid');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('ValidPassword123!');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher$/);
  await expect(page.locator('details.account')).toContainText('Giáo viên Nam');

  await page.locator('details.account summary').click();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);

  await page.goto('/teacher/thong-bao');
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await page.getByLabel('Email', { exact: true }).fill('nam@example.invalid');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('ValidPassword123!');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher\/thong-bao$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Thông báo' })).toBeVisible();

  logoutStatus = 401;
  await page.locator('details.account summary').click();
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await expect(page.getByText(/Phiên đăng nhập đã hết hạn/)).toHaveCount(0);
  await page.getByLabel('Email', { exact: true }).fill('nam@example.invalid');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('ValidPassword123!');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/teacher$/);
});

test('booking loads booking-options once cleanly without aborting or refetching across weeks', async ({
  page,
}) => {
  const nowMs = Date.now();
  const earliest = new Date(nowMs + 24 * 3_600_000).toISOString();
  const latest = new Date(nowMs + 21 * 86_400_000).toISOString();
  let bookingOptionsRequests = 0;
  let bookingOptionsAborts = 0;

  page.on('request', (req) => {
    if (req.url().includes('/booking-options')) bookingOptionsRequests += 1;
  });
  page.on('requestfailed', (req) => {
    if (req.url().includes('/booking-options')) bookingOptionsAborts += 1;
  });

  await mockApi(page, 'student', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/teachers') {
      return new Promise<void>((resolve) => setTimeout(resolve, 60)).then(() =>
        route.fulfill({
          json: {
            ...empty,
            items: [
              {
                id: enrollment.mentor_id,
                display_name: 'Cô Lan',
                bio: 'IELTS Mentor',
                timezone: 'Asia/Ho_Chi_Minh',
              },
            ],
          },
        }),
      );
    }
    if (path === '/enrollments/' + enrollment.id + '/booking-options') {
      return route.fulfill({
        json: {
          credits: { available: 4, reserved: 2, consumed: 0 },
          earliest_slot: earliest,
          latest_slot: latest,
          min_weeks: 2,
          max_weeks: 4,
          default_weeks: 4,
          week_options: [2, 3, 4],
          single_block: null,
          series_block: null,
          lesson_kind: 'regular',
        },
      });
    }
    if (path === '/lesson-slots') {
      return route.fulfill({ json: [] });
    }
  });

  await page.goto('/student/lich-hoc?ho-so=' + enrollment.id + '&dat=1');
  await expect(page.getByRole('heading', { name: 'Đặt buổi học' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tuần sau' })).toBeEnabled();
  await page.getByRole('button', { name: 'Tuần sau' }).click();
  await expect(page.getByRole('button', { name: 'Tuần trước' })).toBeEnabled();

  expect(bookingOptionsRequests).toBe(1);
  expect(bookingOptionsAborts).toBe(0);
});

test('speaking practice surfaces failure notice cleanly when polled grading fails', async ({
  page,
}) => {
  const sessionId = id(90);
  let submitCount = 0;
  let attempt1Polled = false;
  const speakingRubric = {
    version: 'general-comm-v1',
    title: 'Giao tiếp thực tế',
    scale_min: 0,
    scale_max: 100,
    unit_label: 'điểm',
  };
  const baseSession = {
    id: sessionId,
    enrollment_id: enrollment.id,
    skill: 'speaking',
    mode: 'skill_practice',
    difficulty_band: 'core',
    writing_task_type: null,
    speaking_part_kind: 'part2_cue_card',
    topic_title: 'Luyện nói về kỹ năng mới',
    status: 'ready',
    resolved_rubric: speakingRubric,
    prompt_payload: {
      skill: 'speaking',
      topic_title: 'Luyện nói về kỹ năng mới',
      difficulty_band: 'core',
      part_kind: 'part2_cue_card',
      prompt_title: 'Describe a useful skill',
      prompt_text: 'Talk about a practical skill you use at work.',
      cue_points: ['What skill it is'],
      follow_up_questions: ['How does it help your team?'],
      model_outline: ['Introduce the skill and context.'],
      prep_seconds: 30,
      speaking_seconds: 60,
    },
    version: 1,
    created_at: time,
    attempts: [],
  };
  const makeAttempt = (attemptNumber: number, status: 'queued' | 'failed') => ({
    id: id(90 + attemptNumber),
    attempt_number: attemptNumber,
    status,
    transcript_text: null,
    input_modality: 'typed_fallback',
    submission_payload: {
      transcript_text: 'I practice facilitating concise weekly retrospectives with my team.',
    },
    ai_feedback_payload: null,
    error_code: status === 'failed' ? 'AI_PROVIDER_TIMEOUT' : null,
    created_at: time,
    updated_at: time,
  });

  const buildAttemptsForState = () => {
    if (submitCount === 0) return [];
    const list = [makeAttempt(1, attempt1Polled ? 'failed' : 'queued')];
    if (submitCount >= 2) list.push(makeAttempt(2, 'failed'));
    if (submitCount >= 3) list.push(makeAttempt(3, 'failed'));
    return list;
  };

  await mockApi(page, 'student', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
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
          execution_mode: 'fixture',
          resolved_rubric: speakingRubric,
          daily_limit: 10,
          daily_used: 0,
          due_review_count: 0,
          recommendations: [],
          weakest_skills: [],
        },
      });
    }
    if (path === '/ai-practice/sessions') {
      return route.fulfill({ json: { ...empty, items: [baseSession] } });
    }
    if (path === '/ai-practice/sessions/' + sessionId) {
      if (submitCount === 1 && !attempt1Polled) {
        attempt1Polled = true;
      }
      const attempts = buildAttemptsForState();
      return route.fulfill({
        json:
          submitCount === 0
            ? baseSession
            : { ...baseSession, status: 'in_progress', version: submitCount + 2, attempts },
      });
    }
    if (path === '/ai-practice/sessions/' + sessionId + '/attempts') {
      submitCount += 1;
      const attempts = buildAttemptsForState();
      const attempt = attempts[attempts.length - 1];
      return route.fulfill({
        status: 201,
        json: {
          session: { ...baseSession, status: 'in_progress', version: submitCount + 1, attempts },
          attempt,
        },
      });
    }
    if (path.endsWith('/review-cards')) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          summary: {
            due_count: 0,
            active_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    }
  });

  await page.goto(`/student/tu-luyen/noi?ho-so=${enrollment.id}&phien=${sessionId}`);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await page
    .getByLabel('Nội dung bài nói (nhận diện giọng nói hoặc nhập văn bản)', { exact: true })
    .fill('I practice facilitating concise weekly retrospectives with my team.');
  await page.getByTestId('speaking-submit-btn').click();
  await expect(
    page.getByText(
      'Lần chấm bài nói thứ 1 tạm thời chưa hoàn tất. Lượt này không bị trừ, bạn có thể bấm nộp lại ngay.',
    ),
  ).toBeVisible();
  await expect(page.getByText(/AI đang phân tích nội dung bài nói/)).toHaveCount(0);

  await page.getByTestId('speaking-submit-btn').click();
  await expect(
    page.getByText(
      'Lần chấm bài nói thứ 2 tạm thời chưa hoàn tất. Lượt này không bị trừ, bạn có thể bấm nộp lại ngay.',
    ),
  ).toBeVisible();

  await page.getByTestId('speaking-submit-btn').click();
  await expect(
    page.getByText(
      'Lần chấm bài nói thứ 3 tạm thời chưa hoàn tất. Bạn đã dùng hết 3 lượt nộp trong phiên này. Hãy tạo phiên luyện mới để tiếp tục.',
    ),
  ).toBeVisible();
  await expect(page.getByText(/bạn có thể bấm nộp lại ngay/)).toHaveCount(0);
});

test('admin configures AI runtime settings, tests connection, resets defaults, and stays responsive', async ({
  page,
}) => {
  const secretRawKey = 'AIzaSyTestSecretKeyValue123489ab';
  const defaultSettings = {
    ai_enabled: true,
    execution_mode: 'fixture' as const,
    provider: 'gemini_rest' as const,
    api_url: null as string | null,
    model: 'gemini-2.5-flash',
    daily_user_limit: 50,
    learner_daily_limit: 20,
    max_input_chars: 12000,
    max_audio_bytes: 5242880,
    audio_mode: 'browser_only' as const,
    consent_default: 'allowed' as const,
    tts_model: null as string | null,
    tts_voice: null as string | null,
    tts_api_url: null as string | null,
    timeout_ms: 10000,
  };

  let currentSettings = {
    ...defaultSettings,
    has_overrides: true,
    api_key_configured: true,
    api_key_source: 'database' as 'database' | 'env' | 'none',
    api_key_hint: '••••89ab' as string | null,
    api_key_unreadable: false,
    version: 3,
    updated_at: time,
    updated_by_name: 'Quản trị',
    defaults: defaultSettings,
  };

  let savedBody: Record<string, unknown> | undefined;
  let savedIdempotencyKey: string | undefined;
  let testedBody: Record<string, unknown> | undefined;
  let resetBody: Record<string, unknown> | undefined;
  let resetIdempotencyKey: string | undefined;

  await mockApi(page, 'admin', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/ai-jobs') {
      return route.fulfill({
        json: {
          ...empty,
          ai_enabled: true,
          execution_mode: 'fixture',
          provider: 'gemini_rest',
          model: 'gemini-2.5-flash',
          used_today: 0,
          daily_limit: 50,
        },
      });
    }
    if (path === '/admin/ai-settings' && route.request().method() === 'GET') {
      return route.fulfill({ json: currentSettings });
    }
    if (path === '/admin/ai-settings' && route.request().method() === 'PUT') {
      savedBody = route.request().postDataJSON();
      savedIdempotencyKey = route.request().headers()['idempotency-key'];
      currentSettings = {
        ...currentSettings,
        execution_mode: savedBody?.execution_mode as typeof currentSettings.execution_mode,
        provider: savedBody?.provider as typeof currentSettings.provider,
        model: String(savedBody?.model ?? currentSettings.model),
        api_key_source: 'database',
        api_key_hint: '••••9999',
        version: currentSettings.version + 1,
      };
      return route.fulfill({ json: currentSettings });
    }
    if (path === '/admin/ai-settings/test' && route.request().method() === 'POST') {
      testedBody = route.request().postDataJSON();
      return route.fulfill({
        json: {
          ok: true,
          provider: testedBody?.provider ?? 'openai_compatible',
          model: testedBody?.model ?? 'gpt-4.1-mini',
          latency_ms: 142,
          message: 'Kết nối nhà cung cấp AI thành công.',
          error_code: null,
        },
      });
    }
    if (path === '/admin/ai-settings/reset' && route.request().method() === 'POST') {
      resetBody = route.request().postDataJSON();
      resetIdempotencyKey = route.request().headers()['idempotency-key'];
      currentSettings = {
        ...defaultSettings,
        has_overrides: false,
        api_key_configured: false,
        api_key_source: 'none',
        api_key_hint: null,
        api_key_unreadable: false,
        version: currentSettings.version + 1,
        updated_at: time,
        updated_by_name: 'Quản trị',
        defaults: defaultSettings,
      };
      return route.fulfill({ json: currentSettings });
    }
  });

  await page.goto('/admin/tac-vu-ai');
  await page.getByRole('link', { name: 'Cấu hình AI' }).click();
  await expect(page).toHaveURL(/\/admin\/tac-vu-ai\/cau-hinh$/);
  await expect(page.getByRole('heading', { name: 'Cấu hình AI' })).toBeVisible();

  await expect(page.getByText('Đã lưu · ••••89ab').first()).toBeVisible();
  await expect(page.getByLabel('Khóa API (API Key)')).toHaveValue('');
  await expect(page.locator('body')).not.toContainText(secretRawKey);

  await page.getByLabel('Nhà cung cấp').selectOption('openai_compatible');
  await expect(page.getByLabel('Mô hình chính')).toHaveValue('gpt-4o-mini');
  await page.getByRole('button', { name: 'gpt-4.1-mini' }).click();
  await expect(page.getByLabel('Mô hình chính')).toHaveValue('gpt-4.1-mini');

  await page.getByLabel('Khóa API (API Key)').fill('sk-test-new-key-9999');

  await page.getByRole('button', { name: 'Kiểm tra kết nối' }).click();
  await expect(page.getByText('142 ms')).toBeVisible();
  await expect(page.getByText('Kết nối nhà cung cấp AI thành công.')).toBeVisible();
  expect(testedBody).toMatchObject({
    provider: 'openai_compatible',
    model: 'gpt-4.1-mini',
    api_key: 'sk-test-new-key-9999',
  });

  await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
  await expect(page.getByText('Đã lưu · ••••9999').first()).toBeVisible();
  await expect(page.getByLabel('Khóa API (API Key)')).toHaveValue('');
  expect(savedIdempotencyKey).toBeTruthy();
  expect(savedBody).toMatchObject({
    version: 3,
    provider: 'openai_compatible',
    model: 'gpt-4.1-mini',
    api_key: 'sk-test-new-key-9999',
  });

  await page.getByRole('button', { name: /Cài đặt nâng cao/ }).click();
  await expect(page.getByLabel('Endpoint API tùy chỉnh')).toBeVisible();
  await expect(page.getByLabel('Thời gian chờ (ms)')).toBeVisible();
  await expect(page.getByLabel('Dung lượng âm thanh tối đa (bytes)')).toBeVisible();

  await page.getByRole('button', { name: 'Khôi phục mặc định (.env)' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Khôi phục cấu hình AI mặc định' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Xác nhận khôi phục' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Mặc định .env', { exact: true })).toBeVisible();
  expect(resetIdempotencyKey).toBeTruthy();
  expect(resetBody).toEqual({ version: 4 });

  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(fits).toBe(true);
  }
});

test('admin refund reconciliation uses uncertain-transfers endpoint', async ({ page }) => {
  const refundId = id(81);
  let refund = {
    id: refundId,
    enrollment_id: enrollment.id,
    requested_by: account.id,
    units: 2,
    amount_vnd: 600000,
    reason: 'Chuyển nhầm số tài khoản',
    status: 'approved' as 'approved' | 'reconciliation_required',
    version: 2,
    created_at: time,
    allocations: [],
  };
  let uncertainBody: unknown;

  await mockApi(page, 'admin', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/students/' + account.id) return route.fulfill({ json: account });
    if (path === '/payment-records') return route.fulfill({ json: empty });
    if (path === '/enrollments/' + enrollment.id + '/credit-ledger') {
      return route.fulfill({
        json: { ...empty, totals: { available: 4, reserved: 0, consumed: 0 } },
      });
    }
    if (path === '/enrollments/' + enrollment.id + '/credit-lots') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 4, lesson_reserved: 0, refund_held: 2, consumed: 0, refunded: 0 },
          lots: [],
        },
      });
    }
    if (path === '/enrollments/' + enrollment.id + '/refund-quote') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          requested_units: 1,
          max_refundable_units: 4,
          amount_vnd: 300000,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 4, lesson_reserved: 0, refund_held: 2, consumed: 0, refunded: 0 },
          allocations: [],
        },
      });
    }
    if (path === '/refund-requests') {
      return route.fulfill({ json: { items: [refund], next_cursor: null } });
    }
    if (
      path === `/refund-requests/${refundId}/uncertain-transfers` &&
      route.request().method() === 'POST'
    ) {
      uncertainBody = route.request().postDataJSON();
      refund = { ...refund, status: 'reconciliation_required', version: 3 };
      return route.fulfill({ json: refund });
    }
  });

  await page.goto('/admin/thanh-toan?ho-so=' + enrollment.id + '#hoan-tien');
  await page.getByRole('button', { name: 'Cần đối soát', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Đánh dấu cần đối soát chuyển khoản' });
  await dialog.getByLabel('Lý do / Ghi chú').fill('Ngân hàng đang treo lệnh');
  await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText('Đã chuyển yêu cầu sang trạng thái cần đối soát chuyển khoản.'),
  ).toBeVisible();
  expect(uncertainBody).toEqual({ version: 2, reason: 'Ngân hàng đang treo lệnh' });
});

test('admin lesson detail fetches notes and feedback only when flags are true', async ({
  page,
}) => {
  const lessonId = id(62);
  let notesGets = 0;
  let feedbackGets = 0;

  await mockApi(page, 'admin', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/lessons/' + lessonId) {
      return route.fulfill({
        json: {
          id: lessonId,
          enrollment_id: enrollment.id,
          student_id: account.id,
          teacher_id: enrollment.mentor_id,
          student_display_name: 'Minh',
          teacher_display_name: 'Cô Lan',
          course_title_snapshot: enrollment.course_title_snapshot,
          availability_id: id(63),
          lesson_kind: 'regular',
          status: 'completed',
          starts_at: time,
          ends_at: '2026-11-01T09:00:00Z',
          meeting_url: null,
          reschedule_count: 0,
          rescheduled_from_id: null,
          ended_at: '2026-11-01T09:00:00Z',
          cancellation_policy: null,
          version: 2,
          created_at: time,
          has_notes: true,
          has_feedback: true,
          actions: {
            cancellation: 'none',
            can_reschedule: false,
            reschedule_block: null,
            reschedule_limit: 2,
            reschedule_notice_hours: 12,
            reschedule_teacher_id: null,
            can_edit_meeting: false,
            reason_max_length: 500,
          },
        },
      });
    }
    if (path === `/lessons/${lessonId}/notes`) {
      notesGets += 1;
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          teacher_id: enrollment.mentor_id,
          summary: 'Luyện phát âm âm /θ/ và nối âm câu hỏi.',
          strengths: 'Phản xạ từ vựng chủ đề công việc nhanh.',
          improvements: 'Cần lên giọng nhẹ ở cuối câu hỏi Yes/No.',
          error_items: [
            {
              id: id(64),
              sequence_no: 1,
              category: 'pronunciation',
              learner_expression: 'sink about it',
              corrected_expression: 'think about it',
              explanation: 'Đặt đầu lưỡi giữa hai hàm răng khi phát âm /θ/.',
            },
          ],
          takeaways: [
            {
              id: id(65),
              sequence_no: 1,
              phrase: 'circle back on that',
              usage_note: 'Dùng khi hẹn trao đổi lại trong cuộc họp.',
            },
          ],
          version: 1,
          updated_at: time,
        },
      });
    }
    if (path === `/lessons/${lessonId}/feedback`) {
      feedbackGets += 1;
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          satisfaction: 5,
          content_fit: 4,
          comment: 'Giáo viên sửa lỗi phát âm rất chi tiết.',
          created_at: time,
        },
      });
    }
  });

  await page.goto('/admin/buoi-hoc/' + lessonId);
  await expect(page.getByRole('heading', { name: 'Ghi chú buổi học' })).toBeVisible();
  await expect(page.getByText('Luyện phát âm âm /θ/ và nối âm câu hỏi.')).toBeVisible();
  await expect(page.getByText('think about it')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Phản hồi học viên' })).toBeVisible();
  await expect(page.getByText('5/5')).toBeVisible();
  await expect(page.getByText('Giáo viên sửa lỗi phát âm rất chi tiết.')).toBeVisible();
  expect(notesGets).toBe(1);
  expect(feedbackGets).toBe(1);
});

test('admin enrollments directory filters low credits and opens profile', async ({ page }) => {
  const secondEnrollment = {
    ...enrollment,
    id: id(23),
    student_display_name: 'Hùng',
    mentor_display_name: 'Thầy Đức',
    course_title_snapshot: 'IELTS Speaking Boost',
    status: 'paused',
    credits_available: 1,
    created_at: time,
  };
  const firstEnrollment = {
    ...enrollment,
    mentor_display_name: 'Cô Lan',
    credits_available: 6,
    created_at: time,
  };
  let seenStatus: string | null = null;
  let seenLowCredits: string | null = null;
  const seenCursors: Array<string | null> = [];

  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: { ...account, roles: ['admin'] } });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/enrollments') {
      seenStatus = url.searchParams.get('status');
      seenLowCredits = url.searchParams.get('low_credits');
      seenCursors.push(url.searchParams.get('cursor'));
      const items = [firstEnrollment, secondEnrollment].filter(
        (item) =>
          (!seenStatus || item.status === seenStatus) &&
          (seenLowCredits !== 'true' || (item.credits_available ?? 0) <= 2),
      );
      return route.fulfill({ json: { items, next_cursor: null } });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/ho-so?xem=danh-sach');
  const directory = page.locator('[aria-label="Danh sách hồ sơ học"]');
  await expect(directory).toBeVisible();
  await expect(directory.getByText('Minh', { exact: true })).toBeVisible();
  await expect(directory.getByText('Hùng', { exact: true })).toBeVisible();

  await directory.getByRole('button', { name: 'Sắp hết buổi' }).click();
  await expect.poll(() => seenLowCredits).toBe('true');
  expect(seenCursors.at(-1)).toBeNull();
  await expect(directory.getByText('Hùng', { exact: true })).toBeVisible();
  await expect(directory.getByText('Minh', { exact: true })).toHaveCount(0);

  await directory.getByLabel('Trạng thái hồ sơ').selectOption('paused');
  await expect.poll(() => seenStatus).toBe('paused');
  await expect(directory.getByRole('link', { name: 'Mở hồ sơ' }).first()).toHaveAttribute(
    'href',
    `/admin/ho-so?ho-so=${secondEnrollment.id}`,
  );

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(fits).toBe(true);
  }
});

test('admin opens pure shadcn account profile page and stays responsive', async ({ page }) => {
  await mockApi(page, 'admin', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 2 } });
  });

  await page.goto('/admin/thong-tin');
  await expect(page.getByRole('heading', { name: 'Thông tin cá nhân' })).toBeVisible();
  await expect(page.getByText('Quản trị viên', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Thông tin tài khoản', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Cấu hình AI/ }).first()).toHaveAttribute(
    'href',
    '/admin/tac-vu-ai/cau-hinh',
  );

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(fits).toBe(true);
  }
});

test('super admin manages custom RBAC roles and super_admin stays protected at all widths', async ({
  page,
}) => {
  const permissionCatalog = ADMIN_PERMISSION_GROUPS.flatMap((group) => group.permissions);
  const superAdminRole = {
    id: id(101),
    slug: 'super_admin',
    name: 'Quản trị tối cao',
    description: 'Toàn quyền quản trị hệ thống.',
    is_system: true,
    permissions: [...ADMIN_PERMISSIONS],
    assigned_user_count: 1,
    version: 1,
    created_at: time,
    updated_at: time,
  };
  const financeRole = {
    id: id(102),
    slug: 'finance_admin',
    name: 'Tài chính',
    description: 'Quản lý thanh toán và đối soát.',
    is_system: true,
    permissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
    assigned_user_count: 2,
    version: 1,
    created_at: time,
    updated_at: time,
  };
  let roles = [superAdminRole, financeRole];
  let createdBody: Record<string, unknown> | undefined;
  let updatedBody: Record<string, unknown> | undefined;
  let deletedQueryVersion: string | null = null;

  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (path === '/auth/me') {
      return route.fulfill({
        json: {
          ...account,
          roles: ['admin'],
          permissions: [...ADMIN_PERMISSIONS],
          admin_roles: [
            { id: superAdminRole.id, slug: superAdminRole.slug, name: superAdminRole.name },
          ],
          created_at: time,
        },
      });
    }
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/admin/permissions') return route.fulfill({ json: { items: permissionCatalog } });
    if (path === '/admin/roles' && method === 'GET')
      return route.fulfill({ json: { items: roles } });
    if (path === '/admin/roles' && method === 'POST') {
      createdBody = route.request().postDataJSON();
      const customRole = {
        id: id(103),
        slug: String(createdBody?.slug ?? 'academic_coordinator'),
        name: String(createdBody?.name ?? 'Điều phối học vụ'),
        description: String(createdBody?.description ?? ''),
        is_system: false,
        permissions: (createdBody?.permissions as string[]) ?? ['academics.view'],
        assigned_user_count: 0,
        version: 1,
        created_at: time,
        updated_at: time,
      };
      roles = [...roles, customRole];
      return route.fulfill({ status: 201, json: customRole });
    }
    if (path === `/admin/roles/${id(103)}` && method === 'PATCH') {
      updatedBody = route.request().postDataJSON();
      const existingRole = roles.find((r) => r.id === id(103));
      if (!existingRole) return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
      const nextRole = {
        ...existingRole,
        name: String(updatedBody?.name ?? ''),
        description: String(updatedBody?.description ?? ''),
        permissions: (updatedBody?.permissions as string[]) ?? [],
        version: 2,
      };
      roles = roles.map((r) => (r.id === id(103) ? nextRole : r));
      return route.fulfill({ json: nextRole });
    }
    if (path === `/admin/roles/${id(103)}` && method === 'DELETE') {
      deletedQueryVersion = url.searchParams.get('version');
      roles = roles.filter((r) => r.id !== id(103));
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/tai-khoan/vai-tro');
  await expect(page.getByRole('heading', { name: 'Vai trò & Phân quyền' })).toBeVisible();
  await expect(page.getByText('Vai trò được bảo vệ')).toBeVisible();
  await expect(page.getByLabel('Tên vai trò')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Lưu vai trò' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Xóa vai trò' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Tạo vai trò mới' }).click();
  await page.getByLabel('Tên vai trò').fill('Điều phối học vụ');
  await page.getByLabel('Mã định danh (slug)').fill('academic_coordinator');
  await page.getByLabel('Mô tả').fill('Điều phối khóa học và hồ sơ học');
  await page.getByLabel('Xem học vụ & khóa học').check();
  await page.getByRole('button', { name: 'Lưu vai trò' }).click();
  await expect(page.getByText('Đã tạo vai trò mới.')).toBeVisible();
  expect(createdBody).toEqual({
    slug: 'academic_coordinator',
    name: 'Điều phối học vụ',
    description: 'Điều phối khóa học và hồ sơ học',
    permissions: ['academics.view'],
  });

  await page.getByLabel('Tên vai trò').fill('Điều phối học vụ V2');
  await page.getByLabel('Quản lý khóa học & ghi danh').check();
  await page.getByRole('button', { name: 'Lưu vai trò' }).click();
  await expect(page.getByText('Đã lưu thay đổi vai trò.')).toBeVisible();
  expect(updatedBody).toEqual({
    version: 1,
    name: 'Điều phối học vụ V2',
    description: 'Điều phối khóa học và hồ sơ học',
    permissions: ['academics.view', 'academics.manage'],
  });

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(fits).toBe(true);
  }

  await page.getByRole('button', { name: 'Xóa vai trò' }).click();
  const deleteDialog = page.getByRole('dialog', { name: /Xóa vai trò/ });
  await deleteDialog.getByRole('button', { name: 'Xác nhận xóa' }).click();
  await expect(deleteDialog).toHaveCount(0);
  await expect(page.getByText('Đã xóa vai trò.')).toBeVisible();
  expect(deletedQueryVersion).toBe('2');
});

test('super admin assigns RBAC admin roles to a user account via PUT /users/:id/roles', async ({
  page,
}) => {
  const superAdminRole = {
    id: id(110),
    slug: 'super_admin',
    name: 'Quản trị tối cao',
    description: 'Toàn quyền.',
    is_system: true,
    permissions: [...ADMIN_PERMISSIONS],
    assigned_user_count: 1,
    version: 1,
    created_at: time,
    updated_at: time,
  };
  const financeRole = {
    id: id(111),
    slug: 'finance_admin',
    name: 'Tài chính',
    description: 'Phụ trách thanh toán.',
    is_system: true,
    permissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
    assigned_user_count: 0,
    version: 1,
    created_at: time,
    updated_at: time,
  };
  const actorUser = {
    ...account,
    id: id(120),
    display_name: 'Admin Chính',
    email: 'super@example.invalid',
    roles: ['admin'],
    permissions: [...ADMIN_PERMISSIONS],
    admin_roles: [{ id: superAdminRole.id, slug: superAdminRole.slug, name: superAdminRole.name }],
    created_at: time,
  };
  let staffUser = {
    ...account,
    id: id(121),
    display_name: 'Nhân viên Lan',
    email: 'lan@example.invalid',
    roles: ['teacher'],
    permissions: [] as string[],
    admin_roles: [] as Array<{ id: string; slug: string; name: string }>,
    created_at: time,
  };
  let putRolesBody: Record<string, unknown> | undefined;

  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    if (path === '/auth/me') return route.fulfill({ json: actorUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/users' && method === 'GET') {
      return route.fulfill({ json: { items: [actorUser, staffUser], next_cursor: null } });
    }
    if (path === '/admin/roles' && method === 'GET') {
      return route.fulfill({ json: { items: [superAdminRole, financeRole] } });
    }
    if (path === `/users/${staffUser.id}/roles` && method === 'PUT') {
      putRolesBody = route.request().postDataJSON();
      staffUser = {
        ...staffUser,
        roles: ['teacher', 'admin'],
        permissions: [...financeRole.permissions],
        admin_roles: [{ id: financeRole.id, slug: financeRole.slug, name: financeRole.name }],
        version: 2,
      };
      return route.fulfill({ json: staffUser });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/admin/tai-khoan');
  const staffRow = page.getByRole('article', { name: 'Tài khoản lan@example.invalid' });
  await expect(staffRow).toBeVisible();
  await staffRow.getByRole('button', { name: 'Phân quyền', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Phân vai trò tài khoản' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Quản trị').check();
  await dialog.getByLabel('Tài chính').check();
  await dialog.getByLabel('Lý do thay đổi').fill('Phụ trách thu chi trung tâm');
  await dialog.getByRole('button', { name: 'Lưu phân quyền' }).click();

  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Đã cập nhật vai trò tài khoản.').first()).toBeVisible();
  await expect(staffRow.getByText('Tài chính', { exact: true })).toBeVisible();
  expect(putRolesBody).toEqual({
    version: 1,
    roles: ['teacher', 'admin'],
    admin_role_ids: [financeRole.id],
    reason: 'Phụ trách thu chi trung tâm',
  });
});

test('restricted finance_admin and auditor see scoped nav, 403 page, read-only payments, and permission-gated ⌘K search', async ({
  page,
}) => {
  const financeUser = {
    ...account,
    id: id(130),
    display_name: 'Kế toán trưởng',
    email: 'finance@example.invalid',
    roles: ['admin'],
    permissions: ['billing.view', 'billing.manage', 'billing.refunds.approve'],
    admin_roles: [{ id: id(131), slug: 'finance_admin', name: 'Tài chính' }],
    created_at: time,
  };
  const auditorUser = {
    ...account,
    id: id(132),
    display_name: 'Kiểm toán viên',
    email: 'auditor@example.invalid',
    roles: ['admin'],
    permissions: ['billing.view', 'audit.view'],
    admin_roles: [{ id: id(133), slug: 'auditor', name: 'Kiểm toán' }],
    created_at: time,
  };
  let currentUser = financeUser;
  const searchApiCalls: string[] = [];

  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: currentUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'fixture' } });
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/users' || path === '/courses' || path === '/admissions') {
      searchApiCalls.push(path);
      return route.fulfill({ json: empty });
    }
    if (path === '/enrollments') {
      return route.fulfill({ json: { items: [enrollment], next_cursor: null } });
    }
    if (path === `/enrollments/${enrollment.id}`) return route.fulfill({ json: enrollment });
    if (path === `/students/${account.id}`) return route.fulfill({ json: account });
    if (path === '/payment-records') {
      return route.fulfill({
        json: {
          items: [
            {
              id: id(140),
              enrollment_id: enrollment.id,
              amount_vnd: 500000,
              credit_units: 2,
              method: 'bank_transfer',
              reference: 'PAY-AUD-01',
              status: 'pending',
              can_confirm: true,
              can_void: true,
              version: 1,
              created_at: time,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/enrollments/${enrollment.id}/credit-ledger`) {
      return route.fulfill({
        json: { ...empty, totals: { available: 4, reserved: 0, consumed: 0 } },
      });
    }
    if (path === `/enrollments/${enrollment.id}/credit-lots`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 4, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 },
          lots: [],
        },
      });
    }
    if (path === `/enrollments/${enrollment.id}/refund-quote`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          requested_units: 1,
          max_refundable_units: 4,
          amount_vnd: 300000,
          legacy_blocked: false,
          blocking_payment_ids: [],
          balance: { available: 4, lesson_reserved: 0, refund_held: 0, consumed: 0, refunded: 0 },
          allocations: [],
        },
      });
    }
    if (path === '/refund-requests') {
      return route.fulfill({
        json: {
          items: [
            {
              id: id(141),
              enrollment_id: enrollment.id,
              requested_by: account.id,
              units: 1,
              amount_vnd: 250000,
              reason: 'Học viên chuyển lịch',
              status: 'pending',
              version: 1,
              created_at: time,
              allocations: [],
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/billing/webhook-events') {
      return route.fulfill({
        json: {
          items: [
            {
              id: id(142),
              provider_tx_id: 'TX-AUD-01',
              amount_vnd: 500000,
              account_number: '123456789',
              transfer_content: 'NAP247',
              occurred_at: time,
              status: 'needs_review',
              exception_code: 'ORDER_NOT_FOUND',
              version: 1,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === '/payment-orders') {
      return route.fulfill({
        json: {
          items: [
            {
              id: id(143),
              enrollment_id: enrollment.id,
              order_code: 'QR-AUD-01',
              bank_bin: '970436',
              account_number: '123456789',
              account_name: 'FLUENTDUO',
              transfer_content: 'FD QR-AUD-01',
              amount_vnd: 500000,
              credit_units: 2,
              qr_payload: '000201',
              status: 'pending',
              can_cancel: true,
              expires_at: time,
              paid_at: null,
              version: 1,
              created_at: time,
            },
          ],
          next_cursor: null,
        },
      });
    }
    if (path === `/enrollments/${enrollment.id}/payment-order-quote`) {
      return route.fulfill({
        json: {
          available: true,
          can_choose_credit_units: true,
          min_credit_units: 1,
          max_credit_units: 10,
          credit_units: 2,
          amount_vnd: 500000,
        },
      });
    }
    return route.fulfill({ json: empty });
  });

  await page.goto('/admin/thanh-toan?ho-so=' + enrollment.id);
  const sidebarNav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(sidebarNav.getByRole('link', { name: 'Thanh toán' })).toBeVisible();
  await expect(sidebarNav.getByRole('link', { name: 'Tài khoản' })).toHaveCount(0);
  await expect(sidebarNav.getByRole('link', { name: 'Tác vụ AI' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Tìm kiếm nhanh' }).click();
  const searchDialog = page.getByRole('dialog', { name: 'Tìm kiếm nhanh quản trị' });
  await searchDialog.getByPlaceholder('Tìm màn hình, email, khóa học, ứng viên...').fill('minh');
  await page.waitForTimeout(350);
  expect(searchApiCalls).toEqual([]);
  await page.keyboard.press('Escape');

  await page.goto('/admin/tac-vu-ai/cau-hinh');
  await expect(page.getByText('Không đủ quyền truy cập')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Về trang được phép' })).toHaveAttribute(
    'href',
    '/admin/thanh-toan',
  );

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(fits).toBe(true);
  }

  currentUser = auditorUser;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin/thanh-toan?ho-so=' + enrollment.id);
  await expect(page.getByText('PAY-AUD-01', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'QR-AUD-01', exact: true })).toBeVisible();
  for (const forbiddenButton of [
    'Ghi nhận thanh toán',
    'Xác nhận thanh toán',
    'Hủy giao dịch',
    'Tạo yêu cầu hoàn tiền',
    'Duyệt hoàn tiền',
    'Xác nhận chi trả',
    'Cần đối soát',
    'Từ chối',
    'Hủy yêu cầu',
    'Đối soát với lệnh',
    'Bỏ qua',
    'Tạo mã VietQR',
    'Hủy lệnh chuyển khoản',
  ]) {
    await expect(page.getByRole('button', { name: forbiddenButton, exact: true })).toHaveCount(0);
  }

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(fits).toBe(true);
  }
});

const fixtureKnowledgeGraph = {
  enrollment_id: enrollment.id,
  course_title: 'IELTS Intensive 6.5',
  learner_label: 'Minh',
  generated_at: time,
  summary: {
    total_nodes: 7,
    counts_by_state: { mastered: 2, in_progress: 1, weak: 2, unassessed: 1 },
    counts_by_skill: { listening: 1, speaking: 2, reading: 1, writing: 2 },
    at_risk_fsrs_count: 1,
    due_fsrs_count: 1,
    top_strengths: ['Nghe: 7.5'],
    top_weaknesses: ['Nói: Word stress', 'Viết: Grammar'],
    rubric_version: 'ielts-academic-v1',
    rubric_title: 'IELTS Academic v1',
  },
  nodes: [
    {
      id: 'center:' + enrollment.id,
      label: 'IELTS Intensive 6.5 · Minh',
      short_label: 'IELTS Intensive 6.5',
      kind: 'center',
      skill: null,
      mastery_state: 'in_progress',
      mastery_score: null,
      hub: true,
      x: 0,
      y: 0,
      z: 0,
      r: 15,
      category: null,
      detail: {
        subtitle: 'Trung tâm hồ sơ học tập 1-1',
        original_text: null,
        corrected_text: null,
        explanation: null,
        score_display: null,
        fsrs_retrievability: null,
        fsrs_stability_days: null,
        fsrs_state: null,
        fsrs_due: null,
        lapses: null,
        attainment: null,
        error_count: 1,
      },
      action: null,
    },
    {
      id: 'skill:listening',
      label: 'Kỹ năng Nghe',
      short_label: 'Nghe',
      kind: 'skill',
      skill: 'listening',
      mastery_state: 'mastered',
      mastery_score: 83.33,
      hub: true,
      x: -0.36,
      y: -0.28,
      z: 0.22,
      r: 11,
      category: 'listening',
      detail: {
        subtitle: 'Nền tảng vững vàng',
        original_text: null,
        corrected_text: null,
        explanation: null,
        score_display: 'Band 7.5/9',
        fsrs_retrievability: null,
        fsrs_stability_days: null,
        fsrs_state: null,
        fsrs_due: null,
        lapses: null,
        attainment: null,
        error_count: 0,
      },
      action: null,
    },
    {
      id: 'skill:speaking',
      label: 'Kỹ năng Nói',
      short_label: 'Nói',
      kind: 'skill',
      skill: 'speaking',
      mastery_state: 'weak',
      mastery_score: 55.56,
      hub: true,
      x: 0.36,
      y: -0.28,
      z: -0.2,
      r: 11,
      category: 'speaking',
      detail: {
        subtitle: 'Ưu tiên củng cố ngay',
        original_text: null,
        corrected_text: null,
        explanation: null,
        score_display: 'Band 5/9',
        fsrs_retrievability: null,
        fsrs_stability_days: null,
        fsrs_state: null,
        fsrs_due: null,
        lapses: null,
        attainment: null,
        error_count: 1,
      },
      action: {
        kind: 'conversation_speaking',
        label: 'Luyện nói 1-1',
        skill: 'speaking',
        goal_id: null,
        error_id: null,
        takeaway_id: null,
        topic_hint: 'Word stress',
      },
    },
    {
      id: 'skill:reading',
      label: 'Kỹ năng Đọc',
      short_label: 'Đọc',
      kind: 'skill',
      skill: 'reading',
      mastery_state: 'mastered',
      mastery_score: 77.78,
      hub: true,
      x: -0.36,
      y: 0.28,
      z: -0.22,
      r: 11,
      category: 'reading',
      detail: {
        subtitle: 'Nền tảng vững vàng',
        original_text: null,
        corrected_text: null,
        explanation: null,
        score_display: 'Band 7/9',
        fsrs_retrievability: null,
        fsrs_stability_days: null,
        fsrs_state: null,
        fsrs_due: null,
        lapses: null,
        attainment: null,
        error_count: 0,
      },
      action: null,
    },
    {
      id: 'skill:writing',
      label: 'Kỹ năng Viết',
      short_label: 'Viết',
      kind: 'skill',
      skill: 'writing',
      mastery_state: 'in_progress',
      mastery_score: 66.67,
      hub: true,
      x: 0.36,
      y: 0.28,
      z: 0.2,
      r: 11,
      category: 'writing',
      detail: {
        subtitle: 'Đang phát triển ổn định',
        original_text: null,
        corrected_text: null,
        explanation: null,
        score_display: 'Band 6/9',
        fsrs_retrievability: null,
        fsrs_stability_days: null,
        fsrs_state: null,
        fsrs_due: null,
        lapses: null,
        attainment: null,
        error_count: 0,
      },
      action: null,
    },
    {
      id: 'criterion:c1',
      label: 'Pronunciation & Word Stress',
      short_label: 'Word stress',
      kind: 'criterion',
      skill: 'speaking',
      mastery_state: 'weak',
      mastery_score: 50,
      hub: false,
      x: 0.62,
      y: -0.45,
      z: -0.32,
      r: 6.5,
      category: 'pronunciation',
      detail: {
        subtitle: 'Tiêu chí Nói · pronunciation',
        original_text: null,
        corrected_text: null,
        explanation: 'Nhấn trọng âm chưa ổn định ở từ đa âm tiết.',
        score_display: 'Band 4.5/9',
        fsrs_retrievability: null,
        fsrs_stability_days: null,
        fsrs_state: null,
        fsrs_due: null,
        lapses: null,
        attainment: null,
        error_count: null,
      },
      action: {
        kind: 'conversation_speaking',
        label: 'Luyện nói 1-1',
        skill: 'speaking',
        goal_id: null,
        error_id: null,
        takeaway_id: null,
        topic_hint: 'Pronunciation & Word Stress',
      },
    },
    {
      id: 'card:k1',
      label: 'The number of students has increased.',
      short_label: 'Subject-verb',
      kind: 'fsrs_card',
      skill: 'writing',
      mastery_state: 'unassessed',
      mastery_score: 40,
      hub: false,
      x: 0.6,
      y: 0.45,
      z: 0.3,
      r: 4.4,
      category: 'grammar',
      detail: {
        subtitle: 'Thẻ FSRS-6 · Ngữ pháp',
        original_text: 'The number of students have increased.',
        corrected_text: 'The number of students has increased.',
        explanation: 'The number of đi với động từ chia số ít.',
        score_display: 'Độ bền nhớ R=72%',
        fsrs_retrievability: 0.72,
        fsrs_stability_days: 2.5,
        fsrs_state: 'learning',
        fsrs_due: true,
        lapses: 1,
        attainment: null,
        error_count: null,
      },
      action: {
        kind: 'review_fsrs',
        label: 'Ôn thẻ FSRS ngay',
        skill: 'writing',
        goal_id: null,
        error_id: null,
        takeaway_id: null,
        topic_hint: 'Subject-verb',
      },
    },
  ],
  edges: [
    {
      source: 'center:' + enrollment.id,
      target: 'skill:listening',
      weight: 3,
      relation: 'hierarchy',
    },
    {
      source: 'center:' + enrollment.id,
      target: 'skill:speaking',
      weight: 3,
      relation: 'hierarchy',
    },
    {
      source: 'center:' + enrollment.id,
      target: 'skill:reading',
      weight: 3,
      relation: 'hierarchy',
    },
    {
      source: 'center:' + enrollment.id,
      target: 'skill:writing',
      weight: 3,
      relation: 'hierarchy',
    },
    { source: 'skill:speaking', target: 'criterion:c1', weight: 3, relation: 'hierarchy' },
    { source: 'skill:writing', target: 'card:k1', weight: 1, relation: 'evidence' },
  ],
};

test('student views 2D/3D Knowledge Graph, filters skills, inspects weak node, and 1-click launches 1-on-1 AI chat', async ({
  page,
}) => {
  await mockApi(page, 'student', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/enrollments/' + enrollment.id + '/assessments')
      return route.fulfill({ json: empty });
    if (path === '/users/' + account.id) return route.fulfill({ json: account });
    if (path === '/enrollments/' + enrollment.id + '/learning-plans')
      return route.fulfill({ json: empty });
    if (path === '/enrollments/' + enrollment.id + '/reassessment-checkpoints')
      return route.fulfill({ json: empty });
    if (path === '/enrollments/' + enrollment.id + '/knowledge-graph')
      return route.fulfill({ json: fixtureKnowledgeGraph });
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
          execution_mode: 'fixture',
          resolved_rubric: {
            version: 'ielts-academic-v1',
            title: 'IELTS Academic v1',
            scale_min: 0,
            scale_max: 9,
            unit_label: 'band',
          },
          daily_limit: 10,
          daily_used: 0,
          due_review_count: 1,
          recommendations: [],
          weakest_skills: [],
        },
      });
    }
    if (path === '/ai-practice/conversations') return route.fulfill({ json: empty });
    if (path === '/ai-practice/sessions') return route.fulfill({ json: empty });
    if (path.endsWith('/review-cards')) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          summary: {
            due_count: 0,
            active_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    }
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/nang-luc?ho-so=' + enrollment.id);
  const graph = page.getByTestId('learner-knowledge-graph');
  await expect(graph).toBeVisible();
  await expect(graph.getByText('2 vững · 1 đang học · 2 cần ôn')).toBeVisible();
  await page.screenshot({ path: resolve(folder, 'knowledge-graph-2d-1440.png'), fullPage: true });

  // Switch to 3D orbit view cleanly
  await graph.getByRole('radio', { name: 'Quỹ đạo 3D' }).click();
  await expect(graph.getByRole('radio', { name: 'Quỹ đạo 3D' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.waitForTimeout(950);
  await page.screenshot({ path: resolve(folder, 'knowledge-graph-3d-1440.png'), fullPage: true });

  // Normal wheel allows page scroll; Ctrl+wheel zooms graph
  const graphSvg = graph.locator('svg[aria-roledescription="bản đồ tri thức"]');
  const wheelResults = await graphSvg.evaluate((svg) => {
    const plain = new WheelEvent('wheel', { deltaY: -120, cancelable: true, bubbles: true });
    svg.dispatchEvent(plain);
    const ctrl = new WheelEvent('wheel', {
      deltaY: -120,
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    svg.dispatchEvent(ctrl);
    return { plainPrevented: plain.defaultPrevented, ctrlPrevented: ctrl.defaultPrevented };
  });
  expect(wheelResults).toEqual({ plainPrevented: false, ctrlPrevented: true });

  // Filter search highlights weak node and sub-44px controls stay >= 44px; clicking opens Inspector
  await graph.getByPlaceholder('Tìm chủ điểm…').fill('Word Stress');
  const clearBtnBox = await graph
    .getByRole('button', { name: 'Xóa từ khóa tìm kiếm', exact: true })
    .boundingBox();
  expect(clearBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(clearBtnBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  const masteryBtnBox = await graph
    .locator('[data-testid="knowledge-graph-filters"] fieldset')
    .nth(1)
    .getByRole('button')
    .first()
    .boundingBox();
  expect(masteryBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await graph.locator('[data-node-id="criterion:c1"]').click();

  const inspector = page.getByTestId('knowledge-graph-inspector');
  await expect(inspector).toBeVisible();
  await expect(inspector.getByText('Pronunciation & Word Stress')).toBeVisible();
  await page.screenshot({
    path: resolve(folder, 'knowledge-graph-inspector-1440.png'),
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileNode = graph.locator('[data-node-id="criterion:c1"]');
  await mobileNode.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
  await mobileNode.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: resolve(folder, 'knowledge-graph-390.png'), fullPage: true });
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 1440, height: 900 });
  await graph.locator('[data-node-id="criterion:c1"]').click();
  await expect(inspector).toBeVisible();
  await inspector.getByRole('link', { name: /Luyện nói 1-1/ }).click();
  await expect(page).toHaveURL(/\/student\/luyen-noi.*chu-de=/);
  await expect(page.getByTestId('practice-conversation-workspace')).toBeVisible();
});

test('teacher inspects learner Knowledge Graph inside TeachingContext in read-only mode', async ({
  page,
}) => {
  await mockApi(page, 'teacher', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
    if (path === '/assignments/' + assignment.id)
      return route.fulfill({ json: { ...assignment, submission_state: 'not_submitted' } });
    if (path.endsWith('/submission-attempts')) return route.fulfill({ json: empty });
    if (path.endsWith('/learning-goals'))
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, source: null },
      });
    if (path === '/enrollments/' + enrollment.id + '/learning-plans')
      return route.fulfill({ json: empty });
    if (path === '/enrollments/' + enrollment.id + '/teaching-context') {
      return route.fulfill({
        json: {
          enrollment_id: enrollment.id,
          student_name: 'Minh',
          target_description: 'Đạt IELTS 6.5 Speaking',
          mentor_id: enrollment.mentor_id,
          mentor_name: 'Cô Lan',
          current_plan: null,
          latest_assessment: null,
          recent_lessons: [],
          recent_practice_summary: {
            total_sessions: 0,
            completed_sessions: 0,
            due_review_count: 0,
            mastered_review_count: 0,
            skill_breakdown: [],
            recurring_error_categories: [],
            recent_sessions: [],
          },
        },
      });
    }
    if (path === '/enrollments/' + enrollment.id + '/knowledge-graph') {
      return route.fulfill({ json: fixtureKnowledgeGraph });
    }
  });

  await page.goto('/teacher/hoc-vien/bai-tap/' + assignment.id);
  const summary = page.getByText('Bản đồ tri thức học viên');
  await expect(summary).toBeVisible();
  await summary.click();

  const graph = page.getByTestId('learner-knowledge-graph');
  await expect(graph).toBeVisible();
  await graph.locator('[data-node-id="criterion:c1"]').click();
  const inspector = page.getByTestId('knowledge-graph-inspector');
  await expect(inspector.getByText('Pronunciation & Word Stress')).toBeVisible();
  await expect(inspector.getByRole('link', { name: /Luyện nói 1-1/ })).toHaveCount(0);
});

test('student runs a 1-on-1 AI conversation, views micro-correction, and saves FSRS cards on debrief', async ({
  page,
}) => {
  const convId = id(310);
  const turn1 = {
    id: id(311),
    conversation_id: convId,
    turn_number: 1,
    speaker: 'assistant',
    content_text: 'Hey! How has your week been going so far?',
    input_modality: null,
    micro_correction: null,
    vietnamese_hint: 'Gia sư hỏi tuần này của bạn thế nào.',
    suggested_replies: ['I am agree this week was busy, and I practiced daily.'],
    created_at: time,
  };
  const turn2 = {
    id: id(312),
    conversation_id: convId,
    turn_number: 2,
    speaker: 'student',
    content_text: 'I am agree this week was busy, and I practiced daily.',
    input_modality: 'typed',
    micro_correction: {
      has_error: true,
      category: 'grammar',
      natural_version: 'I agree this week was busy, and I practiced daily.',
      short_tip_vi: '"Agree" là động từ thường nên nói trực tiếp "I agree".',
    },
    vietnamese_hint: null,
    suggested_replies: [],
    created_at: time,
  };
  const turn3 = {
    id: id(313),
    conversation_id: convId,
    turn_number: 3,
    speaker: 'assistant',
    content_text: 'Nice dedication! What topic did you enjoy practicing the most?',
    input_modality: null,
    micro_correction: null,
    vietnamese_hint: 'Gia sư khen và hỏi bạn thích luyện chủ đề nào nhất.',
    suggested_replies: ['I enjoyed discussing daily habits cleanly.'],
    created_at: time,
  };

  let state: 'none' | 'open' | 'replied' | 'done' = 'none';
  const buildConv = () => ({
    id: convId,
    enrollment_id: enrollment.id,
    student_id: account.id,
    scenario_kind: 'weakness_focus',
    topic_title: 'Luyện nói 1-1 · Word Stress',
    persona_name: 'Alex · Gia sư AI 1-1',
    difficulty_band: 'core',
    target_phrases: ['on the whole', 'from my perspective'],
    status: state === 'done' ? 'completed' : 'active',
    turn_count: state === 'open' ? 1 : 3,
    student_turn_count: state === 'open' ? 0 : 1,
    max_student_turns: 12,
    summary_payload:
      state === 'done'
        ? {
            estimated_score: 6.5,
            scale_max: 9,
            unit_label: 'band',
            cefr_level: 'B2',
            overall_comment_vi: 'Bạn phản xạ tự nhiên và rõ ý.',
            strengths: ['Giữ mạch hội thoại tốt.'],
            errors: [
              {
                category: 'grammar',
                learner_expression: 'I am agree this week was busy',
                corrected_expression: 'I agree this week was busy',
                explanation: '"Agree" dùng trực tiếp không kèm "am".',
              },
            ],
            takeaways: ['on the whole'],
            next_focus_vi: 'Ôn lại thẻ FSRS vừa lưu.',
            created_review_cards_count: 1,
          }
        : null,
    provider_name: 'deterministic_fixture',
    model_name: 'fluentduo-fixture-v1',
    version: state === 'done' ? 3 : state === 'replied' ? 2 : 1,
    created_at: time,
    completed_at: state === 'done' ? time : null,
    turns: state === 'open' ? [turn1] : [turn1, turn2, turn3],
  });

  await mockApi(page, 'student', (route, _url, path) => {
    if (path === '/notifications') return route.fulfill({ json: { ...empty, unread_count: 0 } });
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
          execution_mode: 'fixture',
          resolved_rubric: {
            version: 'ielts-academic-v1',
            title: 'IELTS Academic v1',
            scale_min: 0,
            scale_max: 9,
            unit_label: 'band',
          },
          daily_limit: 10,
          daily_used: 0,
          due_review_count: 0,
          recommendations: [],
          weakest_skills: [],
        },
      });
    }
    if (path === '/ai-practice/sessions') return route.fulfill({ json: empty });
    if (path.endsWith('/review-cards')) {
      return route.fulfill({
        json: {
          items: [],
          next_cursor: null,
          summary: {
            due_count: 0,
            active_count: 0,
            mastered_count: 0,
            box_counts: { box_1: 0, box_2: 0, box_3: 0, box_4: 0, box_5: 0 },
          },
        },
      });
    }
    if (path === '/ai-practice/conversations' && route.request().method() === 'GET') {
      return route.fulfill({ json: { ...empty, items: state === 'none' ? [] : [buildConv()] } });
    }
    if (path === '/ai-practice/conversations' && route.request().method() === 'POST') {
      state = 'open';
      return route.fulfill({ status: 201, json: buildConv() });
    }
    if (path === '/ai-practice/conversations/' + convId + '/turns') {
      state = 'replied';
      return route.fulfill({ status: 201, json: buildConv() });
    }
    if (path === '/ai-practice/conversations/' + convId + '/finish') {
      state = 'done';
      return route.fulfill({ status: 200, json: buildConv() });
    }
  });

  const folder = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(folder, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/student/tu-luyen?ho-so=' + enrollment.id);
  await page.getByTestId('study-hub-studio-speaking-ai').click();
  await expect(page).toHaveURL(/\/student\/luyen-noi/);
  await expect(page.locator('[data-learner-surface="focus"]')).toBeVisible();
  await expect(page.getByTestId('practice-conversation-workspace')).toBeVisible();
  await page.screenshot({
    path: resolve(folder, 'ai-conversation-setup-1440.png'),
    fullPage: true,
  });

  await page.getByRole('button', { name: 'Bắt đầu' }).click();
  await expect(page.getByTestId('active-conversation-stage')).toBeVisible();
  await expect(page.getByText('Hey! How has your week been going so far?')).toBeVisible();

  await page.getByRole('button', { name: 'Gõ' }).click();
  await page
    .getByLabel('Nhập câu trả lời tiếng Anh')
    .fill('I am agree this week was busy, and I practiced daily.');
  await page.getByRole('button', { name: 'Gửi' }).click();

  await expect(
    page.getByText('Nice dedication! What topic did you enjoy practicing the most?'),
  ).toBeVisible();
  const microBtn = page.getByRole('button', { name: /Sửa tự nhiên hơn/ });
  await expect(microBtn).toBeVisible();
  await microBtn.click();
  await expect(
    page
      .getByRole('log', { name: 'Lịch sử hội thoại 1-1 với AI' })
      .getByText('I agree this week was busy, and I practiced daily.'),
  ).toBeVisible();
  await page.screenshot({
    path: resolve(folder, 'ai-conversation-active-1440.png'),
    fullPage: true,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: resolve(folder, 'ai-conversation-active-390.png'),
    fullPage: true,
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Tổng kết' }).click();
  const debrief = page.getByTestId('conversation-debrief-card');
  await expect(debrief).toBeVisible();
  await expect(debrief.getByText('+1 thẻ ôn tập')).toBeVisible();
  await expect(debrief.getByRole('link', { name: /Bản đồ tri thức/ })).toBeVisible();
  await page.screenshot({
    path: resolve(folder, 'ai-conversation-debrief-1440.png'),
    fullPage: true,
  });
});
