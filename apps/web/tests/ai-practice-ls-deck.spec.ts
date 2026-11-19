import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { identityFixture, required, signIn, write } from './learning-fixture';

async function clock(value: number) {
  const file = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(file) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(file))
  ) {
    throw new Error('Dedicated QA clock required');
  }
  await writeFile(file, new Date(value).toISOString());
}

test('student completes Listening session (transcript unlocked post-submit), Speaking 3/4 partial rubric session, and Leitner review deck', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const now = Math.floor(Date.now() / 60000) * 60000;
  await clock(now);

  const accounts = await identityFixture(baseURL);
  const contexts = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
  ]);
  const [adminCtx, studentCtx] = contexts;
  if (!adminCtx || !studentCtx) {
    throw new Error('Two browser contexts required');
  }

  try {
    const admin = await adminCtx.newPage();
    const student = await studentCtx.newPage();

    await signIn(admin, accounts.admin);
    await signIn(student, accounts.student);

    // 1. Admin creates a flexible IELTS course & active enrollment (immediately ready for all 4 skills)
    const courseRes = await write(admin, '/courses', {
      code: 'IELTS-LS-' + randomUUID().slice(0, 6),
      title: 'IELTS 4-Skill Self-Practice',
      package_units: 8,
      price_vnd: 3200000,
      onboarding_policy: 'flexible',
    });
    expect(courseRes.status()).toBe(201);
    const course = (await courseRes.json()) as { id: string };

    const enrollmentRes = await write(admin, '/enrollments', {
      student_id: accounts.student.id,
      mentor_id: accounts.teacher.id,
      course_id: course.id,
    });
    expect(enrollmentRes.status()).toBe(201);
    const enrollment = (await enrollmentRes.json()) as { id: string };

    // 2. Student opens /student/tu-luyen and creates a Listening practice session
    await student.goto(`/student/tu-luyen?ho-so=${enrollment.id}`);
    const creatorRegion = student.getByRole('region', {
      name: 'Tự chọn cấu hình phiên luyện tập',
      exact: true,
    });
    await creatorRegion.getByLabel('Kỹ năng', { exact: true }).selectOption('listening');
    await creatorRegion
      .getByRole('button', { name: 'Tạo phiên luyện tập mới', exact: true })
      .click();

    const listeningWs = student.getByTestId('practice-listening-workspace');
    await expect(listeningWs).toBeVisible();
    await expect(student.getByTestId('listening-audio-player')).toBeVisible();

    // Pre-submit: verbatim transcript box is NOT rendered
    await expect(student.getByTestId('listening-transcript-revealed')).toHaveCount(0);

    // Select 0.85x speed and click Play button
    await listeningWs.getByRole('button', { name: '0.85x (Chậm rõ)', exact: true }).click();
    await student.getByTestId('listening-play-btn').click();
    await expect(listeningWs).toContainText('Đã phát: 1 lần');

    // Answer all 4 Listening MCQ questions and submit
    const fieldsets = listeningWs.locator('fieldset');
    const qCount = await fieldsets.count();
    expect(qCount).toBe(4);
    for (let i = 0; i < qCount; i += 1) {
      await fieldsets.nth(i).locator('label.practice-option-label').first().click();
    }
    await listeningWs.getByRole('button', { name: /Nộp bài Nghe \(lượt 1\/3/ }).click();

    // Post-submit: score summary and full transcript are unlocked!
    await expect(
      listeningWs.getByRole('region', { name: 'Kết quả lượt làm bài Nghe', exact: true }),
    ).toContainText('câu đúng');
    await expect(student.getByTestId('listening-transcript-revealed')).toBeVisible();
    await expect(student.getByTestId('listening-transcript-revealed')).toContainText(
      '42 participants have signed up so far',
    );

    // 3. Student creates a Speaking practice session -> verifies 3/4 criteria & omitted Pronunciation card
    await creatorRegion.getByLabel('Kỹ năng', { exact: true }).selectOption('speaking');
    await creatorRegion
      .getByRole('button', { name: 'Tạo phiên luyện tập mới', exact: true })
      .click();

    const speakingWs = student.getByTestId('practice-speaking-workspace');
    await expect(speakingWs).toBeVisible();
    await expect(student.getByTestId('speaking-partial-rubric-banner')).toContainText(
      'Chế độ chấm 3/4 tiêu chí Nói',
    );

    // Start prep countdown timer
    await speakingWs.getByRole('button', { name: /Bấm giờ chuẩn bị/ }).click();
    await expect(student.getByTestId('speaking-countdown-pill')).toBeVisible();

    // Enter speaking response (with a small grammar mistake to also trigger a Leitner review card)
    const transcriptInput = speakingWs.getByLabel(
      'Nội dung bài nói (nhận diện giọng nói hoặc nhập văn bản)',
      { exact: true },
    );
    await transcriptInput.fill(
      'Today i want to talk about time blocking. It helps me study faster. For example, I turn off chat notifications every morning while reviewing my notes.',
    );
    await speakingWs.getByRole('button', { name: 'Nộp bài Nói (lượt 1/3)', exact: true }).click();

    const speakingFeedbackRegion = speakingWs.getByRole('region', {
      name: 'Nhận xét bài nói theo rubric',
      exact: true,
    });
    await expect(speakingFeedbackRegion).toBeVisible();
    await expect(speakingFeedbackRegion).toContainText('đã chấm 3/4 tiêu chí');
    await expect(student.getByTestId('speaking-feedback-disclaimer')).toContainText(
      'Tiêu chí Phát âm (Pronunciation) chưa được chấm',
    );
    await expect(student.getByTestId('speaking-omitted-criterion')).toContainText(
      'Chưa chấm ở chế độ văn bản/trình duyệt',
    );

    // 4. Student interacts with the Leitner Spaced-Repetition Deck synced from the speaking attempt error
    const reviewDeck = student.getByTestId('practice-review-deck');
    await expect(reviewDeck).toBeVisible();
    await reviewDeck.getByRole('button', { name: 'Đồng bộ thẻ', exact: true }).click();

    const firstCard = reviewDeck.getByTestId('leitner-review-card').first();
    await expect(firstCard).toBeVisible();
    await expect(firstCard).toContainText('Hộp 1/5');

    await firstCard.getByRole('button', { name: 'Lật xem đáp án', exact: true }).click();
    await expect(firstCard.getByTestId('leitner-card-back')).toBeVisible();

    await firstCard.getByRole('button', { name: 'Đã nhớ (Tăng hộp)', exact: true }).click();
    await expect(reviewDeck).toContainText('Hộp 1 → Hộp 2');
    await expect(firstCard).toContainText('Hộp 2/5');
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
