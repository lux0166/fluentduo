import { test, expect, type Page } from '@playwright/test';
import { join } from 'node:path';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const lesson = id(1),
  enrollment = id(2),
  teacher = id(3),
  student = id(4),
  attempt = id(5);
const score = { correct: 3, total: 4, completed: true, missedRequired: [] };
const skills = ['reading', 'speaking'] as const;
const panel = (page: Page) => page.getByRole('region', { name: 'Xác minh đầu vào' });
async function capture(page: Page, name: string) {
  const dir = process.env.PLACEMENT_SCREENSHOTS;
  if (dir) {
    await page.evaluate(() => document.fonts.ready);
    const original = page.viewportSize();
    const target = name === 'pilot-off' ? page : panel(page);
    if (original && name === 'teacher-mobile') {
      // Keep the phone width and fit the full form between the fixed header and dock.
      await page.setViewportSize({
        width: original.width,
        height: Math.ceil(await panel(page).evaluate((el) => el.scrollHeight)) + 260,
      });
      await panel(page).evaluate((el) =>
        el.scrollIntoView({ block: 'center', behavior: 'instant' }),
      );
    }
    await target.screenshot({ path: join(dir, name + '.png'), animations: 'disabled' });
    if (original && name === 'teacher-mobile') await page.setViewportSize(original);
  }
}
async function classroom(
  page: Page,
  role: 'teacher' | 'student',
  source: 'direct' | 'bank' = 'bank',
  future = false,
) {
  const created_at = new Date().toISOString(),
    starts_at = new Date(Date.now() + (future ? 5 : -5) * 60000).toISOString(),
    ends_at = new Date(Date.now() + 65 * 60000).toISOString();
  const user = {
    id: role === 'teacher' ? teacher : student,
    display_name: role === 'teacher' ? 'Nguyễn Lan' : 'Minh Anh',
    email: 'placement@example.invalid',
    roles: [role],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
  };
  const course = {
    id: enrollment,
    student_id: student,
    mentor_id: teacher,
    course_id: id(6),
    course_title_snapshot: 'Giao tiếp công sở',
    package_units_snapshot: 12,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'not_applicable',
    status: 'active',
    version: 1,
    created_at,
  };
  const row = {
    id: lesson,
    enrollment_id: enrollment,
    student_id: student,
    teacher_id: teacher,
    availability_id: id(7),
    starts_at,
    ends_at,
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
    version: 1,
    created_at,
    reschedule_count: 0,
    teacher_display_name: 'Nguyễn Lan',
    student_display_name: 'Minh Anh',
    course_title_snapshot: course.course_title_snapshot,
    has_notes: false,
    has_feedback: false,
  };
  const state = {
    code: 200,
    revision: 0,
    confirmed: false,
    missingRevision: false,
    more: false,
    conflict: false,
    placementEnabled: true,
    requests: 0,
    posts: [] as Record<string, unknown>[],
    mode: 'agreement',
    saved: [] as { skill: string; phase: string }[],
  };
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice(7);
    const reply = (json: unknown, status = 200) => route.fulfill({ json, status });
    if (path === '/auth/me') return reply(user);
    if (path === '/auth/csrf') return reply({ csrf_token: 'c'.repeat(64) });
    if (path === '/enrollments') return reply({ items: [course], next_cursor: null });
    if (path === '/enrollments/' + enrollment) return reply(course);
    if (path === '/students/' + student) return reply({ id: student, display_name: 'Minh Anh' });
    if (path === '/lessons/' + lesson) return reply(row);
    if (path === '/lessons/' + lesson + '/pce-packages')
      return reply({
        lesson_id: lesson,
        enrollment_id: enrollment,
        ...(state.placementEnabled ? { placement_enabled: true } : {}),
        auto_release_remedial: false,
        stage3_package: null,
        stage4_package: null,
        packages: [],
      });
    if (path === '/lessons/' + lesson + '/placement-verification') {
      state.requests++;
      if (state.code !== 200) return reply({ code: 'NOT_FOUND' }, state.code);
      const status = state.confirmed ? 'confirmed' : state.more ? 'review_required' : 'provisional';
      const has = (skill: string, phase: string) =>
        state.saved.some((x) => x.skill === skill && x.phase === phase);
      const skill_profile = Object.fromEntries(
        skills.map((skill) => [
          skill,
          Object.fromEntries(
            state.saved
              .filter((x) => x.skill === skill)
              .map((x) => [
                x.phase,
                skill === 'reading' && source === 'direct'
                  ? { ...score, completed: false, missedRequired: ['time'] }
                  : score,
              ]),
          ),
        ]),
      );
      const tasks = skills.flatMap((skill) =>
        (has(skill, 'independent') ? ['assisted', 'transfer'] : ['independent'])
          .filter((phase) => !has(skill, phase))
          .map((phase) => ({
            skill,
            phase,
            fields: ['day', 'time', 'room', 'preparation'],
            task_version: skill + (phase === 'transfer' ? '-transfer' : '') + '-v1',
            prompt: 'The meeting has moved to Monday at 9 AM in Room A. Bring the report.',
            instruction: 'Ghi lại chi tiết học viên tự xác định.',
          })),
      );
      const required = skills.flatMap((skill) =>
        (source === 'bank' ? ['independent'] : ['independent', 'transfer'])
          .filter((phase) => !has(skill, phase))
          .map((phase) => ({ skill, phase })),
      );
      // Include unexpected teacher data to check the learner and blind views fail closed.
      return reply({
        status,
        skill_profile,
        context: source === 'bank' ? 'trial' : 'first_paid',
        source,
        attempt_id: state.revision || source === 'bank' ? attempt : null,
        revision: state.missingRevision ? undefined : state.revision,
        required,
        tasks: state.confirmed ? [] : tasks,
        observations: state.saved.map((x, i) => ({
          ...x,
          id: id(i + 10),
          fields: { day: 'Riêng tư' },
          result: score,
        })),
        online: { correct: 30, total: 30, simulation: true, reading_ratings: [] },
        recommendation: {
          source: 'rules',
          title: 'Đối chiếu lịch họp',
          activity: 'So sánh giờ họp cũ và mới.',
          material: 'Hai email và phiếu ghi lịch.',
          success_criterion: 'Xác nhận đúng giờ họp.',
          teacher_reason: 'Ưu tiên giáo viên Đọc hiểu.',
        },
        reviews:
          state.mode === 'unavailable'
            ? []
            : skills.map((skill) => ({
                skill,
                status: state.mode,
                ratings: (state.mode === 'insufficient' ? ['A'] : ['A', 'B']).map((slot) => ({
                  slot,
                  prediction: slot === 'B' && state.mode === 'disagreement' ? 'fail' : 'pass',
                  reason_vi: 'Nhận xét riêng ' + slot,
                  model: 'private-model',
                })),
              })),
      });
    }
    if (path.startsWith('/lessons/' + lesson + '/placement-') && req.method() === 'POST') {
      const body = req.postDataJSON();
      expect(req.headers()['idempotency-key']).toBeTruthy();
      state.posts.push(body);
      if (state.code !== 200) return reply({ code: 'NOT_FOUND' }, state.code);
      if (state.conflict) {
        state.conflict = false;
        state.revision++;
        return reply({ code: 'VERSION_CONFLICT' }, 409);
      }
      if (path.endsWith('observations')) {
        expect(body.expected_revision).toBe(state.revision);
        state.revision++;
        state.saved.push(body);
        state.more = false;
        return reply({ id: id(10), attempt_id: attempt, revision: state.revision, result: score });
      }
      expect(body.evidence_version).toBe(state.revision);
      state.confirmed = body.action === 'confirm';
      state.more = body.action === 'request_more';
      return reply({ status: state.confirmed ? 'confirmed' : 'review_required' });
    }
    if (path === '/student/first-conversation') return reply({ available: false });
    if (
      path.includes('assignments') ||
      path.includes('substitute-requests') ||
      path.includes('notifications') ||
      path.includes('attachments')
    )
      return reply({ items: [], next_cursor: null });
    return reply({ code: 'NOT_FOUND' }, 404);
  });
  const open = () =>
    page.goto(
      role === 'teacher'
        ? '/teacher/buoi-hoc/' + lesson
        : '/student/lich-hoc/' + lesson + '?ho-so=' + enrollment,
    );
  return { state, open };
}
test('teacherBlindFirst and teacherConfirmsTwoSkills with cancellation, version conflict and double click', async ({
  page,
}) => {
  const { state, open } = await classroom(page, 'teacher');
  await open();
  const box = panel(page);
  await expect(box).toBeVisible();
  await expect(box).not.toContainText(/Nhận xét riêng|30\/30|Đối chiếu lịch họp|Hai email/);
  await box.scrollIntoViewIfNeeded();
  await capture(page, 'teacher-start');
  const day = box.getByLabel('Ngày họp', { exact: true });
  await day.fill('Monday');
  await box.getByRole('button', { name: 'Hủy nhập' }).click();
  await expect(day).toHaveValue('');
  expect(state.posts).toHaveLength(0);
  state.conflict = true;
  const save = box.getByRole('button', { name: 'Lưu quan sát' });
  await day.fill('Monday');
  await save.click();
  await expect(box).toContainText('đã thay đổi');
  await expect(day).toHaveValue('');
  await day.fill('Monday');
  await box.getByLabel('Giờ họp', { exact: true }).fill('9 AM');
  await save.press('Enter');
  await expect(box).toContainText('3/4');
  await expect(box).not.toContainText('Nhận xét riêng');
  await day.fill('Monday');
  await save.dblclick();
  await expect(box).toContainText('Hai AI đồng thuận');
  await expect(box).toContainText('Hai email và phiếu ghi lịch.');
  expect(state.saved.map((x) => x.skill)).toEqual(['reading', 'speaking']);
  await expect(box).not.toContainText('private-model');
  await box.getByLabel('Lý do quyết định').fill('Học viên tự xác nhận đúng lịch.');
  await box.getByRole('button', { name: 'Xác nhận kết quả' }).click();
  await expect(box).toContainText('Đã xác minh');
  await page.reload();
  await expect(box).toContainText('Đã xác minh');
  await expect(save).toHaveCount(0);
  expect(state.posts).toHaveLength(4);
});
test('direct entry requires transfer and advisory states never prevent requesting more evidence', async ({
  page,
}) => {
  const { state, open } = await classroom(page, 'teacher', 'direct');
  state.revision = 2;
  state.saved = skills.map((skill) => ({ skill, phase: 'independent' }));
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [mode, label] of [
    ['disagreement', 'Hai AI bất đồng'],
    ['insufficient', 'Chỉ có một đánh giá'],
    ['unavailable', 'Chưa có đánh giá AI'],
  ] as const) {
    state.mode = mode;
    await open();
    const box = panel(page);
    await expect(box).toContainText(label);
    await expect(box.getByRole('table')).toContainText('Chưa đạt');
    await expect(box.getByRole('table')).toContainText('Thiếu giờ họp');
    await expect(box).not.toContainText('30/30');
    await expect(box.getByRole('button', { name: 'Xác nhận kết quả' })).toBeDisabled();
    await expect(box).toContainText('Tình huống mới');
    expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if (mode === 'disagreement') {
      await box.scrollIntoViewIfNeeded();
      await capture(page, 'teacher-mobile');
    }
  }
  await panel(page).getByLabel('Lý do quyết định').fill('Cần kiểm tra khi đổi lịch.');
  await panel(page).getByRole('button', { name: 'Yêu cầu bổ sung' }).click();
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0]?.action).toBe('request_more');
  await expect(panel(page)).toContainText('Cần bổ sung');
  await expect(panel(page).getByRole('button', { name: 'Xác nhận kết quả' })).toHaveCount(0);
});
test('trialCarryOver shows confirmed learner summary without teacher data and hides unavailable forms', async ({
  page,
}) => {
  const { state, open } = await classroom(page, 'student');
  state.code = 404;
  await open();
  await expect.poll(() => state.requests).toBeGreaterThan(0);
  await expect(panel(page)).toHaveCount(0);
  await capture(page, 'pilot-off');
  state.code = 200;
  state.confirmed = true;
  state.saved = skills.map((skill) => ({ skill, phase: 'independent' }));
  await page.reload();
  const box = panel(page);
  await expect(box).toContainText('Đã xác minh');
  await expect(box).toContainText('3/4');
  await expect(box).not.toContainText(
    /Nhận xét riêng|30\/30|Riêng tư|Đối chiếu lịch họp|Hai email|Monday/,
  );
  await expect(box.getByRole('button')).toHaveText([/^Tìm giáo viên luyện (Đọc hiểu|Nói)$/]);
  await box.scrollIntoViewIfNeeded();
  await capture(page, 'learner-confirmed');
  state.code = 403;
  const before = state.requests;
  await page.reload();
  await expect.poll(() => state.requests).toBeGreaterThan(before);
  await expect(box).toHaveCount(0);
  expect(state.posts).toHaveLength(0);
});

test('teacher cannot record an observation before the lesson starts', async ({ page }) => {
  const { open, state } = await classroom(page, 'teacher', 'bank', true);
  await open();
  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học' })).toBeVisible();
  await expect(page.getByText('Ghi nhận khi buổi học bắt đầu.')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Lưu quan sát' })).toHaveCount(0);
  expect(state.posts).toHaveLength(0);
});
test('a missing revision blocks writes and a direct learner can start without an online attempt', async ({
  page,
}) => {
  const { open, state } = await classroom(page, 'teacher', 'direct');
  state.missingRevision = true;
  await open();
  const box = panel(page);
  await expect(box).toContainText('Chưa có phiên bản');
  await expect(box.getByRole('button', { name: 'Lưu quan sát' })).toHaveCount(0);
  state.missingRevision = false;
  await box.getByRole('button', { name: 'Tải lại' }).click();
  await box.getByLabel('Ngày họp').fill('Monday');
  const save = box.getByRole('button', { name: 'Lưu quan sát' });
  await save.click();
  await expect(box).toContainText('3/4');
  expect(state.posts[0]).toMatchObject({
    attempt_id: null,
    expected_revision: 0,
    phase: 'independent',
  });
  await box.getByRole('combobox').selectOption('reading-assisted');
  await box.getByLabel('Ngày họp').fill('Monday');
  await expect(save).toBeDisabled();
  await box.getByLabel('Gợi ý đã dùng').fill('Đọc dòng cuối.');
  await save.click();
  await expect.poll(() => state.posts.length).toBe(2);
  expect(state.posts[1]).toMatchObject({
    expected_revision: 1,
    attempt_id: attempt,
    phase: 'assisted',
    support: ['Đọc dòng cuối.'],
  });
});

test('lost access hides teacher data after a rejected save', async ({ page }) => {
  const { open, state } = await classroom(page, 'teacher');
  await open();
  const box = panel(page);
  await box.getByLabel('Ngày họp').fill('Monday');
  state.code = 403;
  await box.getByRole('button', { name: 'Lưu quan sát' }).click();
  await expect.poll(() => state.posts.length).toBe(1);
  await expect(box).toHaveCount(0);
  await expect(page.getByText('The meeting has moved', { exact: false })).toHaveCount(0);
});

test('public build does not request a verification form without lesson access', async ({
  page,
}) => {
  test.skip(process.env.PLACEMENT_TEST_BUILD === 'true', 'Public build only');
  const { state, open } = await classroom(page, 'teacher');
  state.placementEnabled = false;
  const packages = page.waitForResponse((res) => res.url().endsWith('/pce-packages'));
  await open();
  await (await packages).finished();
  await expect(panel(page)).toHaveCount(0);
  expect(state.requests).toBe(0);
});

test('new reviews appear without losing an unsaved decision', async ({ page }) => {
  const { state, open } = await classroom(page, 'teacher', 'direct');
  state.revision = 2;
  state.saved = skills.map((skill) => ({ skill, phase: 'independent' }));
  state.mode = 'unavailable';
  await open();
  const box = panel(page);
  await expect(box).toContainText('Chưa có đánh giá AI');
  await box.getByLabel('Lý do quyết định').fill('Kiểm tra lại giờ họp.');
  state.mode = 'disagreement';
  await expect(box).toContainText('Hai AI bất đồng', { timeout: 12000 });
  await expect(box.getByLabel('Lý do quyết định')).toHaveValue('Kiểm tra lại giờ họp.');
  expect(state.posts).toHaveLength(0);
});

test('QA RAG preview panel stays hidden when flag is off, displays citations/feedback when enabled, and hides revoked citations', async ({
  page,
}) => {
  let ragPreviewEnabled = false;
  let ragRevoked = false;
  let ragCanSubmitFeedback = true;
  let ragRequests = 0;
  let feedbackPosts = 0;
  const savedFeedbackByPair = new Map<
    string,
    {
      feedback_id: string;
      task_id: string;
      criterion: string;
      teacher_score: number;
      error_tag: string;
      rationale: string;
      revision: number;
      state: 'recorded';
      updated_at: string;
    }
  >();

  const created_at = new Date().toISOString();
  const starts_at = new Date(Date.now() - 5 * 60000).toISOString();
  const ends_at = new Date(Date.now() + 55 * 60000).toISOString();
  const compKey = 'a'.repeat(64);

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice(7);
    const reply = (json: unknown, status = 200) => route.fulfill({ json, status });

    if (path === '/auth/me')
      return reply({
        id: teacher,
        display_name: 'Nguyễn Lan',
        email: 'placement@example.invalid',
        roles: ['teacher'],
        permissions: [],
        admin_roles: [],
        must_change_password: false,
      });
    if (path === '/auth/csrf') return reply({ csrf_token: 'c'.repeat(64) });
    if (path === '/enrollments')
      return reply({
        items: [
          {
            id: enrollment,
            student_id: student,
            mentor_id: teacher,
            course_id: id(6),
            course_title_snapshot: 'Giao tiếp công sở',
            package_units_snapshot: 12,
            onboarding_policy_snapshot: 'flexible',
            onboarding_status: 'not_applicable',
            status: 'active',
            version: 1,
            created_at,
          },
        ],
        next_cursor: null,
      });
    if (path === '/enrollments/' + enrollment)
      return reply({
        id: enrollment,
        student_id: student,
        mentor_id: teacher,
        course_id: id(6),
        course_title_snapshot: 'Giao tiếp công sở',
        package_units_snapshot: 12,
        onboarding_policy_snapshot: 'flexible',
        onboarding_status: 'not_applicable',
        status: 'active',
        version: 1,
        created_at,
      });
    if (path === '/students/' + student) return reply({ id: student, display_name: 'Minh Anh' });
    if (path === '/lessons/' + lesson)
      return reply({
        id: lesson,
        enrollment_id: enrollment,
        student_id: student,
        teacher_id: teacher,
        availability_id: id(7),
        starts_at,
        ends_at,
        duration_minutes: 60,
        status: 'scheduled',
        lesson_kind: 'regular',
        meeting_url: null,
        version: 1,
        created_at,
        reschedule_count: 0,
        teacher_display_name: 'Nguyễn Lan',
        student_display_name: 'Minh Anh',
        course_title_snapshot: 'Giao tiếp công sở',
        has_notes: false,
        has_feedback: false,
      });
    if (path === '/lessons/' + lesson + '/pce-packages')
      return reply({
        lesson_id: lesson,
        enrollment_id: enrollment,
        placement_enabled: true,
        auto_release_remedial: false,
        stage3_package: null,
        stage4_package: null,
        packages: [],
      });
    if (path === '/lessons/' + lesson + '/placement-verification')
      return reply({
        status: 'confirmed',
        context: 'trial',
        source: 'bank',
        attempt_id: attempt,
        revision: 2,
        skill_profile: {
          reading: { independent: score },
          speaking: { independent: score },
        },
        required: [],
        tasks: [],
        observations: [],
        online: { correct: 24, total: 30, simulation: false, reading_ratings: [] },
        ...(ragPreviewEnabled ? { rag_preview_enabled: true } : {}),
        comparison: {
          key: compKey,
          rubric: 'office-dual-v2-primary',
          gap: 6,
          maxCriterionGap: 12,
          missingSources: 0,
          models: [
            {
              model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
              writing: {
                score: 76,
                tasks: [
                  {
                    id: 'task1',
                    score: 70,
                    points: [
                      {
                        criterion: 'task_achievement',
                        score: 64,
                        source: 1,
                        quote: 'Thursday works.',
                      },
                      { criterion: 'coherence', score: 72, source: 1, quote: 'Thursday works.' },
                      {
                        criterion: 'lexical_resource',
                        score: 72,
                        source: 1,
                        quote: 'Thursday works.',
                      },
                      {
                        criterion: 'grammar_accuracy',
                        score: 72,
                        source: 1,
                        quote: 'Thursday works.',
                      },
                    ],
                  },
                  {
                    id: 'task2',
                    score: 80,
                    points: [
                      { criterion: 'task_achievement', score: 80, source: 1, quote: 'Move sync.' },
                      { criterion: 'coherence', score: 80, source: 1, quote: 'Move sync.' },
                      { criterion: 'lexical_resource', score: 80, source: 1, quote: 'Move sync.' },
                      { criterion: 'grammar_accuracy', score: 80, source: 1, quote: 'Move sync.' },
                    ],
                  },
                ],
              },
            },
            {
              model: 'qwen/qwen4-35b-a3b',
              writing: {
                score: 82,
                tasks: [
                  {
                    id: 'task1',
                    score: 79,
                    points: [
                      {
                        criterion: 'task_achievement',
                        score: 76,
                        source: 1,
                        quote: 'Thursday works.',
                      },
                      { criterion: 'coherence', score: 80, source: 1, quote: 'Thursday works.' },
                      {
                        criterion: 'lexical_resource',
                        score: 80,
                        source: 1,
                        quote: 'Thursday works.',
                      },
                      {
                        criterion: 'grammar_accuracy',
                        score: 80,
                        source: 1,
                        quote: 'Thursday works.',
                      },
                    ],
                  },
                  {
                    id: 'task2',
                    score: 84,
                    points: [
                      { criterion: 'task_achievement', score: 84, source: 1, quote: 'Move sync.' },
                      { criterion: 'coherence', score: 84, source: 1, quote: 'Move sync.' },
                      { criterion: 'lexical_resource', score: 84, source: 1, quote: 'Move sync.' },
                      { criterion: 'grammar_accuracy', score: 84, source: 1, quote: 'Move sync.' },
                    ],
                  },
                ],
              },
            },
          ],
        },
      });
    if (path === '/lessons/' + lesson + '/assessment-rag') {
      ragRequests += 1;
      return reply({
        run_id: id(20),
        status: ragRevoked ? 'stale' : 'complete',
        arm: 'M4b',
        snapshot_id: id(21),
        manifest_hash: 'b'.repeat(64),
        prompt_version: 'assessment-rag-v1',
        comparison_key: compKey,
        evidence_version: 2,
        decision_confirmed: true,
        can_submit_feedback: ragCanSubmitFeedback,
        feedback: [...savedFeedbackByPair.values()],
        slots: [
          {
            slot: 'A',
            actual_model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
            ratings: [
              {
                task_id: 'task1',
                criterion: 'task_achievement',
                score: ragRevoked ? null : 64,
                evidence_kind: ragRevoked ? 'abstain' : 'missing_requirement',
                quotes: [],
                guidance: ragRevoked
                  ? []
                  : [
                      {
                        chunk_id: id(30),
                        source_id: id(31),
                        source_key: 'S1',
                        version: 1,
                        kind: 'rule',
                        body: 'Xác nhận đủ ngày và giờ họp ở toàn văn.',
                      },
                      {
                        chunk_id: id(32),
                        source_id: id(33),
                        source_key: 'E1',
                        version: 1,
                        kind: 'example',
                        body: 'Ví dụ thiếu giờ họp E1.',
                      },
                    ],
                reason: ragRevoked
                  ? 'Căn cứ trích dẫn đã bị thu hồi.'
                  : 'Chỉ nêu ngày, chưa nêu giờ họp cụ thể.',
                abstain_code: ragRevoked ? 'insufficient_source' : null,
                needs_review: true,
              },
              {
                task_id: 'task2',
                criterion: 'task_achievement',
                score: 84,
                evidence_kind: 'cited',
                quotes: ['Move sync.'],
                guidance: [
                  {
                    chunk_id: id(34),
                    source_id: id(35),
                    source_key: 'RULE-T2-TA',
                    version: 1,
                    kind: 'rule',
                    body: 'Đủ đề xuất, lý do và bước tiếp theo.',
                  },
                ],
                reason: 'Đủ các ý chính của đề bài.',
                abstain_code: null,
                needs_review: false,
              },
            ],
          },
        ],
      });
    }
    if (path === '/lessons/' + lesson + '/assessment-feedback' && req.method() === 'POST') {
      expect(req.headers()['idempotency-key']).toBeTruthy();
      const body = req.postDataJSON() as {
        task_id: string;
        criterion: string;
        teacher_score: number;
        error_tag: string;
        rationale: string;
        expected_revision: number;
      };
      const key = `${body.task_id}:${body.criterion}`;
      const prior = savedFeedbackByPair.get(key);
      const currentRev = prior?.revision ?? 0;
      if (body.expected_revision !== currentRev) {
        return reply({ code: 'VERSION_CONFLICT' }, 409);
      }
      feedbackPosts += 1;
      const nextRev = currentRev + 1;
      const record = {
        feedback_id: id(40 + feedbackPosts),
        task_id: body.task_id,
        criterion: body.criterion,
        teacher_score: body.teacher_score,
        error_tag: body.error_tag,
        rationale: body.rationale,
        revision: nextRev,
        state: 'recorded' as const,
        updated_at: new Date().toISOString(),
      };
      savedFeedbackByPair.set(key, record);
      return reply(
        {
          feedback_id: record.feedback_id,
          revision: nextRev,
          state: 'recorded',
          example_review_id: null,
          example_verdict: null,
        },
        201,
      );
    }
    if (
      path.includes('assignments') ||
      path.includes('substitute-requests') ||
      path.includes('notifications') ||
      path.includes('attachments')
    )
      return reply({ items: [], next_cursor: null });
    return reply({ code: 'NOT_FOUND' }, 404);
  });

  // 1) Flag OFF -> zero RAG panel DOM and zero /assessment-rag requests
  await page.goto('/teacher/buoi-hoc/' + lesson);
  await expect(panel(page)).toContainText('Chấm chéo bài Viết');
  await expect(page.getByTestId('assessment-rag-qa-panel')).toHaveCount(0);
  expect(ragRequests).toBe(0);

  // 2) Flag ON -> displays academic calibration matrix, contextual defaults, >=44px sheet buttons, and post-reload revision hydration
  ragPreviewEnabled = true;
  await page.reload();
  const ragBox = page.getByTestId('assessment-rag-qa-panel');
  await expect(ragBox).toBeVisible();
  await expect(ragBox).toContainText('Đối chiếu căn cứ');
  await expect(ragBox).toContainText('Câu trong bài');
  await expect(ragBox).toContainText('Hướng dẫn chấm');
  await expect(ragBox).toContainText('[S1 v1]');
  await expect(ragBox).toContainText('[E1 v1]');
  await expect(ragBox).toContainText('Cần xem lại');

  await ragBox.getByTestId('rag-matrix-cell-task1-task_achievement').click();
  const inspectorSheet = page.getByTestId('assessment-rag-inspector-sheet');
  await expect(inspectorSheet).toBeVisible();
  const feedbackForm = inspectorSheet.getByTestId('assessment-rag-feedback-form');
  await expect(feedbackForm.locator('input[type="number"]')).toHaveValue('64');
  await expect(feedbackForm.locator('select')).toHaveValue('other');

  // Sparse matrix disables missing criteria (CC/LR/GRA) so Sheet never shows mismatched criterion data
  await expect(inspectorSheet.getByRole('button', { name: 'CC', exact: true })).toBeDisabled();
  await expect(inspectorSheet.getByRole('button', { name: 'LR', exact: true })).toBeDisabled();
  await expect(inspectorSheet.getByRole('button', { name: 'GRA', exact: true })).toBeDisabled();

  // Verify all interactive buttons inside Sheet satisfy >= 44px touch target
  const smallSheetButtons = await inspectorSheet.evaluate((el) =>
    Array.from(el.querySelectorAll('button'))
      .map((b) => Math.round(b.getBoundingClientRect().height))
      .filter((h) => h > 0 && h < 44),
  );
  expect(smallSheetButtons).toEqual([]);

  await feedbackForm.locator('select').selectOption('missing_time');
  await feedbackForm.locator('textarea').fill('Thiếu giờ họp cụ thể trong toàn văn.');
  await inspectorSheet.getByRole('button', { name: 'Lưu nhận xét thử nghiệm' }).click();
  await expect(inspectorSheet).toContainText('Đã lưu nhận xét thử nghiệm (bản 1)');
  await expect(inspectorSheet.getByTestId('assessment-rag-saved-revision')).toContainText(
    'Đã lưu bản 1',
  );
  expect(feedbackPosts).toBe(1);

  // Switching to Bài 2 · TA must use contextual default (84 / other) with clean rationale
  await inspectorSheet.getByRole('button', { name: 'Bài 2', exact: true }).click();
  await expect(feedbackForm.locator('input[type="number"]')).toHaveValue('84');
  await expect(feedbackForm.locator('select')).toHaveValue('other');
  await expect(feedbackForm.locator('textarea')).toHaveValue('');

  // Reload page -> saved rev 1 hydrates and allows updating to rev 2 without 409 VERSION_CONFLICT
  await page.reload();
  await expect(ragBox.getByTestId('rag-matrix-saved-task1-task_achievement')).toContainText(
    'Đã lưu v1',
  );
  await ragBox.getByTestId('rag-matrix-cell-task1-task_achievement').click();
  await expect(inspectorSheet).toBeVisible();
  await expect(inspectorSheet.getByTestId('assessment-rag-saved-revision')).toContainText(
    'Đã lưu bản 1',
  );
  await expect(feedbackForm.locator('input[type="number"]')).toHaveValue('64');
  await expect(feedbackForm.locator('select')).toHaveValue('missing_time');
  await expect(feedbackForm.locator('textarea')).toHaveValue(
    'Thiếu giờ họp cụ thể trong toàn văn.',
  );
  await feedbackForm.locator('input[type="number"]').fill('62');
  await feedbackForm.locator('textarea').fill('Cập nhật bản 2 sau khi tải lại trang.');
  const rev2Reload = page.waitForResponse(
    (resp) => resp.url().includes('/assessment-rag') && resp.status() === 200,
  );
  await inspectorSheet.getByRole('button', { name: 'Lưu nhận xét thử nghiệm' }).click();
  await expect(inspectorSheet).toContainText('Đã lưu nhận xét thử nghiệm (bản 2)');
  await rev2Reload;
  expect(feedbackPosts).toBe(2);

  // 2b) Multi-tab VERSION_CONFLICT recovery: another tab saves rev 3 while this tab edits a local draft
  savedFeedbackByPair.set('task1:task_achievement', {
    feedback_id: id(99),
    task_id: 'task1',
    criterion: 'task_achievement',
    teacher_score: 60,
    error_tag: 'missing_day',
    rationale: 'Bản 3 được lưu từ tab khác.',
    revision: 3,
    state: 'recorded',
    updated_at: new Date().toISOString(),
  });
  await feedbackForm.locator('textarea').fill('Nháp cục bộ đang gõ trước khi xung đột.');
  await inspectorSheet.getByRole('button', { name: 'Lưu nhận xét thử nghiệm' }).click();
  await expect(inspectorSheet).toContainText('Thông tin vừa được cập nhật');
  await expect(inspectorSheet.getByTestId('assessment-rag-saved-revision')).toContainText(
    'Đã lưu bản 3',
  );
  const resetDraftBtn = inspectorSheet.getByTestId('assessment-rag-reset-draft');
  await expect(resetDraftBtn).toBeVisible();
  await resetDraftBtn.click();
  await expect(feedbackForm.locator('input[type="number"]')).toHaveValue('60');
  await expect(feedbackForm.locator('select')).toHaveValue('missing_day');
  await expect(feedbackForm.locator('textarea')).toHaveValue('Bản 3 được lưu từ tab khác.');
  await feedbackForm.locator('textarea').fill('Cập nhật bản 4 sau khi đồng bộ xung đột.');
  await inspectorSheet.getByRole('button', { name: 'Lưu nhận xét thử nghiệm' }).click();
  await expect(inspectorSheet).toContainText('Đã lưu nhận xét thử nghiệm (bản 4)');
  expect(feedbackPosts).toBe(3);

  // 3) Revoked source -> stale badge, citation removed immediately, stale hint shown in Sheet
  //    When can_submit_feedback=false (stale-only run without live comparison), form switches to read-only
  ragRevoked = true;
  ragCanSubmitFeedback = false;
  await page.reload();
  await expect(ragBox).toContainText('Đã cũ hoặc thu hồi căn cứ');
  await expect(ragBox).toContainText('Không có căn cứ hiệu lực.');
  await expect(ragBox).not.toContainText('[E1 v1]');
  await ragBox.getByTestId('rag-matrix-cell-task1-task_achievement').click();
  await expect(inspectorSheet.getByTestId('assessment-rag-feedback-form')).toHaveCount(0);
  await expect(inspectorSheet.getByTestId('assessment-rag-feedback-readonly')).toBeVisible();
  await expect(inspectorSheet.getByTestId('assessment-rag-stale-feedback-hint')).toBeVisible();
  await expect(inspectorSheet.getByTestId('assessment-rag-saved-revision')).toContainText(
    'Đã lưu bản 4',
  );
});
