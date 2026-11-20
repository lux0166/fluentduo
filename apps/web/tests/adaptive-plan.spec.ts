import { writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Lesson, Plan } from '../src/api';
import { dateKey, shiftDay } from '../src/dates';
import { learningFixture, required, signIn, write } from './learning-fixture';

let fixture: Awaited<ReturnType<typeof learningFixture>>;
let baseTime: number;
const starts = () => new Date(baseTime + 3 * 3_600_000).toISOString();
const ends = () => new Date(baseTime + 4 * 3_600_000).toISOString();

async function setClock(time: number) {
  const path = resolve(required('FLUENTDUO_QA_CLOCK'));
  if (
    dirname(path) !== resolve(import.meta.dirname, '../../../.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated QA clock required');
  await writeFile(path, new Date(time).toISOString());
}

test.beforeEach(async ({ browser, baseURL }) => {
  baseTime = Math.floor(Date.now() / 60_000) * 60_000;
  await setClock(baseTime);
  fixture = await learningFixture(browser, baseURL);
});

test('multi-mode adaptive plans: skill_gap suggestion and splitting, prior_completed_count, accelerated clamping, and responsive UI', async ({
  browser,
}) => {
  const adminContext = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  const teacherContext = await browser.newContext({
    baseURL: required('APP_ORIGIN'),
    reducedMotion: 'reduce',
  });
  const studentContext = await browser.newContext({
    baseURL: required('APP_ORIGIN'),
    reducedMotion: 'reduce',
  });
  try {
    const [admin, teacher, student] = await Promise.all([
      adminContext.newPage(),
      teacherContext.newPage(),
      studentContext.newPage(),
    ]);
    await signIn(admin, fixture.admin);
    await signIn(teacher, fixture.teacher);
    await signIn(student, fixture.student);

    // Provision 1 lesson + publish a 3-stage plan
    const payment = await write(admin, '/payment-records', {
      enrollment_id: fixture.enrollmentId,
      amount_vnd: 600000,
      credit_units: 2,
      method: 'cash',
      reference: crypto.randomUUID(),
    });
    expect(payment.status()).toBe(201);
    const paid = (await payment.json()) as { id: string; version: number };
    expect(
      (
        await write(admin, '/payment-records/' + paid.id + '/confirmations', {
          version: paid.version,
          reason: 'Đã nhận học phí.',
        })
      ).status(),
    ).toBe(200);
    const availability = await write(admin, '/teacher-availabilities', {
      teacher_id: fixture.teacher.id,
      starts_at: starts(),
      ends_at: ends(),
    });
    expect(availability.status()).toBe(201);
    const booked = await write(admin, '/lessons', {
      enrollment_id: fixture.enrollmentId,
      availability_id: ((await availability.json()) as { id: string }).id,
      starts_at: starts(),
    });
    expect(booked.status()).toBe(201);
    const lesson = (await booked.json()) as Lesson;

    const today = dateKey(new Date(baseTime));
    const planResp = await write(
      teacher,
      '/enrollments/' + fixture.enrollmentId + '/learning-plans',
      {
        goal: 'Thuyết trình sản phẩm bằng tiếng Anh',
        base_plan_id: null,
        base_version: 0,
        items: [
          {
            skill: 'listening',
            objective: 'Nghe hiểu câu hỏi phản biện',
            target_score: 75,
            target_date: shiftDay(today, 2),
          },
          {
            skill: 'speaking',
            objective: 'Trình bày cấu trúc giải pháp',
            target_score: 95,
            target_date: shiftDay(today, 6),
          },
          {
            skill: 'writing',
            objective: 'Viết bản tóm tắt quyết định',
            target_score: 80,
            target_date: shiftDay(today, 14),
          },
        ],
      },
    );
    expect(planResp.status()).toBe(201);
    const draft1 = (await planResp.json()) as Plan;
    expect(
      (
        await write(teacher, '/learning-plans/' + draft1.id + '/publications', {
          version: draft1.version,
        })
      ).status(),
    ).toBe(200);

    const [listeningItem, speakingItem] = draft1.items;
    if (!listeningItem || !speakingItem) throw new Error('Expected plan items');

    // Complete stage 1, record needs_practice evidence on stage 2 after completing lesson
    expect(
      (
        await write(
          teacher,
          '/learning-plans/' + draft1.id + '/stage-progress/' + listeningItem.id,
          { version: 0, status: 'completed', reason: 'Đã đạt mục tiêu nghe.' },
          'PUT',
        )
      ).status(),
    ).toBe(200);
    const goalLinksResp = await write(
      teacher,
      '/lessons/' + lesson.id + '/learning-goals',
      { version: lesson.version, item_ids: [speakingItem.id] },
      'PUT',
    );
    expect(goalLinksResp.status()).toBe(200);
    const linked = (await goalLinksResp.json()) as { version: number };
    await setClock(baseTime + 4 * 3_600_000 + 60_000);
    expect(
      (
        await write(teacher, '/lessons/' + lesson.id + '/completions', {
          attendance: 'attended',
          summary: 'Cần tách nhỏ mục tiêu nói.',
          version: linked.version,
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await write(teacher, '/learning-plan-items/' + speakingItem.id + '/evidence', {
          source_kind: 'lesson',
          source_id: lesson.id,
          source_version: 1,
          attainment: 'needs_practice',
          comment: 'Cần chia nhỏ cấu trúc nói thành các bước nhỏ.',
        })
      ).status(),
    ).toBe(201);

    await teacher.emulateMedia({ reducedMotion: 'reduce' });
    await teacher.goto('/teacher/hoc-vien?ho-so=' + fixture.enrollmentId);
    const overview = teacher.getByRole('region', { name: 'Tiến độ lộ trình', exact: true });
    await expect(overview).toContainText('Gợi ý điều chỉnh: Bù lỗ hổng kỹ năng');

    // Open multi-mode adaptation dialog and verify pre-selected skill_gap + responsive widths
    const multiBtn = teacher.getByRole('button', { name: 'Điều chỉnh đa chế độ', exact: true });
    await expect(multiBtn).toBeVisible();
    expect(await multiBtn.evaluate((n) => getComputedStyle(n).transitionDuration)).toBe('0s');
    await multiBtn.click();

    const dialog = teacher.getByRole('dialog', {
      name: 'Điều chỉnh lộ trình đa chế độ',
      exact: true,
    });
    await expect(dialog.getByLabel('Chế độ điều chỉnh', { exact: true })).toBeFocused();
    await expect(dialog.getByLabel('Chế độ điều chỉnh', { exact: true })).toHaveValue('skill_gap');

    // Verify 320px and 1440px horizontal fit inside modal before submitting
    for (const width of [320, 1440]) {
      await teacher.setViewportSize({ width, height: width <= 390 ? 844 : 1024 });
      expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    }

    await dialog.getByLabel('Mục tiêu cần tách nhỏ', { exact: true }).selectOption(speakingItem.id);
    await dialog.getByLabel('Nội dung bước bù 1', { exact: true }).fill('Mở bài bằng vấn đề chính');
    await dialog
      .getByLabel('Nội dung bước bù 2', { exact: true })
      .fill('Trình bày hai phương án đối chiếu');
    await dialog.getByLabel('Dời các mục tiêu phía sau (ngày, 0–180)', { exact: true }).fill('3');
    await dialog
      .getByLabel('Lý do điều chỉnh', { exact: true })
      .fill('Tách mục tiêu nói theo bằng chứng cần luyện thêm.');
    const preview = dialog.getByRole('region', { name: 'Xem trước ngày dự kiến', exact: true });
    await expect(preview).toContainText('Mở bài bằng vấn đề chính');
    await expect(preview).toContainText('Trình bày hai phương án đối chiếu');
    await dialog.getByRole('button', { name: 'Tạo bản nháp điều chỉnh', exact: true }).click();
    await expect(dialog).not.toBeVisible();

    // Publish the adapted skill_gap draft and verify prior_completed_count = 1 in UI & student view
    await teacher.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
    await teacher
      .getByRole('dialog', { name: 'Công bố lộ trình', exact: true })
      .getByRole('button', { name: 'Công bố lộ trình', exact: true })
      .click();
    await expect(overview).toContainText(
      'Đã hoàn thành trước đó: 1 mục tiêu ở các phiên bản trước.',
    );

    // Check accelerated mode UI + clamped preview + 5 viewports on student page
    await teacher.getByRole('button', { name: 'Điều chỉnh đa chế độ', exact: true }).click();
    const accelDialog = teacher.getByRole('dialog', {
      name: 'Điều chỉnh lộ trình đa chế độ',
      exact: true,
    });
    await accelDialog.getByLabel('Chế độ điều chỉnh', { exact: true }).selectOption('accelerated');
    await accelDialog.getByLabel('Số ngày đẩy sớm', { exact: true }).fill('10');
    await accelDialog.getByLabel('Tăng điểm mục tiêu (0–20, tuỳ chọn)', { exact: true }).fill('10');
    await accelDialog
      .getByLabel('Lý do điều chỉnh', { exact: true })
      .fill('Đẩy nhanh mốc viết tổng kết.');
    await expect(
      accelDialog.getByRole('region', { name: 'Xem trước ngày dự kiến', exact: true }),
    ).toContainText('90');
    await accelDialog.getByRole('button', { name: 'Tạo bản nháp điều chỉnh', exact: true }).click();
    await expect(accelDialog).not.toBeVisible();

    const plans = (await (
      await teacher.request.get('/api/v1/enrollments/' + fixture.enrollmentId + '/learning-plans')
    )
      .json()
      .then((page: { items: Plan[] }) => page.items)) as Plan[];
    const accelDraft = plans[0];
    if (!accelDraft) throw new Error('Missing accelerated draft');
    expect(accelDraft.status).toBe('draft');
    expect(accelDraft.items).toHaveLength(3);
    expect(accelDraft.items[2]?.target_score).toBe(90);
    expect(accelDraft.items[2]?.target_date).toBe(shiftDay(today, 7));

    // Responsive check across all 5 viewports for student published adaptive plan
    for (const width of [1440, 1024, 768, 390, 320]) {
      await student.setViewportSize({ width, height: width <= 390 ? 844 : 1024 });
      await student.goto('/student/lo-trinh?ho-so=' + fixture.enrollmentId);
      await expect(
        student.getByRole('region', { name: 'Tiến độ lộ trình', exact: true }),
      ).toContainText('Đã hoàn thành trước đó: 1 mục tiêu ở các phiên bản trước.');
      expect(
        await student.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    }
  } finally {
    await adminContext.close();
    await teacherContext.close();
    await studentContext.close();
  }
});
