import { expect, test } from '@playwright/test';

test('unauthenticated visitor completes interactive 4-skill trial lesson and carries goal into registration', async ({
  page,
}) => {
  const apiRequests: string[] = [];
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) {
      apiRequests.push(request.url());
    }
  });

  await page.goto('/');
  await page.getByRole('link', { name: 'Học thử ngay' }).first().click();
  await expect(page).toHaveURL(/\/hoc-thu$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Trải nghiệm bài học mẫu cùng FluentDuo' }),
  ).toBeVisible();

  // Pick career track
  const careerCard = page
    .locator('article.trial-track-card')
    .filter({ hasText: 'Tiếng Anh công việc & phỏng vấn' });
  await careerCard.getByRole('button', { name: 'Bắt đầu học thử' }).click();

  // Step 1: Listening
  await expect(
    page.getByRole('heading', { level: 2, name: /Bước 1 · Nghe hiểu tình huống/ }),
  ).toBeVisible();
  await expect(page.locator('audio.trial-audio')).toHaveAttribute(
    'src',
    '/audio/quick-check-listening-v1.wav',
  );
  await page.getByRole('radio', { name: 'Đổi lịch buổi trao đổi của nhóm' }).check();
  await page.getByRole('radio', { name: 'Thứ Sáu lúc 10 giờ sáng' }).check();
  await page.getByRole('button', { name: 'Kiểm tra phần Nghe' }).click();
  await expect(page.getByText('Đúng', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Tiếp tục: Đọc & Sửa câu' }).click();

  // Step 2: Reading & Grammar Correction
  await expect(
    page.getByRole('heading', { level: 2, name: /Bước 2 · Đọc & Sửa câu/ }),
  ).toBeVisible();
  await page.getByRole('radio', { name: 'Đổi "design" thành "designed"' }).check();
  await page
    .getByRole('radio', {
      name: 'I finished the onboarding guide yesterday and shared it with the team.',
    })
    .check();
  await page.getByRole('button', { name: 'Kiểm tra phần Đọc & Sửa câu' }).click();
  await expect(page.getByText('Đúng', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Tiếp tục: Viết câu' }).click();

  // Step 3: Writing (pitfall first, then strong revision)
  await expect(
    page.getByRole('heading', { level: 2, name: /Bước 3 · Viết câu ngắn/ }),
  ).toBeVisible();
  const writingInput = page.getByLabel('Câu trả lời tiếng Anh của bạn');
  await writingInput.fill('Yesterday I help the team finish the report.');
  await page.getByRole('button', { name: 'Kiểm tra câu viết' }).click();
  await expect(page.getByText('Gần đạt, thử chỉnh thêm')).toBeVisible();

  await writingInput.fill('Yesterday I helped the team finish the onboarding report.');
  await page.getByRole('button', { name: 'Kiểm tra lại' }).click();
  await expect(page.getByText('Rõ ý & đúng trọng tâm')).toBeVisible();
  await page.getByRole('button', { name: 'Tiếp tục: Thực hành Nói' }).click();

  // Step 4: Speaking self-check
  await expect(
    page.getByRole('heading', { level: 2, name: /Bước 4 · Thực hành Nói theo khung 3 ý/ }),
  ).toBeVisible();
  await page.getByLabel('Mình đã nói thành tiếng trọn vẹn cả 3 ý ngắn').check();
  await page.getByLabel('Mình đã dùng động từ ở thì quá khứ khi kể việc đã làm').check();
  await page.getByRole('button', { name: 'Hoàn thành & Xem tổng kết' }).click();

  // Post-test Registration Popup with Google 1-click signup + dismiss to preview personalized curriculum
  const signupDialog = page.getByRole('dialog', {
    name: /Mở khóa giáo trình cá nhân hóa/,
  });
  await expect(signupDialog).toBeVisible();
  await expect(
    signupDialog.getByRole('link', { name: 'Đăng ký nhanh với Google' }),
  ).toHaveAttribute(
    'href',
    '/api/v1/auth/oauth/google/start?intent=signup&redirect_to=%2Fstudent%2Fbat-dau',
  );
  await expect(signupDialog.getByRole('link', { name: 'Đăng ký bằng Email' })).toBeVisible();
  await signupDialog.getByRole('button', { name: 'Xem nhanh kết quả & giáo trình trước' }).click();
  await expect(signupDialog).toHaveCount(0);

  // Summary + Honest label + Personalized 3-phase curriculum + Conversion CTA to /dang-ky?goal=career
  await expect(
    page.getByText(
      'Kết quả học thử nhanh trên trình duyệt · Chưa phải đánh giá chính thức từ giáo viên',
    ),
  ).toBeVisible();
  await expect(page.locator('.trial-summary-grid').getByText('2/2 câu đúng')).toHaveCount(2);
  await expect(page.getByText('Đạt yêu cầu')).toBeVisible();
  await expect(page.getByText('2/3 tiêu chí tự kiểm')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Lộ trình .* → .*/ })).toBeVisible();
  await expect(page.getByText(/Buổi 1 \(Học thử 1-1 miễn phí\)/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /Giai đoạn 1 ·/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Giai đoạn 2 ·/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Giai đoạn 3 ·/ })).toBeVisible();
  expect(apiRequests).toEqual([]);
  expect(pageErrors).toEqual([]);

  await page.getByRole('link', { name: 'Đăng ký để lưu lộ trình & đánh giá 1-1' }).click();
  await expect(page).toHaveURL(/\/dang-ky\?goal=career$/);
  await expect(page.getByRole('link', { name: 'Đăng ký nhanh với Google' })).toHaveAttribute(
    'href',
    '/api/v1/auth/oauth/google/start?intent=signup&redirect_to=%2Fstudent%2Fbat-dau',
  );
  await expect(page.getByLabel('Bạn muốn cải thiện điều gì? *')).toHaveValue(
    'Tiếng Anh cho công việc và phỏng vấn',
  );
});

test('trial lesson draft persists across reload and resets cleanly', async ({ page }) => {
  await page.goto('/hoc-thu');
  const commCard = page
    .locator('article.trial-track-card')
    .filter({ hasText: 'Giao tiếp hằng ngày' });
  await commCard.getByRole('button', { name: 'Bắt đầu học thử' }).click();
  await page.getByRole('radio', { name: 'Phòng họp đã được đặt cho việc khác' }).check();
  await page.getByRole('radio', { name: 'Một bản cập nhật ngắn' }).check();
  await page.getByRole('button', { name: 'Kiểm tra phần Nghe' }).click();

  await page.reload();
  await expect(
    page.getByRole('heading', { level: 2, name: /Bước 1 · Nghe hiểu tình huống/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('radio', { name: 'Phòng họp đã được đặt cho việc khác' }),
  ).toBeChecked();
  await expect(page.getByRole('button', { name: 'Tiếp tục: Đọc & Sửa câu' })).toBeVisible();

  await page.getByRole('button', { name: 'Làm lại từ đầu' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Chọn mục tiêu bạn muốn học thử' }),
  ).toBeVisible();
});

test('/hoc-thu preserves public design system and fits desktop and mobile widths without overflow', async ({
  page,
}) => {
  await page.goto('/hoc-thu');
  const surface = page.locator('.fd-public');
  await expect(surface).toHaveCSS('background-color', 'rgb(250, 248, 245)');
  const titleHeading = page.getByRole('heading', {
    level: 1,
    name: 'Trải nghiệm bài học mẫu cùng FluentDuo',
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
