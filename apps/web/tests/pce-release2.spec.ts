import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Enrollment, Lesson, User } from '../src/api';

const NOW = '2026-12-04T10:00:00.000Z';
const LESSON_START = '2026-12-06T09:00:00.000Z';
const LESSON_END = '2026-12-06T10:00:00.000Z';

const teacherId = '00000000-0000-4000-8000-000000001001';
const studentId = '00000000-0000-4000-8000-000000001002';
const courseId = '00000000-0000-4000-8000-000000001003';
const enrollmentId = '00000000-0000-4000-8000-000000001004';
const lessonId = '00000000-0000-4000-8000-000000001005';
const frameworkId = '00000000-0000-4000-8000-000000001006';
const moduleId = '00000000-0000-4000-8000-000000001007';
const stage3PkgId = '00000000-0000-4000-8000-000000001008';
const stage4PkgId = '00000000-0000-4000-8000-000000001009';
const syncedAssignmentId = '00000000-0000-4000-8000-000000001010';
const audioAssetId = '00000000-0000-4000-8000-000000001011';
const pdfAssetId = '00000000-0000-4000-8000-000000001012';

const teacherUser: User = {
  id: teacherId,
  display_name: 'Cô Lan',
  email: 'teacher-pce2@example.invalid',
  roles: ['teacher'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: NOW,
};

const studentUser: User = {
  id: studentId,
  display_name: 'Minh Học Viên',
  email: 'student-pce2@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: NOW,
};

const enrollmentRecord: Enrollment = {
  id: enrollmentId,
  student_id: studentId,
  mentor_id: teacherId,
  course_id: courseId,
  course_title_snapshot: 'Tiếng Anh Công Việc 1-1',
  student_display_name: 'Minh Học Viên',
  mentor_display_name: 'Cô Lan',
  package_units_snapshot: 12,
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
  status: 'active',
  version: 1,
  created_at: NOW,
};

const lessonRecord: Lesson = {
  id: lessonId,
  enrollment_id: enrollmentId,
  teacher_id: teacherId,
  student_id: studentId,
  availability_id: '00000000-0000-4000-8000-000000001099',
  starts_at: LESSON_START,
  ends_at: LESSON_END,
  duration_minutes: 60,
  status: 'scheduled',
  lesson_kind: 'regular',
  meeting_url: 'https://meet.google.com/pce-r2-demo',
  cancellation_policy: null,
  cancellation_reason: null,
  cancelled_at: null,
  ended_at: null,
  rescheduled_from_id: null,
  reschedule_count: 0,
  series_id: null,
  has_notes: true,
  course_title_snapshot: 'Tiếng Anh Công Việc 1-1',
  version: 1,
  created_at: NOW,
  actions: {
    can_reschedule: false,
    reschedule_block: null,
    reschedule_limit: 2,
    reschedule_notice_hours: 12,
    reschedule_teacher_id: null,
    can_edit_meeting: true,
    cancellation: null,
    reason_max_length: 500,
    earliest_slot: LESSON_START,
    latest_slot: LESSON_END,
  },
};

const PASSING_VALIDATION = {
  passed: true,
  validated_at: NOW,
  axes: {
    difficulty: { passed: true, score: 100, notes: ['CEFR B1 khớp mục tiêu'], issues: [] },
    accuracy: { passed: true, score: 100, notes: ['Cấu trúc đầy đủ'], issues: [] },
    copyright: { passed: true, score: 100, notes: ['Nguồn CC-BY-4.0'], issues: [] },
    rubric: { passed: true, score: 100, notes: ['Có tiêu chí rõ ràng'], issues: [] },
  },
  issues: [],
};

const STAGE3_CONTENT = {
  duration_minutes: 60,
  target_cefr: 'B1',
  focus_skills: ['speaking', 'listening'],
  objectives: ['Mở đầu báo cáo dự án trong 60 giây', 'Chốt hành động rõ mốc thời gian'],
  warm_up: {
    minutes: 10,
    focus: 'Từ khóa tiến độ',
    prompt: 'Học viên tóm tắt 2 việc vừa hoàn thành tuần này trong 45 giây.',
  },
  core_tasks: [
    {
      minutes: 25,
      title: 'Nghe đoạn họp nhóm & ghi mốc bàn giao',
      teacher_cue: 'Cho nghe 2 lần và sửa phát âm đuôi -ed sau lượt 1.',
      student_task: 'Nghe hội thoại và nêu 3 mốc thời gian kèm người phụ trách.',
    },
    {
      minutes: 15,
      title: 'Đóng vai cập nhật tiến độ',
      teacher_cue: 'Đặt 2 câu hỏi ngắn về rủi ro trễ hạn.',
      student_task: 'Trình bày cập nhật dự án theo khung 3 bước.',
    },
  ],
  wrap_up: {
    minutes: 10,
    takeaway_check: 'Tự sửa lại 2 câu dùng sai thì quá khứ đơn vừa ghi nhận.',
  },
  student_prep: 'Nghe trước hội thoại họp dự án 2 phút và ghi 3 cụm từ mới.',
  practice_drills: [
    {
      skill: 'speaking',
      title: 'Cập nhật nhanh 30 giây',
      cefr_level: 'B1',
      instructions: 'Dùng cấu trúc hiện tại hoàn thành cho kết quả vừa đạt được.',
      prompt: 'Give a 30-second update on this week milestone.',
      estimated_minutes: 5,
    },
  ],
};

const STAGE4_CONTENT = {
  summary: 'Củng cố thì quá khứ đơn và phát âm đuôi -ed sau buổi họp thử.',
  target_cefr: 'B1',
  focus_skills: ['speaking', 'writing'],
  error_focus: [
    {
      skill: 'speaking',
      category: 'pronunciation',
      pattern: 'Đuôi -ed /t/ và /ɪd/ ở động từ updated, shipped',
    },
    {
      skill: 'writing',
      category: 'grammar',
      pattern: 'Nhầm hiện tại đơn thay cho quá khứ đơn khi báo cáo mốc đã xong',
    },
  ],
  drills: [
    {
      drill_kind: 'error_fix',
      skill: 'writing',
      title: 'Sửa thì trong câu báo cáo',
      cefr_level: 'B1',
      target_error_pattern: 'Quá khứ đơn cho mốc thời gian đã qua',
      instructions: 'Viết lại câu sau cho đúng thì.',
      prompt: 'Yesterday we ship the login fix before 5 PM.',
      answer_hint: 'Yesterday we shipped the login fix before 5 PM.',
      estimated_minutes: 5,
    },
    {
      drill_kind: 'speaking_cue',
      skill: 'speaking',
      title: 'Đọc to 3 câu chứa đuôi -ed',
      cefr_level: 'B1',
      target_error_pattern: 'Phát âm rõ /ɪd/ trong updated, tested',
      instructions: 'Ghi âm 1 lượt chậm và 1 lượt tốc độ tự nhiên.',
      prompt: 'We updated the timeline, tested the API, and shipped the build.',
      answer_hint: 'Tách âm /ɪd/ ở updated và tested; âm /t/ ở shipped.',
      estimated_minutes: 5,
    },
  ],
  estimated_total_minutes: 10,
};

function buildStage3Package(reviewStatus: 'pending_review' | 'approved', version = 1) {
  return {
    id: stage3PkgId,
    student_id: studentId,
    enrollment_id: enrollmentId,
    framework_id: frameworkId,
    module_id: moduleId,
    lesson_id: null,
    booked_lesson_id: lessonId,
    synced_assignment_id: null,
    stage: 'stage_3_pre_lesson',
    package_type: 'lesson_plan',
    title: 'Giáo án: Cập nhật tiến độ dự án B1',
    content: STAGE3_CONTENT,
    provenance: 'hybrid',
    validation_report: PASSING_VALIDATION,
    review_status: reviewStatus,
    reviewed_by: reviewStatus === 'approved' ? teacherId : null,
    review_note: null,
    reviewed_at: reviewStatus === 'approved' ? NOW : null,
    version,
    created_at: NOW,
    updated_at: NOW,
    items: [
      {
        id: '00000000-0000-4000-8000-000000001021',
        content_index_id: audioAssetId,
        item_order: 0,
        item_kind: 'audio_dialogue',
        source_origin: 'retrieved',
        title: 'Hội thoại họp dự án B1 (WAV)',
        source_kind: 'r2_asset',
        cefr_level: 'B1',
        license: 'CC-BY-4.0',
        mime_type: 'audio/wav',
        stream_url: `/api/v1/pce/content-assets/${audioAssetId}/stream`,
        payload: {},
      },
      {
        id: '00000000-0000-4000-8000-000000001022',
        content_index_id: pdfAssetId,
        item_order: 1,
        item_kind: 'reading',
        source_origin: 'retrieved',
        title: 'Phiếu mẫu câu cập nhật dự án (PDF)',
        source_kind: 'r2_asset',
        cefr_level: 'B1',
        license: 'FluentDuo-Internal',
        mime_type: 'application/pdf',
        stream_url: `/api/v1/pce/content-assets/${pdfAssetId}/stream`,
        payload: {},
      },
    ],
  };
}

function buildStage4Package(
  reviewStatus: 'pending_review' | 'approved' | 'auto_released',
  version = 1,
  syncedId: string | null = null,
) {
  return {
    id: stage4PkgId,
    student_id: studentId,
    enrollment_id: enrollmentId,
    framework_id: frameworkId,
    module_id: moduleId,
    lesson_id: null,
    booked_lesson_id: lessonId,
    synced_assignment_id: syncedId,
    stage: 'stage_4_remedial',
    package_type: 'practice',
    title: 'Bài tập củng cố sau buổi: Thì quá khứ & -ed',
    content: STAGE4_CONTENT,
    provenance: 'hybrid',
    validation_report: PASSING_VALIDATION,
    review_status: reviewStatus,
    reviewed_by: reviewStatus === 'approved' ? teacherId : null,
    review_note: null,
    reviewed_at: reviewStatus === 'approved' ? NOW : null,
    version,
    created_at: NOW,
    updated_at: NOW,
    items: [],
  };
}

async function expectZeroHorizontalOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}

async function countNavyElements(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel) => {
    const nodes = Array.from(document.querySelectorAll(sel));
    return nodes.filter((el) => {
      const style = getComputedStyle(el);
      return (
        style.color.includes('13, 28, 77') ||
        style.backgroundColor.includes('13, 28, 77') ||
        style.borderTopColor.includes('13, 28, 77') ||
        style.borderBottomColor.includes('13, 28, 77')
      );
    }).length;
  }, selector);
}

test('Flow E: teacher generates & approves Stage 3 pre-lesson plan with timeline + R2 audio, toggles auto-release, generates Stage 4 remedial drills, and stays overflow-free & weight<=600', async ({
  page,
}) => {
  let stage3Pkg: ReturnType<typeof buildStage3Package> | null = null;
  let stage4Pkg: ReturnType<typeof buildStage4Package> | null = null;
  let autoRelease = false;
  let stage3GenerateKey: string | undefined;
  let stage3ApprovePayload: Record<string, unknown> | null = null;
  let policyPayload: Record<string, unknown> | null = null;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacherUser });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === `/api/v1/lessons/${lessonId}` && req.method() === 'GET') {
      return route.fulfill({ json: lessonRecord });
    }
    if (path === `/api/v1/students/${studentId}` && req.method() === 'GET') {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'Minh Học Viên',
          email: 'student-pce2@example.invalid',
          phone: null,
          goal: 'Giao tiếp công việc',
          current_level: 'B1',
          notes: null,
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}` && req.method() === 'GET') {
      return route.fulfill({ json: enrollmentRecord });
    }
    if (path === `/api/v1/lessons/${lessonId}/agenda`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          focus_prompt: 'Báo cáo tiến độ dự án',
          warmup_tasks: null,
          student_questions: null,
          version: 1,
          updated_at: NOW,
          can_edit_focus: true,
          can_edit_questions: false,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/learning-goals`) {
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, version: 1 },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/notes`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/api/v1/lessons/${lessonId}/vocab-cards`) {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/teaching-context`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          target_description: 'Giao tiếp công việc B1',
          mentor_name: 'Cô Lan',
          current_plan: null,
          latest_assessment: null,
          recent_lessons: [],
          recent_practice_summary: {
            total_sessions: 0,
            completed_sessions: 0,
            due_review_count: 0,
            mastered_review_count: 0,
            skill_breakdown: [],
            recurring_error_categories: [],
            recent_sessions: [],
          },
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/pce-packages` && req.method() === 'GET') {
      const packages = [stage3Pkg, stage4Pkg].filter(Boolean);
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          enrollment_id: enrollmentId,
          auto_release_remedial: autoRelease,
          stage3_package: stage3Pkg,
          stage4_package: stage4Pkg,
          packages,
        },
      });
    }
    if (
      path === `/api/v1/teacher/pce/lessons/${lessonId}/stage3/generate` &&
      req.method() === 'POST'
    ) {
      stage3GenerateKey = req.headers()['idempotency-key'];
      stage3Pkg = buildStage3Package('pending_review', 1);
      return route.fulfill({
        status: 201,
        json: {
          lesson_id: lessonId,
          package: stage3Pkg,
          provenance: 'hybrid',
          retrieved_count: 2,
          generated_count: 1,
        },
      });
    }
    if (path === `/api/v1/teacher/pce/packages/${stage3PkgId}/review` && req.method() === 'PATCH') {
      stage3ApprovePayload = req.postDataJSON() as Record<string, unknown>;
      stage3Pkg = buildStage3Package('approved', 2);
      return route.fulfill({
        json: {
          package: stage3Pkg,
          synced_assignment_id: null,
        },
      });
    }
    if (
      path === `/api/v1/teacher/pce/enrollments/${enrollmentId}/remedial-policy` &&
      req.method() === 'PATCH'
    ) {
      policyPayload = req.postDataJSON() as Record<string, unknown>;
      autoRelease = Boolean(policyPayload.auto_release_remedial);
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          auto_release_remedial: autoRelease,
        },
      });
    }
    if (
      path === `/api/v1/teacher/pce/lessons/${lessonId}/stage4/generate` &&
      req.method() === 'POST'
    ) {
      stage4Pkg = buildStage4Package(
        autoRelease ? 'auto_released' : 'pending_review',
        1,
        autoRelease ? syncedAssignmentId : null,
      );
      return route.fulfill({
        status: 201,
        json: {
          lesson_id: lessonId,
          package: stage4Pkg,
          provenance: 'hybrid',
          auto_released: autoRelease,
          synced_assignment_id: autoRelease ? syncedAssignmentId : null,
          retrieved_count: 0,
          generated_count: 2,
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto(`/teacher/buoi-hoc/${lessonId}`);

  const panel = page.getByTestId('pce-lesson-panel');
  await expect(panel).toBeVisible();

  // 1. Generate Stage 3 pre-lesson package
  const stage3Section = panel.getByTestId('pce-stage3-section');
  await stage3Section.getByRole('button', { name: 'Tạo giáo án' }).click();

  await expect.poll(() => stage3GenerateKey).toBeTruthy();
  await expect(stage3Section.locator('.pce-timeline-bar .pce-timeline-seg')).toHaveCount(3);
  await expect(stage3Section.getByText('Khởi động', { exact: true })).toBeVisible();
  await expect(stage3Section.getByText('Trọng tâm', { exact: true })).toBeVisible();
  await expect(stage3Section.getByText('Tổng kết', { exact: true }).first()).toBeVisible();
  await expect(stage3Section.locator('.pce-axis-pill')).toHaveCount(4);
  await expect(stage3Section.locator('audio.pce-asset-audio')).toHaveAttribute(
    'src',
    `/api/v1/pce/content-assets/${audioAssetId}/stream`,
  );
  await expect(stage3Section.getByRole('link', { name: /Mở PDF/ })).toHaveAttribute(
    'href',
    `/api/v1/pce/content-assets/${pdfAssetId}/stream`,
  );

  // 2. 1-click Approve & Release Stage 3
  await stage3Section.getByRole('button', { name: 'Duyệt & phát hành' }).click();
  await expect
    .poll(() => stage3ApprovePayload)
    .toMatchObject({ action: 'approve', expected_version: 1 });
  await expect(stage3Section.getByText('Đã duyệt', { exact: true })).toBeVisible();

  // 3. Toggle auto_release_remedial switch & generate Stage 4
  const stage4Section = panel.getByTestId('pce-stage4-section');
  const autoSwitch = stage4Section.getByRole('switch', { name: 'Tự phát hành sau buổi học' });
  await expect(autoSwitch).not.toBeChecked();
  await autoSwitch.click({ force: true });
  await expect.poll(() => policyPayload).toMatchObject({ auto_release_remedial: true });
  await expect(autoSwitch).toBeChecked();

  await stage4Section.getByRole('button', { name: 'Tạo bài củng cố' }).click();
  await expect(stage4Section.getByText('Tự phát hành', { exact: true })).toBeVisible();
  await expect(stage4Section.getByRole('link', { name: 'Đã đồng bộ bài tập' })).toHaveAttribute(
    'href',
    `/teacher/hoc-vien/bai-tap/${syncedAssignmentId}?ho-so=${enrollmentId}`,
  );
  await expect(stage4Section.locator('.pce-chip[data-chip="priority"]')).toHaveCount(2);
  await expect(stage4Section.getByTestId('pce-remedial-drill')).toHaveCount(2);

  // Expand answer hint
  await stage4Section.locator('details.pce-drill-hint summary').first().click();
  await expect(
    stage4Section.getByText('Yesterday we shipped the login fix before 5 PM.'),
  ).toBeVisible();

  // Zero >=700 weight, zero IconSparkles, zero horizontal overflow across viewports
  const badWeightOrSparkles = await page.evaluate(() => {
    const root = document.querySelector('.pce-lesson-panel');
    if (!root) return true;
    if (root.querySelector('svg.tabler-icon-sparkles')) return true;
    for (const el of root.querySelectorAll('*')) {
      if (Number(getComputedStyle(el).fontWeight) >= 700) return true;
    }
    return false;
  });
  expect(badWeightOrSparkles).toBe(false);

  await expectZeroHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectZeroHorizontalOverflow(page);
  await page.setViewportSize({ width: 320, height: 844 });
  await expectZeroHorizontalOverflow(page);
});

test('Flow F: unified review queue filters & approves Stage 3/4 packages with 409 recovery, and student lesson view strictly hides pending drafts while showing approved/auto_released', async ({
  page,
}) => {
  let activeActor: User = teacherUser;
  let stage3Pending = true;
  let stage4Pending = true;
  let stage4Version = 1;
  let stage4ConflictInjected = false;
  let stage3ReviewBody: Record<string, unknown> | null = null;
  let stage4ReviewBody: Record<string, unknown> | null = null;
  let studentSeesApproved = false;

  const moduleQueueItem = {
    module: {
      id: moduleId,
      framework_id: frameworkId,
      module_index: 1,
      title: 'Module 1: Giao tiếp họp nhóm',
      target_cefr: 'B1',
      learning_objectives: ['Tóm tắt tiến độ trong 2 phút'],
      topics: ['meetings'],
      status: 'pending_review',
      synced_plan_id: null,
      approved_by: null,
      approved_at: null,
      version: 1,
      created_at: NOW,
      updated_at: NOW,
      lessons: [],
    },
    enrollment_id: enrollmentId,
    student_id: studentId,
    student_name: 'Minh Học Viên',
    course_title: 'Tiếng Anh Công Việc 1-1',
    entry_cefr: 'A2',
    target_cefr: 'B1',
    assessment_mode: 'full',
    provenance: 'hybrid',
    validation_report: PASSING_VALIDATION,
    retrieved_citations: [],
    packages: [],
  };

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: activeActor });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation') {
      return route.fulfill({ json: { available: false } });
    }
    if (path === '/api/v1/teacher/pce/review-queue' && req.method() === 'GET') {
      const pendingPackages = [];
      if (stage3Pending) {
        pendingPackages.push({
          package: buildStage3Package('pending_review', 1),
          booked_lesson_id: lessonId,
          lesson_starts_at: LESSON_START,
          enrollment_id: enrollmentId,
          student_id: studentId,
          student_name: 'Minh Học Viên',
          course_title: 'Tiếng Anh Công Việc 1-1',
          auto_release_remedial: false,
          validation_report: PASSING_VALIDATION,
          retrieved_citations: [
            {
              content_index_id: audioAssetId,
              source_kind: 'r2_asset',
              title: 'Hội thoại họp dự án B1 (WAV)',
              cefr_level: 'B1',
              license: 'CC-BY-4.0',
              mime_type: 'audio/wav',
              r2_key: 'learning-content/b1-meetings.wav',
              stream_url: `/api/v1/pce/content-assets/${audioAssetId}/stream`,
            },
          ],
        });
      }
      if (stage4Pending) {
        pendingPackages.push({
          package: buildStage4Package('pending_review', stage4Version, null),
          booked_lesson_id: lessonId,
          lesson_starts_at: LESSON_START,
          enrollment_id: enrollmentId,
          student_id: studentId,
          student_name: 'Minh Học Viên',
          course_title: 'Tiếng Anh Công Việc 1-1',
          auto_release_remedial: false,
          validation_report: PASSING_VALIDATION,
          retrieved_citations: [],
        });
      }
      return route.fulfill({
        json: {
          items: [moduleQueueItem],
          packages: pendingPackages,
          total: 1 + pendingPackages.length,
        },
      });
    }
    if (path === `/api/v1/teacher/pce/packages/${stage3PkgId}/review` && req.method() === 'PATCH') {
      stage3ReviewBody = req.postDataJSON() as Record<string, unknown>;
      stage3Pending = false;
      return route.fulfill({
        json: {
          package: buildStage3Package('approved', 2),
          synced_assignment_id: null,
        },
      });
    }
    if (path === `/api/v1/teacher/pce/packages/${stage4PkgId}/review` && req.method() === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>;
      if (!stage4ConflictInjected) {
        stage4ConflictInjected = true;
        stage4Version = 2;
        return route.fulfill({
          status: 409,
          json: { code: 'VERSION_CONFLICT', message: 'Phiên bản gói học liệu đã thay đổi.' },
        });
      }
      stage4ReviewBody = body;
      stage4Pending = false;
      return route.fulfill({
        json: {
          package: buildStage4Package('approved', 3, syncedAssignmentId),
          synced_assignment_id: syncedAssignmentId,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}` && req.method() === 'GET') {
      return route.fulfill({ json: lessonRecord });
    }
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [enrollmentRecord], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollmentRecord });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          totals: { available: 10, reserved: 1, consumed: 1, total: 12 },
          detailed_totals: {
            available: 10,
            lesson_reserved: 1,
            refund_held: 0,
            consumed: 1,
            refunded: 0,
            total: 12,
          },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/feedback`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/api/v1/lessons/${lessonId}/recording`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/api/v1/lessons/${lessonId}/attachments`) {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === '/api/v1/teachers') {
      return route.fulfill({
        json: {
          items: [{ id: teacherId, display_name: 'Cô Lan', bio: null, subjects: [] }],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/lessons') {
      return route.fulfill({ json: { items: [lessonRecord], next_cursor: null } });
    }
    if (path === `/api/v1/lessons/${lessonId}/agenda`) {
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          focus_prompt: 'Báo cáo tiến độ dự án',
          warmup_tasks: null,
          student_questions: null,
          version: 1,
          updated_at: NOW,
          can_edit_focus: false,
          can_edit_questions: false,
        },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/learning-goals`) {
      return route.fulfill({
        json: { items: [], available_items: [], can_edit: false, version: 1 },
      });
    }
    if (path === `/api/v1/lessons/${lessonId}/notes`) {
      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    }
    if (path === `/api/v1/lessons/${lessonId}/vocab-cards`) {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === `/api/v1/lessons/${lessonId}/pce-packages` && req.method() === 'GET') {
      if (!studentSeesApproved) {
        return route.fulfill({
          json: {
            lesson_id: lessonId,
            enrollment_id: enrollmentId,
            auto_release_remedial: false,
            stage3_package: buildStage3Package('pending_review', 1),
            stage4_package: buildStage4Package('pending_review', 1, null),
            packages: [
              buildStage3Package('pending_review', 1),
              buildStage4Package('pending_review', 1, null),
            ],
          },
        });
      }
      return route.fulfill({
        json: {
          lesson_id: lessonId,
          enrollment_id: enrollmentId,
          auto_release_remedial: true,
          stage3_package: buildStage3Package('approved', 2),
          stage4_package: buildStage4Package('auto_released', 3, syncedAssignmentId),
          packages: [
            buildStage3Package('approved', 2),
            buildStage4Package('auto_released', 3, syncedAssignmentId),
          ],
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Unified Teacher Review Queue
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/teacher/kiem-duyet-noi-dung');

  const queue = page.getByTestId('pce-teacher-review-queue');
  await expect(queue.getByText('3 bản chờ duyệt')).toBeVisible();

  // Filter to Stage 3 Pre-Lesson
  await queue.getByRole('button', { name: /Giáo án trước buổi/ }).click();
  await expect(queue.getByTestId(`pce-review-card-${moduleId}`)).toHaveCount(0);
  const stage3Card = queue.getByTestId(`pce-review-package-card-${stage3PkgId}`);
  await expect(stage3Card).toBeVisible();
  await expect(stage3Card.locator('.pce-timeline-seg')).toHaveCount(3);
  await expect(stage3Card.locator('.pce-axis-pill')).toHaveCount(4);

  await stage3Card.getByRole('button', { name: 'Phê duyệt & phát hành' }).click();
  await expect
    .poll(() => stage3ReviewBody)
    .toMatchObject({ action: 'approve', expected_version: 1 });
  await expect(queue.getByText('Đã phê duyệt và phát hành.')).toBeVisible();

  // Filter to Stage 4 Remedial + exercise 409 VERSION_CONFLICT recovery
  await queue.getByRole('button', { name: /Bài tập sau buổi/ }).click();
  const stage4Card = queue.getByTestId(`pce-review-package-card-${stage4PkgId}`);
  await expect(stage4Card).toBeVisible();
  await expect(stage4Card.locator('.pce-chip[data-chip="priority"]')).toHaveCount(2);

  await stage4Card.getByRole('button', { name: 'Phê duyệt & phát hành' }).click();
  const reloadBtn = stage4Card.getByRole('button', { name: 'Tải lại' });
  await expect(reloadBtn).toBeVisible();
  await reloadBtn.click();

  // Approve with reloaded version=2
  await expect(stage4Card).toBeVisible();
  await stage4Card.getByRole('button', { name: 'Phê duyệt & phát hành' }).click();
  await expect
    .poll(() => stage4ReviewBody)
    .toMatchObject({ action: 'approve', expected_version: 2 });
  await expect(queue.getByText('Đã phê duyệt và đồng bộ bài tập.')).toBeVisible();
  await expect(queue.getByText('1 bản chờ duyệt')).toBeVisible();

  // 2. Student Lesson Detail — pending drafts strictly hidden
  activeActor = studentUser;
  studentSeesApproved = false;
  await page.goto(`/student/lich-hoc/${lessonId}`);
  await expect(page.getByRole('heading', { name: 'Chi tiết buổi học' })).toBeVisible();
  await expect(page.getByTestId('pce-lesson-panel')).toHaveCount(0);

  // 3. Student Lesson Detail — approved Stage 3 + auto_released Stage 4 visible, zero teacher cues/controls
  studentSeesApproved = true;
  await page.reload();
  const studentPanel = page.getByTestId('pce-lesson-panel');
  await expect(studentPanel).toBeVisible();
  await expect(studentPanel.locator('.pce-timeline-seg')).toHaveCount(3);
  await expect(
    studentPanel.getByText('Nghe hội thoại và nêu 3 mốc thời gian kèm người phụ trách.'),
  ).toBeVisible();
  // Teacher cue must NOT leak to student
  await expect(
    studentPanel.getByText('Cho nghe 2 lần và sửa phát âm đuôi -ed sau lượt 1.'),
  ).toHaveCount(0);
  // Zero teacher validation pills / switches / approve buttons
  await expect(studentPanel.locator('.pce-axis-pill')).toHaveCount(0);
  await expect(studentPanel.getByRole('switch')).toHaveCount(0);
  await expect(studentPanel.getByRole('button', { name: /Duyệt|Phát hành|Tạo lại/ })).toHaveCount(
    0,
  );
  // Stage 4 error chips + synced assignment link
  await expect(studentPanel.locator('.pce-chip[data-chip="priority"]')).toHaveCount(2);
  await expect(studentPanel.getByRole('link', { name: 'Đã đồng bộ bài tập' })).toHaveAttribute(
    'href',
    `/student/bai-tap/${syncedAssignmentId}`,
  );
  await expect(studentPanel.locator('audio.pce-asset-audio')).toHaveAttribute(
    'src',
    `/api/v1/pce/content-assets/${audioAssetId}/stream`,
  );
  expect(await countNavyElements(page, '.pce-lesson-panel, .pce-lesson-panel *')).toBe(0);

  await expectZeroHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectZeroHorizontalOverflow(page);
});
