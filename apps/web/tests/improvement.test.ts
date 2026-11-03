import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ids, operationsApi, pageOf } from './helpers/operations-api';

const planId = '81000000-0000-4000-8000-000000000001',
  draftId = '81000000-0000-4000-8000-000000000002',
  criterionId = '82000000-0000-4000-8000-000000000001',
  cycleId = '83000000-0000-4000-8000-000000000001';
const beforeId = '84000000-0000-4000-8000-000000000001',
  afterId = '84000000-0000-4000-8000-000000000002';
const guidedId = '85000000-0000-4000-8000-000000000001',
  independentId = '85000000-0000-4000-8000-000000000002';
const submissionId = '86000000-0000-4000-8000-000000000001',
  practiceAssignment = '87000000-0000-4000-8000-000000000001',
  reassessmentAssignment = '87000000-0000-4000-8000-000000000002';
function observation(
  id = beforeId,
  outcome = 'with_support',
  valid = true,
  source = 'assessment',
  sourceId = '88000000-0000-4000-8000-000000000001',
  sourceVersion = 1,
) {
  return {
    id,
    outcome,
    valid,
    source_kind: source,
    source_id: sourceId,
    source_version: sourceVersion,
    reason: id === beforeId ? 'Cần gợi ý khi trình bày dự án' : 'Quan sát từ bài mới',
    created_at: '2026-11-01T08:00:00Z',
  };
}
function task(phase = 'practice', reviewed = true) {
  return {
    phase,
    assignment_id: phase === 'practice' ? practiceAssignment : reassessmentAssignment,
    content_id: phase === 'practice' ? guidedId : independentId,
    title: phase === 'practice' ? 'Giới thiệu có gợi ý' : 'Trình bày dự án mới',
    due_at: '2026-11-10T12:00:00Z',
    submission_id: reviewed ? submissionId : null,
    submission_version: reviewed ? 3 : null,
    reviewed,
  };
}
function initialCycle() {
  return {
    id: cycleId,
    enrollment_id: ids.enrollment,
    plan_id: planId,
    criterion_id: criterionId,
    criterion_label: 'Trình bày dự án rõ ý',
    competency_code: 'project_intro',
    reason: 'Luyện cách trình bày không cần gợi ý',
    created_at: '2026-11-01T08:00:00Z',
    version: 2,
    policy_version: 'improvement-v1',
    status: 'practicing',
    baseline: observation(),
    tasks: [task()],
    closure: null as {
      result: string;
      reason: string;
      created_at: string;
      mentor_id: string;
      after: ReturnType<typeof observation> | null;
    } | null,
    stale_reasons: [] as string[],
  };
}
function workspace(draft = false, observations = [observation()]) {
  return {
    enrollment_id: ids.enrollment,
    plan: {
      id: draft ? draftId : planId,
      status: draft ? 'draft' : 'published',
      goal: draft ? 'Mục tiêu bản nháp mới' : 'Trình bày dự án',
      version: 1,
    },
    criteria: [
      {
        id: draft ? draftId : criterionId,
        competency_code: draft ? 'other_draft' : 'project_intro',
        skill: 'speaking',
        label: draft ? 'Tiêu chí bản nháp' : 'Trình bày dự án rõ ý',
        state: 'with_support',
        achieved: false,
        ready_for_review: false,
        decision_state: 'none',
        observations,
      },
    ],
    recommendations: [],
    observation_history_limit: 20,
    policy_version: 'learning-v1',
  };
}
function content(id: string, support = 'guided', code = 'project_intro') {
  return {
    id,
    title: id === guidedId ? 'Giới thiệu có gợi ý' : 'Nội dung độc lập',
    competency_code: code,
    author_id: ids.teacher,
    support_level: support,
    status: 'published',
    version: 1,
    prompt: 'Câu hỏi đã công bố',
    options: ['A', 'B'],
    correct_index: null,
    explanation: null,
    estimated_minutes: 10,
  };
}
interface FixtureOptions {
  role?: 'student' | 'teacher' | 'admin';
  draft?: boolean;
  empty?: boolean;
  failWrite?: string;
  emptyBank?: boolean;
  cyclePages?: boolean;
  candidatePages?: boolean;
  foreign?: boolean;
  malformed?: boolean;
  deferOpen?: boolean;
}
async function fixture(page: Page, options: FixtureOptions = {}) {
  let cycle = initialCycle(),
    writeAttempts = 0,
    after = [observation(afterId, 'with_support', true, 'submission', submissionId, 3)];
  let observations = [observation()];
  const api = await operationsApi(page, options.role ?? 'teacher', (call) => {
    if (call.path.endsWith('/learning-workspace'))
      return { body: workspace(options.draft, observations) };
    if (call.path.endsWith('/learning-plans'))
      return { body: [{ id: planId, status: 'published' }] };
    if (call.path.endsWith('/goal-evidence'))
      return { body: workspace(false, [...observations, ...after]) };
    if (call.path === '/learning-content')
      return {
        body: pageOf(
          [
            content(guidedId),
            content(independentId, 'independent'),
            content('85000000-0000-4000-8000-000000000003', 'guided', 'other_draft'),
          ].filter(
            (item) =>
              (!call.query.get('support_level') ||
                item.support_level === call.query.get('support_level')) &&
              (!call.query.get('status') || item.status === call.query.get('status')) &&
              (!call.query.get('competency_code') ||
                item.competency_code === call.query.get('competency_code')),
          ),
        ),
      };
    if (call.path.endsWith('/improvement-cycles') && call.method === 'GET')
      return {
        body: {
          items: options.empty
            ? []
            : [
                call.query.has('cursor')
                  ? {
                      ...cycle,
                      id: '83000000-0000-4000-8000-000000000002',
                      criterion_label: 'Tiêu chí trang sau',
                    }
                  : options.foreign
                    ? {
                        ...cycle,
                        enrollment_id: '20000000-0000-4000-8000-000000000099',
                        criterion_label: 'Nội dung ngoài phạm vi',
                      }
                    : options.malformed
                      ? { ...cycle, status: 'invented' }
                      : cycle,
              ],
          next_cursor: options.cyclePages && !call.query.has('cursor') ? 'cycles+scope/next' : null,
        },
      };
    if (call.path.endsWith('/improvement-cycles') && call.method === 'POST') {
      writeAttempts++;
      if (options.failWrite && writeAttempts === 1)
        return { status: 409, body: { code: options.failWrite } };
      options.empty = false;
      cycle = { ...cycle, version: 1, tasks: [task('practice', false)] };
      return { status: 201, body: cycle };
    }
    if (call.path.endsWith('/reassessment-candidates'))
      return {
        body: {
          items: options.emptyBank
            ? []
            : [
                {
                  id: call.query.has('cursor') ? guidedId : independentId,
                  title: call.query.has('cursor') ? 'Nhiệm vụ mới trang sau' : 'Một dự án chưa gặp',
                  prompt: 'Explain a new project without hints.',
                  options: ['First', 'Second'],
                  estimated_minutes: 12,
                  version: 1,
                },
              ],
          next_cursor:
            options.candidatePages && !call.query.has('cursor') ? 'candidate+scope/next' : null,
        },
      };
    if (call.path.endsWith('/reassessments')) {
      writeAttempts++;
      if (options.failWrite && writeAttempts === 1)
        return { status: 409, body: { code: options.failWrite } };
      cycle = {
        ...cycle,
        version: 3,
        status: 'reassessing',
        tasks: [task(), task('reassessment')],
      };
      return { status: 201, body: cycle };
    }
    if (call.path.endsWith('/criterion-observations')) {
      after = [
        observation(afterId, String(call.body['outcome']), true, 'submission', submissionId, 3),
      ];
      return { status: 201, body: after[0] };
    }
    if (call.path.endsWith('/conclusions')) {
      writeAttempts++;
      if (call.body['result'] === 'improved')
        return { status: 422, body: { code: 'CONCLUSION_OUTCOME_MISMATCH' } };
      cycle = {
        ...cycle,
        version: 4,
        status: 'concluded',
        closure: {
          result: 'not_improved',
          reason: String(call.body['reason']),
          mentor_id: ids.teacher,
          created_at: '2026-11-01T09:00:00Z',
          after: after[0] ?? null,
        },
      };
      return { status: 201, body: cycle };
    }
    if (call.path.endsWith('/cancellations')) {
      cycle = {
        ...cycle,
        version: cycle.version + 1,
        status: 'cancelled',
        closure: {
          result: 'cancelled',
          reason: String(call.body['reason']),
          mentor_id: ids.teacher,
          created_at: '2026-11-01T09:00:00Z',
          after: null,
        },
      };
      return { status: 201, body: cycle };
    }
    return undefined;
  });
  await page.route(/\/src\/main\.tsx(?:\?.*)?$/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: 'import "/tests/fixtures/improvement-harness.tsx";',
    }),
  );
  await page.goto('/?enrollment_id=' + ids.enrollment);
  await expect(
    page.getByText('Dữ liệu mẫu kiểm thử HTTP đợt cải thiện', { exact: true }),
  ).toBeVisible();
  if (!options.deferOpen) {
    await page.getByRole('button', { name: 'Đợt cải thiện', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Đợt cải thiện', exact: true })).toBeVisible();
  }
  return {
    api,
    setCycle: (value: typeof cycle) => {
      cycle = value;
    },
    setAfter: (value: typeof after) => {
      after = value;
    },
    setObservations: (value: typeof observations) => {
      observations = value;
    },
  };
}
const region = (page: Page) => page.getByRole('region', { name: 'Đợt cải thiện', exact: true });

test('HTTP fixture: unopened improvement panel keeps its anchor and never prefetches cycles or published evidence', async ({
  page,
}) => {
  const f = await fixture(page, { draft: true, deferOpen: true });
  const trigger = page.getByRole('button', { name: 'Đợt cải thiện', exact: true });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#learning-improvements')).toHaveCount(1);
  await expect(region(page)).toHaveCount(0);
  expect(
    f.api.calls.some(
      (call) =>
        call.path.includes('improvement-cycles') ||
        call.path.includes('goal-evidence') ||
        call.path.endsWith('/learning-plans'),
    ),
  ).toBe(false);
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(
    region(page).getByRole('heading', { name: 'Đợt cải thiện', exact: true }),
  ).toBeFocused();
  await expect(
    region(page).getByRole('heading', { name: 'Trình bày dự án rõ ý', exact: true }),
  ).toBeVisible();
  expect(f.api.calls.some((call) => call.path.endsWith('/improvement-cycles'))).toBe(true);
  expect(f.api.unexpected).toEqual([]);
});

test('HTTP fixture: start uses the published evidence behind a draft, guided content, VN deadline and retry key', async ({
  page,
}) => {
  const f = await fixture(page, {
    draft: true,
    empty: true,
    failWrite: 'IMPROVEMENT_ALREADY_OPEN',
  });
  await region(page).getByRole('button', { name: 'Mở đợt cải thiện', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Mở đợt cải thiện', exact: true });
  await dialog.getByLabel('Bằng chứng ban đầu').selectOption(beforeId);
  await dialog.getByRole('button', { name: 'Chọn bài luyện có hướng dẫn', exact: true }).click();
  await expect(dialog.getByLabel('Bài luyện có hướng dẫn').locator('option')).toHaveCount(2);
  await dialog.getByLabel('Bài luyện có hướng dẫn').selectOption(guidedId);
  await dialog.getByLabel('Hạn bài luyện (giờ Việt Nam)').fill('2026-11-10T19:00');
  await dialog.getByLabel('Lý do mở đợt cải thiện').fill('Cần tự trình bày dự án');
  await dialog.getByRole('button', { name: 'Mở đợt cải thiện', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('đang mở');
  await expect(dialog.getByLabel('Lý do mở đợt cải thiện')).toHaveValue('Cần tự trình bày dự án');
  await page.keyboard.press('Escape');
  await page
    .getByRole('dialog', { name: 'Bạn có nội dung chưa lưu' })
    .getByRole('button', { name: 'Ở lại', exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Mở đợt cải thiện', exact: true }).click();
  await expect(dialog).toBeHidden();
  const writes = f.api.calls.filter((call) => call.method === 'POST');
  expect(writes).toHaveLength(2);
  expect(writes[0]?.body).toEqual({
    baseline_observation_id: beforeId,
    practice_content_id: guidedId,
    due_at: '2026-11-10T12:00:00.000Z',
    reason: 'Cần tự trình bày dự án',
  });
  expect(writes[0]?.key).toMatch(/^[a-f0-9-]{36}$/);
  expect(writes[1]?.key).toBe(writes[0]?.key);
  expect(
    f.api.calls.find((call) => call.path.endsWith('/goal-evidence'))?.query.get('plan_id'),
  ).toBe(planId);
  expect(f.api.unexpected).toEqual([]);
});

for (const role of ['student', 'admin'] as const)
  test(`HTTP fixture: ${role} reads history and task links without candidate or mutation controls`, async ({
    page,
  }) => {
    const f = await fixture(page, { role });
    await expect(region(page)).toContainText('Làm được khi hỗ trợ');
    await expect(
      region(page).getByRole('button', { name: 'Mở đợt cải thiện', exact: true }),
    ).toHaveCount(0);
    await expect(
      region(page).getByRole('button', { name: 'Hủy đợt cải thiện', exact: true }),
    ).toHaveCount(0);
    await region(page).getByRole('link', { name: 'Mở bài luyện', exact: true }).click();
    expect(new URL(page.url()).searchParams.get('enrollment_id')).toBe(ids.enrollment);
    expect(
      f.api.calls.some(
        (call) =>
          call.path.includes('candidates') ||
          call.path.includes('learning-content') ||
          call.method !== 'GET',
      ),
    ).toBe(false);
    expect(f.api.unexpected).toEqual([]);
  });

test('HTTP fixture: reviewed practice gates candidates; seen-content errors preserve the chosen deadline and intent', async ({
  page,
}) => {
  const f = await fixture(page, { failWrite: 'REASSESSMENT_CONTENT_ALREADY_SEEN' });
  f.setCycle({ ...initialCycle(), tasks: [task('practice', false)] });
  await page.getByRole('button', { name: 'Tải lại dữ liệu mẫu' }).click();
  await expect(region(page)).toContainText('Chờ học viên nộp');
  await expect(region(page).getByRole('button', { name: 'Chọn bài tái đánh giá' })).toHaveCount(0);
  expect(f.api.calls.some((call) => call.path.includes('candidates'))).toBe(false);
  f.setCycle(initialCycle());
  await page.getByRole('button', { name: 'Tải lại dữ liệu mẫu' }).click();
  await region(page).getByRole('button', { name: 'Chọn bài tái đánh giá' }).click();
  await region(page).getByRole('radio').check();
  await region(page).getByLabel('Hạn tái đánh giá (giờ Việt Nam)').fill('2026-11-11T20:00');
  await region(page).getByRole('button', { name: 'Giao bài tái đánh giá', exact: true }).click();
  await expect(region(page).getByRole('alert')).toContainText('đã gặp');
  await expect(region(page).getByLabel('Hạn tái đánh giá (giờ Việt Nam)')).toHaveValue(
    '2026-11-11T20:00',
  );
  await region(page).getByRole('button', { name: 'Giao bài tái đánh giá', exact: true }).click();
  await expect(region(page)).toContainText('Đang tái đánh giá');
  const writes = f.api.calls.filter((call) => call.method === 'POST');
  expect(writes[0]?.body).toEqual({
    version: 2,
    content_id: independentId,
    due_at: '2026-11-11T13:00:00.000Z',
  });
  expect(writes[1]?.key).toBe(writes[0]?.key);
  expect(f.api.unexpected).toEqual([]);
});

test('HTTP fixture: an empty unseen bank never falls back to guided or old content', async ({
  page,
}) => {
  const f = await fixture(page, { emptyBank: true });
  await region(page).getByRole('button', { name: 'Chọn bài tái đánh giá' }).click();
  await expect(region(page)).toContainText('không dùng lại bài cũ');
  await expect(region(page).getByRole('button', { name: 'Giao bài tái đánh giá' })).toHaveCount(0);
  expect(f.api.calls.some((call) => call.method === 'POST')).toBe(false);
});

test('HTTP fixture: conclusion filters reviewed source versions, preserves 422 drafts and closes immutably', async ({
  page,
}) => {
  const f = await fixture(page, { draft: true });
  f.setCycle({
    ...initialCycle(),
    version: 3,
    status: 'reassessing',
    tasks: [task(), task('reassessment')],
  });
  f.setAfter([
    observation(afterId, 'with_support', true, 'submission', submissionId, 3),
    observation(
      '84000000-0000-4000-8000-000000000003',
      'independent',
      true,
      'submission',
      submissionId,
      2,
    ),
    observation(
      '84000000-0000-4000-8000-000000000004',
      'independent',
      false,
      'submission',
      submissionId,
      3,
    ),
  ]);
  await page.getByRole('button', { name: 'Tải lại dữ liệu mẫu' }).click();
  await region(page).getByLabel('Bằng chứng sau tái đánh giá').selectOption(afterId);
  await expect(
    region(page).getByLabel('Bằng chứng sau tái đánh giá').locator('option'),
  ).toHaveCount(2);
  await region(page).getByLabel('Lý do kết luận').fill('Vẫn cần gợi ý khi trình bày');
  await region(page).getByRole('button', { name: 'Lưu kết luận đợt cải thiện' }).click();
  await expect(region(page).getByRole('alert')).toContainText('khớp mức thực hiện');
  await page.getByRole('link', { name: 'Rời màn thử' }).click();
  await page
    .getByRole('dialog', { name: 'Bạn có nội dung chưa lưu' })
    .getByRole('button', { name: 'Ở lại' })
    .click();
  await expect(region(page).getByLabel('Lý do kết luận')).toHaveValue(
    'Vẫn cần gợi ý khi trình bày',
  );
  await region(page).getByLabel('Kết luận của mentor').selectOption('not_improved');
  await region(page).getByRole('button', { name: 'Lưu kết luận đợt cải thiện' }).click();
  await expect(region(page)).toContainText('Đã kết luận');
  await expect(region(page)).toContainText('Kết luận không tự xác nhận đạt tiêu chí.');
  await expect(region(page).getByRole('button', { name: 'Hủy đợt cải thiện' })).toHaveCount(0);
  const writes = f.api.calls.filter((call) => call.path.endsWith('/conclusions'));
  expect(writes[1]?.body).toEqual({
    version: 3,
    after_observation_id: afterId,
    result: 'not_improved',
    reason: 'Vẫn cần gợi ý khi trình bày',
  });
  expect(writes[1]?.key).not.toBe(writes[0]?.key);
  expect(f.api.unexpected).toEqual([]);
});

test('HTTP fixture: recording after evidence always uses the cycle criterion and reviewed reassessment submission', async ({
  page,
}) => {
  const f = await fixture(page, { draft: true });
  f.setCycle({
    ...initialCycle(),
    version: 3,
    status: 'reassessing',
    tasks: [task(), task('reassessment')],
  });
  f.setAfter([]);
  await page.getByRole('button', { name: 'Tải lại dữ liệu mẫu' }).click();
  await region(page).getByLabel('Mức thực hiện sau tái đánh giá').selectOption('with_support');
  await region(page)
    .getByLabel('Nhận xét từ bài tái đánh giá')
    .fill('Cần một gợi ý ở phần kết quả');
  await region(page).getByRole('button', { name: 'Ghi nhận sau tái đánh giá' }).click();
  await expect(region(page).getByLabel('Bằng chứng sau tái đánh giá')).toBeVisible();
  expect(f.api.calls.find((call) => call.path.endsWith('/criterion-observations'))?.body).toEqual({
    criterion_id: criterionId,
    source_kind: 'submission',
    source_id: submissionId,
    source_version: 3,
    outcome: 'with_support',
    reason: 'Cần một gợi ý ở phần kết quả',
  });
  expect(f.api.unexpected).toEqual([]);
});

test('HTTP fixture: stale retired cycles only permit cancellation and retain task history', async ({
  page,
}) => {
  const f = await fixture(page);
  f.setCycle({ ...initialCycle(), stale_reasons: ['plan_not_current', 'baseline_changed'] });
  await page.getByRole('button', { name: 'Tải lại dữ liệu mẫu' }).click();
  await expect(region(page).getByRole('alert')).toContainText('không còn là bản đang học');
  await expect(region(page).getByRole('button', { name: 'Chọn bài tái đánh giá' })).toHaveCount(0);
  await region(page).getByRole('button', { name: 'Hủy đợt cải thiện', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Hủy đợt cải thiện', exact: true });
  await expect(dialog).toContainText('Giữ lại các bài đã giao');
  await dialog.getByLabel('Lý do hủy đợt cải thiện').fill('Chuyển sang lộ trình mới');
  await dialog.getByRole('button', { name: 'Hủy đợt cải thiện', exact: true }).click();
  await expect(region(page)).toContainText('Đã hủy đợt cải thiện');
  await expect(region(page).getByRole('link', { name: 'Mở bài luyện', exact: true })).toBeVisible();
  expect(f.api.calls.find((call) => call.path.endsWith('/cancellations'))?.key).toMatch(
    /^[a-f0-9-]{36}$/,
  );
  expect(f.api.unexpected).toEqual([]);
});

test('HTTP fixture: cycle pagination preserves a dirty conclusion on Stay and sends scoped cursors only on confirmation', async ({
  page,
}) => {
  const f = await fixture(page, { cyclePages: true });
  f.setCycle({
    ...initialCycle(),
    version: 3,
    status: 'reassessing',
    tasks: [task(), task('reassessment')],
  });
  await page.getByRole('button', { name: 'Tải lại dữ liệu mẫu' }).click();
  await region(page).getByLabel('Lý do kết luận').fill('Bản nháp kết luận chưa lưu');
  await region(page).getByRole('button', { name: 'Trang sau', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu' });
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(region(page).getByLabel('Lý do kết luận')).toHaveValue('Bản nháp kết luận chưa lưu');
  expect(f.api.calls.some((call) => call.query.has('cursor'))).toBe(false);
  await region(page).getByRole('button', { name: 'Trang sau', exact: true }).click();
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(
    region(page).getByRole('heading', { name: 'Tiêu chí trang sau', exact: true }),
  ).toBeVisible();
  expect(f.api.calls.find((call) => call.query.has('cursor'))?.query.get('cursor')).toBe(
    'cycles+scope/next',
  );
  await region(page).getByRole('button', { name: 'Trang trước', exact: true }).click();
  await expect(
    region(page).getByRole('heading', { name: 'Trình bày dự án rõ ý', exact: true }),
  ).toBeVisible();
  expect(f.api.unexpected).toEqual([]);
});

test('HTTP fixture: candidate pagination protects the selected task and deadline before changing page', async ({
  page,
}) => {
  const f = await fixture(page, { candidatePages: true });
  await region(page).getByRole('button', { name: 'Chọn bài tái đánh giá' }).click();
  await region(page).getByRole('radio').check();
  await region(page).getByLabel('Hạn tái đánh giá (giờ Việt Nam)').fill('2026-11-11T20:00');
  await region(page).getByRole('button', { name: 'Trang sau', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu' });
  await warning.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(region(page).getByRole('radio')).toBeChecked();
  await expect(region(page).getByLabel('Hạn tái đánh giá (giờ Việt Nam)')).toHaveValue(
    '2026-11-11T20:00',
  );
  await region(page).getByRole('button', { name: 'Trang sau', exact: true }).click();
  await warning.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await expect(region(page).getByRole('radio', { name: /Nhiệm vụ mới trang sau/ })).toBeVisible();
  expect(f.api.calls.find((call) => call.query.has('cursor'))?.query.get('cursor')).toBe(
    'candidate+scope/next',
  );
  expect(f.api.calls.some((call) => call.method === 'POST')).toBe(false);
  expect(f.api.unexpected).toEqual([]);
});

for (const kind of ['foreign', 'malformed'] as const)
  test(`HTTP fixture: ${kind} cycle responses are rejected before rendering private evidence`, async ({
    page,
  }) => {
    const f = await fixture(page, { role: 'student', [kind]: true });
    await expect(region(page).getByRole('alert')).toBeVisible();
    await expect(region(page).locator('[data-improvement-id]')).toHaveCount(0);
    await expect(region(page).getByText('Nội dung ngoài phạm vi')).toHaveCount(0);
    expect(
      f.api.calls.some(
        (call) =>
          call.path.includes('learning-content') ||
          call.path.includes('candidates') ||
          call.method !== 'GET',
      ),
    ).toBe(false);
    expect(f.api.unexpected).toEqual([]);
  });
