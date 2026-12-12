import { expect, test, type Page } from '@playwright/test';

const TRIAL_COURSES = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    code: 'TRIAL-CAREER',
    title: 'Tiếng Anh Công Việc & Phỏng Vấn 1-1',
    description: 'Luyện báo cáo dự án, giao tiếp nơi làm việc và phỏng vấn 1 kèm 1.',
    syllabus_json: [
      {
        title: 'Chặng 1 · Giới thiệu vai trò',
        description: 'Tóm tắt kinh nghiệm rõ ràng.',
        lessons_count: 4,
      },
      {
        title: 'Chặng 2 · Phỏng vấn tình huống',
        description: 'Trả lời theo cấu trúc STAR.',
        lessons_count: 4,
      },
    ],
    cefr_from: 'A2',
    cefr_to: 'B2',
    package_units: 1,
    lesson_duration_minutes: 60,
    credit_validity_days: 30,
    price_vnd: 0,
    onboarding_policy: 'diagnostic_required',
    is_trial_eligible: true,
    cover_image_url: null,
    created_at: '2026-10-01T00:00:00Z',
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    code: 'IELTS-TRIAL',
    title: 'Luyện Thi IELTS Học Thuật 1-1',
    description: 'Chấm chữa 4 kỹ năng theo tiêu chí IELTS.',
    syllabus_json: [
      {
        title: 'Chặng 1 · Reading & Listening',
        description: 'Tăng tốc tìm dẫn chứng.',
        lessons_count: 6,
      },
    ],
    cefr_from: 'B1',
    cefr_to: 'C1',
    package_units: 12,
    lesson_duration_minutes: 60,
    credit_validity_days: 180,
    price_vnd: 3_600_000,
    onboarding_policy: 'diagnostic_required',
    is_trial_eligible: true,
    cover_image_url: null,
    created_at: '2026-10-02T00:00:00Z',
  },
];

const TRIAL_TEACHERS = [
  {
    id: '22222222-2222-4222-8222-222222222101',
    display_name: 'Cô Minh Thư',
    headline: 'Chuyên luyện phỏng vấn và tiếng Anh doanh nghiệp',
    bio: '8 năm giảng dạy tiếng Anh 1 kèm 1.',
    specialties: 'Business English, Interview',
    experience_years: 8,
    languages: ['vi', 'en'],
    certifications: [],
    intro_video_url: null,
    avatar_url: null,
    timezone: 'Asia/Ho_Chi_Minh',
    avg_rating: 4.8,
    review_count: 21,
    created_at: '2026-10-01T00:00:00Z',
  },
];

const PUBLIC_POLICY = {
  min_advance_booking_hours: 3,
  max_booking_days: 45,
  refund_notice_hours: 24,
  reschedule_notice_hours: 12,
  max_student_reschedules: 2,
  noshow_grace_minutes: 15,
  allowed_meeting_hosts: ['meet.google.com', 'zoom.us'],
  standard_lesson_duration_minutes: 60,
  referral_reward_vnd: 100_000,
  referral_min_order_vnd: 200_000,
  referral_valid_days: 90,
};

async function stubTrialPublicApis(page: Page) {
  await page.route('**/api/v1/public/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/public/courses') {
      return route.fulfill({ json: { items: TRIAL_COURSES, next_cursor: null } });
    }
    if (path === '/api/v1/public/teachers') {
      return route.fulfill({ json: { items: TRIAL_TEACHERS, next_cursor: null } });
    }
    if (path === '/api/v1/public/policy') {
      return route.fulfill({ json: PUBLIC_POLICY });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
}

test('unauthenticated visitor inspects live trial courses, filters by goal, and carries goal into registration', async ({
  page,
}) => {
  const protectedRequests: string[] = [];
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.startsWith('/api/') && !pathname.startsWith('/api/v1/public/')) {
      protectedRequests.push(request.url());
    }
  });

  await stubTrialPublicApis(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Học thử ngay' }).first().click();
  await expect(page).toHaveURL(/\/hoc-thu$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Bắt đầu với 1 buổi học thử 1–1 cùng giáo viên' }),
  ).toBeVisible();

  // Dynamic policy from /api/v1/public/policy
  await expect(
    page.getByText(/tối thiểu 3 giờ, tối đa 45 ngày; hủy miễn phí trước 24 giờ/),
  ).toBeVisible();

  // Live DB courses & real syllabus modules & real teachers
  await expect(page.getByText('Tiếng Anh Công Việc & Phỏng Vấn 1-1')).toBeVisible();
  await expect(page.getByText('Chặng 1 · Giới thiệu vai trò')).toBeVisible();
  await expect(page.getByText('Cô Minh Thư')).toBeVisible();

  // Filter by exam goal: non-exam career course must be hidden and no fabricated A2 label may appear
  await page.getByLabel('Mục tiêu học').selectOption('exam');
  await expect(page.getByText('Luyện Thi IELTS Học Thuật 1-1')).toBeVisible();
  await expect(page.getByText('Tiếng Anh Công Việc & Phỏng Vấn 1-1')).toHaveCount(0);
  await expect(page.getByText(/Khớp trình độ A2/)).toHaveCount(0);

  // Filter by career goal: IELTS course must be hidden and goal carries into /dang-ky?goal=career
  await page.getByLabel('Mục tiêu học').selectOption('career');
  await expect(page.getByText('Tiếng Anh Công Việc & Phỏng Vấn 1-1')).toBeVisible();
  await expect(page.getByText('Luyện Thi IELTS Học Thuật 1-1')).toHaveCount(0);
  await page.getByRole('link', { name: 'Đăng ký nhận buổi học thử' }).click();
  await expect(page).toHaveURL(/\/dang-ky\?goal=career$/);
  await expect(page.getByTestId('registration-trial-goal')).toContainText(
    'Tiếng Anh cho công việc và phỏng vấn',
  );

  expect(protectedRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('degraded /public/policy and /public/courses render cleanly without crashes or hardcoded policy numbers', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.route('**/api/v1/public/**', (route) =>
    route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE' } }),
  );

  await page.goto('/chinh-sach-hoan-huy');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Chính sách hoàn tiền');
  await expect(page.getByText(/12 giờ|2 lần/)).toHaveCount(0);

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Thử tải lại danh sách khóa học' })).toBeVisible();
  await page.getByText('Hủy buổi học được tính như thế nào?', { exact: true }).click();
  await expect(page.locator('#cau-hoi').getByText(/12 giờ/)).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('/hoc-thu preserves public design system and fits desktop and mobile widths without overflow', async ({
  page,
}) => {
  await stubTrialPublicApis(page);
  await page.goto('/hoc-thu');
  const surface = page.locator('.fd-public');
  await expect(surface).toHaveCSS('background-color', 'rgb(250, 248, 245)');
  const titleHeading = page.getByRole('heading', {
    level: 1,
    name: 'Bắt đầu với 1 buổi học thử 1–1 cùng giáo viên',
  });
  const masthead = page.getByRole('banner').getByRole('link', { name: /fluentduo/i });

  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(titleHeading).toBeInViewport();
    await expect(titleHeading).toHaveCSS('font-family', /Manrope/i, { timeout: 4000 });
    await expect(masthead).toHaveAttribute('href', '/');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
  }
});
