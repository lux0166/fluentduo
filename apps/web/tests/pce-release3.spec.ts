import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Enrollment, User } from '../src/api';

const NOW = '2026-12-04T10:00:00.000Z';

const teacherId = '00000000-0000-4000-8000-000000002001';
const studentId = '00000000-0000-4000-8000-000000002002';
const courseId = '00000000-0000-4000-8000-000000002003';
const enrollmentId = '00000000-0000-4000-8000-000000002004';
const frameworkId = '00000000-0000-4000-8000-000000002005';
const continuationFrameworkId = '00000000-0000-4000-8000-000000002006';
const module1Id = '00000000-0000-4000-8000-000000002007';
const module2Id = '00000000-0000-4000-8000-000000002008';
const evaluationId = '00000000-0000-4000-8000-000000002009';
const stage5PkgId = '00000000-0000-4000-8000-000000002010';
const stage6PkgId = '00000000-0000-4000-8000-000000002011';

const teacherUser: User = {
  id: teacherId,
  display_name: 'Cô Lan',
  email: 'teacher-pce3@example.invalid',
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
  email: 'student-pce3@example.invalid',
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

const PASSING_VALIDATION = {
  passed: true,
  validated_at: NOW,
  axes: {
    difficulty: { passed: true, score: 100, notes: ['CEFR B1 khớp mục tiêu'], issues: [] },
    accuracy: { passed: true, score: 100, notes: ['Đủ tiêu chí và câu hỏi'], issues: [] },
    copyright: { passed: true, score: 100, notes: ['Nguồn hợp lệ'], issues: [] },
    rubric: { passed: true, score: 100, notes: ['Đủ rubric chấm'], issues: [] },
  },
  issues: [],
};

const STAGE5_PACKAGE = {
  id: stage5PkgId,
  student_id: studentId,
  enrollment_id: enrollmentId,
  framework_id: frameworkId,
  module_id: module1Id,
  lesson_id: null,
  booked_lesson_id: null,
  synced_assignment_id: null,
  stage: 'stage_5_module_eval' as const,
  package_type: 'assessment' as const,
  title: 'Đánh giá cuối Module 1: Báo cáo dự án',
  content: {
    summary: 'Kiểm tra phản xạ thì quá khứ đơn và cấu trúc cập nhật tiến độ.',
    target_cefr: 'B1',
    focus_skills: ['reading', 'writing', 'speaking'],
    pass_threshold: 70,
    estimated_minutes: 15,
    questions: [
      {
        id: 'q1',
        skill: 'reading',
        question_kind: 'mcq',
        prompt: 'Chọn câu đúng để báo cáo mốc đã hoàn thành hôm qua.',
        options: [
          'Yesterday we ship the patch.',
          'Yesterday we shipped the patch.',
          'Yesterday we shipping the patch.',
        ],
        correct_option_index: 1,
        rubric_criteria: 'Chọn đúng quá khứ đơn cho mốc thời gian đã qua.',
        cefr_level: 'B1',
        points: 50,
        target_topic: 'status-update',
      },
      {
        id: 'q2',
        skill: 'listening',
        question_kind: 'mcq',
        prompt: 'Cụm từ nào dùng để chốt hạn bàn giao rõ ràng?',
        options: ['Maybe sometime later.', 'We will deliver by Friday 5 PM.', 'It is fine maybe.'],
        correct_option_index: 1,
        rubric_criteria: 'Nhận diện cụm từ chốt mốc thời gian cụ thể.',
        cefr_level: 'B1',
        points: 50,
        target_topic: 'scheduling',
      },
      {
        id: 'q3',
        skill: 'writing',
        question_kind: 'short_answer',
        prompt: 'Viết 1 câu cập nhật tiến độ tính năng đăng nhập.',
        rubric_criteria: 'Đúng thì và rõ trạng thái hoàn thành.',
        cefr_level: 'B1',
        points: 20,
        target_topic: 'status-update',
      },
    ],
  },
  provenance: 'hybrid' as const,
  validation_report: PASSING_VALIDATION,
  review_status: 'approved' as const,
  reviewed_by: teacherId,
  review_note: null,
  reviewed_at: NOW,
  version: 2,
  created_at: NOW,
  updated_at: NOW,
  items: [],
};

const STAGE6_CONTENT = {
  summary: 'Hoàn thành chương trình Giao tiếp công việc với tiến bộ rõ rệt ở Nghe và Nói.',
  entry_cefr: 'A2',
  exit_cefr: 'B1',
  cefr_gain_steps: 1,
  entry_skill_scores: { listening: 42, reading: 48, speaking: 38, writing: 44 },
  exit_skill_scores: { listening: 72, reading: 74, speaking: 68, writing: 66 },
  skill_deltas: {
    listening: { entry: 42, exit: 72, delta: 30 },
    reading: { entry: 48, exit: 74, delta: 26 },
    speaking: { entry: 38, exit: 68, delta: 30 },
    writing: { entry: 44, exit: 66, delta: 22 },
  },
  completed_modules_count: 2,
  total_lessons_completed: 8,
  key_achievements: ['Tăng +30% Nghe & Nói họp nhóm', 'Chủ động trình bày mốc bàn giao B1'],
  remaining_focus: ['Mở rộng từ vựng đàm phán B2', 'Nâng tốc độ viết email tổng hợp'],
  continuation_roadmap: {
    next_target_cefr: 'B2',
    recommended_weeks: 10,
    recommended_track_title: 'Thuyết trình & Đàm phán B1 → B2',
    focus_skills: ['speaking', 'writing'],
    next_milestones: [
      {
        module_index: 1,
        title: 'Module 1: Trình bày số liệu & phản biện',
        target_cefr: 'B2',
        focus_skills: ['speaking', 'listening'],
        estimated_lessons: 4,
      },
      {
        module_index: 2,
        title: 'Module 2: Đàm phán phạm vi & email điều hành',
        target_cefr: 'B2',
        focus_skills: ['writing', 'speaking'],
        estimated_lessons: 4,
      },
    ],
  },
};

function buildStage6Package(reviewStatus: 'pending_review' | 'approved', version = 1) {
  return {
    id: stage6PkgId,
    student_id: studentId,
    enrollment_id: enrollmentId,
    framework_id: frameworkId,
    module_id: null,
    lesson_id: null,
    booked_lesson_id: null,
    synced_assignment_id: null,
    stage: 'stage_6_final_report' as const,
    package_type: 'competency_report' as const,
    title: 'Báo cáo năng lực cuối khóa A2 → B1',
    content: STAGE6_CONTENT,
    provenance: 'hybrid' as const,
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

const SAMPLE_FRAMEWORK = {
  id: frameworkId,
  student_id: studentId,
  enrollment_id: enrollmentId,
  assessment_mode: 'full' as const,
  status: 'active' as const,
  entry_cefr: 'A2' as const,
  target_cefr: 'B1' as const,
  provenance: 'ai_live' as const,
  approved_by: teacherId,
  approved_at: NOW,
  version: 2,
  created_at: NOW,
  updated_at: NOW,
  validation_report: PASSING_VALIDATION,
  learner_profile: {
    entry_cefr: 'A2',
    target_cefr: 'B1',
    skill_scores: { listening: 42, reading: 48, speaking: 38, writing: 44 },
    strengths: ['Đọc hiểu email ngắn'],
    priority_gaps: [],
    weak_topics: ['meetings'],
  },
  roadmap: {
    title: 'Giao tiếp công việc A2 → B1',
    total_weeks: 8,
    weekly_cadence: { sessions_per_week: 2, minutes_per_session: 60 },
    module_outlines: [
      {
        module_index: 1,
        title: 'Báo cáo tiến độ dự án',
        target_cefr: 'B1',
        focus_skills: ['speaking', 'listening'],
        estimated_lessons: 4,
      },
    ],
  },
};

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

test('Flow G: student submits Stage 5 module evaluation on /student/lo-trinh, teacher grades on /teacher/hoc-vien, and adapted Module 2 appears in review queue with adaptation badge', async ({
  page,
}) => {
  let activeActor: User = studentUser;
  let evalStatus: 'assigned' | 'submitted' | 'graded' = 'assigned';
  let submittedAnswers: Record<string, string | number> = {};
  let submitIdempotencyKey: string | undefined;
  let gradePayload: Record<string, unknown> | null = null;
  let adaptedModuleDrafted = false;

  const currentEvaluation = () => ({
    id: evaluationId,
    framework_id: frameworkId,
    module_id: module1Id,
    enrollment_id: enrollmentId,
    student_id: studentId,
    package_id: stage5PkgId,
    status: evalStatus,
    student_answers: submittedAnswers,
    skill_scores:
      evalStatus === 'graded'
        ? { listening: 76, reading: 80, speaking: 72, writing: 70 }
        : evalStatus === 'submitted'
          ? { listening: 100, reading: 100 }
          : {},
    overall_score: evalStatus === 'graded' ? 75 : evalStatus === 'submitted' ? 100 : null,
    achieved_cefr: evalStatus === 'graded' ? 'B1' : null,
    mastery_decision: evalStatus === 'graded' ? 'advance' : null,
    adaptation_summary:
      evalStatus === 'graded'
        ? {
            mastery_decision: 'advance',
            overall_score: 75,
            achieved_cefr: 'B1',
            recommended_next_cefr: 'B1',
            weak_remaining_topics: ['email-followup'],
            mastered_topics: ['status-update'],
            adaptation_rationale_vi:
              'Đạt ngưỡng Module 1, chuyển sang Module 2 tập trung phản biện.',
          }
        : evalStatus === 'submitted'
          ? {
              objective_scoring: {
                objective_score_pct: 100,
                per_skill_objective_scores: { reading: 100, listening: 100 },
              },
            }
          : {},
    next_module_id: adaptedModuleDrafted ? module2Id : null,
    teacher_feedback:
      evalStatus === 'graded' ? 'Phát âm rõ, duy trì cấu trúc 3 bước sang Module 2.' : null,
    graded_by: evalStatus === 'graded' ? teacherId : null,
    submitted_at: evalStatus !== 'assigned' ? NOW : null,
    graded_at: evalStatus === 'graded' ? NOW : null,
    created_at: NOW,
    updated_at: NOW,
    package: STAGE5_PACKAGE,
  });

  const adaptedModule2 = {
    id: module2Id,
    framework_id: frameworkId,
    module_index: 2,
    title: 'Module 2: Trình bày số liệu & phản biện',
    target_cefr: 'B1',
    learning_objectives: ['Trình bày số liệu tăng giảm', 'Phản hồi câu hỏi trễ tiến độ'],
    topics: ['metrics', 'qa'],
    status: 'pending_review',
    synced_plan_id: null,
    approved_by: null,
    approved_at: null,
    version: 1,
    adapted_from_evaluation_id: evaluationId,
    adaptation_notes: 'Đạt ngưỡng Module 1 (75%), chuyển sang Module 2 mục tiêu B1.',
    created_at: NOW,
    updated_at: NOW,
    lessons: [],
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
    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [enrollmentRecord], next_cursor: null } });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: enrollmentRecord });
    }
    if (path === `/api/v1/enrollments/${enrollmentId}/credit-ledger`) {
      return route.fulfill({
        json: {
          totals: { available: 8, reserved: 0, consumed: 4, total: 12 },
          detailed_totals: {
            available: 8,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 4,
            refunded: 0,
            total: 12,
          },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === `/api/v1/students/${studentId}`) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'Minh Học Viên',
          email: 'student-pce3@example.invalid',
          phone: null,
          goal: 'Giao tiếp công việc',
          current_level: 'A2',
          notes: null,
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      });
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
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({
        json: {
          framework: SAMPLE_FRAMEWORK,
          modules: [],
          packages: [],
          notice: null,
        },
      });
    }
    if (path === '/api/v1/student/pce/competency-report' && req.method() === 'GET') {
      const ev = currentEvaluation();
      return route.fulfill({
        json: {
          framework_id: frameworkId,
          enrollment_id: enrollmentId,
          entry_cefr: 'A2',
          target_cefr: 'B1',
          evaluations: [ev],
          active_evaluation: ev,
          competency_report: null,
          continuation_framework_id: null,
        },
      });
    }
    if (
      path === `/api/v1/student/pce/evaluations/${evaluationId}/submit` &&
      req.method() === 'POST'
    ) {
      const body = req.postDataJSON() as { answers: Record<string, string | number> };
      submittedAnswers = body.answers;
      submitIdempotencyKey = req.headers()['idempotency-key'];
      evalStatus = 'submitted';
      return route.fulfill({
        json: {
          evaluation: currentEvaluation(),
          objective_scoring: {
            objective_score_pct: 100,
            answered_count: 2,
            total_objective_count: 2,
            correct_count: 2,
            earned_points: 100,
            total_objective_points: 100,
            per_skill_objective_scores: { reading: 100, listening: 100 },
            weak_topics: [],
            mastered_topics: ['status-update', 'scheduling'],
          },
        },
      });
    }
    if (
      path === `/api/v1/teacher/pce/enrollments/${enrollmentId}/evaluations` &&
      req.method() === 'GET'
    ) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          framework_id: frameworkId,
          evaluations: [currentEvaluation()],
        },
      });
    }
    if (
      path === `/api/v1/teacher/pce/evaluations/${evaluationId}/grade` &&
      req.method() === 'POST'
    ) {
      gradePayload = req.postDataJSON() as Record<string, unknown>;
      evalStatus = 'graded';
      adaptedModuleDrafted = true;
      return route.fulfill({
        json: {
          evaluation: currentEvaluation(),
          adaptation: {
            mastery_decision: 'advance',
            overall_score: 75,
            achieved_cefr: 'B1',
            score_delta_by_skill: { listening: 34, reading: 32, speaking: 34, writing: 26 },
            weak_remaining_topics: ['email-followup'],
            mastered_topics: ['status-update'],
            recommended_next_cefr: 'B1',
            recommended_scaffolding: 'moderate',
            adaptation_rationale_vi:
              'Đạt ngưỡng Module 1, chuyển sang Module 2 tập trung phản biện.',
          },
          next_module: adaptedModule2,
          final_report_package: null,
        },
      });
    }
    if (path === '/api/v1/teacher/pce/review-queue' && req.method() === 'GET') {
      const items = adaptedModuleDrafted
        ? [
            {
              module: adaptedModule2,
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
            },
          ]
        : [];
      return route.fulfill({ json: { items, packages: [], total: items.length } });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Student submits assigned Stage 5 checkpoint on /student/lo-trinh
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student/lo-trinh');

  const evalCard = page.getByTestId('pce-student-module-eval');
  await expect(evalCard).toBeVisible();
  await expect(evalCard.getByText('Cần hoàn thành', { exact: true })).toBeVisible();

  await evalCard.getByRole('radio', { name: 'Yesterday we shipped the patch.' }).check();
  await evalCard.getByRole('radio', { name: 'We will deliver by Friday 5 PM.' }).check();
  await evalCard
    .getByLabel('Câu trả lời')
    .fill('We completed the login update yesterday and deployed to staging.');

  expect(
    await countNavyElements(
      page,
      '[data-testid="pce-student-module-eval"], [data-testid="pce-student-module-eval"] *',
    ),
  ).toBe(0);
  await expectZeroHorizontalOverflow(page);

  await evalCard.getByRole('button', { name: 'Nộp bài đánh giá' }).click();
  await expect.poll(() => submitIdempotencyKey).toBeTruthy();
  expect(submittedAnswers).toMatchObject({
    q1: 1,
    q2: 1,
  });
  await expect(evalCard.getByText('Chờ giáo viên chấm', { exact: true })).toBeVisible();

  // 2. Teacher grades submitted evaluation on /teacher/hoc-vien?ho-so=...
  activeActor = teacherUser;
  await page.goto(`/teacher/hoc-vien?ho-so=${enrollmentId}`);
  const grader = page.getByTestId(`pce-teacher-eval-grader-${evaluationId}`);
  await expect(grader).toBeVisible();
  await expect(grader.getByLabel('Nghe', { exact: true })).toHaveValue('100');
  await expect(grader.getByLabel('Đọc', { exact: true })).toHaveValue('100');

  await grader.getByLabel('Nghe', { exact: true }).fill('76');
  await grader.getByLabel('Đọc', { exact: true }).fill('80');
  await grader.getByLabel('Nói', { exact: true }).fill('72');
  await grader.getByLabel('Viết', { exact: true }).fill('70');
  await grader
    .getByLabel('Nhận xét', { exact: true })
    .fill('Phát âm rõ, duy trì cấu trúc 3 bước sang Module 2.');

  await grader.getByRole('button', { name: 'Chấm & điều chỉnh lộ trình' }).click();
  await expect
    .poll(() => gradePayload)
    .toMatchObject({
      skill_scores: { listening: 76, reading: 80, speaking: 72, writing: 70 },
      teacher_feedback: 'Phát âm rõ, duy trì cấu trúc 3 bước sang Module 2.',
    });
  await expect(grader.getByText(/Đã chấm và tạo bản nháp M2 chờ duyệt/)).toBeVisible();

  // 3. Adapted Module 2 appears in unified /teacher/kiem-duyet-noi-dung with adaptation badge
  await page.goto('/teacher/kiem-duyet-noi-dung');
  const m2Card = page.getByTestId(`pce-review-card-${module2Id}`);
  await expect(m2Card).toBeVisible();
  await expect(m2Card.getByTestId('pce-adaptation-badge')).toHaveText('Điều chỉnh từ đánh giá');
  await expect(m2Card.getByTestId('pce-adaptation-notes')).toContainText('Đạt ngưỡng Module 1');

  await expectZeroHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectZeroHorizontalOverflow(page);
});

test('Flow H: Stage 6 report stays hidden before approval, teacher approves in review queue with Dual-Polygon preview, student views Entry-vs-Exit Spider and starts continuation with zero Navy/overflow', async ({
  page,
}) => {
  let activeActor: User = studentUser;
  let stage6Approved = false;
  let stage6ApprovePayload: Record<string, unknown> | null = null;
  let startedContinuationId: string | null = null;
  let continuationPayload: Record<string, unknown> | null = null;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: activeActor });
    if (path === '/api/v1/auth/csrf')
      return route.fulfill({ json: { csrf_token: 'c'.repeat(64) } });
    if (path === '/api/v1/student/first-conversation') {
      return route.fulfill({ json: { available: false } });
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
          totals: { available: 0, reserved: 0, consumed: 12, total: 12 },
          detailed_totals: {
            available: 0,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 12,
            refunded: 0,
            total: 12,
          },
          items: [],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/student/pce/roadmap') {
      return route.fulfill({
        json: {
          framework: SAMPLE_FRAMEWORK,
          modules: [],
          packages: [],
          notice: null,
        },
      });
    }
    if (path === '/api/v1/student/pce/competency-report' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          framework_id: frameworkId,
          enrollment_id: enrollmentId,
          entry_cefr: 'A2',
          target_cefr: 'B1',
          evaluations: [],
          active_evaluation: null,
          // Return pending_review before approval to prove UI RBAC ALSO hides unapproved Stage 6 reports
          competency_report: stage6Approved
            ? buildStage6Package('approved', 2)
            : buildStage6Package('pending_review', 1),
          continuation_framework_id: startedContinuationId,
        },
      });
    }
    if (path === '/api/v1/teacher/pce/review-queue' && req.method() === 'GET') {
      const pendingPackages = stage6Approved
        ? []
        : [
            {
              package: buildStage6Package('pending_review', 1),
              booked_lesson_id: null,
              lesson_starts_at: null,
              enrollment_id: enrollmentId,
              student_id: studentId,
              student_name: 'Minh Học Viên',
              course_title: 'Tiếng Anh Công Việc 1-1',
              auto_release_remedial: false,
              validation_report: PASSING_VALIDATION,
              retrieved_citations: [],
            },
          ];
      return route.fulfill({
        json: { items: [], packages: pendingPackages, total: pendingPackages.length },
      });
    }
    if (path === `/api/v1/teacher/pce/packages/${stage6PkgId}/review` && req.method() === 'PATCH') {
      stage6ApprovePayload = req.postDataJSON() as Record<string, unknown>;
      stage6Approved = true;
      return route.fulfill({
        json: {
          package: buildStage6Package('approved', 2),
          synced_assignment_id: null,
        },
      });
    }
    if (
      path === '/api/v1/student/pce/competency-report/start-continuation' &&
      req.method() === 'POST'
    ) {
      continuationPayload = req.postDataJSON() as Record<string, unknown>;
      startedContinuationId = continuationFrameworkId;
      return route.fulfill({
        status: 201,
        json: {
          continuation_framework_id: continuationFrameworkId,
          framework: {
            ...SAMPLE_FRAMEWORK,
            id: continuationFrameworkId,
            status: 'draft_preview',
            entry_cefr: 'B1',
            target_cefr: 'B2',
            enrollment_id: null,
          },
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });

  // 1. Before approval: student MUST NOT see pending Stage 6 Competency Report
  await page.setViewportSize({ width: 1366, height: 650 });
  await page.goto('/student/lo-trinh');
  await expect(page.getByTestId('pce-student-roadmap')).toBeVisible();
  await expect(page.getByTestId('pce-competency-report')).toHaveCount(0);

  // 2. Teacher approves Stage 6 Competency Report in unified review queue
  activeActor = teacherUser;
  await page.goto('/teacher/kiem-duyet-noi-dung');
  const queue = page.getByTestId('pce-teacher-review-queue');
  await queue.getByRole('button', { name: /Đánh giá & Báo cáo/ }).click();

  const stage6Card = queue.getByTestId(`pce-review-package-card-${stage6PkgId}`);
  await expect(stage6Card).toBeVisible();
  await expect(stage6Card.getByTestId('pce-entry-exit-spider')).toBeVisible();
  await expect(stage6Card.locator('.pce-axis-pill')).toHaveCount(4);

  // Ensure teacher workspace PCE card has zero fontWeight >= 700
  const hasHeavyWeight = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="pce-teacher-review-queue"]');
    if (!root) return true;
    for (const el of root.querySelectorAll('*')) {
      if (Number(getComputedStyle(el).fontWeight) >= 700) return true;
    }
    return false;
  });
  expect(hasHeavyWeight).toBe(false);

  await stage6Card.getByRole('button', { name: 'Phê duyệt & phát hành' }).click();
  await expect
    .poll(() => stage6ApprovePayload)
    .toMatchObject({ action: 'approve', expected_version: 1 });
  await expect(queue.getByText('Đã phê duyệt và phát hành báo cáo năng lực.')).toBeVisible();

  // 3. Student sees Dual-Polygon Entry-vs-Exit Spider Chart & starts continuation roadmap
  activeActor = studentUser;
  await page.goto('/student/lo-trinh');

  const reportCard = page.getByTestId('pce-competency-report');
  await expect(reportCard).toBeVisible();
  await expect(reportCard.locator('polygon.pce-radar-entry')).toBeVisible();
  await expect(reportCard.locator('polygon.pce-radar-exit')).toBeVisible();
  await expect(reportCard.getByText('A2 → B1', { exact: true }).first()).toBeVisible();
  await expect(reportCard.getByText('+1 bậc', { exact: true }).first()).toBeVisible();
  await expect(reportCard.getByText('Thành tựu', { exact: true })).toBeVisible();
  await expect(reportCard.getByText('Trọng tâm tiếp theo', { exact: true })).toBeVisible();
  await expect(reportCard.getByTestId('pce-continuation-preview')).toBeVisible();
  await expect(reportCard.getByRole('button', { name: 'In / Lưu PDF' })).toBeVisible();

  // Zero Navy & zero horizontal overflow
  expect(
    await countNavyElements(
      page,
      '[data-testid="pce-competency-report"], [data-testid="pce-competency-report"] *',
    ),
  ).toBe(0);
  await expectZeroHorizontalOverflow(page);

  await reportCard.getByRole('button', { name: 'Bắt đầu lộ trình tiếp nối' }).click();
  await expect.poll(() => continuationPayload).toMatchObject({ report_package_id: stage6PkgId });
  await expect(reportCard.getByTestId('pce-continuation-started-badge')).toContainText(
    'Đã khởi tạo lộ trình tiếp nối',
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await expectZeroHorizontalOverflow(page);
});
