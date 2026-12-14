import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeepDiagnosticResult } from '../../apps/api/src/modules/first-conversation/deep-assessment.types';
import type {
  AiProviderRegistry,
  StructuredJsonRequest,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import {
  PceContentGeneratorService,
  STAGE1_PREVIEW_DISCLAIMER,
} from '../../apps/api/src/modules/pce/application/pce-content-generator.service';
import { calibrateTargetDifficulty } from '../../apps/api/src/modules/pce/domain/difficulty-calibration.policy';
import {
  analyzeLearnerGaps,
  formatGoalLabelVi,
} from '../../apps/api/src/modules/pce/domain/knowledge-gap-analyzer.policy';

function makeDeepDiagnosticWeakPart7(part7Label: string): DeepDiagnosticResult {
  return {
    bank_version: 'deep-v1',
    total_correct: 25,
    total_questions: 40,
    total_percent: 63,
    listening_correct: 16,
    listening_total: 20,
    reading_correct: 9,
    reading_total: 20,
    indicative_band: 'B1',
    evidence_disclaimer: 'preliminary_pending_teacher_confirmation',
    elapsed_seconds: 1200,
    part_breakdown: [
      {
        part: 1,
        skill: 'listening',
        label: 'Part 1 · Nghe mô tả tranh',
        correct: 3,
        total: 3,
        percent: 100,
      },
      {
        part: 2,
        skill: 'listening',
        label: 'Part 2 · Hỏi – Đáp',
        correct: 4,
        total: 5,
        percent: 80,
      },
      {
        part: 3,
        skill: 'listening',
        label: 'Part 3 · Nghe hội thoại ngắn',
        correct: 5,
        total: 6,
        percent: 83,
      },
      {
        part: 4,
        skill: 'listening',
        label: 'Part 4 · Nghe bài nói ngắn',
        correct: 4,
        total: 6,
        percent: 67,
      },
      {
        part: 5,
        skill: 'reading',
        label: 'Part 5 · Hoàn thành câu',
        correct: 4,
        total: 8,
        percent: 50,
      },
      {
        part: 6,
        skill: 'reading',
        label: 'Part 6 · Liên kết đoạn văn & câu nối ngữ cảnh email/thông báo',
        correct: 2,
        total: 4,
        percent: 50,
      },
      {
        part: 7,
        skill: 'reading',
        label: part7Label,
        correct: 3,
        total: 8,
        percent: 38,
      },
    ],
    cefr_breakdown: [
      { band: 'A1_A2', correct: 8, total: 10, percent: 80 },
      { band: 'B1', correct: 10, total: 14, percent: 71 },
      { band: 'B2', correct: 6, total: 11, percent: 55 },
      { band: 'C1', correct: 1, total: 5, percent: 20 },
    ],
    strengths: [1, 2, 3],
    priority_gaps: [7, 5],
  };
}

test('formatGoalLabelVi maps raw goal keys to natural Vietnamese labels without snake_case leaks', () => {
  assert.equal(formatGoalLabelVi('general_english'), 'Tiếng Anh giao tiếp');
  assert.equal(formatGoalLabelVi('work'), 'Tiếng Anh công việc');
  assert.equal(formatGoalLabelVi('ielts'), 'luyện thi IELTS');
  assert.equal(formatGoalLabelVi('toeic'), 'luyện thi TOEIC');
  assert.equal(formatGoalLabelVi('study_abroad'), 'du học');
  assert.equal(formatGoalLabelVi('travel'), 'du lịch');
  assert.equal(formatGoalLabelVi('interview'), 'phỏng vấn');
  assert.equal(formatGoalLabelVi('study'), 'Tiếng Anh học thuật');
  assert.equal(formatGoalLabelVi('communication'), 'Tiếng Anh giao tiếp');
  assert.equal(formatGoalLabelVi('explore'), 'Tiếng Anh giao tiếp');
  assert.equal(formatGoalLabelVi(null), 'Tiếng Anh giao tiếp');
  assert.doesNotMatch(formatGoalLabelVi('some_unknown_key'), /_/);
});

test('analyzeLearnerGaps policy_skip starter gap never leaks raw general_english or English goal enums', () => {
  const noInterviewProfile = analyzeLearnerGaps({
    assessment_mode: 'policy_skip',
    policy_skip: { declared_cefr: 'B1' },
  });

  assert.ok(noInterviewProfile.priority_gaps.length >= 1);
  for (const gap of noInterviewProfile.priority_gaps) {
    assert.doesNotMatch(gap.label, /\bgeneral_english\b/i);
    assert.match(gap.label, /Tiếng Anh giao tiếp/);
  }
  assert.doesNotMatch(noInterviewProfile.evidence_summary, /\bgeneral_english\b/i);

  const cases: ReadonlyArray<{
    goal: 'work' | 'ielts' | 'study' | 'travel' | 'communication' | 'explore';
    expected: RegExp;
  }> = [
    { goal: 'work', expected: /Tiếng Anh công việc/ },
    { goal: 'ielts', expected: /luyện thi IELTS/ },
    { goal: 'study', expected: /Tiếng Anh học thuật/ },
    { goal: 'travel', expected: /du lịch/ },
    { goal: 'communication', expected: /Tiếng Anh giao tiếp/ },
    { goal: 'explore', expected: /Tiếng Anh giao tiếp/ },
  ];

  for (const item of cases) {
    const profile = analyzeLearnerGaps({
      assessment_mode: 'policy_skip',
      policy_skip: { declared_cefr: 'A2' },
      interview: { goal: item.goal },
    });
    const starter = profile.priority_gaps[0];
    assert.ok(starter, `Expected starter gap for goal=${item.goal}`);
    assert.match(starter.label, item.expected);
    assert.doesNotMatch(
      starter.label,
      /\b(general_english|work|study|travel|communication|explore)\b/,
    );
  }
});

test('Stage 1 fallback roadmap preserves full "Part 7" suffix and never clips mid-token to "· Part"', async () => {
  const generator = new PceContentGeneratorService();

  for (const part7Label of [
    'Part 7 · Đọc hiểu văn bản',
    'Part 7 · Đọc hiểu văn bản đơn & kép (suy luận và đối chiếu dẫn chứng)',
  ]) {
    const deep = makeDeepDiagnosticWeakPart7(part7Label);
    const profile = analyzeLearnerGaps({
      assessment_mode: 'full',
      deep_diagnostic: deep,
      interview: {
        goal: 'communication',
        capacity: { mode: 'known', days: 3, minutes: 45 },
      },
    });
    const envelopes = [1, 2, 3].map((idx) => calibrateTargetDifficulty(profile, idx));

    const result = await generator.generateStage1Roadmap({
      profile,
      envelopes,
      deepDiagnostic: deep,
      allowLiveAi: false,
    });

    const stage1Title = result.roadmap.module_outlines[0]?.title ?? '';
    const milestone1Title = result.roadmap.milestones[0]?.title ?? '';

    assert.match(stage1Title, /Part 7\b/, `Stage 1 outline title clipped Part 7: "${stage1Title}"`);
    assert.match(
      milestone1Title,
      /Part 7\b/,
      `Stage 1 milestone title clipped Part 7: "${milestone1Title}"`,
    );

    for (const outline of result.roadmap.module_outlines) {
      assert.doesNotMatch(
        outline.title,
        /[·•—–\-:]\s*Part\s*$/i,
        `Dangling "· Part" in outline title: "${outline.title}"`,
      );
      assert.ok(
        outline.title.split(/\s+/).length <= 7,
        `Outline title exceeded concise token cap: "${outline.title}"`,
      );
    }
    for (const ms of result.roadmap.milestones) {
      assert.doesNotMatch(
        ms.title,
        /[·•—–\-:]\s*Part\s*$/i,
        `Dangling "· Part" in milestone title: "${ms.title}"`,
      );
    }
  }
});

test('Stage 1 live normalization repairs clipped "· Part" titles and raw general_english tokens', async () => {
  const fakeProviders = {
    modeSummary: () => ({
      ai_enabled: true,
      execution_mode: 'live',
      provider: 'openai_compatible',
      model: 'test-model',
      daily_limit: 50,
    }),
    async generateStructuredJson<T>(request: StructuredJsonRequest<T>) {
      const candidate = {
        profile_summary: {
          headline: 'Lộ trình mục tiêu general_english B1 → B2',
          goals: ['Cải thiện theo mục tiêu general_english'],
          barriers: ['Đọc hiểu văn bản · Part'],
          recommended_focus: 'Tập trung Đọc hiểu văn bản và Nghe lên B2.',
        },
        roadmap: {
          title: 'Tiếng Anh general_english B1 → B2',
          summary: '3 chặng nâng Đọc và Nghe theo mục tiêu general_english.',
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
              focus_skills: ['reading'],
              key_outcome: 'Cải thiện Part 7 (38%): suy luận văn bản',
              estimated_weeks: 4,
            },
            {
              module_index: 2,
              title: 'Hoàn thành câu · Part',
              target_cefr: 'B2',
              focus_skills: ['reading'],
              key_outcome: 'Nắm vững cấu trúc ngữ pháp câu',
              estimated_weeks: 4,
            },
          ],
          module_outlines: [
            {
              module_index: 1,
              title: 'Chặng 1: Đọc hiểu văn bản · Part',
              target_cefr: 'B1',
              learning_objectives: ['Cải thiện Part 7 (38%): suy luận văn bản'],
              topics: ['reading_comprehension_cross_doc'],
              focus_skills: ['reading'],
              estimated_lessons: 4,
            },
            {
              module_index: 2,
              title: 'Hoàn thành câu · Part',
              target_cefr: 'B2',
              learning_objectives: ['Nắm vững cấu trúc ngữ pháp câu'],
              topics: ['reading_grammar_collocations'],
              focus_skills: ['reading'],
              estimated_lessons: 4,
            },
          ],
          disclaimer: STAGE1_PREVIEW_DISCLAIMER,
        },
      };
      const checked = request.validate(candidate);
      assert.equal(checked.ok, true);
      return {
        data: checked.ok ? checked.data : (candidate as T),
        provider: 'openai_compatible' as const,
        model: 'test-model',
        usage: { input_tokens: 100, output_tokens: 100, latency_ms: 100 },
      };
    },
  } as unknown as AiProviderRegistry;

  const profile = analyzeLearnerGaps({
    assessment_mode: 'policy_skip',
    policy_skip: { declared_cefr: 'B1' },
  });
  const envelopes = [1, 2].map((idx) => calibrateTargetDifficulty(profile, idx));
  const generator = new PceContentGeneratorService(fakeProviders);

  const result = await generator.generateStage1Roadmap({
    profile,
    envelopes,
    allowLiveAi: true,
  });

  assert.equal(result.roadmap.module_outlines[0]?.title, 'Đọc hiểu văn bản · Part 7');
  assert.equal(result.roadmap.milestones[0]?.title, 'Đọc hiểu văn bản · Part 7');
  assert.equal(result.roadmap.module_outlines[1]?.title, 'Hoàn thành câu');
  assert.doesNotMatch(result.roadmap.title, /\bgeneral_english\b/i);
  assert.doesNotMatch(result.roadmap.summary, /\bgeneral_english\b/i);
  assert.doesNotMatch(result.profileSummary.headline, /\bgeneral_english\b/i);
});

test('Stage 5 module evaluation fallback preserves "Part 7" in module title without clipping', async () => {
  const profile = analyzeLearnerGaps({
    assessment_mode: 'full',
    deep_diagnostic: makeDeepDiagnosticWeakPart7('Part 7 · Đọc hiểu văn bản'),
  });
  const envelope = calibrateTargetDifficulty(profile, 1);
  const generator = new PceContentGeneratorService();

  const evalRes = await generator.generateStage5ModuleEval({
    profile,
    envelope,
    retrieval: {
      retrieved: [],
      missingSlots: [],
      missingTotal: 0,
      requestedTotal: 0,
      provenanceHint: 'ai_only',
      sourceContentIds: [],
    },
    moduleIndex: 1,
    moduleTitle: 'Đọc hiểu văn bản · Part 7',
    moduleObjectives: ['Cải thiện Part 7 (38%): suy luận văn bản'],
    moduleTopics: ['reading_comprehension_cross_doc'],
    focusSkills: ['reading'],
    allowLiveAi: false,
  });

  assert.match(evalRes.title, /Part 7\b/, `Stage 5 eval title clipped Part 7: "${evalRes.title}"`);
  assert.doesNotMatch(evalRes.title, /[·•—–\-:]\s*Part\s*\(/i);
});
