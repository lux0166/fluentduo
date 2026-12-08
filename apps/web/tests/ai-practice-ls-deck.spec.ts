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
    browser.newContext({ baseURL }),
  ]);
  const [adminCtx, teacherCtx, studentCtx] = contexts;
  if (!adminCtx || !teacherCtx || !studentCtx) {
    throw new Error('Three browser contexts required');
  }

  try {
    const admin = await adminCtx.newPage();
    const teacher = await teacherCtx.newPage();
    const student = await studentCtx.newPage();

    await signIn(admin, accounts.admin);
    await signIn(teacher, accounts.teacher);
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
    const folderNav = student.getByRole('navigation', { name: 'Thẻ phân khu', exact: true });
    const skillSelector = student.getByTestId('practice-skill-selector');
    await skillSelector.getByRole('button', { name: 'Nghe', exact: true }).click();
    const creatorRegion = student.getByRole('region', {
      name: 'Tự chọn cấu hình phiên luyện tập',
      exact: true,
    });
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

    // Answer all 4 Listening MCQ questions with option B (mixed/wrong answers -> anti-cheat keeps transcript locked until complete)
    const fieldsets = listeningWs.locator('fieldset');
    const qCount = await fieldsets.count();
    expect(qCount).toBe(4);
    for (let i = 0; i < qCount; i += 1) {
      await fieldsets.nth(i).locator('label.practice-option-label').nth(1).click();
    }
    await listeningWs.getByRole('button', { name: /Nộp bài Nghe \(lượt 1\/3/ }).click();

    // Post-Attempt-1 with wrong answers: score summary visible, audio play count & speed stay intact, transcript stays hidden while in_progress!
    await expect(
      listeningWs.getByRole('region', { name: 'Kết quả lượt làm bài Nghe', exact: true }),
    ).toContainText('câu đúng');
    await expect(listeningWs).toContainText('Đã phát: 1 lần');
    await expect(
      listeningWs.getByRole('button', { name: '0.85x (Chậm rõ)', exact: true }),
    ).toHaveClass(/active-speed/);
    await expect(student.getByTestId('listening-transcript-revealed')).toHaveCount(0);

    // Complete session -> unlocks full transcript & answer keys cleanly!
    await listeningWs
      .getByRole('button', { name: 'Hoàn thành & mở khóa transcript/đáp án', exact: true })
      .click();
    await expect(student.getByTestId('listening-transcript-revealed')).toBeVisible();
    await expect(student.getByTestId('listening-transcript-revealed')).toContainText(
      '42 participants have signed up so far',
    );

    // 3. Student creates a Speaking practice session -> verifies 3/4 criteria & omitted Pronunciation card
    await skillSelector.getByRole('button', { name: 'Nói', exact: true }).click();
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
    await expect(student.getByTestId('speaking-omitted-criterion')).not.toContainText(
      'pronunciation_intelligibility',
    );

    // 4. Student switches to dedicated Ôn tập tab and interacts with the FSRS Spaced-Repetition Deck synced from the speaking attempt error
    await folderNav.getByRole('link', { name: 'Ôn tập', exact: true }).click();
    const reviewDeck = student.getByTestId('practice-review-deck');
    await expect(reviewDeck).toBeVisible();
    await reviewDeck.getByRole('button', { name: 'Đồng bộ thẻ', exact: true }).click();

    const firstCard = reviewDeck.getByTestId('fsrs-focus-card').first();
    await expect(firstCard).toBeVisible();
    await expect(firstCard).toContainText('Mức 1/5');

    await firstCard.getByRole('button', { name: 'Lật xem đáp án', exact: true }).click();
    await expect(firstCard.getByTestId('fsrs-card-back')).toBeVisible();

    await firstCard.getByRole('button', { name: /3 · Tốt/ }).click();
    await expect(reviewDeck).toContainText('Mức 1 → 2');

    // 5. Book & complete a lesson with structured error_items -> student uses LessonDetail CTA -> teacher sees recent_practice_summary in TeachingContext
    const payRes = await write(admin, '/payment-records', {
      enrollment_id: enrollment.id,
      amount_vnd: 3200000,
      credit_units: 8,
      method: 'cash',
      reference: 'PAY-LS-' + randomUUID().slice(0, 8),
    });
    expect(payRes.status()).toBe(201);
    const payment = (await payRes.json()) as { id: string; version: number };
    expect(
      (
        await write(admin, `/payment-records/${payment.id}/confirmations`, {
          version: payment.version,
          reason: 'Confirmed cash payment',
        })
      ).status(),
    ).toBe(200);

    const slotStart = now + 4 * 3_600_000;
    const slotEnd = slotStart + 2 * 3_600_000;
    const availRes = await write(teacher, '/teacher-availabilities', {
      teacher_id: accounts.teacher.id,
      starts_at: new Date(slotStart).toISOString(),
      ends_at: new Date(slotEnd).toISOString(),
    });
    expect(availRes.status()).toBe(201);
    const availability = (await availRes.json()) as { id: string };

    const lessonRes = await write(student, '/lessons', {
      enrollment_id: enrollment.id,
      availability_id: availability.id,
      starts_at: new Date(slotStart).toISOString(),
    });
    expect(lessonRes.status()).toBe(201);
    const lesson = (await lessonRes.json()) as { id: string; version: number };

    await clock(slotStart + 3_700_000);
    expect(
      (
        await write(teacher, `/lessons/${lesson.id}/completions`, {
          attendance: 'attended',
          summary: 'Reviewed speaking fluency and workplace email phrasing',
          version: lesson.version,
        })
      ).status(),
    ).toBe(200);

    expect(
      (
        await write(
          teacher,
          `/lessons/${lesson.id}/notes`,
          {
            version: 1,
            summary: 'Reviewed speaking fluency and workplace email phrasing',
            strengths: 'Good effort',
            improvements: 'Avoid missing articles',
            error_items: [
              {
                category: 'grammar',
                learner_expression: 'I sent report yesterday',
                corrected_expression: 'I sent the report yesterday',
                explanation: 'Use definite article before specific countable noun.',
              },
            ],
            takeaways: [
              {
                phrase: 'follow up on action items',
                usage_note: 'Used when checking progress after a meeting.',
              },
            ],
          },
          'PUT',
        )
      ).status(),
    ).toBe(200);

    // Student visits LessonDetail (/student/lich-hoc/:id) and clicks contextual error-drill CTA
    await student.goto(`/student/lich-hoc/${lesson.id}?ho-so=${enrollment.id}`);
    const lessonCta = student.getByTestId('lesson-detail-ai-practice-cta');
    await expect(lessonCta).toBeVisible();
    await lessonCta
      .getByRole('link', { name: 'Tự luyện lỗi buổi học với AI', exact: true })
      .click();
    await expect(student).toHaveURL(/\/student\/tu-luyen.*loi-buoi-hoc=/);

    // Teacher opens /teacher/buoi-hoc/:id and inspects "Tóm tắt tự luyện AI của học viên" in TeachingContext
    await teacher.goto(`/teacher/buoi-hoc/${lesson.id}`);
    const practiceSummaryDetails = teacher.getByTestId('teaching-context-practice-summary');
    await expect(practiceSummaryDetails).toBeVisible();
    await practiceSummaryDetails.locator('summary').click();
    await expect(practiceSummaryDetails).toContainText('Tổng số phiên tự luyện:');
    await expect(practiceSummaryDetails).toContainText('Nghe:');
    await expect(practiceSummaryDetails).toContainText('Nói:');
    await expect(teacher.getByTestId('teaching-context-recent-sessions')).toBeVisible();
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
