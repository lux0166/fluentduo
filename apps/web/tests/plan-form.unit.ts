import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/api';
import { planFieldErrors, validatePlan } from '../src/plan-form';
import type { PlanValues } from '../src/plan-form';
import { FALLBACK_RUBRICS } from '../src/rubric-catalog';

function values(score = ''): PlanValues {
  return {
    goal: '  Trình bày ý kiến trong cuộc họp.  ',
    items: [
      {
        key: 'stable',
        skill: 'speaking',
        objective: ' Đưa lý do và ví dụ. ',
        target_score: score,
        target_date: '',
      },
    ],
  };
}
test('optional target fields remain null while zero and Vietnamese decimals are preserved', () => {
  assert.deepEqual(validatePlan(values()).data, {
    goal: 'Trình bày ý kiến trong cuộc họp.',
    items: [
      {
        skill: 'speaking',
        objective: 'Đưa lý do và ví dụ.',
        target_score: null,
        target_date: null,
      },
    ],
  });
  assert.equal(validatePlan(values('0')).data.items[0]?.target_score, 0);
  assert.equal(validatePlan(values('75,25')).data.items[0]?.target_score, 75.25);
  assert.ok(validatePlan(values('100.01')).errors['item-stable-target_score']);
  assert.ok(validatePlan(values('12.345')).errors['item-stable-target_score']);
});
test('target dates use real calendar dates, including leap days, without imposing a future-only rule', () => {
  const input = values();
  const item = input.items[0];
  if (!item) throw new Error('Missing item');
  item.target_date = '2024-02-29';
  assert.deepEqual(validatePlan(input).errors, {});
  item.target_date = '2025-02-29';
  assert.ok(validatePlan(input).errors['item-stable-target_date']);
});
test('server array paths map to stable form keys after reordering', () => {
  const input = values();
  input.items.unshift({
    key: 'moved',
    skill: 'listening',
    objective: 'Nghe số liệu.',
    target_score: '',
    target_date: '',
  });
  assert.deepEqual(
    planFieldErrors(
      new ApiError('VALIDATION_FAILED', 422, [
        { path: ['items', 1, 'target_score'], code: 'TOO_BIG' },
      ]),
      input,
    ),
    {
      'item-stable-target_score':
        'Nhập điểm từ 0 đến 100, tối đa hai chữ số thập phân, hoặc để trống.',
    },
  );
});
test('plan target_score validation respects IELTS 0-9 half-band rubric scale', () => {
  const ielts = FALLBACK_RUBRICS['ielts-academic-v1'];
  assert.ok(ielts);
  assert.equal(validatePlan(values('6,5'), ielts).data.items[0]?.target_score, 6.5);
  assert.deepEqual(validatePlan(values('7.5'), ielts).errors, {});
  assert.ok(validatePlan(values('7.25'), ielts).errors['item-stable-target_score']);
  assert.ok(validatePlan(values('9.5'), ielts).errors['item-stable-target_score']);
  const mapped = planFieldErrors(
    new ApiError('VALIDATION_FAILED', 422, [
      { path: ['items', 0, 'target_score'], code: 'TOO_BIG' },
    ]),
    values('9.5'),
    ielts,
  );
  assert.match(mapped['item-stable-target_score'] ?? '', /band từ 0 đến 9/);
});
