import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { activateSignup, secret } from './personalized-flow';

test('email-verified learner completes Deep 7-Part entry assessment, reviews transcript, submits optional demo Speaking, and lands on standalone /student/de-xuat', async ({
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
  test.setTimeout(180_000);
  const learnerContext = await browser.newContext({
    baseURL: origin.origin,
    viewport: { width: 1440, height: 900 },
  });
  try {
    await learnerContext.addInitScript(() => {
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
    const suffix = randomUUID().slice(0, 8);
    const name = 'Học viên đánh giá sâu ' + suffix;
    const email = 'deep-check-' + suffix + '@example.invalid';
    const password = randomUUID();

    await learner.goto('/dang-ky');
    await learner.getByLabel('Họ và tên *', { exact: true }).fill(name);
    await learner.getByLabel('Email liên hệ *', { exact: true }).fill(email);
    await secret(learner, 'Mật khẩu *', password);
    await secret(learner, 'Xác nhận mật khẩu *', password);
    await learner.getByRole('checkbox').check();
    await learner.getByRole('button', { name: 'Gửi đăng ký', exact: true }).click();
    await expect(learner.getByRole('heading', { name: 'Đã nhận đăng ký của bạn' })).toBeVisible();
    await activateSignup(learner, password);

    // Complete first-conversation interview to reach portrait
    await learner.goto('/student');
    await expect(learner).toHaveURL(/\/student\/bat-dau$/);
    await learner.getByRole('radio', { name: 'Công việc' }).check();
    await learner.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await learner.getByRole('radio', { name: 'Thuyết trình' }).check();
    await learner.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await learner.getByRole('radio', { name: 'Mình biết thời gian rảnh' }).check();
    await learner.getByLabel('Số ngày mỗi tuần').selectOption('3');
    await learner.getByLabel('Số phút mỗi ngày').selectOption('15');
    await learner.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
    await learner.getByRole('button', { name: 'Đến tóm tắt' }).click();

    // Hard gate: /student redirects to mandatory /student/bat-dau/danh-gia before submission
    await learner.goto('/student');
    await expect(learner).toHaveURL(/\/student\/bat-dau\/danh-gia$/);
    await expect(learner.getByRole('heading', { name: 'Đánh giá đầu vào' })).toBeVisible();

    // Intercept pre-submit GET after start to verify ZERO answer/transcript/Part-2-prompt leak
    let preSubmitPayloadText = '';
    const inspectPreSubmit = async (response: {
      url: () => string;
      request: () => { method: () => string };
      text: () => Promise<string>;
    }) => {
      if (
        response.url().includes('/api/v1/student/first-conversation/assessment') &&
        response.request().method() === 'GET'
      ) {
        const text = await response.text();
        if (text.includes('"deep_exam"') && text.includes('"submitted_at":null')) {
          preSubmitPayloadText = text;
        }
      }
    };
    learner.on('response', inspectPreSubmit);

    await learner.getByRole('button', { name: /Bắt đầu đánh giá đầu vào/ }).click();
    await expect(learner.getByRole('heading', { name: 'Đánh giá năng lực 7 Part' })).toBeVisible();

    // Verify zero pre-submit leak
    await expect.poll(() => preSubmitPayloadText.length).toBeGreaterThan(200);
    expect(preSubmitPayloadText.includes('correct_answer')).toBe(false);
    expect(preSubmitPayloadText.includes('transcript_en')).toBe(false);
    expect(preSubmitPayloadText.includes('translation_vi')).toBe(false);
    expect(preSubmitPayloadText.includes('explanation_vi')).toBe(false);
    expect(preSubmitPayloadText.includes('spoken_prompt_en')).toBe(false);
    learner.off('response', inspectPreSubmit);

    // Part 1 editorial photograph (neutral non-spoiler alt before submit) + WaveformAudioPlayer + 40-question Part matrix
    const photo = learner.locator('.aw-photo-frame img');
    await expect(photo).toBeVisible();
    await expect(photo).toHaveAttribute('alt', /^Ảnh minh họa /);
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(200);
    const audio = learner.locator('audio').first();
    await expect
      .poll(() => audio.evaluate((el: HTMLAudioElement) => el.duration))
      .toBeGreaterThan(5);
    await expect(learner.locator('.aw-deep-aside-desktop .aw-matrix-tile')).toHaveCount(40);

    // Answer Part 1 Q1, Part 5 Q21, Part 7 Q33 + flag Q21 + save progress + reload resume
    await learner.locator('input[type="radio"][value="a"]').first().check();
    await learner
      .locator('.aw-part-bar')
      .getByRole('button', { name: /^Part 5/ })
      .click();
    await learner.locator('input[type="radio"][value="b"]').first().check();
    await learner.getByRole('button', { name: 'Đánh dấu xem lại' }).first().click();
    await learner
      .locator('.aw-part-bar')
      .getByRole('button', { name: /^Part 7/ })
      .click();
    await learner.locator('input[type="radio"][value="a"]').first().check();

    await learner.getByRole('button', { name: 'Lưu tiến độ', exact: true }).click();
    await expect(learner.getByText('Đã lưu tiến độ')).toBeVisible();

    await learner.reload();
    await expect(learner.getByRole('heading', { name: 'Đánh giá năng lực 7 Part' })).toBeVisible();
    await expect(learner.locator('.aw-deep-aside-desktop')).toContainText('03 / 40');

    // Multi-tab concurrency check: Tab 2 answers Q2 and saves (bumping server version behind Tab 1);
    // Tab 1 then answers Q3 locally and submits -> must hit 409 VERSION_CONFLICT, merge Tab 2's Q2, and preserve BOTH!
    const tab2 = await learnerContext.newPage();
    try {
      await tab2.goto('/student/bat-dau/danh-gia');
      await expect(tab2.getByRole('heading', { name: 'Đánh giá năng lực 7 Part' })).toBeVisible();
      await tab2.locator('.aw-deep-aside-desktop .aw-matrix-tile').nth(1).click();
      await tab2.locator('input[type="radio"][value="b"]').first().check();
      await tab2.getByRole('button', { name: 'Lưu tiến độ', exact: true }).click();
      await expect(tab2.getByText('Đã lưu tiến độ')).toBeVisible();
    } finally {
      await tab2.close();
    }

    // Back in Tab 1 (still holding stale version without Q2), answer Q3 locally and submit immediately
    await learner.locator('.aw-deep-aside-desktop .aw-matrix-tile').nth(2).click();
    await learner.locator('input[type="radio"][value="c"]').first().check();

    // Submit with unanswered items -> verify warm .aw-dialog with ZERO Navy rgb(13, 28, 77)
    await learner
      .locator('.aw-deep-aside-desktop')
      .getByRole('button', { name: 'Nộp bài đánh giá' })
      .click();
    const dialog = learner.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Bạn còn 36 câu chưa trả lời');

    const navyColors = await learner.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll('.aw-dialog, .aw-dialog *, .aw-dialog-overlay'),
      );
      return nodes.filter((el) => {
        const s = getComputedStyle(el);
        return (
          s.color.includes('13, 28, 77') ||
          s.backgroundColor.includes('13, 28, 77') ||
          s.borderTopColor.includes('13, 28, 77')
        );
      }).length;
    });
    expect(navyColors).toBe(0);

    await dialog.getByRole('button', { name: 'Vẫn nộp bài' }).click();
    await expect(
      learner.getByRole('heading', { name: 'Kết quả đánh giá', exact: true }),
    ).toBeVisible();
    await expect(
      learner.getByText(
        'Ước lượng sơ bộ từ 40 câu Nghe–Đọc · Giáo viên sẽ xác nhận lại trong buổi 1–1',
      ),
    ).toBeVisible();

    // Review tab: green/coral matrix + verify multi-tab Q2 (Tab 2) & Q3 (Tab 1) were BOTH merged & preserved
    await learner.getByRole('tab', { name: 'Xem lại đáp án & Transcript' }).click();
    await expect(learner.locator('.aw-deep-aside-desktop .aw-matrix-tile')).toHaveCount(40);
    await learner.locator('.aw-deep-aside-desktop .aw-matrix-tile').nth(1).click();
    await expect(learner.locator('.aw-review-choice[data-selected="true"]')).toHaveCount(1);
    await learner.locator('.aw-deep-aside-desktop .aw-matrix-tile').nth(2).click();
    await expect(learner.locator('.aw-review-choice[data-selected="true"]')).toHaveCount(1);
    await learner
      .locator('.aw-part-bar')
      .getByRole('button', { name: /^Part 2/ })
      .click();
    await learner.getByRole('button', { name: 'Hiện dịch & transcript' }).click();
    await expect(learner.getByText('Câu hỏi đọc (Part 2):')).toBeVisible();
    await expect(learner.getByText('Transcript (English)')).toBeVisible();
    await expect(learner.getByText('Bản dịch tiếng Việt')).toBeVisible();
    await expect(learner.getByText('Giải thích:').first()).toBeVisible();

    // Optional Speaking demo consent + upload + polling
    await learner.getByRole('tab', { name: 'Tổng quan & Lộ trình' }).click();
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
      await delay(3_000);
      return route.fulfill({ response });
    });
    await learner.getByRole('button', { name: 'Nộp bản ghi' }).click();
    await expect(learner.getByText(/Đang xử lý bản ghi/)).toBeVisible();
    await expect(learner.getByText('Kết quả Nói minh họa.', { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await learner.unroute(assessmentRoute);

    // Zero horizontal overflow on desktop 1440x900 and mobile 390x844
    expect(
      await learner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await learner.setViewportSize({ width: 390, height: 844 });
    expect(
      await learner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // Complete onboarding straight to standalone /student/de-xuat without intermediate proposal stop or LearnerShell
    await learner.getByRole('button', { name: /Xem lộ trình & nhận học thử/ }).click();
    await expect(learner).toHaveURL(/\/student\/de-xuat$/);
    await expect(learner.getByTestId('student-pre-enrollment-shell')).toBeVisible();
    await expect(learner.locator('[data-workspace-shell="learner"]')).toHaveCount(0);
    await expect(learner.getByTestId('trial-offer-card')).toBeVisible();
    await expect(learner.getByTestId('pce-student-roadmap')).toBeVisible();
  } finally {
    await learnerContext.close();
  }
});
