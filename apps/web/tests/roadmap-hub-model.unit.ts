import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Enrollment, Output, Plan, StudentProfile } from '../src/api';
import type { Assessment } from '../src/assessment-data';
import {
  isComplimentaryTrialEnrollment,
  pickPreferredStudentEnrollment,
  resolveStudentSwitcherEnrollments,
} from '../src/enrollments';
import {
  extractFrameworkProfile,
  extractFrameworkRoadmap,
  extractOutlineGapScore,
  extractRoadmapAiProfileSummary,
  sanitizePceDisplayText,
  stripModulePrefix,
  type PceRoadmapResponse,
} from '../src/pce/pce-data';
import {
  buildImprovementAreas,
  buildRoadmapScoreboard,
  buildRoadmapStages,
  buildWeeklyRhythm,
  sanitizeRoadmapCopy,
} from '../src/roadmap-hub-model';
import type { RubricMetadata } from '../src/rubric-catalog';
import type { StageReport } from '../src/stage-data';

type StudySummary = Output<'/api/v1/ai-practice/study-summary'>;
type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;

const NOW = '2026-12-14T10:00:00.000Z';

const PASSING_VALIDATION = {
  passed: true,
  validated_at: NOW,
  axes: {
    difficulty: { passed: true, score: 100, notes: [], issues: [] },
    accuracy: { passed: true, score: 100, notes: [], issues: [] },
    copyright: { passed: true, score: 100, notes: [], issues: [] },
    rubric: { passed: true, score: 100, notes: [], issues: [] },
  },
  issues: [],
};

function makeLegacyProductionRoadmap(): PceRoadmapResponse {
  return {
    framework: {
      id: '11111111-1111-4111-8111-111111111111',
      student_id: '22222222-2222-4222-8222-222222222222',
      enrollment_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      assessment_mode: 'full',
      status: 'approved',
      entry_cefr: 'B1',
      target_cefr: 'B2',
      provenance: 'deterministic_fallback',
      approved_by: '55555555-5555-4555-8555-555555555555',
      approved_at: NOW,
      version: 1,
      created_at: NOW,
      updated_at: NOW,
      validation_report: PASSING_VALIDATION,
      learner_profile: {
        entry_cefr: 'B1',
        target_cefr: 'B2',
        skill_scores: { listening: 75, reading: 40 },
        skill_cefr: { listening: 'B2', reading: 'A2' },
        estimated_skills: ['speaking', 'writing'],
        strengths: ['Nghe mô tả tranh (Part 1) (100%)'],
        priority_gaps: [
          {
            id: 'starter_listening_general_english',
            skill: 'listening',
            topic: 'general_english_listening_calibration',
            label: 'Hiệu chỉnh kỹ năng Nghe theo mục tiêu general_english (B1)',
            severity: 'high',
            score: 45,
          },
          {
            id: 'deep_part_7',
            skill: 'reading',
            topic: 'reading_comprehension_cross_doc',
            label: 'Part 7 · Đọc hiểu văn bản đơn & kép',
            severity: 'high',
            score: 38,
          },
        ],
        weak_topics: ['reading_comprehension_cross_doc', 'speaking_fluency_confidence'],
        kg_seed_nodes: [
          {
            node_key: 'seed:deep:part_7',
            skill: 'reading',
            category: 'comprehension',
            label: 'Part 7 · Đọc hiểu văn bản',
            mastery_state: 'weak',
            mastery_score: 38,
            priority: 1,
          },
        ],
        goal_synthesis: {
          primary_goal: 'general_english',
          focus_skills: ['reading', 'listening'],
          weekly_minutes: 135,
          weekly_days: 3,
          session_minutes: 45,
        },
        evidence_summary:
          'Hồ sơ kê khai đầu vào · Trọng tâm: Hiệu chỉnh kỹ năng Nghe theo mục tiêu general_english (B1).',
      },
      roadmap: {
        title: 'Tiếng Anh general_english B1 → B2',
        summary: '3 chặng (12 tuần) nâng Đọc & Nghe lên B2.',
        entry_cefr: 'B1',
        target_cefr: 'B2',
        total_weeks: 12,
        weekly_cadence: {
          sessions_per_week: 3,
          minutes_per_session: 45,
          self_study_minutes_per_week: 90,
        },
        milestones: [
          {
            module_index: 1,
            title: 'Chặng 1: Đọc hiểu văn bản · Part',
            target_cefr: 'B1',
            focus_skills: ['reading', 'listening'],
            key_outcome: 'Cải thiện Part 7 (38%): suy luận văn bản',
            estimated_weeks: 4,
          },
          {
            module_index: 2,
            title: 'Chặng 2: Hoàn thành câu · Part',
            target_cefr: 'B2',
            focus_skills: ['reading'],
            key_outcome: 'Củng cố ngữ pháp cốt lõi trong câu dài',
            estimated_weeks: 4,
          },
          {
            module_index: 3,
            title: 'Nghe hội thoại công sở',
            target_cefr: 'B2',
            focus_skills: ['listening', 'speaking'],
            key_outcome: 'Phản xạ nghe nói tự nhiên ở mức B2',
            estimated_weeks: 4,
          },
        ],
        module_outlines: [
          {
            module_index: 1,
            title: 'Chặng 1: Đọc hiểu văn bản · Part',
            target_cefr: 'B1',
            learning_objectives: ['Cải thiện Part 7 (38%): suy luận và đối chiếu dẫn chứng'],
            topics: ['reading_comprehension_cross_doc'],
            focus_skills: ['reading', 'listening'],
            estimated_lessons: 4,
          },
          {
            module_index: 2,
            title: 'Chặng 2: Hoàn thành câu · Part',
            target_cefr: 'B2',
            learning_objectives: ['Củng cố ngữ pháp cốt lõi trong câu dài'],
            topics: ['reading_grammar_collocations'],
            focus_skills: ['reading'],
            estimated_lessons: 4,
          },
          {
            module_index: 3,
            title: 'Nghe hội thoại công sở',
            target_cefr: 'B2',
            learning_objectives: ['Phản xạ nghe nói tự nhiên ở mức B2'],
            topics: ['listening_short_conversations'],
            focus_skills: ['listening', 'speaking'],
            estimated_lessons: 4,
          },
        ],
        disclaimer: 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
      },
    },
    modules: [
      {
        id: 'mod-1',
        framework_id: '11111111-1111-4111-8111-111111111111',
        module_index: 1,
        title: 'Chặng 1: Đọc hiểu văn bản · Part',
        target_cefr: 'B1',
        learning_objectives: ['Cải thiện Part 7 (38%): suy luận và đối chiếu dẫn chứng'],
        topics: ['reading_comprehension_cross_doc'],
        status: 'completed',
        synced_plan_id: null,
        approved_by: '55555555-5555-4555-8555-555555555555',
        approved_at: NOW,
        version: 2,
        created_at: NOW,
        updated_at: NOW,
        lessons: [],
      },
      {
        id: 'mod-2',
        framework_id: '11111111-1111-4111-8111-111111111111',
        module_index: 2,
        title: 'Chặng 2: Hoàn thành câu · Part',
        target_cefr: 'B2',
        learning_objectives: ['Củng cố ngữ pháp cốt lõi trong câu dài'],
        topics: ['reading_grammar_collocations'],
        status: 'approved',
        synced_plan_id: null,
        approved_by: '55555555-5555-4555-8555-555555555555',
        approved_at: NOW,
        version: 1,
        created_at: NOW,
        updated_at: NOW,
        lessons: [
          {
            id: 'les-1',
            lesson_index: 1,
            booked_lesson_id: null,
            title: 'Ngữ pháp câu phức',
            status: 'approved',
            plan: { duration_minutes: 45 },
            created_at: NOW,
            updated_at: NOW,
          },
          {
            id: 'les-2',
            lesson_index: 2,
            booked_lesson_id: null,
            title: 'Collocations thông dụng',
            status: 'approved',
            plan: { duration_minutes: 45 },
            created_at: NOW,
            updated_at: NOW,
          },
        ],
      },
    ],
    packages: [],
    notice: null,
  };
}

test('sanitizePceDisplayText and stripModulePrefix heal legacy production DB rows cleanly', () => {
  assert.equal(
    sanitizePceDisplayText('Hiệu chỉnh kỹ năng Nghe theo mục tiêu general_english (B1)'),
    'Hiệu chỉnh kỹ năng Nghe theo mục tiêu Tiếng Anh giao tiếp (B1)',
  );
  assert.equal(
    sanitizePceDisplayText('Hiệu chỉnh kỹ năng Nói theo mục tiêu work (A2)'),
    'Hiệu chỉnh kỹ năng Nói theo mục tiêu Tiếng Anh công việc (A2)',
  );
  assert.equal(
    sanitizePceDisplayText('Hiệu chỉnh kỹ năng Đọc theo mục tiêu ielts (B2)'),
    'Hiệu chỉnh kỹ năng Đọc theo mục tiêu luyện thi IELTS (B2)',
  );
  assert.equal(
    sanitizePceDisplayText('Hiệu chỉnh kỹ năng Nghe theo mục tiêu toeic (B1)'),
    'Hiệu chỉnh kỹ năng Nghe theo mục tiêu luyện thi TOEIC (B1)',
  );
  assert.equal(
    sanitizePceDisplayText('Hiệu chỉnh kỹ năng Viết theo mục tiêu study_abroad (B2)'),
    'Hiệu chỉnh kỹ năng Viết theo mục tiêu du học (B2)',
  );
  assert.equal(
    sanitizePceDisplayText('Hiệu chỉnh kỹ năng Nói theo mục tiêu travel (A2)'),
    'Hiệu chỉnh kỹ năng Nói theo mục tiêu du lịch (A2)',
  );
  assert.equal(
    sanitizePceDisplayText('Hiệu chỉnh kỹ năng Nói theo mục tiêu interview (B1)'),
    'Hiệu chỉnh kỹ năng Nói theo mục tiêu phỏng vấn (B1)',
  );
  assert.equal(
    sanitizePceDisplayText('Đọc hiểu văn bản · Part', ['Cải thiện Part 7 (38%): suy luận']),
    'Đọc hiểu văn bản · Part 7',
  );
  assert.equal(sanitizePceDisplayText('Đọc hiểu văn bản · Part'), 'Đọc hiểu văn bản');
  assert.equal(
    stripModulePrefix('Chặng 1: Đọc hiểu văn bản · Part', ['Cải thiện Part 7 (38%)']),
    'Đọc hiểu văn bản · Part 7',
  );
  assert.equal(stripModulePrefix('Chặng 1: Đọc hiểu văn bản · Part'), 'Đọc hiểu văn bản');
  assert.equal(
    sanitizeRoadmapCopy('Bạn có 5 thẻ từ đến hạn ôn tập FSRS. Dành vài phút ôn lại.'),
    'Bạn có 5 thẻ từ đến hạn ôn tập. Dành vài phút ôn lại.',
  );

  // Saved DB extraction auto-heals priority_gaps, evidence_summary, and module_outlines
  const legacy = makeLegacyProductionRoadmap();
  const profile = extractFrameworkProfile(legacy.framework);
  const roadmap = extractFrameworkRoadmap(legacy.framework);
  assert.ok(profile);
  assert.ok(roadmap);
  assert.equal(
    profile.priority_gaps?.[0]?.label,
    'Hiệu chỉnh kỹ năng Nghe theo mục tiêu Tiếng Anh giao tiếp (B1)',
  );
  assert.equal(profile.priority_gaps?.[0]?.severity, 'high');
  assert.doesNotMatch(profile.evidence_summary ?? '', /\bgeneral_english\b/i);
  const firstOutline = roadmap.module_outlines?.[0];
  assert.ok(firstOutline);
  assert.equal(firstOutline.title, 'Đọc hiểu văn bản · Part 7');
  assert.equal(roadmap.module_outlines?.[1]?.title, 'Hoàn thành câu');
  assert.equal(extractOutlineGapScore(firstOutline, profile), 38);

  const aiSummary = extractRoadmapAiProfileSummary(legacy, {
    headline: 'Lộ trình mục tiêu: general_english B1 → B2',
    goals: ['Đạt chuẩn mục tiêu general_english'],
    barriers: ['Đọc hiểu văn bản · Part'],
    recommended_focus: 'Ôn tập FSRS mỗi ngày',
    provenance: 'deterministic_fallback',
  });
  assert.equal(aiSummary?.headline, 'Lộ trình mục tiêu: Tiếng Anh giao tiếp B1 → B2');
  assert.equal(aiSummary?.barriers[0], 'Đọc hiểu văn bản');
  assert.equal(aiSummary?.recommended_focus, 'Ôn tập mỗi ngày');
});

test('student-daily-plan.tsx contains zero raw FSRS jargon in student-facing copy', () => {
  const filePath = path.join(import.meta.dirname, '..', 'src', 'student-daily-plan.tsx');
  const source = readFileSync(filePath, 'utf8');
  assert.doesNotMatch(source, /\bFSRS\b/);
  assert.match(source, /thẻ từ đến hạn ôn tập\./);
});

test('buildRoadmapScoreboard renders real scores honestly and NEVER fabricates unmeasured skills', () => {
  const legacy = makeLegacyProductionRoadmap();
  const studentProfile: Pick<
    StudentProfile,
    'target_description' | 'cefr_target' | 'target_deadline' | 'weekly_study_goal_days'
  > = {
    target_description: 'Giao tiếp tự tin trong công việc quốc tế',
    cefr_target: 'C1',
    target_deadline: '2027-01-13',
    weekly_study_goal_days: 4,
  };

  const scoreboard = buildRoadmapScoreboard({
    roadmap: legacy,
    studentProfile,
    asOfDate: '2026-12-14',
  });

  assert.equal(scoreboard.title, 'Giao tiếp tự tin trong công việc quốc tế');
  assert.equal(scoreboard.currentLabel, 'B1');
  assert.equal(scoreboard.targetLabel, 'C1');
  assert.deepEqual(scoreboard.statusBadge, { label: 'Giáo viên đã duyệt', tone: 'success' });
  assert.equal(scoreboard.totalWeeks, 12);
  assert.equal(scoreboard.currentWeek, 5);
  assert.equal(scoreboard.remainingDays, 30);
  assert.equal(scoreboard.weeklySessions, 3);
  assert.equal(scoreboard.skills.length, 4);

  const bySkill = new Map(scoreboard.skills.map((s) => [s.skill, s]));
  assert.deepEqual(bySkill.get('listening'), {
    skill: 'listening',
    label: 'Nghe',
    scoreLabel: '75/100',
    cefrLabel: 'B2',
    measured: true,
    helperText: 'Đánh giá đầu vào',
  });
  assert.deepEqual(bySkill.get('reading'), {
    skill: 'reading',
    label: 'Đọc',
    scoreLabel: '40/100',
    cefrLabel: 'A2',
    measured: true,
    helperText: 'Đánh giá đầu vào',
  });
  assert.deepEqual(bySkill.get('writing'), {
    skill: 'writing',
    label: 'Viết',
    scoreLabel: 'Chưa đo',
    cefrLabel: null,
    measured: false,
    helperText: 'Xác nhận ở buổi 1–1',
  });
  assert.deepEqual(bySkill.get('speaking'), {
    skill: 'speaking',
    label: 'Nói',
    scoreLabel: 'Chưa đo',
    cefrLabel: null,
    measured: false,
    helperText: 'Xác nhận ở buổi 1–1',
  });

  // Completely empty new student: zero fabricated scores, zero NaN/undefined
  const emptyBoard = buildRoadmapScoreboard({});
  assert.equal(emptyBoard.currentLabel, 'Chưa đo');
  assert.equal(emptyBoard.targetLabel, 'Chưa đặt');
  assert.equal(emptyBoard.statusBadge, null);
  assert.equal(emptyBoard.totalWeeks, null);
  assert.equal(emptyBoard.currentWeek, null);
  assert.equal(emptyBoard.remainingDays, null);
  assert.equal(emptyBoard.weeklySessions, null);
  assert.ok(
    emptyBoard.skills.every(
      (cell) =>
        cell.measured === false &&
        cell.scoreLabel === 'Chưa đo' &&
        cell.cefrLabel === null &&
        cell.helperText === 'Xác nhận ở buổi 1–1',
    ),
  );

  // Published teacher assessment on IELTS scale takes priority for measured skills
  const ieltsRubric: RubricMetadata = {
    version: 'ielts-academic-v1',
    program: 'ielts_academic',
    title: 'IELTS Academic',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
    aggregation_rule: 'mean_half_band',
    review_status: 'approved',
  };
  const teacherAssessment = {
    id: 'assess-1',
    enrollment_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    status: 'published',
    assessed_at: NOW,
    created_at: NOW,
    rubric_version: 'ielts-academic-v1',
    rubric: ieltsRubric,
    overall_score: 6.0,
    cefr_level: 'B2',
    scores: [
      { skill: 'listening', score: 6.5, notes: '' },
      { skill: 'reading', score: 6.0, notes: '' },
      { skill: 'writing', score: 5.5, notes: '' },
      { skill: 'speaking', score: 6.0, notes: '' },
    ],
  } as unknown as Assessment;

  const assessedBoard = buildRoadmapScoreboard({
    latestAssessment: teacherAssessment,
    rubric: ieltsRubric,
  });
  assert.equal(assessedBoard.currentLabel, 'B2');
  const writingCell = assessedBoard.skills.find((s) => s.skill === 'writing');
  assert.equal(writingCell?.measured, true);
  assert.equal(writingCell?.scoreLabel, 'Band 5,5/9');
  assert.equal(writingCell?.cefrLabel, 'B2');
});

test('buildRoadmapStages produces deterministic single current stage for both PCE roadmaps and teacher Plan.items', () => {
  // 1. PCE roadmap with completed stage 1, approved stage 2, outlined stage 3
  const pceStages = buildRoadmapStages({ roadmap: makeLegacyProductionRoadmap() });
  assert.equal(pceStages.totalCount, 3);
  assert.equal(pceStages.completedCount, 1);
  assert.equal(pceStages.activeStageIndex, 1);
  assert.equal(pceStages.totalWeeks, 12);
  assert.equal(pceStages.currentWeek, 5);
  assert.equal(
    pceStages.stages.filter((s) => s.state === 'current').length,
    1,
    'Must have exactly one current stage',
  );
  assert.equal(pceStages.stages[0]?.state, 'completed');
  assert.equal(pceStages.stages[0]?.statusLabel, 'Hoàn thành');
  assert.equal(pceStages.stages[0]?.title, 'Đọc hiểu văn bản · Part 7');
  assert.equal(pceStages.stages[0]?.weekRangeLabel, 'Tuần 1–4');
  assert.equal(pceStages.stages[0]?.currentPercent, 38);
  assert.equal(pceStages.stages[0]?.targetPercent, 60);

  assert.equal(pceStages.stages[1]?.state, 'current');
  assert.equal(pceStages.stages[1]?.statusLabel, 'Đang học');
  assert.equal(pceStages.stages[1]?.title, 'Hoàn thành câu');
  assert.equal(pceStages.stages[1]?.lessonsCount, 2);
  assert.equal(pceStages.stages[1]?.weekRangeLabel, 'Tuần 5–8');

  assert.equal(pceStages.stages[2]?.state, 'upcoming');
  assert.equal(pceStages.stages[2]?.statusLabel, 'Sắp tới');
  assert.equal(pceStages.stages[2]?.weekRangeLabel, 'Tuần 9–12');

  // 2. Teacher-published Plan.items fallback (when no PCE framework)
  const plan = {
    id: 'plan-1',
    enrollment_id: 'enr-1',
    author_id: 'teacher-1',
    revision: 1,
    goal: 'Giao tiếp công sở B1',
    status: 'published',
    version: 1,
    published_at: NOW,
    created_at: NOW,
    items: [
      {
        id: 'item-1',
        sequence_no: 1,
        skill: 'listening',
        objective: 'Nghe hiểu cuộc họp ngắn',
        source_item_id: null,
        target_score: 70,
        target_date: '2026-12-20',
      },
      {
        id: 'item-2',
        sequence_no: 2,
        skill: 'speaking',
        objective: 'Chặng 2: Trình bày cập nhật tiến độ',
        source_item_id: null,
        target_score: 75,
        target_date: '2027-01-10',
      },
      {
        id: 'item-3',
        sequence_no: 3,
        skill: 'writing',
        objective: 'Viết email tổng kết sau họp',
        source_item_id: null,
        target_score: 75,
        target_date: '2027-01-30',
      },
    ],
  } as unknown as Plan;

  const stageReport = {
    plan_id: 'plan-1',
    as_of_date: '2026-12-14',
    summary: { total: 3, completed: 1, in_progress: 1, not_started: 1, completion_percent: 33 },
    items: [
      {
        item_id: 'item-1',
        sequence_no: 1,
        objective: 'Nghe hiểu cuộc họp ngắn',
        status: 'completed',
        overdue: false,
        target_date: '2026-12-20',
        version: 1,
      },
      {
        item_id: 'item-2',
        sequence_no: 2,
        objective: 'Chặng 2: Trình bày cập nhật tiến độ',
        status: 'in_progress',
        overdue: false,
        target_date: '2027-01-10',
        version: 1,
      },
      {
        item_id: 'item-3',
        sequence_no: 3,
        objective: 'Viết email tổng kết sau họp',
        status: 'not_started',
        overdue: false,
        target_date: '2027-01-30',
        version: 1,
      },
    ],
  } as unknown as StageReport;

  const planStages = buildRoadmapStages({ plan, stageReport });
  assert.equal(planStages.totalCount, 3);
  assert.equal(planStages.completedCount, 1);
  assert.equal(planStages.activeStageIndex, 1);
  assert.equal(planStages.stages[0]?.state, 'completed');
  assert.equal(planStages.stages[1]?.state, 'current');
  assert.equal(planStages.stages[1]?.statusLabel, 'Đang học');
  assert.equal(planStages.stages[1]?.title, 'Trình bày cập nhật tiến độ');
  assert.equal(planStages.stages[2]?.state, 'upcoming');

  // 3. Draft preview PCE with outlines only (0 materialized modules, no milestone weeks -> distributes total_weeks)
  const draftRoadmap = makeLegacyProductionRoadmap();
  draftRoadmap.modules = [];
  if (draftRoadmap.framework && draftRoadmap.framework.roadmap) {
    (draftRoadmap.framework.roadmap as Record<string, unknown>).milestones = [];
    (draftRoadmap.framework.roadmap as Record<string, unknown>).total_weeks = 10;
  }
  const draftStages = buildRoadmapStages({ roadmap: draftRoadmap });
  assert.equal(draftStages.activeStageIndex, 0);
  assert.equal(draftStages.stages[0]?.state, 'current');
  assert.equal(draftStages.stages[0]?.weekRangeLabel, 'Tuần 1–4');
  assert.equal(draftStages.stages[1]?.weekRangeLabel, 'Tuần 5–7');
  assert.equal(draftStages.stages[2]?.weekRangeLabel, 'Tuần 8–10');
  assert.equal(draftStages.currentWeek, 1);
  assert.equal(draftStages.totalWeeks, 10);

  // 4. All stages completed -> activeStageIndex = -1, zero current stages
  const completedRoadmap = makeLegacyProductionRoadmap();
  const baseCompletedMod = completedRoadmap.modules[0];
  assert.ok(baseCompletedMod);
  completedRoadmap.modules = [
    ...completedRoadmap.modules.map((m) => ({ ...m, status: 'completed' as const })),
    {
      ...baseCompletedMod,
      id: 'mod-3',
      module_index: 3,
      title: 'Nghe hội thoại công sở',
      status: 'completed' as const,
    },
  ];
  const allDone = buildRoadmapStages({ roadmap: completedRoadmap });
  assert.equal(allDone.completedCount, 3);
  assert.equal(allDone.activeStageIndex, -1);
  assert.equal(allDone.stages.filter((s) => s.state === 'current').length, 0);
  assert.equal(allDone.currentWeek, 12);

  // 5. Empty state
  const emptyStages = buildRoadmapStages({});
  assert.deepEqual(emptyStages, {
    stages: [],
    activeStageIndex: -1,
    completedCount: 0,
    totalCount: 0,
    currentWeek: null,
    totalWeeks: null,
  });
});

test('buildWeeklyRhythm computes 7-day T2..CN state, streaks, and honest paceStatus', () => {
  const makeDays = (todayIdx: number, activeIndices: number[]) =>
    Array.from({ length: 7 }, (_, idx) => ({
      date: `2026-12-${String(14 + idx).padStart(2, '0')}`,
      is_today: idx === todayIdx,
      is_future: idx > todayIdx,
      active: activeIndices.includes(idx),
      activity_count: activeIndices.includes(idx) ? 2 : 0,
    }));

  const completedSummary = {
    streak: {
      current_streak_days: 5,
      longest_streak_days: 9,
      studied_today: true,
      last_activity_date: '2026-12-17',
    },
    weekly_goal: {
      week_start_date: '2026-12-14',
      week_end_date: '2026-12-20',
      target_days: 4,
      active_days: 4,
      remaining_days: 0,
      goal_met: true,
      days: makeDays(3, [0, 1, 2, 3]),
    },
  } as unknown as StudySummary;

  const completed = buildWeeklyRhythm(completedSummary);
  assert.equal(completed.streakDays, 5);
  assert.equal(completed.longestStreakDays, 9);
  assert.equal(completed.activeDaysCount, 4);
  assert.equal(completed.goalDays, 4);
  assert.equal(completed.paceStatus, 'completed');
  assert.deepEqual(
    completed.days.map((d) => d.label),
    ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
  );
  assert.equal(completed.days[3]?.isToday, true);
  assert.equal(completed.days[3]?.active, true);

  // Monday with 0 active days is on_track, not behind
  const mondaySummary = {
    streak: {
      current_streak_days: 0,
      longest_streak_days: 3,
      studied_today: false,
      last_activity_date: null,
    },
    weekly_goal: {
      week_start_date: '2026-12-14',
      week_end_date: '2026-12-20',
      target_days: 4,
      active_days: 0,
      remaining_days: 4,
      goal_met: false,
      days: makeDays(0, []),
    },
  } as unknown as StudySummary;
  assert.equal(buildWeeklyRhythm(mondaySummary).paceStatus, 'on_track');

  // Saturday with only 1/4 active days (impossible to reach 4 with 2 days left) is behind
  const saturdayBehindSummary = {
    streak: {
      current_streak_days: 0,
      longest_streak_days: 3,
      studied_today: false,
      last_activity_date: '2026-12-14',
    },
    weekly_goal: {
      week_start_date: '2026-12-14',
      week_end_date: '2026-12-20',
      target_days: 4,
      active_days: 1,
      remaining_days: 3,
      goal_met: false,
      days: makeDays(5, [0]),
    },
  } as unknown as StudySummary;
  assert.equal(buildWeeklyRhythm(saturdayBehindSummary).paceStatus, 'behind');

  // Null studySummary safe empty state
  const emptyRhythm = buildWeeklyRhythm(null, 5);
  assert.equal(emptyRhythm.streakDays, 0);
  assert.equal(emptyRhythm.longestStreakDays, 0);
  assert.equal(emptyRhythm.activeDaysCount, 0);
  assert.equal(emptyRhythm.goalDays, 5);
  assert.equal(emptyRhythm.days.length, 7);
  assert.ok(emptyRhythm.days.every((d) => !d.active && !d.isToday));
});

test('buildImprovementAreas merges, deduplicates, sanitizes enums, and builds direct practice links', () => {
  const legacy = makeLegacyProductionRoadmap();
  const weakestSkills: RecommendationsResponse['weakest_skills'] = [
    {
      skill: 'reading',
      normalized_score: 40,
      latest_score: 40,
      scale_max: 100,
      unit_label: 'điểm',
      rationale: 'Đọc đang là kỹ năng thấp nhất',
    },
    {
      skill: 'writing',
      normalized_score: 48,
      latest_score: 48,
      scale_max: 100,
      unit_label: 'điểm',
      rationale: 'Cần luyện bố cục đoạn văn cho mục tiêu general_english',
    },
  ];

  const areas = buildImprovementAreas({
    enrollmentId: 'enr-123',
    roadmap: legacy,
    weakestSkills,
  });

  assert.ok(areas.length >= 3);
  for (const area of areas) {
    assert.doesNotMatch(
      area.label,
      /\b(general_english|reading_comprehension_cross_doc|speaking_fluency_confidence|FSRS)\b/i,
    );
    assert.ok(area.practiceHref.startsWith('/student/tu-luyen?ho-so=enr-123'));
    if (area.skill) {
      assert.ok(area.practiceHref.includes(`ky-nang=${area.skill}`));
    }
  }

  // Should include sanitized listening starter gap, reading Part 7 gap, speaking weak topic, and writing weakest skill
  assert.ok(areas.some((a) => a.skill === 'listening' && a.label.includes('Tiếng Anh giao tiếp')));
  assert.ok(areas.some((a) => a.skill === 'reading' && a.label.includes('Part 7')));
  assert.ok(areas.some((a) => a.skill === 'speaking' && a.label.includes('Phản xạ nói tự tin')));
  assert.ok(areas.some((a) => a.skill === 'writing' && a.label.includes('Tiếng Anh giao tiếp')));
  // Duplicate reading from weakestSkills should NOT create a duplicate reading card when PCE already covers reading
  assert.equal(
    areas.filter((a) => a.skill === 'reading').length,
    1,
    'Reading gap from weakest_skills should be deduplicated against PCE reading gap',
  );

  // Empty inputs produce empty list cleanly
  assert.deepEqual(buildImprovementAreas({}), []);
});

test('buildRoadmapScoreboard ignores short gibberish target_description and falls back to AI roadmap title', () => {
  const roadmap = makeLegacyProductionRoadmap();
  const withGibberish = buildRoadmapScoreboard({
    roadmap,
    studentProfile: {
      target_description: 'hgj',
      cefr_target: 'B2',
      target_deadline: null,
      weekly_study_goal_days: 4,
    },
  });
  assert.equal(withGibberish.title, 'Tiếng Anh Tiếng Anh giao tiếp B1 → B2');

  const withRealGoal = buildRoadmapScoreboard({
    roadmap,
    studentProfile: {
      target_description: 'IELTS 6.5',
      cefr_target: 'B2',
      target_deadline: null,
      weekly_study_goal_days: 4,
    },
  });
  assert.equal(withRealGoal.title, 'IELTS 6.5');
});

test('buildRoadmapStages exposes humanized Vietnamese steps, lessons, and next-step status', () => {
  const roadmap = makeLegacyProductionRoadmap();
  const stageModel = buildRoadmapStages({ roadmap });

  // Stage 2 is active (approved with 2 real lessons) -> first lesson marked "next"
  const activeStage = stageModel.stages[1];
  assert.ok(activeStage);
  assert.equal(activeStage.state, 'current');
  assert.equal(activeStage.steps.length, 2);
  assert.equal(activeStage.steps[0]?.title, 'Ngữ pháp câu phức');
  assert.equal(activeStage.steps[0]?.status, 'next');
  assert.equal(activeStage.steps[1]?.status, 'upcoming');
  assert.equal(activeStage.primarySkill, 'reading');

  // Stage 3 is preview-only outline -> raw snake_case topic humanized cleanly
  const upcomingStage = stageModel.stages[2];
  assert.ok(upcomingStage);
  assert.equal(upcomingStage.isPreviewOnly, true);
  assert.ok(upcomingStage.steps.length >= 1);
  assert.equal(upcomingStage.steps[0]?.title, 'Nghe hội thoại ngắn');
  assert.equal(upcomingStage.steps[0]?.skill, 'listening');
});

test('student enrollment helpers prefer active paid course and hide old trial clutter from switcher', () => {
  const trialEnrollment = {
    id: 'enr-trial',
    student_id: 'stu-1',
    mentor_id: 'tea-1',
    course_id: 'c-trial',
    course_title_snapshot: 'Buổi học thử Tiếng Anh 1–1 miễn phí',
    package_units_snapshot: 1,
    agreed_price_vnd: 0,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    status: 'active',
    version: 1,
    created_at: NOW,
  } as Enrollment;
  const paidEnrollment = {
    ...trialEnrollment,
    id: 'enr-paid-1',
    course_id: 'c-paid-1',
    course_title_snapshot: 'Tiếng Anh Công Việc & IELTS Speaking 1–1 (16 buổi)',
    package_units_snapshot: 16,
    agreed_price_vnd: 4800000,
  } as Enrollment;
  const secondPaidEnrollment = {
    ...paidEnrollment,
    id: 'enr-paid-2',
    course_id: 'c-paid-2',
    course_title_snapshot: 'Tiếng Anh Giao Tiếp 1–1 (12 buổi)',
  } as Enrollment;

  assert.equal(isComplimentaryTrialEnrollment(trialEnrollment), true);
  assert.equal(isComplimentaryTrialEnrollment(paidEnrollment), false);

  // Even if trial appears first in API response, default selection picks the active paid course
  assert.equal(pickPreferredStudentEnrollment([trialEnrollment, paidEnrollment])?.id, 'enr-paid-1');

  // 1 paid + 1 trial -> switcher collapses to just the 1 paid course (hiding switcher UI!)
  assert.deepEqual(
    resolveStudentSwitcherEnrollments([trialEnrollment, paidEnrollment], paidEnrollment).map(
      (r) => r.id,
    ),
    ['enr-paid-1'],
  );

  // Explicit deep link to trial -> keeps both so learner can switch back to paid course
  assert.deepEqual(
    resolveStudentSwitcherEnrollments([trialEnrollment, paidEnrollment], trialEnrollment).map(
      (r) => r.id,
    ),
    ['enr-trial', 'enr-paid-1'],
  );

  // 2 paid courses + 1 trial -> switcher shows only the 2 official paid courses
  assert.deepEqual(
    resolveStudentSwitcherEnrollments(
      [trialEnrollment, paidEnrollment, secondPaidEnrollment],
      paidEnrollment,
    ).map((r) => r.id),
    ['enr-paid-1', 'enr-paid-2'],
  );
});
