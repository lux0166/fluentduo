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

function buildBrowserTestWav(durationSeconds: number, amplitude = 8000): Buffer {
  const sampleRate = 8000;
  const numSamples = Math.round(sampleRate * durationSeconds);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude);
    buffer.writeInt16LE(sample, 44 + i * 2);
  }
  return buffer;
}

test('Tier 2 Server Audio UI wiring (provider_audio upload & Listening WAV player) and browser_only guards + Leitner easy (+2 boxes)', async ({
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

    const courseRes = await write(admin, '/courses', {
      code: 'IELTS-T2-' + randomUUID().slice(0, 6),
      title: 'IELTS Tier 2 Audio Track',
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

    const recsRes = await student.request.get(
      `${baseURL}/api/v1/ai-practice/recommendations?enrollment_id=${enrollment.id}`,
    );
    expect(recsRes.status()).toBe(200);
    const recs = (await recsRes.json()) as { audio_mode: 'browser_only' | 'provider_audio' };

    await student.goto(`/student/tu-luyen?ho-so=${enrollment.id}`);
    const folderNav = student.getByRole('navigation', { name: 'Thẻ phân khu', exact: true });
    const skillSelector = student.getByTestId('practice-skill-selector');
    const creatorRegion = student.getByRole('region', {
      name: 'Tự chọn cấu hình phiên luyện tập',
      exact: true,
    });

    if (recs.audio_mode === 'provider_audio') {
      // 1. Listening server WAV playback in browser UI
      await student.getByTestId('ai-practice-settings-btn').click();
      await expect(student.locator('body')).toContainText('Âm thanh máy chủ (4/4 tiêu chí)');
      await student.keyboard.press('Escape');
      await skillSelector.getByRole('button', { name: 'Nghe', exact: true }).click();
      await creatorRegion
        .getByRole('button', { name: 'Tạo phiên luyện tập mới', exact: true })
        .click();

      const listeningWs = student.getByTestId('practice-listening-workspace');
      await expect(listeningWs).toBeVisible();
      await expect(listeningWs).toContainText('Âm thanh máy chủ (WAV)');
      await expect(student.getByTestId('listening-transcript-revealed')).toHaveCount(0);

      await student.getByTestId('listening-play-btn').click();
      const audioEl = student.getByTestId('listening-server-audio');
      await expect(audioEl).toBeVisible();
      await expect(audioEl).toHaveAttribute('src', /^blob:/);
      await expect(listeningWs).toContainText('Thời lượng: 2s');
      await expect(student.getByTestId('listening-transcript-revealed')).toHaveCount(0);

      // 2. Speaking real multipart WAV upload (silent WAV rejected honestly; valid WAV scores 4/4 criteria)
      await skillSelector.getByRole('button', { name: 'Nói', exact: true }).click();
      await creatorRegion
        .getByRole('button', { name: 'Tạo phiên luyện tập mới', exact: true })
        .click();

      const speakingWs = student.getByTestId('practice-speaking-workspace');
      await expect(speakingWs).toBeVisible();
      await expect(student.getByTestId('speaking-audio-mode-banner')).toContainText(
        'Chấm đầy đủ 4/4 tiêu chí gồm Phát âm',
      );

      // Silent WAV shows AUDIO_SILENT error in UI
      const fileInput = student.getByTestId('speaking-audio-file-input');
      await fileInput.setInputFiles({
        name: 'silent.wav',
        mimeType: 'audio/wav',
        buffer: buildBrowserTestWav(2, 0),
      });
      await student.getByTestId('speaking-submit-btn').click();
      await expect(speakingWs).toContainText('Bản thu âm không có tín hiệu âm thanh');

      // Valid 3s WAV with EMPTY transcript uploads via multipart/form-data and scores 4/4 criteria
      await fileInput.setInputFiles({
        name: 'answer.wav',
        mimeType: 'audio/wav',
        buffer: buildBrowserTestWav(3, 8000),
      });
      await expect(student.getByTestId('speaking-recorded-audio')).toBeVisible();
      await student.getByTestId('speaking-submit-btn').click();

      const feedbackRegion = speakingWs.getByRole('region', {
        name: 'Nhận xét bài nói theo rubric',
        exact: true,
      });
      await expect(feedbackRegion).toBeVisible();
      await expect(feedbackRegion).toContainText('đã chấm 4/4 tiêu chí');
      await expect(student.getByTestId('speaking-omitted-criterion')).toHaveCount(0);
      await expect(student.getByTestId('speaking-feedback-disclaimer')).toHaveCount(0);
      await expect(student.getByTestId('speaking-transcribed-text')).toBeVisible();
      await expect(student.getByTestId('speaking-attempt-local-replay')).toBeVisible();
    } else {
      // In default browser_only mode, verify strict guards + Speaking UI hides server file upload + FSRS easy
      await skillSelector.getByRole('button', { name: 'Nói', exact: true }).click();
      await creatorRegion
        .getByRole('button', { name: 'Tạo phiên luyện tập mới', exact: true })
        .click();

      const speakingWs = student.getByTestId('practice-speaking-workspace');
      await expect(speakingWs).toBeVisible();
      await expect(student.getByTestId('speaking-partial-rubric-banner')).toBeVisible();
      await expect(student.getByTestId('speaking-audio-file-input')).toHaveCount(0);

      // Verify student & teacher audio endpoints enforce pre-upload guards over real HTTPS
      const sessionsRes = await student.request.get(
        `${baseURL}/api/v1/ai-practice/sessions?enrollment_id=${enrollment.id}`,
      );
      expect(sessionsRes.status()).toBe(200);
      const sessions = (await sessionsRes.json()) as { items: Array<{ id: string }> };
      const sessionId = sessions.items[0]?.id;
      expect(sessionId).toBeTruthy();

      const disabledAudioRes = await student.request.get(
        `${baseURL}/api/v1/ai-practice/sessions/${sessionId}/audio`,
      );
      expect(disabledAudioRes.status()).toBe(409);

      const teacherUploadRes = await write(
        teacher,
        `/ai-practice/sessions/${sessionId}/attempts/audio`,
        {},
      );
      expect(teacherUploadRes.status()).toBe(403);

      // Submit a speaking response with an error to create a Leitner card, then verify 'Rất nhớ (+2 hộp)' advances Box 1 -> Box 3
      const transcriptInput = speakingWs.getByLabel(
        'Nội dung bài nói (nhận diện giọng nói hoặc nhập văn bản)',
        { exact: true },
      );
      await transcriptInput.fill(
        'Today i talk about learning methods. It help me focus every morning when studying English.',
      );
      await speakingWs.getByTestId('speaking-submit-btn').click();
      await expect(
        speakingWs.getByRole('region', { name: 'Nhận xét bài nói theo rubric', exact: true }),
      ).toContainText('đã chấm 3/4 tiêu chí');

      await folderNav.getByRole('link', { name: 'Ôn tập', exact: true }).click();
      const reviewDeck = student.getByTestId('practice-review-deck');
      await reviewDeck.getByRole('button', { name: 'Đồng bộ thẻ', exact: true }).click();
      const firstCard = reviewDeck.getByTestId('fsrs-focus-card').first();
      await expect(firstCard).toBeVisible();
      await firstCard.getByRole('button', { name: 'Lật xem đáp án', exact: true }).click();
      await firstCard.getByRole('button', { name: /4 · Dễ/ }).click();
      await expect(reviewDeck).toContainText('Mức 1 → 3');
    }
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
