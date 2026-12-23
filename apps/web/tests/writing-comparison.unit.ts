import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AssessmentRagContent, type AssessmentRagView } from '../src/assessment-rag-panel';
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
  assert.match(html, /Hồ sơ đối chiếu căn cứ chấm/);
  assert.match(html, /Độ phủ căn cứ/);
  assert.match(html, /rag-matrix-cell-task1-task_achievement/);
  assert.match(html, /Câu trong bài/);
  assert.match(html, /Hướng dẫn chấm/);
  assert.match(html, /Lý do/);
  assert.match(html, /Cần xem lại/);
  assert.match(html, /\[S1 v1\]/);
});
