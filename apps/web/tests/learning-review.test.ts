import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ids, operationsApi } from './helpers/operations-api';

const planId = '81000000-0000-4000-8000-000000000001';
const criterionId = '82000000-0000-4000-8000-000000000001';
const practiceId = '83000000-0000-4000-8000-000000000001';
const assignmentIds = Array.from(
  { length: 5 },
  (_, i) => `84000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
);
const secondEnrollment = '20000000-0000-4000-8000-000000000002';
function payload(enrollmentId: string = ids.enrollment, populated = false) {
  return {
    enrollment_id: enrollmentId,
    as_of: '2026-10-31T12:00:00Z',
    policy_version: 'learning-review-v1',
    plan: populated ? { id: planId, goal: 'Phỏng vấn thực tập', revision: 2, version: 3 } : null,
    progress: {
      enrollment_id: enrollmentId,
      rubric_version: 'internal-v1',
      baseline: populated
        ? { id: criterionId, assessed_at: '2026-10-01T12:00:00Z', scores: [] }
        : null,
      latest: populated
        ? { id: practiceId, assessed_at: '2026-10-30T12:00:00Z', scores: [] }
        : null,
      comparison_available: populated,
      skills: ['listening', 'speaking', 'reading', 'writing'].map((skill, i) => ({
        skill,
        baseline: populated ? 45 : null,
        latest: populated ? (i === 0 ? 0 : 50) : null,
        delta: populated ? (i === 0 ? -45 : 5) : null,
      })),
      lessons: { completed: 2, no_show: 0, cancelled: 0, scheduled: 1 },
      assignments: { assigned: 8, submitted: 1, reviewed: 0 },
    },
    stages: null,
    criteria_summary: {
      total: populated ? 2 : 0,
      not_observed: populated ? 1 : 0,
      needs_practice: 0,
      with_support: 0,
      independent: populated ? 1 : 0,
      confirmed: 0,
      ready_for_review: populated ? 1 : 0,
      stale: 0,
    },
    workload: {
      overdue_assignments: populated ? 8 : 0,
      awaiting_review: populated ? 1 : 0,
      due_reviews: populated ? 1 : 0,
    },
    attention: populated
      ? [
          { code: 'overdue_assignments', count: 8, resource_ids: assignmentIds },
          { code: 'reviews_due', count: 1, resource_ids: [practiceId] },
          { code: 'awaiting_review', count: 1, resource_ids: [assignmentIds[0]] },
          { code: 'criteria_ready', count: 1, resource_ids: [criterionId] },
          { code: 'skill_score_declined', count: 1, resource_ids: [] },
        ]
      : [
          { code: 'plan_not_published', count: 1, resource_ids: [] },
          { code: 'assessment_baseline_missing', count: 1, resource_ids: [] },
        ],
  };
}
async function fixture(
  page: Page,
  handle: (enrollmentId: string) => { body?: unknown; status?: number },
  mentor = false,
) {
  const api = await operationsApi(page, mentor ? 'teacher' : 'student', (call) =>
    call.path.endsWith('/learning-review') ? handle(call.path.split('/')[2] ?? '') : undefined,
  );
  await page.route(/\/src\/main\.tsx(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'import "/tests/fixtures/learning-review-harness.tsx";',
    }),
  );
  await page.goto(`/?mentor=${mentor ? '1' : '0'}`);
  await expect(page.getByText('Dữ liệu mẫu kiểm thử HTTP', { exact: true })).toBeVisible();
  return api;
}
test('HTTP fixture: review is lazy and missing evidence never becomes a score or a mastery claim', async ({
  page,
}) => {
  const api = await fixture(page, (id) => ({ body: payload(id) }));
  expect(api.calls).toEqual([]);
  await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Rà soát việc học', exact: true });
  await expect(
    panel.getByText('Chưa có đánh giá đầu vào được công bố', { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText('Chưa có dữ liệu để kết luận mức tiến bộ.', { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText('Chưa có tiêu chí được công bố để rà soát.', { exact: true }),
  ).toBeVisible();
  await expect(panel.getByText('0/100', { exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /Lưu|Xác nhận/ })).toHaveCount(0);
  expect(api.calls.every((c) => c.method === 'GET' && c.path.endsWith('/learning-review'))).toBe(
    true,
  );
  expect(api.calls.some((c) => c.path.includes('history') || c.path.includes('audit'))).toBe(false);
  expect(api.unexpected).toEqual([]);
});
test('HTTP fixture: review explains counts, keeps zero scores and links approved resource identities', async ({
  page,
}) => {
  const api = await fixture(page, (id) => ({ body: payload(id, true) }));
  await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Rà soát việc học', exact: true });
  await expect(
    panel.getByText('Mentor đã xác nhận đạt: 0/2 tiêu chí', { exact: true }),
  ).toBeVisible();
  await expect(
    panel
      .locator('[data-attention-code="criteria_ready"]')
      .getByText('Tiêu chí sẵn sàng để mentor xem xét: 1', { exact: true }),
  ).toBeVisible();
  await expect(panel.getByText('Nghe: 45 → 0 (-45 điểm)', { exact: true })).toBeVisible();
  await expect(panel.getByText('Hiển thị 5/8 mục cần theo dõi.', { exact: true })).toBeVisible();
  await expect(panel.locator('[data-attention-code="overdue_assignments"] a')).toHaveCount(5);
  await expect(
    panel.locator('[data-attention-code="overdue_assignments"] a').first(),
  ).toHaveAttribute('href', `/?mentor=0#assignment-${assignmentIds[0]}`);
  await expect(panel.locator('[data-attention-code="criteria_ready"] a')).toHaveAttribute(
    'href',
    `/?mentor=0#criterion-${criterionId}`,
  );
  await expect(panel.locator('[data-attention-code="reviews_due"] a')).toHaveAttribute(
    'href',
    `/?mentor=0#practice-${practiceId}`,
  );
  await panel.locator('[data-attention-code="overdue_assignments"] a').first().click();
  await expect(page).toHaveURL(`/?mentor=0#assignment-${assignmentIds[0]}`);
  await page.goBack();
  await expect(page).toHaveURL('/?mentor=0');
  await expect(panel).toBeVisible();
  await expect(panel.locator('time').first()).toHaveAttribute('datetime', '2026-10-31T12:00:00Z');
  expect(api.unexpected).toEqual([]);
});
test('HTTP fixture: mentor review points to the error book and never requests billing or global history', async ({
  page,
}) => {
  const api = await fixture(page, (id) => ({ body: payload(id, true) }), true);
  await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Rà soát việc học', exact: true });
  await expect(panel.locator('[data-attention-code="reviews_due"] a')).toHaveAttribute(
    'href',
    '/?mentor=1#learning-errors',
  );
  await expect(panel.getByText('Mở bài nộp để đánh giá.', { exact: true })).toBeVisible();
  expect(api.calls.every((c) => c.path === `/enrollments/${ids.enrollment}/learning-review`)).toBe(
    true,
  );
});

test('HTTP fixture: a draft displayed beside a published review never produces broken plan anchors', async ({
  page,
}) => {
  const api = await fixture(
    page,
    (id) => {
      const review = payload(id, true);
      review.attention.push({ code: 'stages_overdue', count: 1, resource_ids: [practiceId] });
      return { body: review };
    },
    true,
  );
  await page.goto('/?mentor=1&different_plan=1');
  await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Rà soát việc học', exact: true });
  await expect(
    panel.getByText('Lộ trình đã công bố — bản 2: Phỏng vấn thực tập', { exact: true }),
  ).toBeVisible();
  for (const code of ['criteria_ready', 'stages_overdue']) {
    const item = panel.locator(`[data-attention-code="${code}"]`);
    await expect(item.getByRole('link')).toHaveCount(0);
    await expect(item).toContainText('Mục này thuộc lộ trình đã công bố.');
  }
  await expect(panel.locator('[data-attention-code="overdue_assignments"] a')).toHaveCount(5);
  await expect(panel.locator('[data-attention-code="reviews_due"] a')).toHaveAttribute(
    'href',
    '/?mentor=1&different_plan=1#learning-errors',
  );
  expect(api.unexpected).toEqual([]);
});
test('HTTP fixture: switching enrollment clears prior private review before fetching the new scope', async ({
  page,
}) => {
  const api = await fixture(page, (id) => ({ body: payload(id, id === ids.enrollment) }));
  await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
  await expect(
    page.getByText('Lộ trình đã công bố — bản 2: Phỏng vấn thực tập', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Đổi đăng ký học mẫu', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Rà soát việc học', exact: true })).toHaveCount(0);
  await expect(
    page.getByText('Lộ trình đã công bố — bản 2: Phỏng vấn thực tập', { exact: true }),
  ).toHaveCount(0);
  expect(api.calls.some((c) => c.path === `/enrollments/${secondEnrollment}/learning-review`)).toBe(
    false,
  );
  await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
  await expect(
    page.getByText('Chưa có tiêu chí được công bố để rà soát.', { exact: true }),
  ).toBeVisible();
  expect(api.calls.at(-1)?.path).toBe(`/enrollments/${secondEnrollment}/learning-review`);
});
test('HTTP fixture: malformed or foreign review data is rejected and retry remains an explicit read', async ({
  page,
}) => {
  let valid = false;
  const api = await fixture(page, (id) => ({
    body: valid ? payload(id) : payload(secondEnrollment, true),
  }));
  await page.getByRole('button', { name: 'Rà soát việc học', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Rà soát việc học', exact: true });
  await expect(panel.getByRole('alert')).toContainText(
    'Phiếu rà soát không thuộc đăng ký học đang xem.',
  );
  await expect(panel.getByText('Phỏng vấn thực tập', { exact: false })).toHaveCount(0);
  valid = true;
  await panel.getByRole('button', { name: 'Tải lại dữ liệu', exact: true }).click();
  await expect(
    panel.getByText('Chưa có dữ liệu để kết luận mức tiến bộ.', { exact: true }),
  ).toBeVisible();
  expect(api.calls.every((c) => c.method === 'GET')).toBe(true);
  expect(api.unexpected).toEqual([]);
});
