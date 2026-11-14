import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { learningFixture, signIn, write } from './learning-fixture';

test('teaching context follows booking, handover and grading permissions across separate sessions', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Explicit QA origin required');
  const fixture = await learningFixture(browser, baseURL);
  const [adminContext, mentorContext, teacherContext, studentContext] = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
  ]);
  const contexts = [adminContext, mentorContext, teacherContext, studentContext];
  try {
    const [a, m, t, s] = await Promise.all([
      adminContext.newPage(),
      mentorContext.newPage(),
      teacherContext.newPage(),
      studentContext.newPage(),
    ]);
    await signIn(a, fixture.admin);
    await signIn(m, fixture.teacher);
    await signIn(t, fixture.outsider);
    await signIn(s, fixture.student);
    async function created(page: Page, path: string, input: object) {
      const response = await write(page, path, input);
      expect(response.status()).toBe(201);
      return (await response.json()) as { id: string; version: number };
    }
    const payment = await created(a, '/payment-records', {
      enrollment_id: fixture.enrollmentId,
      amount_vnd: 300000,
      credit_units: 3,
      method: 'cash',
      reference: crypto.randomUUID(),
    });
    expect(
      (
        await write(a, '/payment-records/' + payment.id + '/confirmations', {
          version: 1,
          reason: 'Đã nhận học phí.',
        })
      ).status(),
    ).toBe(200);
    const start = Date.now() + 48 * 3_600_000;
    const availability = await created(a, '/teacher-availabilities', {
      teacher_id: fixture.outsider.id,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(start + 3_600_000).toISOString(),
    });
    const lesson = await created(s, '/lessons', {
      enrollment_id: fixture.enrollmentId,
      availability_id: availability.id,
      starts_at: new Date(start).toISOString(),
    });
    const plan = await created(m, '/enrollments/' + fixture.enrollmentId + '/learning-plans', {
      goal: 'Trình bày ý kiến trong cuộc họp',
      base_plan_id: null,
      base_version: 0,
      items: [{ skill: 'speaking', objective: 'Nêu ý kiến và đưa dẫn chứng', target_date: null }],
    });
    expect(
      (await write(m, '/learning-plans/' + plan.id + '/publications', { version: 1 })).status(),
    ).toBe(200);
    expect(
      (
        await write(
          t,
          '/lessons/' + lesson.id + '/notes',
          {
            version: 0,
            summary: 'Luyện mở đầu cuộc họp.',
            strengths: 'Dẫn chứng rõ ràng.',
            improvements: 'Luyện cách hỏi lại.',
          },
          'PUT',
        )
      ).status(),
    ).toBe(200);
    const contextPath = '/api/v1/enrollments/' + fixture.enrollmentId + '/teaching-context';
    let failOnce = true;
    await t.route('**/teaching-context', async (route) => {
      if (failOnce) {
        failOnce = false;
        return route.abort('failed');
      }
      await route.continue();
    });
    await t.goto('/teacher/buoi-hoc/' + lesson.id);
    const panel = t.getByRole('region', { name: 'Lộ trình và kết quả học tập', exact: true });
    await expect(panel.getByRole('alert')).toBeVisible();
    await panel.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await expect(panel.getByText('Giáo viên phụ trách: Trần Lan', { exact: true })).toBeVisible();
    const disclosure = panel.locator('summary').filter({ hasText: 'Lộ trình đang học' });
    await disclosure.focus();
    await t.keyboard.press('Enter');
    await expect(panel.getByText('Nêu ý kiến và đưa dẫn chứng', { exact: true })).toBeVisible();
    await expect(
      panel.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }),
    ).toHaveCount(0);
    await t.emulateMedia({ reducedMotion: 'reduce' });
    const output = resolve(import.meta.dirname, '../../../.data/phase13-ui');
    await mkdir(output, { recursive: true });
    for (const width of [1440, 1024, 768, 390, 320]) {
      await t.setViewportSize({ width, height: 1024 });
      expect(
        await t.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      await panel.screenshot({ path: resolve(output, `teaching-context-${width}.png`) });
    }
    await m.goto(
      '/teacher/hoc-vien/lich-su?ho-so=' +
        fixture.enrollmentId +
        '&loai=lesson&noi-dung=' +
        lesson.id,
    );
    const history = m.getByRole('dialog', { name: 'Nội dung liên quan', exact: true });
    await expect(history.getByText('Luyện mở đầu cuộc họp.', { exact: true })).toBeVisible();
    await expect(history.getByRole('button', { name: 'Sửa nhận xét', exact: true })).toHaveCount(0);
    expect(
      (
        await write(
          a,
          '/enrollments/' + fixture.enrollmentId,
          { mentor_id: fixture.outsider.id, version: 1, reason: 'Chuyển giáo viên phụ trách.' },
          'PATCH',
        )
      ).status(),
    ).toBe(200);
    expect((await m.request.get(contextPath)).status()).toBe(404);
    expect((await m.request.get('/api/v1/lessons/' + lesson.id + '/notes')).status()).toBe(404);
    expect((await t.request.get(contextPath)).status()).toBe(200);
    // Restore the mentor so the substitute's temporary access can expire independently.
    expect(
      (
        await write(
          a,
          '/enrollments/' + fixture.enrollmentId,
          { mentor_id: fixture.teacher.id, version: 2, reason: 'Khôi phục phân công.' },
          'PATCH',
        )
      ).status(),
    ).toBe(200);
    const assignment = await created(t, '/assignments', {
      enrollment_id: fixture.enrollmentId,
      lesson_id: lesson.id,
      title: 'Viết phần mở đầu cuộc họp',
      instructions: 'Viết lời mở đầu và nêu mục đích cuộc họp.',
      due_at: new Date(start + 86_400_000).toISOString(),
    });
    expect(
      (
        await write(s, '/lessons/' + lesson.id + '/cancellations', {
          version: 1,
          reason: 'Đổi kế hoạch.',
          accept_late_charge: false,
        })
      ).status(),
    ).toBe(200);
    expect((await t.request.get(contextPath)).status()).toBe(404);
    expect(
      (
        await write(
          s,
          '/assignments/' + assignment.id + '/submission',
          { answer_text: 'Let us begin with the project update.', answer_url: null, version: 0 },
          'PUT',
        )
      ).status(),
    ).toBe(201);
    await t.goto('/teacher/hoc-vien/bai-tap/' + assignment.id);
    await expect(t.getByText('Giáo viên phụ trách: Trần Lan', { exact: true })).toBeVisible();
    await t.getByLabel('Điểm (0–100)', { exact: true }).fill('75');
    await t
      .getByLabel('Nhận xét', { exact: true })
      .fill('Bổ sung mục đích cuộc họp trong câu mở đầu.');
    await t.getByRole('button', { name: 'Gửi nhận xét', exact: true }).click();
    await expect(
      t.getByText('Đã lưu điểm và gửi nhận xét cho học viên.', { exact: true }),
    ).toBeVisible();
    await expect(
      t.getByText('Quyền xem hồ sơ học tập đã kết thúc.', { exact: false }),
    ).toBeVisible();
    await expect(t.getByText('Giáo viên phụ trách: Trần Lan', { exact: true })).toHaveCount(0);
    expect((await t.request.get(contextPath)).status()).toBe(404);
    expect((await t.request.get('/api/v1/assignments/' + assignment.id)).status()).toBe(200);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
