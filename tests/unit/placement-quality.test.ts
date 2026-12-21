import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  grammarFromContext,
  clozeFromContext,
  languageIssue,
  cleanReference,
  normalizeTaskLength,
  documentIssue,
  alignWeekdays,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.quality';
import {
  buildFixtureAiExam,
  pickFreshThemeSeed,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';

const fixture = buildFixtureAiExam({
  themeSeed: pickFreshThemeSeed({ goal: 'work' }, [], () => 0),
  generationId: 'daec54ca-e8cb-4244-904c-b373a9246754',
  generatedAt: new Date().toISOString(),
});
test('derive grammar keys from syntax independently of AI option order and explanations', () => {
  const facts_en = [
    'the venue has enough seats',
    'the delegates need translation',
    'the van has a spare tyre',
    'the labels meet the standard',
    'the team can use the new scanner',
    'the office needs more desks',
    'the hotel accepts online payments',
    'the bank can extend the deadline',
  ];
  const g = grammarFromContext({ theme_label: 'Lịch công tác', facts_en });
  assert.equal(g.grammar_questions.length, 8);
  for (const item of g.grammar_questions) {
    assert.equal(item.prompt.match(/______/g)?.length, 1);
    assert.equal(new Set(Object.values(item.options)).size, 4);
    assert.ok(item.explanation_vi.includes(item.options[item.correct_answer]));
  }
  assert.match(
    g.grammar_questions
      .map((q) => q.prompt.replace('______', q.options[q.correct_answer]))
      .join(' '),
    /together with .+?, is responsible/,
  );
  assert.throws(() =>
    grammarFromContext({ theme_label: 'Nội dung', facts_en: facts_en.map(() => facts_en[0]) }),
  );
});
test('derive cloze gaps and keys together, without putting a conjunction before a noun phrase', () => {
  const d = clozeFromContext({
    messages: [
      {
        context_en:
          'Several large shipments of refrigerated fruit are waiting at the terminal, and a new delivery plan is needed before trucks can leave.',
        context_vi:
          'Một số lô trái cây đông lạnh đang chờ tại cảng và cần có kế hoạch giao hàng mới trước khi xe tải khởi hành.',
        action_en: 'update the shipping schedule.',
        action_vi: 'cập nhật lịch vận chuyển',
      },
      {
        context_en:
          'Staff have been unable to access the employee directory or the central booking system since they arrived at work this morning.',
        context_vi:
          'Từ lúc đến văn phòng sáng nay, nhân viên không thể truy cập danh bạ nội bộ hoặc hệ thống đặt chỗ chung.',
        action_en: 'contact the support desk',
        action_vi: 'liên hệ bộ phận hỗ trợ',
      },
    ],
  });
  assert.equal(d.cloze_questions.length, 6);
  for (const [i, p] of d.cloze_passages.entries()) {
    const qs = d.cloze_questions.slice(i * 3, i * 3 + 3);
    assert.ok(qs.every((q) => q.passage_id === p.id));
    assert.deepEqual(p.body.match(/\[\d\]/g), ['[1]', '[2]', '[3]']);
    assert.equal(languageIssue(p), null);
    assert.ok(!p.body.includes('..'));
    assert.ok(p.body.startsWith(i ? 'Staff' : 'Several'));
  }
});
test('reject script pollution, invisible controls and swapped languages, allow quoted English', () => {
  for (const bad of [
    'Bài설关于 việc tăng giá',
    'Gửi\u200b thư cho khách',
    'Tôi cần اختبار',
    'Cần làm rõ Ж',
    'This is entirely in English.',
  ])
    assert.ok(languageIssue({ scenario_context_vi: bad }));
  assert.ok(languageIssue({ body: 'Please send the file. Bản dịch tiếng Việt.' }));
  assert.ok(languageIssue({ explanation_vi: 'Đáp án B là lựa chọn đúng.' }));
  assert.ok(languageIssue({ title_vi: 'Write to José.' }));
  assert.ok(languageIssue({ options: { c: 'Bản dịch' } }));
  assert.equal(
    languageIssue({
      body: 'We met José at the café.',
      explanation_vi: 'Dùng “is” vì chủ ngữ là danh từ số ít.',
    }),
    null,
  );
  assert.equal(
    cleanReference('Read p_double_a and p_double_b.'),
    'Read Document A and Document B.',
  );
  assert.equal(cleanReference('Đọc p_double_a.', true), 'Đọc văn bản A.');
});
test('one writing range for metadata, prompt and learner instructions', () => {
  const first = fixture.writing_tasks[0];
  assert.ok(first);
  const t = normalizeTaskLength({
    ...first,
    prompt_en: 'Write a memo (80-100 words) by 5 pm.',
    instruction_vi: 'Viết 80 đến 100 từ trước 17 giờ.',
    min_words: 50,
    max_words: 120,
  });
  assert.match(t.prompt_en, /50–120 words/);
  assert.match(t.instruction_vi, /50–120 từ/);
  assert.match(t.instruction_vi, /17 giờ/);
  assert.ok(!t.prompt_en.includes('80-100'));
});
test('reject unsupported calendar facts and ambiguous change prompts', () => {
  const p = fixture.passages
    .filter((x) => x.kind.startsWith('double'))
    .map((p, i) => ({
      ...p,
      body: i ? 'Rescheduled to Wednesday at 10:00.' : 'Meeting on Monday at 09:00.',
    }));
  const q = fixture.questions[22];
  assert.ok(q);
  assert.ok(
    documentIssue(p, [
      {
        ...q,
        prompt: 'Which detail contradicts the original policy?',
        explanation_vi: 'Chuyển từ thứ Hai sang thứ Ba.',
      },
    ]),
  );
  assert.ok(
    documentIssue(p, [
      {
        ...q,
        prompt: 'Which day is the meeting now?',
        explanation_vi: 'Cuộc họp chuyển sang thứ Ba.',
      },
    ]),
  );
});

test('align the one weekday in a translation and reject ambiguous dates', () => {
  assert.equal(alignWeekdays('Scheduled for Friday.', 'Hẹn vào thứ Năm.'), 'Hẹn vào thứ sáu.');
  assert.throws(() => alignWeekdays('Monday to Wednesday.', 'Từ thứ Hai đến thứ Ba.'));
  assert.equal(alignWeekdays('Second floor.', 'Tầng thứ hai.'), 'Tầng thứ hai.');
});
