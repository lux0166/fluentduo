import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { required } from './learning-fixture';
import { changePassword, login, secret } from './personalized-flow';

test('approved learner can skip, resume Listening, and submit a labeled demo Speaking sample before enrollment', async ({
  browser,
  baseURL,
}) => {
  const origin = new URL(baseURL ?? '');
  if (
    process.env.FIRST_CONVERSATION_ASSESSMENT_ENABLED !== 'true' ||
    !['localhost', '127.0.0.1'].includes(origin.hostname)
  ) {
    throw new Error('An isolated enabled Quick Check demo is required');
  }
  test.setTimeout(160_000);
  const learnerContext = await browser.newContext({
    baseURL: origin.origin,
    viewport: { width: 390, height: 844 },
  });
  const adminContext = await browser.newContext({ baseURL: origin.origin });
  try {
    await learnerContext.addInitScript(() => {
      // Supply an audio stream without depending on a physical microphone.
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext();
        const oscillator = context.createOscillator();
        const output = context.createMediaStreamDestination();
        oscillator.connect(output);
        oscillator.start();
        await context.resume();
        return output.stream;
      };
    });
    const learner = await learnerContext.newPage();
    const admin = await adminContext.newPage();
    const suffix = randomUUID().slice(0, 8);
    const name = 'Học viên đánh giá ' + suffix;
    const email = 'quick-check-' + suffix + '@example.invalid';
    const temporary = required('DEMO_PASSWORD');
    const password = temporary + '-quick-check';
    await learner.goto('/dang-ky');
    await learner.getByLabel('Họ và tên *', { exact: true }).fill(name);
    await learner.getByLabel('Email liên hệ *', { exact: true }).fill(email);
    await learner
      .getByLabel('Bạn muốn cải thiện điều gì? *', { exact: true })
      .fill('Mình muốn thuyết trình ở công sở.');
    await learner
      .getByLabel('Thời gian có thể học *', { exact: true })
      .fill('Hai buổi tối mỗi tuần.');
    await learner.getByRole('checkbox').check();
    await learner.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
    await expect(learner.getByRole('heading', { name: 'Đã nhận đăng ký của bạn' })).toBeVisible();
    const bootstrap = required('BOOTSTRAP_ADMIN_PASSWORD');
    await login(admin, required('BOOTSTRAP_ADMIN_EMAIL'), bootstrap);
    await changePassword(admin, bootstrap, temporary);
    await admin.goto('/admin/dang-ky');
    await admin
      .getByRole('article', { name: 'Hồ sơ ' + name, exact: true })
      .getByRole('button', { name: 'Xem xét hồ sơ' })
      .click();
    const review = admin.getByRole('dialog');
    await review.getByLabel('Kết quả xét duyệt').selectOption('accepted');
    await review.getByLabel('Ghi chú xét duyệt').fill('Đã xác minh trong môi trường kiểm thử.');
    await secret(admin, 'Mật khẩu tạm', temporary);
    await review.getByRole('button', { name: 'Xác nhận và cấp tài khoản' }).click();
    await expect(review).not.toBeVisible();
    await login(learner, email, temporary);
    await changePassword(learner, temporary, password);
    await learner.getByRole('radio', { name: 'Công việc' }).check();
    await learner.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await learner.getByRole('radio', { name: 'Thuyết trình' }).check();
    await learner.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await learner.getByRole('radio', { name: 'Mình biết thời gian rảnh' }).check();
    await learner.getByLabel('Số ngày mỗi tuần').selectOption('2');
    await learner.getByLabel('Số phút mỗi ngày').selectOption('5');
    await learner.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await learner.getByRole('button', { name: 'Đến tóm tắt' }).click();
    await learner.getByRole('link', { name: 'Chọn đánh giá đầu vào' }).click();
    await expect(learner.getByRole('heading', { name: 'Đánh giá đầu vào' })).toBeFocused();
    await learner.getByRole('button', { name: 'Xem đề xuất trước, đánh giá sau' }).click();
    await expect(learner.getByText(/Năng lực chưa đánh giá/)).toBeVisible();
    await learner.getByRole('link', { name: 'Làm bài đánh giá đầu vào' }).click();
    await learner.getByRole('button', { name: 'Bắt đầu đánh giá nhanh' }).click();
    await expect(learner.getByRole('heading', { name: 'Bài Nghe' })).toBeFocused();
    const audio = learner.locator('audio').first();
    await expect
      .poll(() => audio.evaluate((element: HTMLAudioElement) => element.duration))
      .toBeGreaterThan(20);
    const first = learner.getByRole('radio', { name: 'Đổi lịch buổi trao đổi của nhóm' });
    await first.check();
    await learner.getByRole('button', { name: 'Lưu và thoát', exact: true }).click();
    await expect(learner).toHaveURL(/\/student$/);
    await learner.getByRole('link', { name: 'Đánh giá đầu vào', exact: true }).click();
    await expect(first).toBeChecked();
    await learner.getByRole('radio', { name: 'Phòng họp đã được đặt cho việc khác' }).check();
    await learner.getByRole('radio', { name: 'Thứ Năm lúc 2 giờ chiều' }).check();
    await learner.getByRole('radio', { name: 'Một bản cập nhật ngắn' }).check();
    await learner.getByRole('button', { name: 'Nộp phần Nghe' }).click();
    await expect(
      learner.getByRole('heading', { name: 'Kết quả đánh giá', exact: true }),
    ).toBeFocused();
    await expect(learner.getByText('1 / 2', { exact: true })).toBeVisible();
    await expect(learner.getByText('Nói chưa đánh giá.', { exact: true })).toBeVisible();
    await learner.getByRole('button', { name: 'Cập nhật đề xuất' }).click();
    await expect(learner.getByText(/Đề xuất theo kết quả Nghe/).first()).toBeVisible();
    await expect(
      learner.getByRole('list', { name: 'Hoạt động được đề xuất' }).getByText(/ghi giờ/),
    ).toBeVisible();
    await learner.getByRole('link', { name: 'Xem kết quả đánh giá' }).click();
    await expect(learner.getByRole('button', { name: 'Bắt đầu thu âm' })).toHaveCount(0);
    await learner.getByRole('button', { name: 'Đồng ý gửi bản ghi demo' }).click();
    await learner.getByRole('button', { name: 'Bắt đầu thu âm' }).click();
    await expect(learner.getByRole('timer')).toHaveText('1 / 90 giây');
    await learner.getByRole('button', { name: 'Dừng thu âm' }).click();
    const recording = learner.getByLabel('Nghe lại bản ghi của bạn');
    await expect
      .poll(() => recording.evaluate((element: HTMLAudioElement) => element.duration))
      .toBeGreaterThan(0);
    await learner
      .getByLabel('Hoặc chọn bản ghi WAV')
      .setInputFiles(resolve(import.meta.dirname, '../public/audio/quick-check-listening-v1.wav'));
    let assessmentReads = 0;
    const assessmentRoute = '**/api/v1/student/first-conversation/assessment';
    await learner.route(assessmentRoute, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      if (++assessmentReads === 1) {
        const view = await response.json();
        return route.fulfill({
          status: response.status(),
          json: {
            ...view,
            session: {
              ...view.session,
              speaking_status: 'grading',
              speaking_result: null,
              can_upload: false,
            },
          },
        });
      }
      await delay(3_300);
      return route.fulfill({ response });
    });
    await learner.getByRole('button', { name: 'Nộp bản ghi' }).click();
    await expect(learner.getByText(/Đang xử lý bản ghi/)).toBeVisible();
    await expect(learner.getByText('Kết quả Nói minh họa.', { exact: true })).toBeVisible({
      timeout: 13_000,
    });
    expect(assessmentReads).toBe(2);
    await learner.unroute(assessmentRoute);
    expect(await learner.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await learner.getByRole('link', { name: 'Về cuộc trò chuyện' }).click();
    await learner.getByRole('button', { name: 'Điều chỉnh đề xuất' }).click();
    await expect(
      learner.getByRole('heading', { name: 'Mình đã hiểu đúng về bạn chưa?' }),
    ).toBeVisible();
    await learner.getByRole('button', { name: 'Rút lại đồng ý dùng bản ghi' }).click();
    await expect(learner.getByRole('button', { name: 'Rút lại đồng ý dùng bản ghi' })).toHaveCount(
      0,
    );
    await learner.getByRole('link', { name: 'Chọn đánh giá đầu vào' }).click();
    await expect(learner.getByText('Nói chưa đánh giá.', { exact: true })).toBeVisible();
    await expect(learner.getByText('1 / 2', { exact: true })).toBeVisible();
  } finally {
    await Promise.all([learnerContext.close(), adminContext.close()]);
  }
});
