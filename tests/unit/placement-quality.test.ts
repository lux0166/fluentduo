import { gradePlacementWriting } from '../../apps/api/src/modules/first-conversation/placement-writing';
import { models } from '../../apps/api/src/modules/first-conversation/dual-writing.policy';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  grammarFromContext,
  clozeFromContext,
  languageIssue,
  cleanReference,
  normalizeTaskLength,
  localizeWritingTask,
  documentIssue,
  scheduleFromContext,
  readingFromContext,
  alignWeekdays,
  cleanEnglishOption,
  cleanVietnamese,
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
  const titles_en = [
    'Visitor Access List',
    'Staff Training Timetable',
    'Safety Inspection Summary',
    'Equipment Rental Agreement',
    'Venue Booking Form',
    'Delivery Route Map',
    'Financial Review Notes',
    'Conference Registration Guide',
  ];
  const g = grammarFromContext({ theme_label: 'Lịch công tác', titles_en });
  assert.equal(g.grammar_questions.length, 8);
  assert.ok(g.grammar_questions.every((q, i) => q.prompt.includes('“' + titles_en[i] + '”')));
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
    grammarFromContext({ theme_label: 'Nội dung', titles_en: titles_en.map(() => titles_en[0]) }),
  );
});
test('derive cloze gaps and keys together, without putting a conjunction before a noun phrase', () => {
  const d = clozeFromContext({
    messages: [
      {
        context_en:
          'Several large shipments of refrigerated fruit are waiting at the terminal, and a new delivery plan is needed before trucks can leave',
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
    if (!i) assert.match(p.body, /leave\. I am/);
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

test('repair a before audible vowels without changing exceptions or valid repetition', () => {
  assert.equal(
    cleanEnglishOption('a organic certification stamp'),
    'an organic certification stamp',
  );
  assert.equal(cleanEnglishOption('A updated schedule'), 'An updated schedule');
  assert.equal(
    cleanEnglishOption('A useful tip for a one-off event'),
    'A useful tip for a one-off event',
  );
  assert.equal(cleanVietnamese('Nhận nhận khiếu nại của khách.'), 'Nhận khiếu nại của khách.');
  assert.equal(cleanVietnamese('Họ làm việc song song.'), 'Họ làm việc song song.');
});

test('the old time cannot be the answer for the updated session', () => {
  const data = {
    topic_en: 'packing requirements',
    topic_vi: 'quy cách đóng gói',
    agenda_en:
      'Our warehouse team will compare the latest sample crates and agree on a packing method for the next shipment.',
    agenda_vi:
      'Nhóm kho sẽ so sánh các thùng mẫu và thống nhất cách đóng gói cho lô hàng tiếp theo.',
    change_en:
      'The buyer needs to inspect the samples before our discussion, so we have adjusted the arrangements for the workshop.',
    change_vi:
      'Khách hàng cần kiểm tra hàng mẫu trước khi chúng ta thảo luận nên lịch hội thảo đã thay đổi.',
  };
  const d = scheduleFromContext(data);
  const [a, b] = d.double_passages;
  assert.ok(a && b);
  const first = d.reading_double_questions[0];
  assert.ok(first);
  assert.match(first.prompt, /updated/);
  const key = first.options[first.correct_answer];
  assert.ok(b.body.includes(key) && !a.body.includes(key));
  assert.ok(b.translation_vi.includes(key));
  assert.ok(
    d.reading_double_questions.every(
      (q) =>
        new Set(Object.values(q.options)).size === 4 &&
        q.explanation_vi.includes(q.options[q.correct_answer]),
    ),
  );
  assert.throws(() =>
    scheduleFromContext({
      ...data,
      change_en: 'The workshop will begin at 09:00 on Friday instead and the client will attend.',
    }),
  );
});

test('each single reading answer comes from the stated duties and explicit coverage rules', () => {
  for (const i of [1, 2] as const) {
    const input = {
      heading_en: 'Shipping instruments to a distribution centre',
      context_en:
        'We have a shipment of medical instruments to prepare for the new distribution centre. Please follow the revised checklist.',
      context_vi:
        'Chúng ta cần chuẩn bị một lô thiết bị y tế cho trung tâm phân phối mới. Vui lòng làm theo danh sách mới.',
      tasks: [
        { action_en: 'check the delivery address', action_vi: 'kiểm tra địa chỉ giao hàng' },
        { action_en: 'print the shipping labels', action_vi: 'in nhãn vận chuyển' },
        { action_en: 'seal the boxes', action_vi: 'niêm phong các thùng' },
        { action_en: 'book the collection van', action_vi: 'đặt xe lấy hàng' },
      ],
    };
    const d = readingFromContext(input, i);
    const p = d.single_passages[0];
    assert.ok(p);
    assert.equal(d.reading_single_questions.length, 4);
    for (const q of d.reading_single_questions) {
      assert.equal(q.passage_id, p.id);
      assert.ok(p.body.includes(q.options[q.correct_answer]));
      assert.equal(new Set(Object.values(q.options)).size, 4);
      assert.ok(!/intended recipient|purpose of requiring/i.test(q.prompt));
    }
    assert.throws(() =>
      readingFromContext({ ...input, tasks: input.tasks.map(() => input.tasks[0]) }, i),
    );
  }
});

test('NIM writing uses one scenario and removes contradictory generated translations', () => {
  const task = localizeWritingTask({
    id: 'task1',
    weight: 0.4,
    title_vi: 'chuối',
    scenario_context_vi: 'Viết về chiến lược bán chuối',
    instruction_vi: 'Trả lời về stratégie sản phẩm',
    prompt_en: 'Please confirm the delivery of fresh mangoes on Monday.',
    rubric_focus: ['stratégie', 'chuối'],
    min_words: 50,
    max_words: 120,
  });
  assert.match(task.prompt_en, /mangoes/);
  assert.doesNotMatch(JSON.stringify(task), /chuối|stratégie/);
  assert.match(task.instruction_vi, /50 đến 120/);
});

test('Task 2 repairs a missing purpose infinitive without rewriting claims or Task 1', () => {
  const original = fixture.writing_tasks[1];
  assert.ok(original);
  const edit = (prompt_en: string, id: 'task1' | 'task2' = 'task2') =>
    localizeWritingTask({ ...original, id, prompt_en }).prompt_en;
  const text = 'State your position and give one reason support your view.';
  assert.equal(edit(text), 'State your position and give one reason to support your view.');
  assert.equal(edit(edit(text)), edit(text));
  assert.equal(
    edit('Give two reasons support your answer.'),
    'Give two reasons to support your answer.',
  );
  for (const ok of [
    'Which reasons support your view?',
    'Give one reason that supports your position.',
    'Give one reason to support your view.',
    'Explain why these examples support your opinion.',
  ])
    assert.equal(edit(ok), ok);
  assert.equal(edit(text, 'task1'), text);
});

test('use one verified primary score per criterion and keep feedback independent of the second rater', async () => {
  const draft =
    'We can hold the meeting next Thursday morning. Please confirm the change so that the full team can attend in person. We can send the new schedule today. If the proposed time is inconvenient, let me know before Friday afternoon so we can look for an alternative time and inform the rest of our suppliers before they finalize their travel plans for the upcoming quarter.';
  const input = { form_snapshot: fixture, writing_drafts: { task1: draft, task2: draft } };
  const tasks = (['task1', 'task2'] as const).map((id, i) => ({
    id,
    score: 75 + i * 5,
    points: (
      ['task_achievement', 'coherence', 'lexical_resource', 'grammar_accuracy'] as const
    ).map((criterion, j) => ({ criterion, score: 75 + i * 5, source: j + 1, quote: null })),
  }));
  const primary = { model: models[0], writing: { score: 78, tasks } };
  const sent: { schemaName: string; user: string }[] = [];
  const channel = {
    model: models[0],
    adapter: {
      async generateStructuredJson(p: { schemaName: string; user: string }) {
        sent.push(p);
        return { model: models[0], parsedContent: { score: 99 } };
      },
    },
  };
  const result = await gradePlacementWriting(input, channel, primary);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.schemaName, 'placement_feedback_v1');
  assert.doesNotMatch(sent[0]?.user ?? '', /qwen|student_id/i);
  assert.ok(tasks[0]);
  assert.equal(result?.writing.score, 78);
  assert.equal(result?.writing.tasks?.[1]?.criteria?.coherence.score, 80);
  assert.equal(result?.writing.tasks?.[0]?.score, 75);
  const notes =
    result?.writing.tasks?.flatMap((t) => Object.values(t.criteria ?? {}).map((x) => x.note_vi)) ??
    [];
  assert.equal(new Set(notes).size, 8);
  assert.ok(notes.every((n) => n.startsWith('Tự kiểm tra')));
  const grounded = await gradePlacementWriting(input, channel, {
    ...primary,
    writing: {
      ...primary.writing,
      tasks: tasks.map((t) => ({
        ...t,
        points: t.points.map((p, i) => ({
          ...p,
          quote:
            i === 0
              ? 'We can hold the meeting next Thursday morning.'
              : 'Text from a different response.',
        })),
      })),
    },
  });
  assert.match(
    grounded?.writing.tasks?.[0]?.criteria?.task_achievement.note_vi ?? '',
    /Tự kiểm tra.*next Thursday morning/,
  );
  assert.doesNotMatch(
    grounded?.writing.tasks?.[0]?.criteria?.coherence.note_vi ?? '',
    /different response/,
  );
  const valid = 'Bạn nêu rõ thời gian họp mới qua cụm “next Thursday morning”.';
  const partial = await gradePlacementWriting(
    input,
    {
      ...channel,
      adapter: {
        async generateStructuredJson() {
          return {
            model: models[0],
            parsedContent: {
              task1: {
                task_achievement: valid,
                coherence: valid,
                lexical_resource: 'Great résumé here',
                grammar_accuracy: 'Điểm của bạn là 90.',
              },
              task2: {
                task_achievement: 'Thought được phát triển từ “next Thursday morning”.',
                coherence: 'Bạn sắp xếp tốt ví dụ về bác sĩ.',
                lexical_resource: 'Bạn dùng đúng từ “doctor”.',
                grammar_accuracy: 'Bạn đặt cụm “Please confirm” ở đầu câu để đưa ra yêu cầu.',
              },
              corrections: [],
            },
          };
        },
      },
    },
    primary,
  );
  assert.equal(partial?.writing.score, 78);
  const first = partial?.writing.tasks?.[0]?.criteria;
  assert.equal(first?.task_achievement.note_vi, valid);
  const second = partial?.writing.tasks?.[1]?.criteria;
  assert.match(second?.grammar_accuracy.note_vi ?? '', /Please confirm/);
  for (const c of [
    second?.task_achievement,
    second?.coherence,
    second?.lexical_resource,
    first?.coherence,
    first?.lexical_resource,
    first?.grammar_accuracy,
  ])
    assert.match(c?.note_vi ?? '', /^Tự kiểm tra/);
  for (const invalid of [
    { ...primary, model: models[1] },
    { ...primary, writing: { score: 99, tasks } },
    { ...primary, writing: { score: 78, tasks: [tasks[0], tasks[0]] } },
  ]) {
    assert.equal(await gradePlacementWriting(input, channel, invalid), null);
  }
});
