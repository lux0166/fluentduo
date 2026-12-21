import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const SAMPLE_POLICY = {
  min_advance_booking_hours: 2,
  max_booking_days: 30,
  refund_notice_hours: 12,
  reschedule_notice_hours: 12,
  max_student_reschedules: 2,
  noshow_grace_minutes: 15,
  allowed_meeting_hosts: ['meet.google.com', 'zoom.us'],
  standard_lesson_duration_minutes: 60,
  referral_reward_vnd: 100_000,
  referral_min_order_vnd: 200_000,
  referral_valid_days: 90,
};

const SAMPLE_COURSES = [
  {
    id: '11111111-1111-4111-8111-111111111001',
    code: 'CAREER-B1',
    title: 'Tiếng Anh Công Việc 1-1',
    description: 'Luyện trình bày dự án, họp nhóm và trả lời phỏng vấn 1 kèm 1.',
    syllabus_json: [
      {
        title: 'Chặng 1 · Giới thiệu vai trò',
        description: 'Mở đầu buổi họp rõ ràng.',
        lessons_count: 4,
      },
      {
        title: 'Chặng 2 · Báo cáo dự án',
        description: 'Tóm tắt kết quả và rủi ro.',
        lessons_count: 4,
      },
    ],
    cefr_from: 'A2',
    cefr_to: 'B1',
    package_units: 8,
    lesson_duration_minutes: 60,
    credit_validity_days: 120,
    price_vnd: 2_400_000,
    onboarding_policy: 'diagnostic_required',
    is_trial_eligible: true,
    cover_image_url: null,
    created_at: '2026-10-01T00:00:00Z',
  },
  {
    id: '11111111-1111-4111-8111-111111111002',
    code: 'IELTS-B2',
    title: 'Luyện Thi IELTS 1-1',
    description: 'Ôn luyện 4 kỹ năng theo thang tiêu chí IELTS Academic.',
    syllabus_json: [
      {
        title: 'Chặng 1 · Reading & Listening',
        description: 'Nắm bẫy paraphrase và tìm dẫn chứng.',
        lessons_count: 6,
      },
      {
        title: 'Chặng 2 · Speaking & Writing',
        description: 'Chấm chữa chi tiết theo 4 tiêu chí.',
        lessons_count: 6,
      },
    ],
    cefr_from: 'B1',
    cefr_to: 'B2',
    package_units: 12,
    lesson_duration_minutes: 60,
    credit_validity_days: 180,
    price_vnd: 4_200_000,
    onboarding_policy: 'diagnostic_required',
    is_trial_eligible: true,
    cover_image_url: null,
    created_at: '2026-10-02T00:00:00Z',
  },
];

const SAMPLE_TEACHERS = [
  {
    id: '22222222-2222-4222-8222-222222222001',
    display_name: 'Cô Lan Anh',
    headline: 'Chuyên luyện giao tiếp công việc & phỏng vấn',
    bio: '6 năm giảng dạy tiếng Anh 1 kèm 1.',
    specialties: 'Business English, Interview Prep',
    experience_years: 6,
    languages: ['vi', 'en'],
    certifications: [],
    intro_video_url: null,
    avatar_url: null,
    timezone: 'Asia/Ho_Chi_Minh',
    avg_rating: 4.9,
    review_count: 14,
    created_at: '2026-10-01T00:00:00Z',
  },
];

async function stubPublicLandingApis(
  page: Page,
  overrides: { policy?: Partial<typeof SAMPLE_POLICY> } = {},
) {
  await page.route('**/api/v1/public/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/public/policy') {
      return route.fulfill({ json: { ...SAMPLE_POLICY, ...overrides.policy } });
    }
    if (path === '/api/v1/public/courses') {
      return route.fulfill({ json: { items: SAMPLE_COURSES, next_cursor: null } });
    }
    if (path === '/api/v1/public/teachers') {
      return route.fulfill({ json: { items: SAMPLE_TEACHERS, next_cursor: null } });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
}

test('the footer brand returns to the top from the home page', async ({ page }) => {
  await stubPublicLandingApis(page);
  await page.goto('/');
  const brand = page.getByRole('link', { name: 'FluentDuo, về đầu trang' });
  await brand.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await brand.click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test('the introduction explains teacher-led assessment without showing invented learner records', async ({
  page,
}) => {
  await stubPublicLandingApis(page);
  await page.goto('/');
  await expect(page.getByText('Buổi học sắp tới', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Điểm bài nộp', { exact: true })).toHaveCount(0);
  await expect(page.getByText('My name is Minh.', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Tình huống minh họa', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Lộ trình minh họa', { exact: false })).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Hiểu bạn, trước khi dạy bạn.', exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByText('Giáo viên ghi nhận kết quả nghe, nói, đọc và viết.', { exact: true }),
  ).toBeVisible();
});

test('the public landing works without requesting protected data and reflects live platform policy', async ({
  page,
}) => {
  const errors: string[] = [];
  const protectedApiRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.startsWith('/api/') && !pathname.startsWith('/api/v1/public/')) {
      protectedApiRequests.push(request.url());
    }
  });
  await stubPublicLandingApis(page, {
    policy: {
      refund_notice_hours: 24,
      max_booking_days: 45,
      standard_lesson_duration_minutes: 50,
    },
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Mỗi người một hành trình.');
  await page.evaluate(() => document.fonts.ready);
  const pictures = await page.locator('img').evaluateAll(async (images) => {
    const photos = images.filter(
      (image): image is HTMLImageElement => image instanceof HTMLImageElement,
    );
    for (const photo of photos) photo.loading = 'eager';
    await Promise.all(photos.map((image) => image.decode()));
    return photos.every((image) => image.naturalWidth > 0);
  });
  expect(pictures).toBe(true);
  await expect(page.getByRole('link', { name: 'Đăng ký đánh giá đầu vào' })).toHaveCount(3);
  expect(protectedApiRequests).toEqual([]);

  // Dynamic policy values from /api/v1/public/policy render in FAQ without hardcodes
  await page.getByText('Hủy buổi học được tính như thế nào?', { exact: true }).click();
  await expect(page.locator('#cau-hoi').getByText(/Hủy trước giờ bắt đầu từ 24 giờ/)).toBeVisible();
  await page.getByText('Tôi có thể đặt lịch trước bao lâu?', { exact: true }).click();
  await expect(page.locator('#cau-hoi').getByText(/tối đa 45 ngày/)).toBeVisible();
  await page.getByText('Mỗi buổi học kéo dài bao lâu?', { exact: true }).click();
  await expect(page.locator('#cau-hoi').getByText(/50 phút/)).toBeVisible();

  await page.goto('/index.html');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Mỗi người một hành trình.');
  await page.getByRole('link', { name: 'Đăng ký đánh giá đầu vào' }).first().click();
  await expect(page).toHaveURL(/\/dang-ky$/);
  await expect(
    page.getByRole('heading', { name: 'Tạo tài khoản học viên', exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Về trang giới thiệu' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('landing loads only the matching hero image and keeps workspace CSS off the initial route', async ({
  page,
}) => {
  await stubPublicLandingApis(page);
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await page.locator('.hero-media img').evaluate((image: HTMLImageElement) => image.decode());
    const resources = await page.evaluate(() => {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      return {
        images: entries
          .map((entry) => new URL(entry.name).pathname)
          .filter((path) => path.startsWith('/images/landing-journey/learner-notes')),
        workspaceStyles: Array.from(document.styleSheets)
          .filter((sheet) =>
            Array.from(sheet.cssRules).some((rule) =>
              /\.aw-shell\b|\.pce-roadmap\b|\.teacher-workspace \.status-scheduled\b|html\[data-admin-theme=/.test(
                rule.cssText,
              ),
            ),
          )
          .map((sheet) => sheet.href),
      };
    });
    expect(resources.images).toEqual([
      width === 390
        ? '/images/landing-journey/learner-notes-mobile.webp'
        : '/images/landing-journey/learner-notes.webp',
    ]);
    expect(resources.workspaceStyles).toEqual([]);
  }
});

test('landing controls remain usable at all requested widths', async ({ page }) => {
  await stubPublicLandingApis(page);
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await page.locator('img').evaluateAll(async (images) => {
    const photos = images.filter(
      (image): image is HTMLImageElement => image instanceof HTMLImageElement,
    );
    for (const photo of photos) photo.loading = 'eager';
    await Promise.all(photos.map((image) => image.decode()));
  });
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('group', { name: 'So sánh cấu trúc khóa học' })).toHaveCount(1);
    await page.locator('.hero').evaluate(async (hero) => {
      await Promise.all(
        hero.getAnimations({ subtree: true }).map((animation) => animation.finished),
      );
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    const shotDirectory = resolve(import.meta.dirname, '../../../.data/phase12-visual');
    await mkdir(shotDirectory, { recursive: true });
    if (shotDirectory) {
      await page.screenshot({ path: resolve(shotDirectory, 'landing-' + width + '.png') });
      await page.screenshot({
        path: resolve(shotDirectory, 'landing-full-' + width + '.png'),
        fullPage: true,
      });
    }
    if (width <= 816) {
      const menuButton = page.locator('.mobile-menu summary');
      await menuButton.click();
      const menu = page.getByRole('navigation', { name: 'Điều hướng trên điện thoại' });
      await expect(menu).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).not.toBeVisible();
      await expect(menuButton).toBeFocused();
      await menuButton.click();
      await menu.getByRole('link', { name: 'Cách học', exact: true }).click();
    } else {
      await page
        .getByRole('navigation', { name: 'Điều hướng trang giới thiệu' })
        .getByRole('link', { name: 'Cách học', exact: true })
        .click();
    }
    await expect(page).toHaveURL(/#cach-hoc$/);
    const sectionTop = await page
      .locator('#cach-hoc')
      .evaluate((element) => element.getBoundingClientRect().top);
    expect(sectionTop).toBeGreaterThanOrEqual(60);
    await page.locator('#cau-hoi').scrollIntoViewIfNeeded();
    const question = page.getByText('Hủy buổi học được tính như thế nào?', { exact: true });
    await question.click();
    await expect(
      page.locator('#cau-hoi').getByText(/Hủy trước giờ bắt đầu từ 12 giờ/),
    ).toBeVisible();
    await question.click();
    await page.goto('/');
    await page.locator('img').evaluateAll(async (images) => {
      const photos = images.filter(
        (image): image is HTMLImageElement => image instanceof HTMLImageElement,
      );
      for (const photo of photos) photo.loading = 'eager';
      await Promise.all(photos.map((image) => image.decode()));
    });
  }
});

test('keyboard and reduced motion preserve content and feedback', async ({ page }) => {
  await stubPublicLandingApis(page);
  await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
  await page.goto('/');
  await expect(page.locator('#landing-main')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Đến nội dung chính' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#landing-main')).toBeFocused();
  await expect(page.getByRole('group', { name: 'So sánh cấu trúc khóa học' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await expect(page.locator('.interlude-statement')).toHaveCSS('color', 'rgb(13, 28, 77)');
  await page.setViewportSize({ width: 390, height: 844 });
  const question = page.getByText('Mỗi buổi học kéo dài bao lâu?', { exact: true });
  await question.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('Thời lượng buổi học chuẩn là 60 phút theo hình thức trực tuyến 1–1', {
      exact: false,
    }),
  ).toBeVisible();
});

test('journey roadmap displays live public courses and restores selection after reload', async ({
  page,
}) => {
  await stubPublicLandingApis(page);
  await page.goto('/#lo-trinh');
  await expect(page.locator('#active-route-label')).toContainText('Tiếng Anh Công Việc 1-1');
  await page.getByRole('radio', { name: 'Luyện Thi IELTS 1-1', exact: true }).check();
  await expect(page.locator('#active-route-label')).toContainText('Luyện Thi IELTS 1-1');
  await expect(page.getByTestId('journey-practice')).toContainText(
    'Ôn luyện 4 kỹ năng theo thang tiêu chí IELTS Academic.',
  );

  await page.reload();
  await expect(page.getByRole('radio', { name: 'Luyện Thi IELTS 1-1' })).toBeChecked();
  await page.getByRole('button', { name: 'Đặt lại' }).click();
  await expect(page.getByRole('radio', { name: 'Tiếng Anh Công Việc 1-1' })).toBeChecked();

  const afterTab = page.getByRole('tab', { name: 'Sau buổi' });
  await page.getByRole('tab', { name: 'Trong buổi' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(afterTab).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: 'Sau buổi' })).toContainText(
    'Lưu nhận xét, từ vựng và bài tập.',
  );
  await expect(page.getByText('Cô Lan Anh')).toBeVisible();
});

test(
  'signed-in learners can visit the landing and return to their workspace',
  { tag: '@demo' },
  async ({ page }) => {
    test.skip(!process.env.DEMO_PASSWORD, 'Requires an existing isolated local demo.');
    await page.goto('/dang-nhap');
    await page.getByLabel('Email').fill('minh@example.invalid');
    await page.getByLabel('Mật khẩu', { exact: true }).fill(process.env.DEMO_PASSWORD ?? '');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
    await page.locator('.account-trigger').click();
    await page.getByRole('link', { name: 'Giới thiệu FluentDuo' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Mỗi người một hành trình.',
    );
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).first().click();
    await expect(page).toHaveURL(/\/student$/);
    await expect(page.getByRole('heading', { name: 'Hôm nay', exact: true })).toBeVisible();
  },
);
