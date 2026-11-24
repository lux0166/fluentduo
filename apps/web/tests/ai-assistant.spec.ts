import { writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Assignment, Plan, Submission } from '../src/api';
import { dateKey } from '../src/dates';
import { learningFixture, required, signIn, write } from './learning-fixture';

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

async function created<T>(page: Page, path: string, body: object) {
  const response = await write(page, path, body);
  expect(response.status()).toBe(201);
  return (await response.json()) as T;
}

test('teacher uses AI assistant for assignment suggestion, writing review with quotes, draft-only plan adaptation, and student isolation', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('QA origin required');
  const now = Math.floor(Date.now() / 60000) * 60000;
  await clock(now);
  const f = await learningFixture(browser, baseURL);
  const contexts = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
  ]);
  const [teacherContext, studentContext] = contexts;
  if (!teacherContext || !studentContext) throw new Error('Two browser contexts required');

  try {
    const teacher = await teacherContext.newPage();
    const student = await studentContext.newPage();
    await signIn(teacher, f.teacher);
    await signIn(student, f.student);

    // Seed and publish initial learning plan so AI suggestions link real plan goals
    const plan = await created<Plan>(teacher, `/enrollments/${f.enrollmentId}/learning-plans`, {
      goal: 'Nâng cao kỹ năng viết lập luận tiếng Anh trong công việc',
      items: [
        {
          skill: 'writing',
          objective: 'Viết đoạn văn nêu quan điểm rõ ràng kèm ví dụ thực tế',
          target_score: 80,
          target_date: dateKey(new Date(now + 14 * 86_400_000)),
        },
      ],
      base_plan_id: null,
      base_version: 0,
    });
    expect(
      (await write(teacher, `/learning-plans/${plan.id}/publications`, { version: 1 })).status(),
    ).toBe(200);

    // 1. AI Assignment Suggestion on teacher enrollment page
    await teacher.goto(`/teacher/hoc-vien?ho-so=${f.enrollmentId}`);
    const assignRegion = teacher.getByRole('region', {
      name: 'Trợ lý AI gợi ý bài tập',
      exact: true,
    });
    await expect(assignRegion).toContainText('Chế độ mô phỏng kiểm thử');
    await assignRegion.getByLabel('Kỹ năng trọng tâm', { exact: true }).selectOption('writing');
    await assignRegion.getByRole('button', { name: 'Gợi ý bài tập bằng AI', exact: true }).click();
    await expect(
      assignRegion.getByLabel('Tên bài tập (có thể sửa trước khi giao)', { exact: true }),
    ).toBeVisible();
    await assignRegion
      .getByLabel('Tên bài tập (có thể sửa trước khi giao)', { exact: true })
      .fill('Bài viết: Làm việc nhóm từ xa');
    await assignRegion
      .getByLabel('Hạn nộp (giờ Việt Nam)', { exact: true })
      .fill(dateKey(new Date(now + 3 * 86_400_000)) + 'T18:00');
    await assignRegion
      .getByRole('button', { name: 'Phê duyệt & Giao bài tập', exact: true })
      .click();
    await expect(
      teacher.locator('.task-link').filter({ hasText: 'Bài viết: Làm việc nhóm từ xa' }),
    ).toBeVisible();

    // 2. Student submits writing and MUST NOT access AI endpoints or see AI drafts
    const assignmentsRes = await student.request.get(
      `/api/v1/assignments?enrollment_id=${f.enrollmentId}`,
    );
    const assignmentList = (await assignmentsRes.json()) as { items: Assignment[] };
    const createdAssignment = assignmentList.items.find(
      (item) => item.title === 'Bài viết: Làm việc nhóm từ xa',
    );
    expect(createdAssignment).toBeTruthy();
    const assignmentId = createdAssignment ? createdAssignment.id : '';

    const studentAiCheck = await student.request.get(
      `/api/v1/ai-jobs?enrollment_id=${f.enrollmentId}`,
    );
    expect(studentAiCheck.status()).toBe(403);

    const essay =
      'Remote teamwork allows colleagues across cities to collaborate efficiently. ' +
      'For example, shared schedules help everyone finish milestones on time.';
    await student.goto(`/student/bai-tap/${assignmentId}`);
    await expect(
      student.getByRole('region', { name: 'Trợ lý AI gợi ý chấm bài viết', exact: true }),
    ).toHaveCount(0);
    await student.getByLabel('Nội dung bài làm', { exact: true }).fill(essay);
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toBeVisible();

    // 3. Teacher opens assignment -> generates AI writing review with verbatim quotes & approves with edits
    await teacher.goto(`/teacher/hoc-vien/bai-tap/${assignmentId}?ho-so=${f.enrollmentId}`);
    const reviewRegion = teacher.getByRole('region', {
      name: 'Trợ lý AI gợi ý chấm bài viết',
      exact: true,
    });
    await expect(reviewRegion).toContainText('Chế độ mô phỏng kiểm thử');
    await reviewRegion.getByRole('button', { name: 'Tạo gợi ý chấm bài AI', exact: true }).click();
    const criteriaList = reviewRegion.getByRole('list', {
      name: 'Chi tiết tiêu chí đánh giá AI',
      exact: true,
    });
    await expect(criteriaList).toBeVisible();
    await expect(criteriaList).toContainText('Trích dẫn nguyên văn từ bài làm');

    await reviewRegion.getByLabel('Điểm cuối trước khi duyệt (0–100)', { exact: true }).fill('84');
    await reviewRegion
      .getByLabel('Nhận xét trước khi duyệt', { exact: true })
      .fill('Ý rõ ràng, có ví dụ minh họa cụ thể cho làm việc nhóm từ xa.');
    await reviewRegion.getByRole('button', { name: 'Phê duyệt & Lưu điểm', exact: true }).click();
    await expect(reviewRegion).toContainText('Đã chỉnh sửa và phê duyệt');

    const submissionAfter = (await (
      await student.request.get(`/api/v1/assignments/${assignmentId}/submission`)
    ).json()) as Submission;
    expect(submissionAfter.score).toBe(84);

    // 4. AI Plan Adaptation Suggestion creates DRAFT ONLY (student still sees only published v1)
    await teacher.goto(`/teacher/hoc-vien?ho-so=${f.enrollmentId}`);
    const planRegion = teacher.getByRole('region', {
      name: 'Trợ lý AI gợi ý điều chỉnh lộ trình',
      exact: true,
    });
    await planRegion
      .getByRole('button', { name: 'Gợi ý điều chỉnh lộ trình AI', exact: true })
      .click();
    await expect(
      planRegion.getByLabel('Mục tiêu tổng thể lộ trình (có thể chỉnh sửa)', { exact: true }),
    ).toBeVisible();
    await planRegion.getByRole('button', { name: 'Tạo bản nháp từ gợi ý AI', exact: true }).click();
    await expect(planRegion).toContainText('Đã tạo bản nháp lộ trình mới từ gợi ý AI');

    await student.goto(`/student/lo-trinh?ho-so=${f.enrollmentId}`);
    await expect(student.locator('body')).toContainText(plan.goal);

    // 5. Reject workflow modal on a fresh assignment suggestion + responsive viewport check
    await teacher.goto(`/teacher/hoc-vien?ho-so=${f.enrollmentId}`);
    await assignRegion.getByLabel('Kỹ năng trọng tâm', { exact: true }).selectOption('reading');
    await assignRegion.getByRole('button', { name: 'Gợi ý bài tập bằng AI', exact: true }).click();
    await expect(
      assignRegion.getByRole('button', { name: 'Từ chối gợi ý', exact: true }),
    ).toBeVisible();
    await assignRegion.getByRole('button', { name: 'Từ chối gợi ý', exact: true }).click();
    const rejectDialog = teacher.getByRole('dialog', { name: 'Từ chối gợi ý AI', exact: true });
    await rejectDialog
      .getByLabel('Lý do từ chối', { exact: true })
      .fill('Giáo viên sẽ tự giao bài đọc theo chủ đề tuần tới.');
    await rejectDialog.getByRole('button', { name: 'Xác nhận từ chối', exact: true }).click();
    await expect(rejectDialog).not.toBeVisible();
    await expect(assignRegion).toContainText('Đã từ chối');

    // 6. Speaking assignment supports recording HTTPS URL + hides Writing AI review panel
    const speakingRes = await write(teacher, '/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Luyện nói 60 giây',
      instructions: 'Trình bày đề xuất cải thiện quy trình nhóm.',
      focus_skill: 'speaking',
      due_at: new Date(now + 2 * 86_400_000).toISOString(),
    });
    expect(speakingRes.status()).toBe(201);
    const speakingTask = (await speakingRes.json()) as Assignment;
    await student.goto(`/student/bai-tap/${speakingTask.id}`);
    await student
      .getByLabel('Nội dung bài nói / ghi chú', { exact: true })
      .fill('I recommend holding a short ten-minute standup every Monday morning.');
    await student
      .getByLabel('Liên kết bản ghi âm (tùy chọn, HTTPS)', { exact: true })
      .fill('https://example.invalid/recordings/standup-demo.mp3');
    await student.getByRole('button', { name: 'Nộp bài', exact: true }).click();
    await expect(student.getByRole('status').filter({ hasText: 'Đã nộp bài.' })).toBeVisible();
    await teacher.goto(`/teacher/hoc-vien/bai-tap/${speakingTask.id}?ho-so=${f.enrollmentId}`);
    await expect(
      teacher.getByRole('link', { name: 'Mở liên kết bản ghi âm (tab mới)', exact: true }),
    ).toBeVisible();
    await expect(
      teacher.getByRole('region', { name: 'Trợ lý AI gợi ý chấm bài viết', exact: true }),
    ).toHaveCount(0);

    for (const width of [390, 1440]) {
      await teacher.setViewportSize({ width, height: width < 768 ? 844 : 1024 });
      expect(
        await teacher.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    }
  } finally {
    for (const context of contexts) await context.close();
  }
});
