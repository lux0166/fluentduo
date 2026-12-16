import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Checkbox } from '../src/components/ui/checkbox';
import {
  computeLotDisplayAllocations,
  formatPaymentReferenceLabel,
  isFreeTrialBillingEnrollment,
} from '../src/billing-types';
import {
  buildLearnerFolderTabs,
  buildMobilePracticeSubNav,
  isLearnerMobileNavItemGroupedActive,
  isLearnerNavItemGroupedActive,
} from '../src/components/shell/learner-shell-nav';
import { getClassroomWindowState } from '../src/classroom-window';
import { resolveDistinctDailyTip } from '../src/student-daily-plan';
import { sanitizeDisplayDashes } from '../src/pce/student-roadmap-view';
import { resolveJourneyRoadmapSubtitle, resolvePceDashboardFallback } from '../src/trial-offer';
import { mergeStudentProfileWithRoadmap } from '../src/student-profile';
import {
  resolveCatalogHeaderDescription,
  shouldShowCatalogBillingLink,
} from '../src/student-catalog';
import { resolveDefaultExamLevelId, STUDIO_LEVEL_OPTIONS } from '../src/exams/exam-studio-shared';
import type { PceRoadmapResponse } from '../src/pce/pce-data';

test('V3-01: isFreeTrialBillingEnrollment detects 0 VND trial enrollments and ignores paid enrollments', () => {
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: 0 }), true);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: 2_400_000 }), false);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: null }), false);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: undefined }), false);
});

test('V3-01: formatPaymentReferenceLabel masks internal TRIAL UUID codes and preserves normal payment codes', () => {
  assert.equal(
    formatPaymentReferenceLabel('TRIAL-9c0c1234-5678-4abc-9def-0123456789ab'),
    'Gói học thử 1-1 miễn phí',
  );
  assert.equal(formatPaymentReferenceLabel('trial-abc123'), 'Gói học thử 1-1 miễn phí');
  assert.equal(formatPaymentReferenceLabel('VQR-2026-00042'), 'VQR-2026-00042');
  assert.equal(formatPaymentReferenceLabel('  '), 'Không có mã tham chiếu');
  assert.equal(formatPaymentReferenceLabel(null), 'Không có mã tham chiếu');
});

test('V3-01: computeLotDisplayAllocations subtracts consumed and lesson_reserved FIFO across lots', () => {
  const trialAlloc = computeLotDisplayAllocations(
    [{ id: 'lot-trial', remaining_units: 1, held_units: 0 }],
    { consumed: 0, lesson_reserved: 1 },
  );
  assert.deepEqual(trialAlloc.get('lot-trial'), {
    available: 0,
    reserved: 1,
    consumed: 0,
    held: 0,
  });

  const multiAlloc = computeLotDisplayAllocations(
    [
      { id: 'lot-1', remaining_units: 4, held_units: 0 },
      { id: 'lot-2', remaining_units: 6, held_units: 1 },
    ],
    { consumed: 5, lesson_reserved: 2 },
  );
  assert.deepEqual(multiAlloc.get('lot-1'), {
    available: 0,
    reserved: 0,
    consumed: 4,
    held: 0,
  });
  assert.deepEqual(multiAlloc.get('lot-2'), {
    available: 3,
    reserved: 2,
    consumed: 1,
    held: 1,
  });
});

test('V3-04 & V3-05: learner shell maps /student/lop-hoc to Lịch học and consolidates analytics folder tabs', () => {
  assert.equal(
    isLearnerNavItemGroupedActive('/student/lich-hoc', '/student/lop-hoc/abc-123'),
    true,
  );
  assert.equal(
    isLearnerNavItemGroupedActive('/student/lo-trinh', '/student/lop-hoc/abc-123'),
    false,
  );
  assert.equal(isLearnerNavItemGroupedActive('/student/lo-trinh', '/student/nang-luc'), true);
  assert.equal(isLearnerNavItemGroupedActive('/student/tu-luyen', '/student/de-thi/tao-de'), false);
  assert.equal(
    isLearnerMobileNavItemGroupedActive('/student/tu-luyen', '/student/de-thi/tao-de'),
    true,
  );

  const classroomTabs = buildLearnerFolderTabs('/student/lop-hoc/abc-123', '?ho-so=enr-1');
  assert.deepEqual(
    classroomTabs.map((t) => [t.label, t.active]),
    [
      ['Lịch học', true],
      ['Học phí', false],
      ['Khóa học', false],
      ['Bảng học', false],
    ],
  );
  assert.equal(classroomTabs[0]?.to, '/student/lich-hoc?ho-so=enr-1');

  // V3-05: /student/nang-luc, /student/tien-bo, /student/lich-su-hoc share Learning folder tabs
  // without duplicating Năng lực / Tiến bộ / Lịch sử above LearningLinks
  for (const analyticsPath of ['/student/nang-luc', '/student/tien-bo', '/student/lich-su-hoc']) {
    const tabs = buildLearnerFolderTabs(analyticsPath, '?ho-so=enr-1');
    assert.deepEqual(
      tabs.map((t) => [t.label, t.active]),
      [
        ['Tổng quan', false],
        ['Lộ trình', true],
        ['Bảng học', false],
        ['Bài tập', false],
      ],
    );
  }
});

test('V3-02: buildMobilePracticeSubNav exposes 7 dedicated practice routes with enrollment query on practice pages only', () => {
  const practiceTabs = buildMobilePracticeSubNav('/student/tu-luyen', '?ho-so=enr-1');
  assert.ok(practiceTabs);
  assert.deepEqual(
    practiceTabs.map((t) => [t.label, t.to, t.active]),
    [
      ['4 kỹ năng', '/student/tu-luyen?ho-so=enr-1', true],
      ['Chép & dịch', '/student/luyen-cau?ho-so=enr-1', false],
      ['Cụm từ', '/student/cum-tu?ho-so=enr-1', false],
      ['Video', '/student/video?ho-so=enr-1', false],
      ['Nói với AI', '/student/luyen-noi?ho-so=enr-1', false],
      ['Ôn tập', '/student/on-tap?ho-so=enr-1', false],
      ['Đề thi', '/student/de-thi?ho-so=enr-1', false],
    ],
  );

  const examTabs = buildMobilePracticeSubNav('/student/de-thi/tao-de', '');
  assert.ok(examTabs);
  assert.equal(examTabs[6]?.active, true);
  assert.equal(examTabs[6]?.to, '/student/de-thi');

  assert.equal(buildMobilePracticeSubNav('/student', ''), null);
  assert.equal(buildMobilePracticeSubNav('/student/lich-hoc', ''), null);
});

test('V3-04: getClassroomWindowState matches server 15m pre-open and 30m post-end join window', () => {
  const startsAt = '2026-12-09T10:00:00.000Z';
  const endsAt = '2026-12-09T11:00:00.000Z';
  const lesson = { starts_at: startsAt, ends_at: endsAt, status: 'scheduled' as const };

  // 40 minutes before start -> too_early (25 min until 09:45 open)
  const early = getClassroomWindowState(lesson, Date.parse('2026-12-09T09:20:00.000Z'));
  assert.equal(early.state, 'too_early');
  if (early.state === 'too_early') {
    assert.equal(early.minutesUntilOpen, 25);
    assert.equal(early.opensAtIso, '2026-12-09T09:45:00.000Z');
  }

  // Exactly 15 minutes before start -> open
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T09:45:00.000Z')).state,
    'open',
  );

  // During lesson -> open
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T10:30:00.000Z')).state,
    'open',
  );

  // 30 minutes after end -> open
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T11:30:00.000Z')).state,
    'open',
  );

  // 31 minutes after end -> closed
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T11:31:00.000Z')).state,
    'closed',
  );

  // Cancelled lesson -> cancelled
  assert.equal(
    getClassroomWindowState(
      { starts_at: startsAt, ends_at: endsAt, status: 'cancelled' },
      Date.parse('2026-12-09T10:00:00.000Z'),
    ).state,
    'cancelled',
  );

  // Student can enter early at any time before ends_at + 30m, while closed/cancelled still apply
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-07T08:00:00.000Z'), 'student').state,
    'open',
  );
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T09:20:00.000Z'), 'student').state,
    'open',
  );
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T11:31:00.000Z'), 'student').state,
    'closed',
  );
  assert.equal(
    getClassroomWindowState(
      { starts_at: startsAt, ends_at: endsAt, status: 'cancelled' },
      Date.parse('2026-12-09T09:00:00.000Z'),
      'student',
    ).state,
    'cancelled',
  );
});

test('V3-09: resolveDistinctDailyTip suppresses tips duplicating daily plan steps and keeps unique tips', () => {
  const steps = [
    {
      title: 'Chuẩn bị trước buổi học 1-1',
      detail: 'Mở chi tiết buổi học ngày 09/12 và ghi lại 1-2 câu hỏi muốn trao đổi với giáo viên.',
    },
  ];
  assert.equal(
    resolveDistinctDailyTip(
      'Mở chi tiết buổi học ngày 09/12 và ghi lại 1-2 câu hỏi muốn trao đổi với giáo viên.',
      steps,
    ),
    null,
  );
  assert.equal(resolveDistinctDailyTip('Chuẩn bị trước buổi học 1-1', steps), null);
  assert.equal(
    resolveDistinctDailyTip(
      'Bạn có 3 thẻ từ đến hạn ôn tập FSRS. Dành vài phút ôn lại nhé.',
      steps,
    ),
    'Bạn có 3 thẻ từ đến hạn ôn tập FSRS. Dành vài phút ôn lại nhé.',
  );
  assert.equal(resolveDistinctDailyTip('   ', steps), null);
});

test('V3-09 & V3-10: trial roadmap subtitle, KPI subtitle, and roadmap disclaimer contain no em-dash and stay concise', () => {
  const subtitle = resolveJourneyRoadmapSubtitle(null, 1);
  assert.equal(subtitle.includes('—'), false);
  assert.equal(
    subtitle,
    'Đã đặt buổi học, giáo viên sẽ xác nhận trình độ và mở bài chặng 1 sau buổi này.',
  );

  assert.equal(
    sanitizeDisplayDashes('Đề xuất AI sơ bộ — giáo viên xác nhận khi ghi danh'),
    'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
  );

  const roadmap = {
    framework: {
      id: 'fw-1',
      student_id: 'stu-1',
      enrollment_id: 'enr-1',
      entry_cefr: 'B1',
      target_cefr: 'B2',
      status: 'draft_preview',
      profile: {},
      roadmap: {
        title: 'Tiếng Anh công việc B1 → B2',
        summary: 'Tập trung phản xạ.',
        entry_cefr: 'B1',
        target_cefr: 'B2',
        total_weeks: 12,
        weekly_cadence: { sessions_per_week: 5, minutes_per_session: 30 },
        module_outlines: [],
      },
      version: 1,
      created_at: '2026-12-08T00:00:00Z',
    },
    modules: [],
    packages: [],
    notice: 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
  } as unknown as PceRoadmapResponse;
  const fallback = resolvePceDashboardFallback(roadmap);
  assert.ok(fallback);
  assert.equal(fallback.kpiSubtitle, 'Đề xuất B1 → B2 · Chờ duyệt');
});

test('V3-06: mergeStudentProfileWithRoadmap fills unset profile fields from PCE roadmap without overriding manual edits', () => {
  const roadmap = {
    framework: {
      id: 'fw-1',
      student_id: 'stu-1',
      enrollment_id: 'enr-1',
      entry_cefr: 'B1',
      target_cefr: 'B2',
      status: 'draft_preview',
      learner_profile: {
        goal_synthesis: {
          focus_skills: ['speaking', 'listening'],
          primary_goal: 'work',
          weekly_days: 5,
        },
      },
      roadmap: {
        title: 'Tiếng Anh công việc B1 → B2',
        summary: 'Phỏng vấn và giao tiếp công việc',
        entry_cefr: 'B1',
        target_cefr: 'B2',
        total_weeks: 12,
        weekly_cadence: { sessions_per_week: 5, minutes_per_session: 30 },
        module_outlines: [],
      },
      version: 1,
      created_at: '2026-12-08T00:00:00Z',
    },
    modules: [],
    packages: [],
    notice: null,
  } as unknown as PceRoadmapResponse;

  const blankProfile = {
    user_id: 'stu-1',
    display_name: 'Minh',
    contact: '',
    target_description: '',
    timezone: 'Asia/Ho_Chi_Minh',
    weekly_study_goal_days: 4,
    cefr_target: null,
    target_deadline: null,
    preferred_skills: [],
    version: 1,
  };
  const merged = mergeStudentProfileWithRoadmap(blankProfile, roadmap);
  assert.equal(merged.cefr_target, 'B2');
  // UAT-14: existing non-null weekly_study_goal_days (4) MUST NOT be overwritten merely because version = 1
  assert.equal(merged.weekly_study_goal_days, 4);
  assert.deepEqual(merged.preferred_skills, ['speaking', 'listening']);
  assert.equal(merged.target_description, 'Tiếng Anh công việc B1 → B2');

  // UAT-14: existing non-null cefr_target ('B2') and weekly_study_goal_days (4) on version = 1 are never overwritten by roadmap ('B1', 3)
  const baseFramework = roadmap.framework;
  assert.ok(baseFramework);
  const roadmapLower = {
    ...roadmap,
    framework: {
      ...baseFramework,
      target_cefr: 'B1',
      learner_profile: {
        goal_synthesis: { focus_skills: ['speaking'], primary_goal: 'work', weekly_days: 3 },
      },
      roadmap: {
        ...baseFramework.roadmap,
        target_cefr: 'B1',
        weekly_cadence: { sessions_per_week: 3, minutes_per_session: 30 },
      },
    },
  } as unknown as PceRoadmapResponse;
  const presetVersion1Profile = {
    ...blankProfile,
    cefr_target: 'B2' as const,
    weekly_study_goal_days: 4,
    version: 1,
  };
  const preservedVersion1 = mergeStudentProfileWithRoadmap(presetVersion1Profile, roadmapLower);
  assert.equal(preservedVersion1.cefr_target, 'B2');
  assert.equal(preservedVersion1.weekly_study_goal_days, 4);

  // Only fill weekly_study_goal_days when unset/null
  const unsetGoalDaysProfile = {
    ...blankProfile,
    weekly_study_goal_days: null as unknown as number,
    version: 1,
  };
  const filledFromNull = mergeStudentProfileWithRoadmap(unsetGoalDaysProfile, roadmap);
  assert.equal(filledFromNull.weekly_study_goal_days, 5);

  // Manual user edit (version > 1) must preserve weekly_study_goal_days and edited fields
  const editedProfile = {
    ...blankProfile,
    target_description: 'Mục tiêu tự nhập',
    weekly_study_goal_days: 3,
    cefr_target: 'C1' as const,
    preferred_skills: ['writing'] as const,
    version: 2,
  };
  const preserved = mergeStudentProfileWithRoadmap(
    { ...editedProfile, preferred_skills: [...editedProfile.preferred_skills] },
    roadmap,
  );
  assert.equal(preserved.target_description, 'Mục tiêu tự nhập');
  assert.equal(preserved.weekly_study_goal_days, 3);
  assert.equal(preserved.cefr_target, 'C1');
  assert.deepEqual(preserved.preferred_skills, ['writing']);

  // Manual user clear (version > 1 with intentionally blank fields) must NOT be overwritten by roadmap
  const clearedProfile = {
    ...blankProfile,
    target_description: '',
    weekly_study_goal_days: 4,
    cefr_target: null,
    preferred_skills: [],
    version: 2,
  };
  const clearedPreserved = mergeStudentProfileWithRoadmap(clearedProfile, roadmap);
  assert.equal(clearedPreserved.target_description, '');
  assert.equal(clearedPreserved.weekly_study_goal_days, 4);
  assert.equal(clearedPreserved.cefr_target, null);
  assert.deepEqual(clearedPreserved.preferred_skills, []);
});

test('V3-06: STUDIO_LEVEL_OPTIONS includes B1_B2 and resolveDefaultExamLevelId aligns with roadmap CEFR', () => {
  assert.ok(STUDIO_LEVEL_OPTIONS.some((opt) => opt.id === 'B1_B2' && opt.cefr === 'B2'));
  assert.equal(resolveDefaultExamLevelId('B1', 'B2'), 'B1_B2');
  assert.equal(resolveDefaultExamLevelId('A2', 'B1'), 'A2_B1');
  assert.equal(resolveDefaultExamLevelId('A1', 'A2'), 'A2');
  assert.equal(resolveDefaultExamLevelId('B2', 'C1'), 'C1');
  assert.equal(resolveDefaultExamLevelId('B1', null), 'B1');
  assert.equal(resolveDefaultExamLevelId(null, null), 'A2_B1');
});

test('V3-12: student catalog omits free-trial promise when trialUsed and hides Học phí link on enrolled 0 VND trial', () => {
  const beforeTrial = resolveCatalogHeaderDescription(false);
  const afterTrial = resolveCatalogHeaderDescription(true);
  assert.ok(beforeTrial.includes('học thử 1-1 miễn phí (0 ₫)'));
  assert.equal(afterTrial.includes('học thử 1-1 miễn phí'), false);
  assert.equal(afterTrial.includes('0 ₫'), false);

  assert.equal(shouldShowCatalogBillingLink({ already_enrolled: true, price_vnd: 0 }), false);
  assert.equal(
    shouldShowCatalogBillingLink({ already_enrolled: true, price_vnd: 2_400_000 }),
    true,
  );
  assert.equal(
    shouldShowCatalogBillingLink({ already_enrolled: false, price_vnd: 2_400_000 }),
    false,
  );
});

test('V3-11: touch targets meet 44px on Checkbox, assessment replay chip, typewriter skip, and heatmap uses WAI-ARIA grid', () => {
  const checkboxHtml = renderToStaticMarkup(
    createElement(Checkbox, { 'aria-label': 'Chọn kỹ năng' }),
  );
  assert.ok(checkboxHtml.includes('size-11'), 'Checkbox button should provide 44px hit area');
  assert.ok(checkboxHtml.includes('aria-label="Chọn kỹ năng"'));

  const srcRoot = path.resolve(import.meta.dirname, '..', 'src');
  const awCss = readFileSync(path.join(srcRoot, 'assessment-workspace.css'), 'utf8');
  assert.match(awCss, /\.aw-replay-chip\s*\{[\s\S]*?min-block-size:\s*2\.75rem;/);

  const motionCss = readFileSync(path.join(srcRoot, 'motion.css'), 'utf8');
  assert.match(motionCss, /\.fd-typewriter-skip\s*\{[\s\S]*?min-block-size:\s*2\.75rem;/);

  const dashboardTsx = readFileSync(path.join(srcRoot, 'learner-dashboard.tsx'), 'utf8');
  assert.ok(dashboardTsx.includes('role="grid"'));
  assert.ok(dashboardTsx.includes('role="row"'));
  assert.ok(dashboardTsx.includes('role="gridcell"'));
  assert.equal(dashboardTsx.includes('HTMLButtonElement'), false);
});
