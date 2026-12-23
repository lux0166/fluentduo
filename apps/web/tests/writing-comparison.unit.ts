import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
