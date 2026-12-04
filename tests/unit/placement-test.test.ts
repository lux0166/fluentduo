import assert from 'node:assert/strict';
import test from 'node:test';
import type { CefrLevel } from '../../apps/api/src/modules/exams/exams.dto';
import {
  gradePlacementSubmission,
  selectPlacementQuestions,
  type PlacementPaperCandidate,
} from '../../apps/api/src/modules/exams/placement-test.policy';

function makeCandidate(cefr: CefrLevel, count = 4): PlacementPaperCandidate {
  return {
    id: `paper-${cefr}`,
    title: `R2 Bank ${cefr}`,
    exam_track: 'cefr',
    cefr_level: cefr,
    content_r2_key: `fluentduo/exams/paper-${cefr}/practice.json`,
    loaded_from_r2: true,
    questions: Array.from({ length: count }, (_, idx) => ({
      id: `q-${cefr}-${idx + 1}`,
      order_index: idx + 1,
      skill: idx === count - 1 ? 'writing' : 'reading',
      question_type: idx === 2 ? 'short_answer' : idx === 1 ? 'true_false' : 'mcq',
      passage: `Sample passage for ${cefr}`,
      prompt: `Question ${idx + 1} (${cefr})`,
      options:
        idx === 2
          ? []
          : idx === 1
            ? [
                { key: 'true', text: 'True' },
                { key: 'false', text: 'False' },
              ]
            : [
                { key: 'A', text: 'Alpha' },
                { key: 'B', text: 'Beta' },
              ],
      correct_answer: idx === 2 ? 'Thursday' : idx === 1 ? 'true' : 'A',
      explanation: `Explanation for ${cefr} Q${idx + 1}`,
      points: 1,
    })),
  };
}

test('selectPlacementQuestions distributes questions across target CEFR levels per track', () => {
  const candidates: PlacementPaperCandidate[] = [
    makeCandidate('A1'),
    makeCandidate('A2'),
    makeCandidate('B1'),
    makeCandidate('B2'),
    makeCandidate('C1'),
    makeCandidate('C2'),
  ];

  const schools = selectPlacementQuestions(candidates, 'schools', 12);
  assert.equal(schools.length, 12);
  assert.ok(
    schools.every((q) => q.cefr_level === 'A1' || q.cefr_level === 'A2' || q.cefr_level === 'B1'),
  );

  const ielts = selectPlacementQuestions(candidates, 'ielts', 12);
  assert.equal(ielts.length, 12);
  assert.ok(ielts.every((q) => ['B1', 'B2', 'C1', 'C2'].includes(q.cefr_level)));

  const business = selectPlacementQuestions(candidates, 'business', 12);
  assert.equal(business.length, 12);
  assert.ok(!business.some((q) => q.cefr_level === 'A1'));
});

test('gradePlacementSubmission calibrates A1/B1/B2 and supports case-insensitive short answers', () => {
  const candidates = [
    makeCandidate('A1', 3),
    makeCandidate('A2', 3),
    makeCandidate('B1', 3),
    makeCandidate('B2', 3),
  ];
  const selected = selectPlacementQuestions(candidates, 'general', 12);

  // All wrong -> A1
  const lowResult = gradePlacementSubmission(selected, {});
  assert.equal(lowResult.score, 0);
  assert.equal(lowResult.estimated_level, 'A1');
  assert.equal(lowResult.recommended_target_level, 'A2');

  // All right (including lowercase short_answer with extra spaces/punctuation) -> B2
  const allCorrectAnswers: Record<string, string> = {};
  for (const q of selected) {
    allCorrectAnswers[q.id] =
      q.question_type === 'short_answer' ? '  thursday. ' : q.correct_answer;
  }
  const highResult = gradePlacementSubmission(selected, allCorrectAnswers);
  assert.equal(highResult.percent, 100);
  assert.equal(highResult.estimated_level, 'B2');
  assert.equal(highResult.recommended_target_level, 'C1');
  assert.equal(highResult.cefr_breakdown.length, 4);
  assert.ok(highResult.skill_breakdown.length >= 1);
});
