import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { clearSessionToken } from '../src/api';
import {
  buildPceSkillBars,
  buildPceSpiderModel,
  buildSpiderPolygon,
  compactChipLabel,
  computeStage3Timeline,
  contentAssetStreamUrl,
  extractFrameworkRoadmap,
  extractOutlineGapScore,
  extractRoadmapAiProfileSummary,
  extractStage3Plan,
  extractStage4Remedial,
  extractStage5Eval,
  extractStage6Report,
  extractValidationAxes,
  formatDrillKind,
  formatErrorCategory,
  formatEvaluationStatus,
  formatMasteryDecision,
  formatPackageStageLabel,
  hasSkillLevelSpread,
  invalidateStudentPceRoadmapCache,
  isAudioAssetMime,
  isPdfAssetMime,
  isStudentVisibleEvaluation,
  isStudentVisiblePackage,
  isStudentVisibleStage6Report,
  loadStudentPceRoadmap,
  mapGoalToTrialTrack,
  normalizeFrameworkStatusBadge,
  normalizeProvenanceBadge,
  normalizeStudentProvenanceBadge,
  normalizeStudentRoadmapResponse,
  parseObjectivesText,
  resolveEstimatedSkills,
  stripModulePrefix,
  studentFrameworkStatusLabel,
  type PceLearningPackageView,
  type PceLessonPackagesResponse,
  type PceModuleEvaluationView,
  type PceReviewQueueItem,
  type PceReviewQueuePackageItem,
  type PceRoadmapResponse,
} from '../src/pce/pce-data';
import { resolveStudentGateDestination } from '../src/first-conversation-data';
import { CompetencyReportView } from '../src/pce/competency-report-view';
import { collectPackageAssets, LessonPcePanelContent } from '../src/pce/lesson-pce-panel';
import { StudentModuleEvalCard } from '../src/pce/module-eval-panel';
import { PceCompetencyVisualizer, PceEntryExitSpider } from '../src/pce/pce-competency-radar';
import { StudentRoadmapContent } from '../src/pce/student-roadmap-view';
import { TeacherPackageReviewCard, TeacherReviewCard } from '../src/pce/teacher-review-queue';

const NOW = '2026-12-04T10:00:00.000Z';

const PASSING_VALIDATION = {
  passed: true,
  validated_at: NOW,
  axes: {
    difficulty: { passed: true, score: 100, notes: ['CEFR B1 khớp mục tiêu'], issues: [] },
    accuracy: { passed: true, score: 100, notes: ['Không phát hiện lỗi cấu trúc'], issues: [] },
    copyright: { passed: true, score: 100, notes: ['1 tài liệu CC-BY-4.0'], issues: [] },
    rubric: { passed: true, score: 100, notes: ['Đủ tiêu chí chấm'], issues: [] },
  },
  issues: [],
};

const SAMPLE_ROADMAP: PceRoadmapResponse = {
  framework: {
    id: '11111111-1111-4111-8111-111111111111',
    student_id: '22222222-2222-4222-8222-222222222222',
    enrollment_id: null,
    assessment_mode: 'full',
    status: 'draft_preview',
    entry_cefr: 'A2',
    target_cefr: 'B1',
    provenance: 'deterministic_fallback',
    approved_by: null,
    approved_at: null,
    version: 1,
    created_at: NOW,
    updated_at: NOW,
    validation_report: PASSING_VALIDATION,
    learner_profile: {
      entry_cefr: 'A2',
      target_cefr: 'B1',
      strengths: ['Đọc hiểu thông báo ngắn'],
      priority_gaps: [
        {
          id: 'gap-1',
          skill: 'listening',
          topic: 'work_meetings',
          label: 'Nghe ý chính trong cuộc họp',
          severity: 'high',
          score: 48,
        },
      ],
      weak_topics: ['work_meetings'],
      evidence_summary: 'Hoàn thành 40 câu Nghe–Đọc.',
      goal_synthesis: {
        primary_goal: 'work',
        focus_skills: ['listening', 'speaking'],
        weekly_minutes: 120,
        weekly_days: 3,
        session_minutes: 40,
      },
    },
    roadmap: {
      title: 'Lộ trình giao tiếp công việc A2 → B1',
      summary: 'Tập trung nghe hiểu cuộc họp và phản xạ trình bày dự án.',
      entry_cefr: 'A2',
      target_cefr: 'B1',
      total_weeks: 10,
      weekly_cadence: {
        sessions_per_week: 2,
        minutes_per_session: 45,
        self_study_minutes_per_week: 60,
      },
      module_outlines: [
        {
          module_index: 1,
          title: 'Module 1 · Báo cáo tiến độ công việc',
          target_cefr: 'A2',
          learning_objectives: ['Nghe bắt từ khóa thời gian', 'Trình bày tiến độ dự án'],
          topics: ['status-update'],
          focus_skills: ['listening', 'speaking'],
          estimated_lessons: 4,
        },
      ],
      disclaimer: 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
    },
  },
  modules: [
    {
      id: '33333333-3333-4333-8333-333333333333',
      framework_id: '11111111-1111-4111-8111-111111111111',
      module_index: 1,
      title: 'Module 1: Báo cáo tiến độ công việc',
      target_cefr: 'A2',
      learning_objectives: ['Nghe bắt từ khóa thời gian', 'Trình bày tiến độ dự án'],
      topics: ['status-update'],
      status: 'approved',
      synced_plan_id: '44444444-4444-4444-8444-444444444444',
      approved_by: '55555555-5555-4555-8555-555555555555',
      approved_at: NOW,
      version: 2,
      created_at: NOW,
      updated_at: NOW,
      lessons: [
        {
          id: '66666666-6666-4666-8666-666666666666',
          lesson_index: 1,
          booked_lesson_id: null,
          title: 'Họp cập nhật đầu tuần',
          status: 'approved',
          plan: {
            duration_minutes: 45,
            learning_objectives: ['Mở đầu phần báo cáo bằng 2 câu ngắn'],
          },
          created_at: NOW,
          updated_at: NOW,
        },
      ],
    },
  ],
  packages: [
    {
      id: '77777777-7777-4777-8777-777777777777',
      student_id: '22222222-2222-4222-8222-222222222222',
      enrollment_id: null,
      framework_id: '11111111-1111-4111-8111-111111111111',
      module_id: '33333333-3333-4333-8333-333333333333',
      lesson_id: null,
      stage: 'stage_2_module',
      package_type: 'audio_dialogue',
      title: 'Hội thoại họp nhóm tuần',
      content: {},
      provenance: 'hybrid',
      validation_report: PASSING_VALIDATION,
      review_status: 'approved',
      reviewed_by: '55555555-5555-4555-8555-555555555555',
      review_note: null,
      reviewed_at: NOW,
      version: 1,
      created_at: NOW,
      updated_at: NOW,
      items: [
        {
          id: '88888888-8888-4888-8888-888888888881',
          content_index_id: 'asset-audio-1',
          item_order: 0,
          item_kind: 'audio_dialogue',
          source_origin: 'retrieved',
          title: 'Hội thoại họp dự án A2 (WAV)',
          source_kind: 'r2_asset',
          mime_type: 'audio/wav',
          cefr_level: 'A2',
          license: 'CC-BY-4.0',
          stream_url: '/api/v1/pce/content-assets/asset-audio-1/stream',
          payload: {},
        },
        {
          id: '88888888-8888-4888-8888-888888888882',
          content_index_id: 'asset-pdf-1',
          item_order: 1,
          item_kind: 'reading',
          source_origin: 'retrieved',
          title: 'Phiếu đọc mẫu câu báo cáo (PDF)',
          source_kind: 'r2_asset',
          mime_type: 'application/pdf',
          cefr_level: 'A2',
          license: 'FluentDuo-Internal',
          stream_url: '/api/v1/pce/content-assets/asset-pdf-1/stream',
          payload: {},
        },
      ],
    },
  ],
  notice: 'Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh',
};

const SAMPLE_REVIEW_ITEM: PceReviewQueueItem = {
  module: {
    id: '99999999-9999-4999-8999-999999999999',
    framework_id: '11111111-1111-4111-8111-111111111111',
    module_index: 1,
    title: 'Module 1: Nghe hiểu cuộc họp',
    target_cefr: 'B1',
    learning_objectives: ['Nghe hiểu ý chính cuộc họp ngắn', 'Phản hồi lịch hẹn rõ ràng'],
    topics: ['meetings', 'scheduling'],
    status: 'pending_review',
    synced_plan_id: null,
    approved_by: null,
    approved_at: null,
    version: 1,
    created_at: NOW,
    updated_at: NOW,
    lessons: [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        lesson_index: 1,
        booked_lesson_id: null,
        title: 'Khởi động cấu trúc họp nhóm',
        plan: { duration_minutes: 45 },
        status: 'pending_review',
        created_at: NOW,
        updated_at: NOW,
      },
    ],
  },
  enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  student_id: '22222222-2222-4222-8222-222222222222',
  student_name: 'Nguyễn Minh An',
  course_title: 'Tiếng Anh Công Việc 1-1',
  entry_cefr: 'A2',
  target_cefr: 'B1',
  assessment_mode: 'full',
  provenance: 'hybrid',
  validation_report: PASSING_VALIDATION,
  retrieved_citations: [
    {
      content_index_id: 'asset-audio-1',
      source_kind: 'r2_asset',
      title: 'Hội thoại họp nhóm (R2)',
      cefr_level: 'B1',
      license: 'CC-BY-4.0',
      mime_type: 'audio/wav',
      r2_key: 'learning-content/b1-meetings.wav',
      stream_url: '/api/v1/pce/content-assets/asset-audio-1/stream',
    },
  ],
  packages: [],
};

test('PCE real-state provenance, status badges, and stripModulePrefix avoid boilerplate and duplicates', () => {
  assert.equal(normalizeProvenanceBadge('hybrid')?.label, 'Kho học liệu + AI');
  assert.equal(normalizeProvenanceBadge('bank_only')?.label, 'Kho học liệu chuẩn');
  assert.equal(normalizeProvenanceBadge('deterministic_fallback')?.label, 'Bản dự phòng');
  assert.equal(normalizeProvenanceBadge('ai_live')?.label, 'Biên soạn cá nhân');
  assert.equal(normalizeProvenanceBadge(undefined), null);
  assert.notEqual(normalizeProvenanceBadge('ai_live')?.label, 'AI');
  assert.notEqual(normalizeProvenanceBadge('ai_live')?.label, 'LIVE');

  assert.equal(normalizeStudentProvenanceBadge('hybrid')?.label, 'Giáo trình tuyển chọn');
  assert.equal(normalizeStudentProvenanceBadge('bank_only')?.label, 'Giáo trình tuyển chọn');
  assert.equal(normalizeStudentProvenanceBadge('ai_live')?.label, 'Biên soạn cá nhân');
  assert.equal(normalizeStudentProvenanceBadge('deterministic_fallback'), null);
  assert.equal(normalizeStudentProvenanceBadge(undefined), null);

  assert.equal(normalizeFrameworkStatusBadge('draft_preview').label, 'Chờ GV xác nhận');
  assert.equal(normalizeFrameworkStatusBadge('approved').label, 'Đã duyệt');
  assert.equal(normalizeFrameworkStatusBadge('pending_review').label, 'Chờ duyệt');

  assert.equal(studentFrameworkStatusLabel('draft_preview').label, 'Giáo viên đang xem xét');
  assert.equal(
    studentFrameworkStatusLabel('draft_preview', false).label,
    'Đề xuất AI sơ bộ · Chưa ghi danh',
  );
  assert.equal(studentFrameworkStatusLabel('draft_preview', false).tone, 'info');
  assert.equal(studentFrameworkStatusLabel('preview_only').label, 'Giáo viên đang xem xét');
  assert.equal(studentFrameworkStatusLabel('pending_review').label, 'Giáo viên đang xem xét');
  assert.equal(studentFrameworkStatusLabel('approved').label, 'Giáo viên đã duyệt');
  assert.equal(studentFrameworkStatusLabel('active').label, 'Giáo viên đã duyệt');
  assert.equal(studentFrameworkStatusLabel('completed').label, 'Hoàn thành');

  assert.equal(
    hasSkillLevelSpread(
      { skill_cefr: { listening: 'A2', reading: 'A1', speaking: 'A1', writing: 'A1' } },
      'A2',
    ),
    true,
  );
  assert.equal(
    hasSkillLevelSpread(
      { skill_cefr: { listening: 'A2', reading: 'A2', speaking: 'A2', writing: 'A2' } },
      'A2',
    ),
    false,
  );
  assert.equal(hasSkillLevelSpread(null, 'A2'), false);

  assert.equal(stripModulePrefix('Module 1: Nghe hiểu cuộc họp'), 'Nghe hiểu cuộc họp');
  assert.equal(stripModulePrefix('Module 2 · Phản xạ công việc'), 'Phản xạ công việc');
  assert.equal(stripModulePrefix('Chặng 3 - Thuyết trình'), 'Thuyết trình');
  assert.equal(stripModulePrefix('Giao tiếp công sở'), 'Giao tiếp công sở');
});

test('4-axis validation extractor maps difficulty, accuracy, copyright, and rubric cleanly', () => {
  const axes = extractValidationAxes(SAMPLE_REVIEW_ITEM.validation_report);
  assert.equal(axes.length, 4);
  assert.deepEqual(
    axes.map((a) => a.label),
    ['Độ khó', 'Chính xác', 'Bản quyền', 'Thang chấm điểm'],
  );
  assert.ok(axes.every((a) => a.passed));

  const fallbackAxes = extractValidationAxes({
    passed: false,
    difficulty_ok: true,
    accuracy_ok: true,
    copyright_ok: false,
    rubric_ok: true,
  });
  assert.equal(fallbackAxes.find((a) => a.key === 'copyright')?.passed, false);
});

test('studentGate destination avoids redirect loops across onboarding steps', () => {
  assert.equal(
    resolveStudentGateDestination({
      step: 'goal',
      assessment_enabled: true,
      assessment_revision: 0,
      assessment_mode: 'full',
      assessment_satisfied: false,
    }),
    '/student/bat-dau',
  );

  assert.equal(
    resolveStudentGateDestination({
      step: 'portrait',
      assessment_enabled: true,
      assessment_revision: 0,
      assessment_mode: 'full',
      assessment_satisfied: false,
    }),
    '/student/bat-dau/danh-gia',
  );

  assert.equal(
    resolveStudentGateDestination({
      step: 'completed',
      assessment_enabled: true,
      assessment_revision: 1,
      assessment_mode: 'full',
      assessment_satisfied: true,
    }),
    null,
  );
});

test('content asset helpers build safe stream URLs and parse objective lines cleanly', () => {
  assert.equal(
    contentAssetStreamUrl('asset-1/test'),
    '/api/v1/pce/content-assets/asset-1%2Ftest/stream',
  );
  assert.equal(isAudioAssetMime('audio/wav'), true);
  assert.equal(isAudioAssetMime('application/pdf'), false);
  assert.equal(isPdfAssetMime('application/pdf'), true);
  assert.deepEqual(parseObjectivesText('  Mục tiêu 1 \n\n Mục tiêu 2  '), [
    'Mục tiêu 1',
    'Mục tiêu 2',
  ]);
  assert.equal(mapGoalToTrialTrack('ielts'), 'exam');
  assert.equal(mapGoalToTrialTrack('work'), 'career');
  assert.equal(mapGoalToTrialTrack('communication'), 'communication');
});

test('StudentRoadmapContent renders compact topbar, learner-friendly labels, 2x2 module grid without internal badges, and R2 streams', () => {
  const html = renderToStaticMarkup(
    createElement(StudentRoadmapContent, {
      roadmap: SAMPLE_ROADMAP,
      variant: 'workspace',
    }),
  );

  assert.ok(html.includes('A2 → B1'));
  assert.ok(html.includes('Dự kiến 10 tuần'));
  assert.ok(html.includes('2 buổi/tuần'));
  assert.ok(html.includes('Đề xuất AI sơ bộ · Chưa ghi danh'));
  assert.ok(html.includes('Bài học đã sẵn sàng'));
  assert.ok(html.includes('Giáo viên đã duyệt'));
  assert.equal(html.includes('Tạo lại'), false);
  assert.equal(html.includes('Bản dự phòng'), false);
  assert.equal(html.includes('Kho R2'), false);
  assert.equal(html.includes('Biên soạn cá nhân'), false);
  assert.ok(html.includes('Điểm mạnh'));
  assert.ok(html.includes('Ưu tiên'));
  assert.ok(html.includes('pce-competency-radar'));
  assert.ok(html.includes('pce-radar-actual'));
  assert.ok(html.includes('pce-cefr-steps'));
  assert.ok(html.includes('pce-module-grid'));
  assert.ok(html.includes('>Chặng 1<'));
  assert.ok(html.includes('Báo cáo tiến độ công việc'));
  // Defensively stripped duplicate "Module 1:" / "Module 1 ·" prefixes
  assert.equal(html.includes('Module 1:'), false);
  assert.equal(html.includes('Module 1 ·'), false);
  assert.ok(html.includes('Họp cập nhật đầu tuần'));
  assert.ok(html.includes('/api/v1/pce/content-assets/asset-audio-1/stream'));
  assert.ok(html.includes('/api/v1/pce/content-assets/asset-pdf-1/stream'));
  assert.ok(html.includes('Đề xuất AI sơ bộ, giáo viên xác nhận khi ghi danh'));
  assert.equal(html.includes('LIVE'), false);
  assert.equal(html.includes('space-y-'), false);
  assert.equal(html.includes('space-x-'), false);

  const baseFramework = SAMPLE_ROADMAP.framework;
  assert.ok(baseFramework);
  const fallbackWithSpread: PceRoadmapResponse = {
    ...SAMPLE_ROADMAP,
    framework: {
      ...baseFramework,
      provenance: 'deterministic_fallback',
      learner_profile: {
        ...(baseFramework.learner_profile as Record<string, unknown>),
        skill_cefr: { listening: 'A2', reading: 'A1', speaking: 'A1', writing: 'A1' },
        estimated_skills: ['speaking', 'writing'],
      },
    },
  };
  const fallbackHtml = renderToStaticMarkup(
    createElement(StudentRoadmapContent, {
      roadmap: fallbackWithSpread,
      variant: 'workspace',
    }),
  );
  assert.equal(fallbackHtml.includes('Bản dự phòng'), false);
  assert.equal(fallbackHtml.includes('Tạo lại'), false);
  assert.equal(fallbackHtml.includes('Kho R2'), false);
  assert.equal(fallbackHtml.includes('pce-ai-summary'), false);
  assert.ok(fallbackHtml.includes('Chưa đo · GV xác nhận buổi 1'));
  assert.ok(
    fallbackHtml.includes(
      'Kỹ năng chưa đo trực tiếp trong bài đánh giá đầu vào sẽ được giáo viên xác nhận ở buổi học thử 1–1.',
    ),
  );
  assert.ok(
    fallbackHtml.includes(
      'Trình độ chung A2 tính trên toàn bài; từng kỹ năng có thể cao hoặc thấp hơn.',
    ),
  );

  const proposalHtml = renderToStaticMarkup(
    createElement(StudentRoadmapContent, {
      roadmap: fallbackWithSpread,
      variant: 'proposal',
    }),
  );
  assert.ok(proposalHtml.includes('pce-ai-summary'));
  assert.ok(proposalHtml.includes('Nhận xét kết quả'));
  assert.equal(proposalHtml.includes('Alex · Gia sư AI'), false);
});

test('TeacherReviewCard renders 4-pill check strip, crisp 2-word labels, R2 citations, and HITL actions cleanly', () => {
  const html = renderToStaticMarkup(
    createElement(TeacherReviewCard, {
      item: SAMPLE_REVIEW_ITEM,
      busy: false,
      onReview: () => undefined,
    }),
  );

  assert.ok(html.includes('Nguyễn Minh An'));
  assert.ok(html.includes('Kho học liệu + AI'));
  assert.ok(html.includes('Chờ duyệt'));
  assert.ok(html.includes('pce-axis-strip'));
  assert.ok(html.includes('pce-axis-pill'));
  assert.ok(html.includes('Độ khó'));
  assert.ok(html.includes('Chính xác'));
  assert.ok(html.includes('Bản quyền'));
  assert.ok(html.includes('Thang chấm điểm'));
  // Crisp labels with zero parenthetical helper hints
  assert.ok(html.includes('>Tên chặng học<'));
  assert.ok(html.includes('>Mục tiêu<'));
  assert.ok(html.includes('>Chủ đề<'));
  assert.ok(html.includes('>Ghi chú<'));
  assert.equal(html.includes('(mỗi dòng một mục tiêu)'), false);
  assert.equal(html.includes('(phân tách bằng dấu phẩy)'), false);
  assert.ok(html.includes('Hội thoại họp nhóm (R2)'));
  assert.ok(html.includes('/api/v1/pce/content-assets/asset-audio-1/stream'));
  assert.ok(html.includes('Phê duyệt &amp; phát hành'));
  assert.ok(html.includes('Tạo lại'));
  assert.ok(html.includes('Từ chối'));
  assert.equal(html.includes('space-y-'), false);
  assert.equal(html.includes('space-x-'), false);
});

test('unused orphaned student-onboarding files are removed and PCE files follow workspace rules', () => {
  const srcDir = existsSync(path.join(process.cwd(), 'apps', 'web', 'src'))
    ? path.join(process.cwd(), 'apps', 'web', 'src')
    : path.join(process.cwd(), 'src');

  assert.equal(existsSync(path.join(srcDir, 'student-onboarding.tsx')), false);
  assert.equal(existsSync(path.join(srcDir, 'student-onboarding.css')), false);

  for (const rel of [
    'pce/student-roadmap-view.tsx',
    'pce/teacher-review-queue.tsx',
    'pce/lesson-pce-panel.tsx',
    'pce/module-eval-panel.tsx',
    'pce/competency-report-view.tsx',
    'pce/pce-competency-radar.tsx',
  ]) {
    const content = readFileSync(path.join(srcDir, rel), 'utf8');
    assert.equal(/\bspace-[xy]-/.test(content), false, `${rel} must not use space-x/space-y`);
    assert.equal(
      /<(?:h[1-6]|strong)>\s*<Icon[A-Z]/.test(content),
      false,
      `${rel} must not put bare <Icon*> inside <h1-6>/<strong>`,
    );
    assert.equal(/#0d1c4d/i.test(content), false, `${rel} must not hardcode Navy #0D1C4D`);
    assert.equal(/IconSparkles/.test(content), false, `${rel} must not use IconSparkles`);
  }
});

test('compactChipLabel removes verbose parentheticals while keeping percentage and Part tags', () => {
  assert.equal(
    compactChipLabel('Part 5 · Ngữ pháp lõi (từ loại, thì động từ & collocation)'),
    'Part 5 · Ngữ pháp lõi',
  );
  assert.equal(
    compactChipLabel('Nghe mô tả tranh (Part 1) (67%)'),
    'Nghe mô tả tranh (Part 1) (67%)',
  );
});

test('buildPceSpiderModel builds 7-axis deep heptagon from real kg_seed_nodes and 4-skill diamond fallback', () => {
  const deepModel = buildPceSpiderModel(
    {
      skill_scores: { listening: 40, reading: 20, speaking: 31, writing: 25 },
      skill_cefr: { listening: 'A2', reading: 'A1', speaking: 'A1', writing: 'A1' },
      kg_seed_nodes: [
        {
          node_key: 'seed:deep:part_5',
          label: 'Part 5 · Ngữ pháp lõi',
          mastery_state: 'weak',
          mastery_score: 13,
        },
        {
          node_key: 'seed:deep:part_1',
          label: 'Nghe mô tả tranh (Part 1)',
          mastery_state: 'mastered',
          mastery_score: 67,
        },
        {
          node_key: 'seed:deep:part_2',
          label: 'Part 2 · Hỏi đáp',
          mastery_state: 'weak',
          mastery_score: 20,
        },
        {
          node_key: 'seed:deep:part_3',
          label: 'Part 3 · Hội thoại',
          mastery_state: 'weak',
          mastery_score: 17,
        },
        {
          node_key: 'seed:deep:part_4',
          label: 'Part 4 · Bài nói',
          mastery_state: 'mastered',
          mastery_score: 67,
        },
        {
          node_key: 'seed:deep:part_6',
          label: 'Part 6 · Đoạn văn',
          mastery_state: 'weak',
          mastery_score: 25,
        },
        {
          node_key: 'seed:deep:part_7',
          label: 'Part 7 · Đọc hiểu',
          mastery_state: 'weak',
          mastery_score: 25,
        },
      ],
    },
    'A2',
    'B1',
  );
  assert.equal(deepModel.mode, 'deep_7part');
  assert.equal(deepModel.title, 'Đánh giá đầu vào Nghe – Đọc tổng quát (7 phần)');
  assert.equal(deepModel.axes.length, 7);
  assert.equal(deepModel.axes[0]?.shortLabel, 'Mô tả tranh');
  assert.equal(deepModel.axes[0]?.score, 67);
  assert.equal(deepModel.axes[4]?.shortLabel, 'Ngữ pháp');
  assert.equal(deepModel.axes[4]?.score, 13);
  assert.equal(deepModel.axes[4]?.state, 'weak');

  const poly = buildSpiderPolygon(
    deepModel.axes.map((a) => a.score),
    190,
    142,
    88,
  );
  assert.equal(poly.points.length, 7);
  assert.ok(poly.polygonPoints.split(' ').length === 7);

  const fourSkill = buildPceSpiderModel(
    {
      skill_scores: { listening: 62, reading: 74, speaking: 54, writing: 68 },
      skill_cefr: { listening: 'B1', reading: 'B2', speaking: 'A2', writing: 'B1' },
    },
    'B1',
    'B2',
  );
  assert.equal(fourSkill.mode, 'skills_4');
  assert.equal(fourSkill.axes.length, 4);
  assert.equal(fourSkill.axes[0]?.cefr, 'B1');

  const bars = buildPceSkillBars(
    {
      skill_scores: { listening: 40, reading: 20, speaking: 31, writing: 25 },
      estimated_skills: ['speaking', 'writing'],
    },
    'A2',
    'B1',
  );
  assert.equal(bars.length, 4);
  assert.equal(bars[0]?.estimated, false);
  assert.equal(bars[1]?.score, 20);
  assert.equal(bars[1]?.estimated, false);
  assert.equal(bars[2]?.estimated, true);
  assert.equal(bars[3]?.estimated, true);

  // Legacy 7-part profile without explicit estimated_skills infers writing as estimated
  const legacyEstimated = resolveEstimatedSkills({
    kg_seed_nodes: [1, 2, 3, 4, 5].map((n) => ({
      node_key: `seed:deep:part_${n}`,
      label: `Part ${n}`,
      mastery_state: 'weak' as const,
      mastery_score: 40,
    })),
  });
  assert.equal(legacyEstimated.has('writing'), true);
  assert.equal(legacyEstimated.has('listening'), false);
  assert.equal(legacyEstimated.has('reading'), false);

  const matched = extractOutlineGapScore(
    {
      module_index: 1,
      title: 'Hoàn thành câu · Part 5',
      target_cefr: 'B1',
      focus_skills: ['reading'],
    },
    {
      kg_seed_nodes: [
        { node_key: 'seed:deep:part_5', label: 'Part 5', mastery_state: 'weak', mastery_score: 13 },
      ],
    },
  );
  assert.equal(matched, 13);

  // Unmeasured skills in estimated_skills must never leak synthetic percentages on outline cards or CEFR on skills_4 spider
  const unmeasuredOutlineGap = extractOutlineGapScore(
    {
      module_index: 2,
      title: 'Phản xạ thuyết trình',
      target_cefr: 'B1',
      focus_skills: ['speaking'],
    },
    {
      skill_scores: { listening: 40, reading: 20, speaking: 30, writing: 30 },
      estimated_skills: ['speaking', 'writing'],
    },
  );
  assert.equal(unmeasuredOutlineGap, null);

  const partialFourSkill = buildPceSpiderModel(
    {
      skill_scores: { listening: 62, speaking: 30 },
      skill_cefr: { listening: 'B1', speaking: 'A1' },
      estimated_skills: ['reading', 'speaking', 'writing'],
    },
    'A2',
    'B1',
  );
  assert.equal(partialFourSkill.axes.find((a) => a.id === 'listening')?.cefr, 'B1');
  assert.equal(partialFourSkill.axes.find((a) => a.id === 'speaking')?.cefr, undefined);
});

const SAMPLE_STAGE3_PACKAGE: PceLearningPackageView = {
  id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
  student_id: '22222222-2222-4222-8222-222222222222',
  enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  framework_id: '11111111-1111-4111-8111-111111111111',
  module_id: '33333333-3333-4333-8333-333333333333',
  lesson_id: null,
  booked_lesson_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  synced_assignment_id: null,
  stage: 'stage_3_pre_lesson',
  package_type: 'lesson_plan',
  title: 'Giáo án cập nhật dự án B1',
  content: {
    duration_minutes: 60,
    target_cefr: 'B1',
    focus_skills: ['speaking', 'listening'],
    objectives: ['Trình bày mốc dự án rõ ràng'],
    warm_up: { minutes: 10, focus: 'Từ khóa', prompt: 'Tóm tắt 2 việc vừa xong.' },
    core_tasks: [
      {
        minutes: 40,
        title: 'Đóng vai báo cáo nhóm',
        teacher_cue: 'Ghi chú lỗi đuôi -ed cho GV',
        student_task: 'Nói phần báo cáo 3 bước',
      },
    ],
    wrap_up: { minutes: 10, takeaway_check: 'Nhắc lại 2 câu đã sửa' },
    student_prep: 'Nghe trước đoạn audio 2 phút.',
    practice_drills: [],
  },
  provenance: 'hybrid',
  validation_report: PASSING_VALIDATION,
  review_status: 'pending_review',
  reviewed_by: null,
  review_note: null,
  reviewed_at: null,
  version: 1,
  created_at: NOW,
  updated_at: NOW,
  items: [
    {
      id: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
      content_index_id: 'asset-audio-s3',
      item_order: 0,
      item_kind: 'audio_dialogue',
      source_origin: 'retrieved',
      title: 'Hội thoại họp dự án B1 (WAV)',
      source_kind: 'r2_asset',
      cefr_level: 'B1',
      license: 'CC-BY-4.0',
      mime_type: 'audio/wav',
      stream_url: '/api/v1/pce/content-assets/asset-audio-s3/stream',
      payload: {},
    },
  ],
};

const SAMPLE_STAGE4_PACKAGE: PceLearningPackageView = {
  id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
  student_id: '22222222-2222-4222-8222-222222222222',
  enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  framework_id: '11111111-1111-4111-8111-111111111111',
  module_id: '33333333-3333-4333-8333-333333333333',
  lesson_id: null,
  booked_lesson_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  synced_assignment_id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  stage: 'stage_4_remedial',
  package_type: 'practice',
  title: 'Bài tập củng cố thì quá khứ',
  content: {
    summary: 'Luyện sửa lỗi thì quá khứ và phát âm đuôi -ed.',
    target_cefr: 'B1',
    focus_skills: ['speaking', 'writing'],
    error_focus: [
      { skill: 'speaking', category: 'pronunciation', pattern: 'Đuôi -ed /ɪd/' },
      { skill: 'writing', category: 'grammar', pattern: 'Quá khứ đơn' },
    ],
    drills: [
      {
        drill_kind: 'error_fix',
        skill: 'writing',
        title: 'Sửa thì quá khứ đơn',
        cefr_level: 'B1',
        instructions: 'Viết lại câu đúng thì.',
        prompt: 'Yesterday we ship the patch.',
        answer_hint: 'Yesterday we shipped the patch.',
        estimated_minutes: 5,
      },
    ],
    estimated_total_minutes: 10,
  },
  provenance: 'hybrid',
  validation_report: PASSING_VALIDATION,
  review_status: 'auto_released',
  reviewed_by: null,
  review_note: null,
  reviewed_at: null,
  version: 1,
  created_at: NOW,
  updated_at: NOW,
  items: [],
};

test('Stage 3 and Stage 4 extractors parse strictly without fabricating fallbacks', () => {
  assert.equal(extractStage3Plan({ content: {} }), null);
  assert.equal(extractStage4Remedial({ content: {} }), null);

  const plan = extractStage3Plan(SAMPLE_STAGE3_PACKAGE);
  assert.ok(plan);
  assert.equal(plan.duration_minutes, 60);
  assert.equal(plan.core_tasks.length, 1);

  const timeline = computeStage3Timeline(plan);
  assert.deepEqual(
    timeline.map((seg) => [seg.key, seg.minutes]),
    [
      ['warm_up', 10],
      ['core', 40],
      ['wrap_up', 10],
    ],
  );

  const remedial = extractStage4Remedial(SAMPLE_STAGE4_PACKAGE);
  assert.ok(remedial);
  assert.equal(remedial.error_focus.length, 2);
  assert.equal(remedial.drills.length, 1);
  assert.equal(formatDrillKind('error_fix'), 'Sửa lỗi');
  assert.equal(formatErrorCategory('pronunciation'), 'Phát âm');
  assert.equal(formatPackageStageLabel('stage_3_pre_lesson'), 'Giáo án trước buổi');
  assert.equal(formatPackageStageLabel('stage_4_remedial'), 'Bài tập sau buổi');
  assert.equal(normalizeFrameworkStatusBadge('auto_released').label, 'Tự phát hành');

  assert.equal(isStudentVisiblePackage(SAMPLE_STAGE3_PACKAGE), false);
  assert.equal(isStudentVisiblePackage(SAMPLE_STAGE4_PACKAGE), true);
});

test('LessonPcePanelContent enforces student RBAC filtering and renders teacher Stage 3/4 workbench cleanly', () => {
  const pendingOnlyData: PceLessonPackagesResponse = {
    lesson_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    auto_release_remedial: false,
    stage3_package: SAMPLE_STAGE3_PACKAGE,
    stage4_package: { ...SAMPLE_STAGE4_PACKAGE, review_status: 'pending_review' },
    packages: [SAMPLE_STAGE3_PACKAGE],
  };

  // Student sees NOTHING when packages are pending_review
  const hiddenStudentHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LessonPcePanelContent, { data: pendingOnlyData, role: 'student' }),
    ),
  );
  assert.equal(hiddenStudentHtml, '');

  // Teacher sees timeline, GV/HV cues, 4-axis strip, R2 audio, auto-release switch, and 1-click actions
  const teacherHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LessonPcePanelContent, {
        data: {
          ...pendingOnlyData,
          stage4_package: SAMPLE_STAGE4_PACKAGE,
        },
        role: 'teacher',
        canManage: true,
        onGenerateStage3: () => undefined,
        onGenerateStage4: () => undefined,
        onReviewPackage: () => undefined,
        onToggleAutoRelease: () => undefined,
      }),
    ),
  );
  assert.ok(teacherHtml.includes('pce-timeline-bar'));
  assert.ok(teacherHtml.includes('Ghi chú lỗi đuôi -ed cho GV'));
  assert.ok(teacherHtml.includes('pce-axis-strip'));
  assert.ok(teacherHtml.includes('/api/v1/pce/content-assets/asset-audio-s3/stream'));
  assert.ok(teacherHtml.includes('Duyệt &amp; phát hành'));
  assert.ok(teacherHtml.includes('Tự phát hành sau buổi học'));
  assert.ok(teacherHtml.includes('Đã đồng bộ bài tập'));
  assert.ok(teacherHtml.includes('Yesterday we shipped the patch.'));
  assert.ok(teacherHtml.includes('Kho học liệu + AI'));
  assert.ok(teacherHtml.includes('Học liệu đính kèm'));
  assert.equal(teacherHtml.includes('Kho R2'), false);
  assert.equal(teacherHtml.includes('Học liệu R2'), false);

  // Student sees approved Stage 3 + auto_released Stage 4 WITHOUT GV cues, teacher controls, or internal R2 labels
  const visibleStudentHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LessonPcePanelContent, {
        data: {
          ...pendingOnlyData,
          stage3_package: { ...SAMPLE_STAGE3_PACKAGE, review_status: 'approved' },
          stage4_package: SAMPLE_STAGE4_PACKAGE,
        },
        role: 'student',
      }),
    ),
  );
  assert.ok(visibleStudentHtml.includes('pce-timeline-bar'));
  assert.ok(visibleStudentHtml.includes('Nói phần báo cáo 3 bước'));
  assert.equal(visibleStudentHtml.includes('Ghi chú lỗi đuôi -ed cho GV'), false);
  assert.equal(visibleStudentHtml.includes('pce-axis-strip'), false);
  assert.equal(visibleStudentHtml.includes('Tự phát hành sau buổi học'), false);
  assert.ok(visibleStudentHtml.includes('Giáo trình tuyển chọn'));
  assert.ok(visibleStudentHtml.includes('Học liệu bài học'));
  assert.equal(visibleStudentHtml.includes('Kho R2'), false);
  assert.equal(visibleStudentHtml.includes('Học liệu R2'), false);
  assert.ok(visibleStudentHtml.includes('/student/bai-tap/cccccccc-cccc-4ccc-8ccc-ccccccccccc1'));
});

test('TeacherPackageReviewCard renders Stage 3/4 queue cards with 4-axis strip, visual content, and actions', () => {
  const stage4QueueItem: PceReviewQueuePackageItem = {
    package: {
      ...SAMPLE_STAGE4_PACKAGE,
      review_status: 'pending_review',
      synced_assignment_id: null,
    },
    booked_lesson_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
    lesson_starts_at: NOW,
    enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    student_id: '22222222-2222-4222-8222-222222222222',
    student_name: 'Nguyễn Minh An',
    course_title: 'Tiếng Anh Công Việc 1-1',
    auto_release_remedial: false,
    validation_report: PASSING_VALIDATION,
    retrieved_citations: [],
  };

  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherPackageReviewCard, {
        item: stage4QueueItem,
        busy: false,
        onReview: () => undefined,
        onToggleAutoRelease: () => undefined,
      }),
    ),
  );

  assert.ok(html.includes('Nguyễn Minh An'));
  assert.ok(html.includes('Bài tập sau buổi'));
  assert.ok(html.includes('pce-axis-strip'));
  assert.ok(html.includes('Phát âm: Đuôi -ed /ɪd/'));
  assert.ok(html.includes('Tự phát hành sau buổi học'));
  assert.ok(html.includes('Phê duyệt &amp; phát hành'));
  assert.ok(html.includes('Từ chối'));
});

const SAMPLE_STAGE5_PACKAGE: PceLearningPackageView = {
  id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd5',
  student_id: '22222222-2222-4222-8222-222222222222',
  enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  framework_id: '11111111-1111-4111-8111-111111111111',
  module_id: '33333333-3333-4333-8333-333333333333',
  lesson_id: null,
  booked_lesson_id: null,
  synced_assignment_id: null,
  stage: 'stage_5_module_eval',
  package_type: 'assessment',
  title: 'Đánh giá cuối Module 1',
  content: {
    summary: 'Kiểm tra kỹ năng cập nhật tiến độ và chốt hạn bàn giao.',
    target_cefr: 'B1',
    focus_skills: ['reading', 'writing'],
    pass_threshold: 70,
    estimated_minutes: 15,
    questions: [
      {
        id: 'q1',
        skill: 'reading',
        question_kind: 'mcq',
        prompt: 'Chọn câu đúng thì quá khứ đơn.',
        options: ['Yesterday we ship it.', 'Yesterday we shipped it.'],
        correct_option_index: 1,
        rubric_criteria: 'Đúng thì quá khứ đơn.',
        cefr_level: 'B1',
        points: 50,
        target_topic: 'status-update',
      },
      {
        id: 'q2',
        skill: 'writing',
        question_kind: 'short_answer',
        prompt: 'Viết 1 câu báo cáo tiến độ.',
        rubric_criteria: 'Rõ trạng thái và mốc thời gian.',
        cefr_level: 'B1',
        points: 50,
        target_topic: 'status-update',
      },
    ],
  },
  provenance: 'hybrid',
  validation_report: PASSING_VALIDATION,
  review_status: 'approved',
  reviewed_by: '55555555-5555-4555-8555-555555555555',
  review_note: null,
  reviewed_at: NOW,
  version: 2,
  created_at: NOW,
  updated_at: NOW,
  items: [],
};

const SAMPLE_STAGE6_PACKAGE: PceLearningPackageView = {
  id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd6',
  student_id: '22222222-2222-4222-8222-222222222222',
  enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  framework_id: '11111111-1111-4111-8111-111111111111',
  module_id: null,
  lesson_id: null,
  booked_lesson_id: null,
  synced_assignment_id: null,
  stage: 'stage_6_final_report',
  package_type: 'competency_report',
  title: 'Báo cáo năng lực cuối khóa A2 → B1',
  content: {
    summary: 'Tăng 1 bậc CEFR sau 2 module với tiến bộ mạnh ở Nghe và Nói.',
    entry_cefr: 'A2',
    exit_cefr: 'B1',
    cefr_gain_steps: 1,
    entry_skill_scores: { listening: 40, reading: 45, speaking: 38, writing: 42 },
    exit_skill_scores: { listening: 68, reading: 72, speaking: 66, writing: 64 },
    skill_deltas: {
      listening: { entry: 40, exit: 68, delta: 28 },
      reading: { entry: 45, exit: 72, delta: 27 },
      speaking: { entry: 38, exit: 66, delta: 28 },
      writing: { entry: 42, exit: 64, delta: 22 },
    },
    completed_modules_count: 2,
    total_lessons_completed: 8,
    key_achievements: ['Tăng +28% Nghe họp nhóm'],
    remaining_focus: ['Từ vựng đàm phán B2'],
    continuation_roadmap: {
      next_target_cefr: 'B2',
      recommended_weeks: 10,
      recommended_track_title: 'Thuyết trình B1 → B2',
      focus_skills: ['speaking', 'writing'],
      next_milestones: [
        {
          module_index: 1,
          title: 'Module 1: Số liệu & phản biện',
          target_cefr: 'B2',
          focus_skills: ['speaking'],
          estimated_lessons: 4,
        },
      ],
    },
  },
  provenance: 'hybrid',
  validation_report: PASSING_VALIDATION,
  review_status: 'approved',
  reviewed_by: '55555555-5555-4555-8555-555555555555',
  review_note: null,
  reviewed_at: NOW,
  version: 2,
  created_at: NOW,
  updated_at: NOW,
  items: [],
};

test('Stage 5 and Stage 6 extractors parse strictly without fabricating fallbacks', () => {
  assert.equal(extractStage5Eval({ content: {} }), null);
  assert.equal(extractStage6Report({ content: {} }), null);

  const stage5 = extractStage5Eval(SAMPLE_STAGE5_PACKAGE);
  assert.ok(stage5);
  assert.equal(stage5.questions.length, 2);
  assert.equal(stage5.pass_threshold, 70);

  const stage6 = extractStage6Report(SAMPLE_STAGE6_PACKAGE);
  assert.ok(stage6);
  assert.equal(stage6.entry_cefr, 'A2');
  assert.equal(stage6.exit_cefr, 'B1');
  assert.equal(stage6.skill_deltas.listening.delta, 28);
  assert.equal(stage6.continuation_roadmap?.next_target_cefr, 'B2');

  assert.equal(formatMasteryDecision('advance')?.label, 'Đạt tiến độ');
  assert.equal(formatMasteryDecision('accelerate')?.label, 'Tăng tốc');
  assert.equal(formatMasteryDecision('reinforce')?.label, 'Củng cố thêm');
  assert.equal(formatEvaluationStatus('submitted').label, 'Chờ giáo viên chấm');
  assert.equal(
    isStudentVisibleStage6Report({ ...SAMPLE_STAGE6_PACKAGE, review_status: 'pending_review' }),
    false,
  );
  assert.equal(isStudentVisibleStage6Report(SAMPLE_STAGE6_PACKAGE), true);
});

test('PceEntryExitSpider, StudentModuleEvalCard, CompetencyReportView, and Stage 5/6 review cards render cleanly with strict RBAC', () => {
  const spiderHtml = renderToStaticMarkup(
    createElement(PceEntryExitSpider, {
      entryCefr: 'A2',
      exitCefr: 'B1',
      cefrGainSteps: 1,
      entrySkillScores: { listening: 40, reading: 45, speaking: 38, writing: 42 },
      exitSkillScores: { listening: 68, reading: 72, speaking: 66, writing: 64 },
    }),
  );
  assert.ok(spiderHtml.includes('pce-radar-entry'));
  assert.ok(spiderHtml.includes('pce-radar-exit'));
  assert.ok(spiderHtml.includes('A2 → B1'));
  assert.ok(spiderHtml.includes('+1 bậc'));
  assert.ok(spiderHtml.includes('+28%'));

  const baseEval: PceModuleEvaluationView = {
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5',
    framework_id: '11111111-1111-4111-8111-111111111111',
    module_id: '33333333-3333-4333-8333-333333333333',
    enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    student_id: '22222222-2222-4222-8222-222222222222',
    package_id: SAMPLE_STAGE5_PACKAGE.id,
    status: 'draft',
    student_answers: {},
    skill_scores: {},
    overall_score: null,
    achieved_cefr: null,
    mastery_decision: null,
    adaptation_summary: {},
    next_module_id: null,
    teacher_feedback: null,
    graded_by: null,
    submitted_at: null,
    graded_at: null,
    created_at: NOW,
    updated_at: NOW,
    package: SAMPLE_STAGE5_PACKAGE,
  };

  assert.equal(isStudentVisibleEvaluation(baseEval), false);
  assert.equal(
    renderToStaticMarkup(createElement(StudentModuleEvalCard, { evaluation: baseEval })),
    '',
  );

  const assignedHtml = renderToStaticMarkup(
    createElement(StudentModuleEvalCard, {
      evaluation: { ...baseEval, status: 'assigned' },
      onSubmit: () => undefined,
    }),
  );
  assert.ok(assignedHtml.includes('Cần hoàn thành'));
  assert.ok(assignedHtml.includes('Nộp bài đánh giá'));
  assert.ok(assignedHtml.includes('Yesterday we shipped it.'));

  const gradedHtml = renderToStaticMarkup(
    createElement(StudentModuleEvalCard, {
      evaluation: {
        ...baseEval,
        status: 'graded',
        overall_score: 78,
        achieved_cefr: 'B1',
        mastery_decision: 'advance',
        skill_scores: { listening: 76, reading: 80, speaking: 78, writing: 78 },
        adaptation_summary: { adaptation_rationale_vi: 'Đạt ngưỡng Module 1.' },
        teacher_feedback: 'Tiến bộ đều cả 4 kỹ năng.',
      },
    }),
  );
  assert.ok(gradedHtml.includes('Đạt tiến độ'));
  assert.ok(gradedHtml.includes('Đạt ngưỡng Module 1.'));
  assert.ok(gradedHtml.includes('Tiến bộ đều cả 4 kỹ năng.'));

  // Student MUST NOT see pending Stage 6 report
  assert.equal(
    renderToStaticMarkup(
      createElement(CompetencyReportView, {
        pkg: { ...SAMPLE_STAGE6_PACKAGE, review_status: 'pending_review' },
        role: 'student',
      }),
    ),
    '',
  );

  const reportHtml = renderToStaticMarkup(
    createElement(CompetencyReportView, {
      pkg: SAMPLE_STAGE6_PACKAGE,
      role: 'student',
      onStartContinuation: () => undefined,
    }),
  );
  assert.ok(reportHtml.includes('pce-entry-exit-spider'));
  assert.ok(reportHtml.includes('Thành tựu'));
  assert.ok(reportHtml.includes('Trọng tâm tiếp theo'));
  assert.ok(reportHtml.includes('In / Lưu PDF'));
  assert.ok(reportHtml.includes('Bắt đầu lộ trình tiếp nối'));
  assert.equal(reportHtml.includes('Module 1:'), false);

  const startedReportHtml = renderToStaticMarkup(
    createElement(CompetencyReportView, {
      pkg: SAMPLE_STAGE6_PACKAGE,
      role: 'student',
      continuationFrameworkId: '99999999-9999-4999-8999-999999999991',
    }),
  );
  assert.ok(startedReportHtml.includes('Đã khởi tạo lộ trình tiếp nối'));

  // Adapted module card + Stage 6 queue review card
  const adaptedCardHtml = renderToStaticMarkup(
    createElement(TeacherReviewCard, {
      item: {
        ...SAMPLE_REVIEW_ITEM,
        module: {
          ...SAMPLE_REVIEW_ITEM.module,
          adapted_from_evaluation_id: baseEval.id,
          adaptation_notes: 'Điều chỉnh từ kết quả Module 1.',
        },
      },
      busy: false,
      onReview: () => undefined,
    }),
  );
  assert.ok(adaptedCardHtml.includes('Điều chỉnh từ đánh giá'));
  assert.ok(adaptedCardHtml.includes('Điều chỉnh từ kết quả Module 1.'));

  const stage6QueueHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TeacherPackageReviewCard, {
        item: {
          package: { ...SAMPLE_STAGE6_PACKAGE, review_status: 'pending_review' },
          booked_lesson_id: null,
          lesson_starts_at: null,
          enrollment_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
          student_id: '22222222-2222-4222-8222-222222222222',
          student_name: 'Nguyễn Minh An',
          course_title: 'Tiếng Anh Công Việc 1-1',
          auto_release_remedial: false,
          validation_report: PASSING_VALIDATION,
          retrieved_citations: [],
        },
        busy: false,
        onReview: () => undefined,
      }),
    ),
  );
  assert.ok(stage6QueueHtml.includes('pce-stage6-preview'));
  assert.ok(stage6QueueHtml.includes('pce-entry-exit-spider'));
  assert.ok(stage6QueueHtml.includes('pce-axis-strip'));
});

test('PceCompetencyVisualizer avoids inline hex fills, renders honest unmeasured Speaking/Writing, and pce.css covers dark theme selectors', () => {
  const vizHtml = renderToStaticMarkup(
    createElement(PceCompetencyVisualizer, {
      profile: {
        skill_scores: { listening: 65, reading: 55 },
        skill_cefr: { listening: 'B1', reading: 'A2' },
        estimated_skills: ['speaking', 'writing'],
        kg_seed_nodes: [
          {
            node_key: 'seed:deep:part_1',
            label: 'Part 1',
            mastery_state: 'mastered',
            mastery_score: 67,
          },
          {
            node_key: 'seed:deep:part_2',
            label: 'Part 2',
            mastery_state: 'weak',
            mastery_score: 40,
          },
          {
            node_key: 'seed:deep:part_3',
            label: 'Part 3',
            mastery_state: 'in_progress',
            mastery_score: 50,
          },
          {
            node_key: 'seed:deep:part_4',
            label: 'Part 4',
            mastery_state: 'mastered',
            mastery_score: 75,
          },
          {
            node_key: 'seed:deep:part_5',
            label: 'Part 5',
            mastery_state: 'weak',
            mastery_score: 35,
          },
          {
            node_key: 'seed:deep:part_6',
            label: 'Part 6',
            mastery_state: 'in_progress',
            mastery_score: 55,
          },
          {
            node_key: 'seed:deep:part_7',
            label: 'Part 7',
            mastery_state: 'in_progress',
            mastery_score: 60,
          },
        ],
        strengths: ['Part 1'],
        priority_gaps: [],
        weak_topics: [],
      },
      entryCefr: 'A2',
      targetCefr: 'B1',
      compact: true,
    }),
  );

  assert.equal(
    /fill="#/i.test(vizHtml),
    false,
    'PceCompetencyVisualizer must have zero inline hex fills',
  );
  assert.ok(vizHtml.includes('data-compact="true"'));
  assert.ok(vizHtml.includes('Đánh giá đầu vào Nghe – Đọc tổng quát (7 phần)'));
  assert.ok(vizHtml.includes('Chưa đo · GV xác nhận buổi 1'));
  assert.ok(vizHtml.includes('65%'));
  assert.ok(vizHtml.includes('55%'));
  // Ensure unmeasured rows do not render synthetic percentages or fake CEFR badges
  const unmeasuredRows =
    vizHtml.match(/<div class="pce-bar-row" data-estimated="true">[\s\S]*?<\/div><\/div>/g) ?? [];
  assert.ok(unmeasuredRows.length >= 2 || vizHtml.includes('pce-bar-unmeasured'));
  assert.equal(/data-estimated="true"[\s\S]*?\d+%<\/span>/.test(vizHtml), false);

  const srcDir = existsSync(path.join(process.cwd(), 'apps', 'web', 'src'))
    ? path.join(process.cwd(), 'apps', 'web', 'src')
    : path.join(process.cwd(), 'src');
  const pceCss = readFileSync(path.join(srcDir, 'pce', 'pce.css'), 'utf8');
  for (const selector of [
    "[data-learner-theme='dark'] .pce-roadmap[data-variant='workspace']",
    "[data-learner-theme='dark'] .pce-radar-node",
    "[data-learner-theme='dark'] .pce-key-line",
    "[data-learner-theme='dark'] .pce-bar-fill",
    "[data-learner-theme='dark'] .pce-bar-target",
    "[data-learner-theme='dark'] .pce-signal-dot",
    "[data-learner-theme='dark'] .pce-status-pill",
    "[data-learner-theme='dark'] .pce-module-card:hover",
  ]) {
    assert.ok(pceCss.includes(selector), `Missing dark theme selector in pce.css: ${selector}`);
  }
});

test('StudentRoadmapContent variant="bento" renders pure 1-screen pricing frame without radar/stages, while variant="assessment" renders radar and planned stages', () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: SAMPLE_ROADMAP,
        variant: 'bento',
        detailHref: '/student/bat-dau/danh-gia',
        leadSlot: createElement('div', { 'data-testid': 'bento-lead-slot' }, 'Pricing Stack'),
      }),
    ),
  );

  assert.ok(html.includes('data-variant="bento"'));
  assert.ok(html.includes('data-testid="pce-student-roadmap"'));
  assert.ok(html.includes('data-testid="bento-lead-slot"'));
  assert.ok(html.includes('pce-hairline-frame'));
  assert.ok(html.includes('pce-hairline-hero'));
  assert.equal(html.includes('data-testid="pce-competency-radar"'), false);
  assert.equal(html.includes('pce-module-grid'), false);
  assert.ok(html.includes('href="/student/bat-dau/danh-gia"'));
  assert.ok(html.includes('Xem hồ sơ năng lực &amp; các chặng học'));
  assert.equal(html.includes('Đề xuất AI sơ bộ · Chưa ghi danh'), false);
  assert.equal(html.includes('size-1.5 shrink-0 rounded-full'), false);

  // Post-test assessment variant hosts Competency Radar + 3–4 planned stages
  const assessmentHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: SAMPLE_ROADMAP,
        variant: 'assessment',
      }),
    ),
  );
  assert.ok(assessmentHtml.includes('data-variant="assessment"'));
  assert.ok(assessmentHtml.includes('data-testid="pce-student-roadmap"'));
  assert.ok(assessmentHtml.includes('pce-assessment-sheet'));
  assert.ok(assessmentHtml.includes('data-testid="pce-competency-radar"'));
  assert.ok(assessmentHtml.includes('polygon points='));
  assert.ok(assessmentHtml.includes('pce-radar-actual'));
  assert.ok(assessmentHtml.includes('pce-module-grid'));
  assert.ok(assessmentHtml.includes('data-count="'));
  assert.ok(assessmentHtml.includes('pce-module-code'));
  assert.ok(assessmentHtml.includes('Hồ sơ năng lực'));
  assert.ok(assessmentHtml.includes('Dự kiến 10 tuần'));
  const shortPlan = structuredClone(SAMPLE_ROADMAP);
  assert.ok(shortPlan.framework);
  shortPlan.framework.roadmap = { ...shortPlan.framework.roadmap, total_weeks: 1 };
  const shortHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, { roadmap: shortPlan, variant: 'assessment' }),
    ),
  );
  assert.ok(shortHtml.includes('Cần xác nhận lịch học với giáo viên'));
  assert.ok(!shortHtml.includes('Dự kiến 1 tuần'));
  assert.ok(assessmentHtml.includes('Lộ trình dự kiến theo chặng'));

  const pceCss = readFileSync(
    path.join(
      existsSync(path.join(process.cwd(), 'apps', 'web', 'src'))
        ? path.join(process.cwd(), 'apps', 'web', 'src')
        : path.join(process.cwd(), 'src'),
      'pce',
      'pce.css',
    ),
    'utf8',
  );
  assert.ok(
    pceCss.includes(".pce-roadmap[data-variant='assessment'] .pce-module-grid[data-count='3']"),
  );
  assert.ok(pceCss.includes('grid-template-columns: repeat(2, minmax(0, 1fr));'));
  assert.ok(
    pceCss.includes(".pce-roadmap[data-variant='workspace'] .pce-module-grid[data-count='3']"),
  );

  // Workspace variant also emits data-count on .pce-module-grid for balanced 3-card layout
  const workspaceHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: SAMPLE_ROADMAP,
        variant: 'workspace',
      }),
    ),
  );
  assert.ok(workspaceHtml.includes('class="pce-module-grid" data-count="'));

  // Quick 1-measured-skill radar on post-test assessment variant avoids misleading filled polygon over 3 unmeasured axes
  const baseFramework = SAMPLE_ROADMAP.framework;
  assert.ok(baseFramework);
  const quickRoadmap = {
    ...SAMPLE_ROADMAP,
    framework: {
      ...baseFramework,
      assessment_mode: 'quick',
      learner_profile: {
        entry_cefr: 'A1',
        target_cefr: 'A2',
        skill_scores: { listening: 25 },
        skill_cefr: { listening: 'A1' },
        estimated_skills: ['reading', 'speaking', 'writing'],
        strengths: ['Nghe ý chính'],
        priority_gaps: [],
      },
    },
  } as unknown as typeof SAMPLE_ROADMAP;
  const quickHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: quickRoadmap,
        variant: 'assessment',
      }),
    ),
  );
  assert.ok(quickHtml.includes('pce-radar-measured-spoke'));
  assert.equal(quickHtml.includes('pce-radar-actual'), false);
});

test('loadStudentPceRoadmap deduplicates concurrent calls, scopes by enrollmentId, and respects invalidation', async (t) => {
  clearSessionToken();
  invalidateStudentPceRoadmapCache();
  const requestedUrls: string[] = [];

  t.mock.method(globalThis, 'fetch', async (input: string) => {
    if (input.startsWith('/api/v1/student/pce/roadmap')) {
      requestedUrls.push(input);
      return new Response(JSON.stringify(SAMPLE_ROADMAP), { status: 200 });
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    const [a, b] = await Promise.all([
      loadStudentPceRoadmap(new AbortController().signal),
      loadStudentPceRoadmap(new AbortController().signal),
    ]);
    assert.equal(requestedUrls.length, 1);
    assert.equal(requestedUrls[0], '/api/v1/student/pce/roadmap');
    assert.equal(a?.framework?.id, SAMPLE_ROADMAP.framework?.id);
    assert.equal(b?.framework?.id, SAMPLE_ROADMAP.framework?.id);

    await loadStudentPceRoadmap(new AbortController().signal, 'enr-1');
    assert.equal(requestedUrls.length, 2);
    assert.equal(requestedUrls[1], '/api/v1/student/pce/roadmap?enrollment_id=enr-1');

    invalidateStudentPceRoadmapCache();
    await loadStudentPceRoadmap(new AbortController().signal);
    assert.equal(requestedUrls.length, 3);
  } finally {
    clearSessionToken();
    invalidateStudentPceRoadmapCache();
  }
});

test('extractFrameworkRoadmap extracts milestones, extractRoadmapAiProfileSummary handles legacy mocks, and normalizeStudentRoadmapResponse guards malformed payloads', () => {
  const roadmapWithMilestones = {
    ...SAMPLE_ROADMAP.framework,
    roadmap: {
      ...(SAMPLE_ROADMAP.framework?.roadmap as Record<string, unknown>),
      milestones: [
        {
          module_index: 1,
          title: 'Nghe hội thoại công sở',
          target_cefr: 'B1',
          focus_skills: ['listening', 'speaking'],
          key_outcome: 'Nắm trọn 3 ý chính trong cuộc họp 15 phút',
          estimated_weeks: 3,
        },
      ],
    },
  } as NonNullable<typeof SAMPLE_ROADMAP.framework>;

  const extracted = extractFrameworkRoadmap(roadmapWithMilestones);
  assert.equal(extracted?.milestones?.length, 1);
  assert.equal(
    extracted?.milestones?.[0]?.key_outcome,
    'Nắm trọn 3 ý chính trong cuộc họp 15 phút',
  );

  // Legacy mock missing recommended_focus and provenance does not crash
  const legacySummary = extractRoadmapAiProfileSummary(
    {
      ...SAMPLE_ROADMAP,
      ai_profile_summary: {
        headline: 'Công việc B1 → B2',
        goals: ['Họp nhóm'],
        barriers: ['Nghe nhanh'],
      } as unknown as NonNullable<typeof SAMPLE_ROADMAP.ai_profile_summary>,
    },
    null,
  );
  assert.equal(legacySummary?.headline, 'Công việc B1 → B2');
  assert.equal(legacySummary?.provenance, 'deterministic_fallback');

  // Malformed E2E payload without framework/modules/packages normalizes cleanly to null
  assert.equal(normalizeStudentRoadmapResponse({ items: [], next_cursor: null }), null);
  assert.equal(normalizeStudentRoadmapResponse(null), null);
  assert.equal(
    normalizeStudentRoadmapResponse(SAMPLE_ROADMAP)?.framework?.id,
    SAMPLE_ROADMAP.framework?.id,
  );
});

test('StudentRoadmapContent renders real ai_live evaluation card on bento, opt-in workspace, and proposal while preserving enrolled workspace default', () => {
  const liveSummary = {
    headline: 'Nghe công sở A2 → B1',
    assessment_commentary:
      'Bạn đúng 2/4 câu Nghe nhanh và nắm tốt ý chính hội thoại ngắn. Nói, Đọc, Viết sẽ xác nhận ở buổi học thử 1–1.',
    goals: ['Nghe họp nhóm rõ ý'],
    barriers: ['Nghe bắt chi tiết'],
    recommended_focus: 'Ưu tiên Nghe hội thoại công sở ở chặng 1.',
    provenance: 'ai_live' as const,
  };
  const liveRoadmap = {
    ...SAMPLE_ROADMAP,
    ai_profile_summary: liveSummary,
    framework: {
      ...SAMPLE_ROADMAP.framework,
      provenance: 'ai_live' as const,
      roadmap: {
        ...(SAMPLE_ROADMAP.framework?.roadmap as Record<string, unknown>),
        summary: '3 chặng nâng Nghe hội thoại và phản xạ công sở từ A2 lên B1.',
        milestones: [
          {
            module_index: 1,
            title: 'Nghe hội thoại công sở',
            target_cefr: 'B2',
            focus_skills: ['listening', 'speaking'],
            key_outcome: 'Nắm trọn 3 ý chính trong họp 15 phút',
            estimated_weeks: 3,
          },
        ],
      },
    },
  } as unknown as typeof SAMPLE_ROADMAP;

  const bentoHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: liveRoadmap,
        variant: 'bento',
      }),
    ),
  );
  assert.ok(bentoHtml.includes('data-testid="pce-ai-evaluation-card"'));
  assert.ok(bentoHtml.includes('Nhận xét kết quả'));
  assert.equal(bentoHtml.includes('Đã cập nhật từ bài kiểm tra'), false);
  assert.equal(bentoHtml.includes('Phân tích AI cá nhân hóa'), false);
  assert.ok(bentoHtml.includes(liveSummary.assessment_commentary));
  assert.ok(bentoHtml.includes(liveSummary.recommended_focus));
  assert.equal(bentoHtml.includes('data-testid="pce-competency-radar"'), false);

  const assessmentLiveHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: liveRoadmap,
        variant: 'assessment',
      }),
    ),
  );
  assert.ok(assessmentLiveHtml.includes('data-testid="pce-competency-radar"'));
  assert.ok(assessmentLiveHtml.includes('Nắm trọn 3 ý chính trong họp 15 phút'));
  assert.equal(assessmentLiveHtml.includes('>Ước lượng<'), false);

  const fallbackBentoHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: SAMPLE_ROADMAP,
        variant: 'bento',
        onRefreshRoadmap: () => undefined,
      }),
    ),
  );
  assert.ok(fallbackBentoHtml.includes('Phân tích lại bằng AI'));

  const optInWorkspaceHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: liveRoadmap,
        variant: 'workspace',
        showAiEvaluation: true,
      }),
    ),
  );
  assert.ok(optInWorkspaceHtml.includes('data-testid="pce-ai-evaluation-card"'));

  const enrolledDefaultWorkspaceHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: SAMPLE_ROADMAP,
        variant: 'workspace',
      }),
    ),
  );
  assert.equal(
    enrolledDefaultWorkspaceHtml.includes('data-testid="pce-ai-evaluation-card"'),
    false,
  );
  assert.equal(enrolledDefaultWorkspaceHtml.includes('Phân tích lại bằng AI'), false);

  const proposalLiveHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: liveRoadmap,
        aiProfileSummary: liveSummary,
        variant: 'proposal',
      }),
    ),
  );
  assert.ok(proposalLiveHtml.includes('data-testid="pce-ai-summary"'));
  assert.ok(proposalLiveHtml.includes(liveSummary.assessment_commentary));

  // Provenance mismatch guard: fallback framework must NOT render stale ai_live commentary alongside retry button
  const mismatchedFallback = {
    ...SAMPLE_ROADMAP,
    ai_profile_summary: liveSummary,
    framework: {
      ...SAMPLE_ROADMAP.framework,
      provenance: 'deterministic_fallback' as const,
    },
  } as unknown as typeof SAMPLE_ROADMAP;
  const mismatchedHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: mismatchedFallback,
        variant: 'bento',
        onRefreshRoadmap: () => undefined,
      }),
    ),
  );
  assert.ok(mismatchedHtml.includes('Phân tích lại bằng AI'));
  assert.equal(mismatchedHtml.includes(liveSummary.assessment_commentary), false);
  assert.equal(mismatchedHtml.includes('Đã cập nhật từ bài kiểm tra'), false);

  // Empty ai_live framework (no summary, no ai_profile_summary) must NOT show live AI badge on hardcoded fallback copy
  const emptyLiveFramework = {
    ...SAMPLE_ROADMAP,
    ai_profile_summary: null,
    framework: {
      ...SAMPLE_ROADMAP.framework,
      provenance: 'ai_live' as const,
      roadmap: {
        ...(SAMPLE_ROADMAP.framework?.roadmap as Record<string, unknown>),
        summary: '',
      },
    },
  } as unknown as typeof SAMPLE_ROADMAP;
  const emptyLiveHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(StudentRoadmapContent, {
        roadmap: emptyLiveFramework,
        variant: 'bento',
      }),
    ),
  );
  assert.equal(emptyLiveHtml.includes('Đã cập nhật từ bài kiểm tra'), false);

  // Architectural hairline grid verification (no left-border AI slop box or rounded pill-soup tags on bento / opt-in workspace)
  assert.ok(bentoHtml.includes('pce-hairline-frame'));
  assert.ok(bentoHtml.includes('pce-hairline-hero'));
  assert.equal(bentoHtml.includes('pce-ai-brief '), false);
  assert.equal(bentoHtml.includes('pce-ai-tag'), false);
  assert.equal(optInWorkspaceHtml.includes('pce-ai-tag'), false);
});

test('collectPackageAssets excludes raw Stage 5 question items without media/content_index_id and keeps real assets', () => {
  const assets = collectPackageAssets([
    {
      id: 'item-q1',
      content_index_id: null,
      item_order: 1,
      item_kind: 'mcq',
      source_origin: 'generated',
      title: null,
      source_kind: null,
      cefr_level: null,
      license: null,
      mime_type: null,
      stream_url: null,
      payload: { prompt: 'Choose the right tense' },
    },
    {
      id: 'item-q2',
      content_index_id: null,
      item_order: 2,
      item_kind: 'speaking_prompt',
      source_origin: 'generated',
      title: null,
      source_kind: null,
      cefr_level: null,
      license: null,
      mime_type: null,
      stream_url: null,
      payload: { prompt: 'Describe your routine' },
    },
    {
      id: 'item-q3',
      content_index_id: null,
      item_order: 3,
      item_kind: 'short_answer',
      source_origin: 'generated',
      title: null,
      source_kind: null,
      cefr_level: null,
      license: null,
      mime_type: null,
      stream_url: null,
      payload: { prompt: 'Write one sentence' },
    },
    {
      id: 'item-audio',
      content_index_id: 'asset-real-1',
      item_order: 4,
      item_kind: 'audio',
      source_origin: 'retrieved',
      title: 'Listening Dialogue A2',
      source_kind: 'r2_asset',
      cefr_level: 'A2',
      license: 'CC-BY-4.0',
      mime_type: 'audio/mpeg',
      stream_url: '/api/v1/pce/content-assets/asset-real-1/stream',
      payload: {},
    },
  ]);

  assert.equal(assets.length, 1);
  assert.equal(assets[0]?.title, 'Listening Dialogue A2');
  assert.equal(assets[0]?.streamUrl, '/api/v1/pce/content-assets/asset-real-1/stream');
});
