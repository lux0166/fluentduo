import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Plan } from '../src/api';
import { advanceQaClock, learningFixture, required, signIn, write } from './learning-fixture';

let teacher: { id: string; email: string };
let student: { id: string; email: string };
let enrollmentId = '';

interface RubricDto {
  version: string;
  criteria: { id: string; skill: string; task_code: string; title: string }[];
}

test.beforeEach(async ({ browser, baseURL }) => {
  ({ teacher, student, enrollmentId } = await learningFixture(browser, baseURL));
});

async function fetchRubrics(page: Page): Promise<RubricDto[]> {
  const res = await page.request.get('/api/v1/rubrics');
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { items: RubricDto[] };
  return body.items;
}

test('teacher grades IELTS Academic with Writing Task 2 criteria, student sees Band scale without /100, and progress isolates rubrics', async ({
  page,
  browser,
}) => {
  await signIn(page, teacher);
  const rubrics = await fetchRubrics(page);
  const ielts = rubrics.find((item) => item.version === 'ielts-academic-v1');
  const general = rubrics.find((item) => item.version === 'general-comm-v1');
  if (!ielts || !general) throw new Error('Missing seeded rubrics');

  await page.goto('/teacher/danh-gia?ho-so=' + enrollmentId);
  await page.getByRole('button', { name: 'Thêm đánh giá', exact: true }).click();
  await page.getByLabel('Bộ tiêu chí đánh giá', { exact: true }).selectOption('ielts-academic-v1');

  await expect(
    page.getByText(
      'Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính thức.',
      { exact: true },
    ),
  ).toBeVisible();

  // Switch Writing task between Task 1 and Task 2
  const writingTask = page.getByLabel('Dạng bài Viết', { exact: true });
  await writingTask.selectOption('ielts_writing_task1');
  await expect(page.getByLabel('Task Achievement', { exact: true })).toBeVisible();
  await writingTask.selectOption('ielts_writing_task2');
  await expect(page.getByLabel('Task Response', { exact: true })).toBeVisible();

  // Fill all 4 skills' criteria for IELTS (L=5.5, S=6, R=5.5, W=[6,6.5,7,6.5] -> 6.5)
  for (const crit of ielts.criteria.filter((c) => c.task_code === 'ielts_listening_academic')) {
    await page.locator('#assessment-criterion-score-' + crit.id).fill('5,5');
  }
  for (const crit of ielts.criteria.filter((c) => c.task_code === 'ielts_speaking_full')) {
    await page.locator('#assessment-criterion-score-' + crit.id).fill('6');
  }
  for (const crit of ielts.criteria.filter((c) => c.task_code === 'ielts_reading_academic')) {
    await page.locator('#assessment-criterion-score-' + crit.id).fill('5.5');
  }
  const wTask2 = ielts.criteria.filter((c) => c.task_code === 'ielts_writing_task2');
  const wScores = ['6', '6,5', '7', '6.5'];
  for (const [idx, crit] of wTask2.entries()) {
    await page.locator('#assessment-criterion-score-' + crit.id).fill(wScores[idx] ?? '6');
  }

  const writingFieldset = page.locator('fieldset', { hasText: 'Viết' });
  await expect(writingFieldset.getByText('Band 6,5/9', { exact: true })).toBeVisible();

  await page.getByLabel('Nhận xét chung', { exact: true }).fill('Bài luận Task 2 mạch lạc.');
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp.' })).toBeVisible();

  await page.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Công bố đánh giá', exact: true });
  await dialog.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  await expect(dialog).not.toBeVisible();

  // Publish a general-comm-v1 assessment and an internal-v1 assessment earlier, then a second IELTS assessment latest
  await advanceQaClock(1000);
  const internalCreated = await write(page, '/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: [
      { skill: 'listening', score: 40, rationale: '' },
      { skill: 'speaking', score: 40, rationale: '' },
      { skill: 'reading', score: 40, rationale: '' },
      { skill: 'writing', score: 40, rationale: '' },
    ],
    comment: 'Điểm nội bộ trước đó.',
  });
  expect(internalCreated.status()).toBe(201);
  const internalBody = (await internalCreated.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/assessments/' + internalBody.id + '/publications', {
        version: internalBody.version,
      })
    ).status(),
  ).toBe(200);

  await advanceQaClock(1000);
  const generalCreated = await write(page, '/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'general-comm-v1',
    scores: [],
    criterion_scores: ['listening', 'speaking', 'reading', 'writing'].flatMap((skill) =>
      general.criteria
        .filter((c) => c.skill === skill)
        .map((c, idx) => ({
          criterion_id: c.id,
          score: idx === 3 ? 76 : idx === 0 ? 70 : idx === 1 ? 75 : 80,
          rationale: '',
        })),
    ),
    comment: 'Đánh giá giao tiếp tổng quát.',
  });
  expect(generalCreated.status()).toBe(201);
  const generalBody = (await generalCreated.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/assessments/' + generalBody.id + '/publications', {
        version: generalBody.version,
      })
    ).status(),
  ).toBe(200);

  await advanceQaClock(1000);
  const ieltsSecond = await write(page, '/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'ielts-academic-v1',
    scores: [],
    criterion_scores: [
      ...ielts.criteria
        .filter((c) => c.task_code === 'ielts_listening_academic')
        .map((c) => ({ criterion_id: c.id, score: 7, rationale: '' })),
      ...ielts.criteria
        .filter((c) => c.task_code === 'ielts_speaking_full')
        .map((c) => ({ criterion_id: c.id, score: 6.5, rationale: '' })),
      ...ielts.criteria
        .filter((c) => c.task_code === 'ielts_reading_academic')
        .map((c) => ({ criterion_id: c.id, score: 7, rationale: '' })),
      ...wTask2.map((c) => ({ criterion_id: c.id, score: 7.5, rationale: '' })),
    ],
    comment: 'Tiến bộ rõ sau 4 tuần.',
  });
  expect(ieltsSecond.status()).toBe(201);
  const ieltsSecondBody = (await ieltsSecond.json()) as { id: string; version: number };
  expect(
    (
      await write(page, '/assessments/' + ieltsSecondBody.id + '/publications', {
        version: ieltsSecondBody.version,
      })
    ).status(),
  ).toBe(200);

  // Student verifies IELTS view & cross-rubric progress isolation
  const context = await browser.newContext({ baseURL: required('APP_ORIGIN') });
  try {
    const learner = await context.newPage();
    await signIn(learner, student);
    await learner.goto('/student/nang-luc?ho-so=' + enrollmentId);
    await expect(learner.getByText('IELTS Academic v1 · 0–9 band', { exact: true })).toBeVisible();
    await expect(learner.locator('.assessment-point').first()).toHaveText('Band 7/9');
    await expect(learner.locator('.assessment-result')).not.toContainText('/100');
    await expect(
      learner.getByRole('region', { name: 'Chi tiết tiêu chí chấm điểm', exact: true }),
    ).toBeVisible();

    await learner.goto('/student/tien-bo?ho-so=' + enrollmentId);
    await expect(learner.getByLabel('Bộ tiêu chí so sánh', { exact: true })).toHaveValue(
      'ielts-academic-v1',
    );
    await expect(learner.getByText('Tăng 1,5 band', { exact: true }).first()).toBeVisible();
    await expect(learner.locator('.learning-comparison')).not.toContainText('/100');

    await learner
      .getByLabel('Bộ tiêu chí so sánh', { exact: true })
      .selectOption('general-comm-v1');
    await expect(
      learner.locator('.learning-comparison p', {
        hasText: 'General Communication v1 · 0–100 điểm',
      }),
    ).toBeVisible();
    await expect(learner.getByText('75/100', { exact: true }).first()).toBeVisible();
    await expect(
      learner.getByText(
        'Mới có một lần đánh giá. Cần thêm một lần đánh giá được công bố để so sánh.',
        { exact: true },
      ),
    ).toBeVisible();

    for (const width of [1440, 390, 320]) {
      await learner.setViewportSize({ width, height: 844 });
      expect(
        await learner.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    }
  } finally {
    await context.close();
  }
});

test('goal completion requires qualifying evidence across lineage and shows Vietnamese error on 409', async ({
  page,
}) => {
  await signIn(page, teacher);
  await page.goto('/teacher/hoc-vien?ho-so=' + enrollmentId);
  await page.getByRole('button', { name: 'Tạo lộ trình', exact: true }).click();
  await page
    .getByLabel('Mục tiêu lộ trình', { exact: true })
    .fill('Hoàn thiện kỹ năng viết Task 2');

  const itemGroup = page.getByRole('group', { name: 'Nội dung 1', exact: true });
  await itemGroup.getByLabel('Kỹ năng', { exact: true }).selectOption('writing');
  await itemGroup
    .getByLabel('Mục tiêu nội dung', { exact: true })
    .fill('Viết mở bài và lập luận rõ ràng');
  await itemGroup.getByLabel('Số bằng chứng tối thiểu (không bắt buộc)', { exact: true }).fill('2');
  await itemGroup.getByLabel('Mức đạt yêu cầu', { exact: true }).selectOption('independent');

  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp lộ trình.' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  const publishDialog = page.getByRole('dialog', { name: 'Công bố lộ trình', exact: true });
  await publishDialog.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  await expect(publishDialog).not.toBeVisible();

  const firstItem = page.getByRole('listitem', { name: 'Mục tiêu 1', exact: true });
  await expect(
    firstItem.getByText('Bằng chứng: 0/2 (Tự thực hiện)', { exact: true }),
  ).toBeVisible();
  await expect(firstItem.getByText('Cần thêm 2 bằng chứng', { exact: true })).toBeVisible();

  // Attempt premature completion -> blocked with Vietnamese GOAL_EVIDENCE_REQUIRED message
  await firstItem.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }).click();
  const stageModal = page.getByRole('dialog', {
    name: 'Cập nhật trạng thái mục tiêu',
    exact: true,
  });
  await stageModal.getByLabel('Trạng thái', { exact: true }).selectOption('completed');
  await stageModal
    .getByLabel('Lý do cập nhật', { exact: true })
    .fill('Thử hoàn thành khi chưa đủ bằng chứng.');
  await stageModal.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await expect(
    stageModal.getByText(
      'Chưa đủ bằng chứng đạt yêu cầu để hoàn thành mục tiêu này. Hãy ghi thêm bằng chứng đạt mức yêu cầu trước khi đánh dấu Đã hoàn thành.',
      { exact: true },
    ),
  ).toBeVisible();
  await stageModal.getByRole('button', { name: 'Về lộ trình', exact: true }).click();

  // Record 2 independent assessments and link them as evidence for the goal item
  const plansRes = await page.request.get(
    '/api/v1/enrollments/' + enrollmentId + '/learning-plans',
  );
  const plans = (await plansRes.json()) as { items: Plan[] };
  const currentPlan = plans.items[0];
  const itemId = currentPlan?.items[0]?.id;
  if (!currentPlan || !itemId) throw new Error('Missing plan item');

  for (const [idx, score] of [65, 78].entries()) {
    if (idx > 0) await advanceQaClock(1000);
    const asmtRes = await write(page, '/assessments', {
      enrollment_id: enrollmentId,
      rubric_version: 'internal-v1',
      scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
        skill,
        score,
        rationale: 'Evidence run ' + (idx + 1),
      })),
      comment: 'Writing evidence #' + (idx + 1),
    });
    expect(asmtRes.status()).toBe(201);
    const asmt = (await asmtRes.json()) as { id: string; version: number };
    expect(
      (
        await write(page, '/assessments/' + asmt.id + '/publications', { version: asmt.version })
      ).status(),
    ).toBe(200);
    const evRes = await write(page, '/learning-plan-items/' + itemId + '/evidence', {
      source_kind: 'assessment',
      source_id: asmt.id,
      source_version: asmt.version + 1,
      attainment: 'independent',
      comment: 'Independent writing evidence #' + (idx + 1),
    });
    expect(evRes.status()).toBe(201);
  }

  // Clone/create new revision and confirm goal_requirement is preserved
  await page.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
  const clonedGroup = page.getByRole('group', { name: 'Nội dung 1', exact: true });
  await expect(
    clonedGroup.getByLabel('Số bằng chứng tối thiểu (không bắt buộc)', { exact: true }),
  ).toHaveValue('2');
  await expect(clonedGroup.getByLabel('Mức đạt yêu cầu', { exact: true })).toHaveValue(
    'independent',
  );
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  await page.getByRole('button', { name: 'Công bố lộ trình', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Công bố lộ trình', exact: true })
    .getByRole('button', { name: 'Công bố lộ trình', exact: true })
    .click();

  await expect(
    firstItem.getByText('Bằng chứng: 2/2 (Tự thực hiện)', { exact: true }),
  ).toBeVisible();
  await expect(firstItem.getByText('Đủ điều kiện hoàn thành', { exact: true })).toBeVisible();

  await firstItem.getByRole('button', { name: 'Cập nhật trạng thái', exact: true }).click();
  await stageModal.getByLabel('Trạng thái', { exact: true }).selectOption('completed');
  await stageModal
    .getByLabel('Lý do cập nhật', { exact: true })
    .fill('Đã đủ 2 bằng chứng tự thực hiện qua chuỗi mục tiêu.');
  await stageModal.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click();
  await expect(stageModal).not.toBeVisible();
  await expect(firstItem.getByText('Đã hoàn thành', { exact: true })).toBeVisible();
});
