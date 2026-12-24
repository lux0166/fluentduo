import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AssessmentRagContent,
  buildFeedbackMap,
  defaultFeedbackDraft,
  feedbackScopeKey,
  parseTeacherScore,
  resolveActiveMatrixCell,
  resolveFeedbackFormValues,
  type AssessmentRagView,
  type PairedCriterionSummary,
} from '../src/assessment-rag-panel';
import { WritingComparison } from '../src/writing-comparison';
import type { TeacherPlacement } from '../src/pce/pce-data';

test('distinguish overall and individual task differences on a dual primary report', () => {
  const models = ['nvidia/primary', 'qwen/second'].map((model, i) => ({
    model,
    writing: {
      score: 75 + 7 * i,
      tasks: [
        {
          id: 'task1',
          score: 75 + 8 * i,
          points: [
            { criterion: 'grammar_accuracy', score: 75 + 13 * i, source: 1, quote: 'Hello.' },
          ],
        },
      ],
    },
  }));
  const data = {
    comparison: {
      models,
      rubric: 'office-dual-v2-primary',
      gap: 7,
      maxCriterionGap: 13,
      missingSources: 0,
      key: 'x',
    },
  } as TeacherPlacement;
  const html = renderToStaticMarkup(createElement(WritingComparison, { data }));
  assert.match(html, /Tổng điểm chênh 7 điểm/);
  assert.match(html, /Bài 1 · Ngữ pháp chênh 13 điểm/);
});

test('flag flat profiles for inspection without modifying a legitimate tie', () => {
  const models = ['nvidia/primary', 'poolside/laguna-xs-2.1'].map((model) => ({
    model,
    writing: {
      score: 75,
      tasks: ['task1', 'task2'].map((id) => ({
        id,
        score: 75,
        points: ['task_achievement', 'coherence', 'lexical_resource', 'grammar_accuracy'].map(
          (criterion) => ({ criterion, score: 75, source: 1, quote: 'Hello.' }),
        ),
      })),
    },
  }));
  const data = {
    comparison: {
      models,
      rubric: 'office-dual-v2-primary',
      gap: 0,
      maxCriterionGap: 0,
      missingSources: 0,
      key: 'x',
    },
  } as TeacherPlacement;
  const render = () => renderToStaticMarkup(createElement(WritingComparison, { data }));
  assert.match(render(), /8 lượt chấm/);
  assert.match(render(), /Tổng điểm chênh 0 điểm/);
  assert.doesNotMatch(render(), /Qwen không phản hồi/);
  for (const m of models) {
    const point = m.writing.tasks[1]?.points[2];
    assert.ok(point);
    point.score = 71;
  }
  assert.doesNotMatch(render(), /8 lượt chấm/);
});

test('hide RAG QA panel completely when rag_preview_enabled is off or omitted', () => {
  const data = {
    comparison: {
      models: [
        {
          model: 'nvidia/primary',
          writing: {
            score: 76,
            tasks: [
              {
                id: 'task1',
                score: 76,
                points: [
                  { criterion: 'task_achievement', score: 76, source: 1, quote: 'Thursday works.' },
                ],
              },
            ],
          },
        },
      ],
      rubric: 'office-dual-v2-primary',
      gap: null,
      maxCriterionGap: null,
      missingSources: 0,
      key: 'cmp-1',
    },
  } as TeacherPlacement;

  const html = renderToStaticMarkup(
    createElement(WritingComparison, { data, lessonId: '11111111-1111-4111-8111-111111111111' }),
  );
  assert.doesNotMatch(html, /assessment-rag-qa-panel/);
  assert.doesNotMatch(html, /Đối chiếu căn cứ/);
  assert.doesNotMatch(html, /Lưu nhận xét thử nghiệm/);
});

test('render RAG QA comparison view with quotes, guidance, rationale, and needs-review state', () => {
  const view: AssessmentRagView = {
    run_id: '22222222-2222-4222-8222-222222222222',
    status: 'complete',
    arm: 'M4b',
    snapshot_id: '33333333-3333-4333-8333-333333333333',
    manifest_hash: 'a'.repeat(64),
    prompt_version: 'assessment-rag-v1',
    comparison_key: 'cmp-key',
    evidence_version: 2,
    decision_confirmed: true,
    can_submit_feedback: true,
    feedback: [
      {
        feedback_id: '66666666-6666-4666-8666-666666666666',
        task_id: 'task1',
        criterion: 'task_achievement',
        teacher_score: 62,
        error_tag: 'missing_time',
        rationale: 'Đã kiểm tra toàn bài, không thấy giờ họp.',
        revision: 2,
        state: 'recorded',
        updated_at: '2026-12-24T00:00:00.000Z',
      },
    ],
    slots: [
      {
        slot: 'A',
        actual_model: 'fake/model-a',
        ratings: [
          {
            task_id: 'task1',
            criterion: 'task_achievement',
            score: 65,
            evidence_kind: 'missing_requirement',
            quotes: ['I can meet on Thursday.'],
            guidance: [
              {
                chunk_id: '44444444-4444-4444-8444-444444444444',
                source_id: '55555555-5555-4555-8555-555555555555',
                source_key: 'S1',
                version: 1,
                kind: 'rule',
                body: 'Confirm both day and exact time across the full text.',
              },
            ],
            reason: 'Chưa nêu giờ cụ thể ở bất kỳ câu nào.',
            abstain_code: null,
            needs_review: true,
          },
        ],
      },
    ],
  };

  const html = renderToStaticMarkup(createElement(AssessmentRagContent, { view }));
  assert.match(html, /assessment-rag-qa-panel/);
  assert.match(html, /Đối chiếu căn cứ/);
  assert.match(html, /min-w-\[560px\]/);
  assert.match(html, /rag-matrix-cell-task1-task_achievement/);
  assert.match(html, /Đã lưu v2/);
  assert.match(html, /Câu trong bài/);
  assert.match(html, /Hướng dẫn chấm/);
  assert.match(html, /Lý do/);
  assert.match(html, /Cần xem lại/);
  assert.match(html, /\[S1 v1\]/);
});

test('hydrate feedback revisions, compute contextual criterion defaults, and validate teacher score bounds', () => {
  const baseView: AssessmentRagView = {
    run_id: '22222222-2222-4222-8222-222222222222',
    status: 'complete',
    arm: 'M4b',
    snapshot_id: '33333333-3333-4333-8333-333333333333',
    manifest_hash: 'a'.repeat(64),
    prompt_version: 'assessment-rag-v1',
    comparison_key: 'cmp-key',
    evidence_version: 2,
    decision_confirmed: true,
    can_submit_feedback: true,
    slots: [],
    feedback: [
      {
        feedback_id: '66666666-6666-4666-8666-666666666666',
        task_id: 'task1',
        criterion: 'task_achievement',
        teacher_score: 62,
        error_tag: 'missing_time',
        rationale: 'Lưu từ máy chủ bản 2.',
        revision: 2,
        state: 'recorded',
        updated_at: '2026-12-24T00:00:00.000Z',
      },
    ],
  };

  const merged = buildFeedbackMap(baseView, {
    'task1:task_achievement': {
      feedback_id: '77777777-7777-4777-8777-777777777777',
      task_id: 'task1',
      criterion: 'task_achievement',
      teacher_score: 64,
      error_tag: 'missing_time',
      rationale: 'Bản 3 cục bộ mới hơn.',
      revision: 3,
      state: 'recorded',
    },
  });
  assert.equal(merged.get('task1:task_achievement')?.revision, 3);
  assert.equal(merged.get('task1:task_achievement')?.teacher_score, 64);

  const hydratedOnly = buildFeedbackMap(baseView);
  const resolvedSaved = resolveFeedbackFormValues(
    null,
    hydratedOnly.get('task1:task_achievement') ?? null,
    undefined,
  );
  assert.deepEqual(resolvedSaved, {
    teacherScore: '62',
    errorTag: 'missing_time',
    rationale: 'Lưu từ máy chủ bản 2.',
  });

  const dualCellDefault = defaultFeedbackDraft({
    taskId: 'task2',
    criterion: 'task_achievement',
    slotA: {
      model: 'a',
      label: 'Nemotron',
      rating: {
        task_id: 'task2',
        criterion: 'task_achievement',
        score: 84,
        evidence_kind: 'cited',
        quotes: [],
        guidance: [],
        reason: 'ok',
        abstain_code: null,
        needs_review: false,
      },
    },
    slotB: {
      model: 'b',
      label: 'Qwen',
      rating: {
        task_id: 'task2',
        criterion: 'task_achievement',
        score: 86,
        evidence_kind: 'cited',
        quotes: [],
        guidance: [],
        reason: 'ok',
        abstain_code: null,
        needs_review: false,
      },
    },
    gap: 2,
    needsReview: false,
    revokedOrAbstained: false,
    quotes: [],
    evidenceKind: 'cited',
    guidance: [],
  });
  assert.deepEqual(dualCellDefault, {
    teacherScore: '85',
    errorTag: 'other',
    rationale: '',
  });

  const revokedDefault = defaultFeedbackDraft({
    taskId: 'task1',
    criterion: 'task_achievement',
    slotA: {
      model: 'a',
      label: 'Nemotron',
      rating: {
        task_id: 'task1',
        criterion: 'task_achievement',
        score: null,
        evidence_kind: 'abstain',
        quotes: [],
        guidance: [],
        reason: 'revoked',
        abstain_code: 'insufficient_source',
        needs_review: true,
      },
    },
    slotB: null,
    gap: null,
    needsReview: true,
    revokedOrAbstained: true,
    quotes: [],
    evidenceKind: 'abstain',
    guidance: [],
  });
  assert.deepEqual(revokedDefault, {
    teacherScore: '',
    errorTag: 'other',
    rationale: '',
  });

  assert.equal(parseTeacherScore('0'), 0);
  assert.equal(parseTeacherScore('85'), 85);
  assert.equal(parseTeacherScore('100'), 100);
  assert.equal(parseTeacherScore(''), null);
  assert.equal(parseTeacherScore('-1'), null);
  assert.equal(parseTeacherScore('101'), null);
  assert.equal(parseTeacherScore('75.5'), null);
  assert.equal(parseTeacherScore('abc'), null);

  // Scoped feedback key isolates both lessonId and evidence_version
  assert.notEqual(
    feedbackScopeKey('lesson-a', 2, 'task1', 'task_achievement'),
    feedbackScopeKey('lesson-a', 3, 'task1', 'task_achievement'),
  );
  assert.notEqual(
    feedbackScopeKey('lesson-a', 2, 'task1', 'task_achievement'),
    feedbackScopeKey('lesson-b', 2, 'task1', 'task_achievement'),
  );

  // Sparse matrix selection falls back safely so header, body, and form never desynchronize
  const sparseMatrix: PairedCriterionSummary[] = [
    {
      taskId: 'task1',
      criterion: 'task_achievement',
      slotA: null,
      slotB: null,
      gap: null,
      needsReview: true,
      revokedOrAbstained: false,
      quotes: [],
      evidenceKind: 'cited',
      guidance: [],
    },
  ];
  const resolvedMissing = resolveActiveMatrixCell(sparseMatrix, {
    taskId: 'task2',
    criterion: 'coherence',
  });
  assert.equal(resolvedMissing?.taskId, 'task1');
  assert.equal(resolvedMissing?.criterion, 'task_achievement');
});
