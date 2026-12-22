import { createHash } from 'node:crypto';
import { z } from 'zod';
import type {
  AiExamQuestionSnapshot,
  AiPassageSnapshot,
  AiWritingTaskItem,
} from './ai-assessment.types';

const foreignScript = /[^\p{Script=Latin}\p{Script=Common}\p{Mark}\s]|[\p{Cf}\ufffd]/u;
const viet = /[ĂăĐđƠơƯư\u1EA0-\u1EF9]/u;
const internal = /\bp_(?:double_[ab]|single_[12]|cloze_[12])\b/gi;
const viFields = new Set(['label', 'theme_label', 'action_vi', 'rubric_focus']);
const enFields = new Set([
  'prompt',
  'body',
  'heading',
  'heading_en',
  'context_line',
  'prompt_en',
  'speaking_prompt',
  'options',
  'topic_en',
  'agenda_en',
  'change_en',
  'context_en',
  'titles_en',
  'action_en',
  'sentence',
]);

// These fixes apply only to generated prose. Never edit learner writing or
// grammar distractors, where an incorrect article may be deliberate.
export function cleanEnglishOption(text: string) {
  return text.replace(
    /^([Aa]) (?=(?!one\b|once\b|ouija\b|eu|ewe)(?:[aeio]|upd|urge|unex|upc)[a-z]+\b)/,
    '$1n ',
  );
}

export function cleanVietnamese(text: string) {
  return text
    .normalize('NFC')
    .replace(
      /(^|[\s,.(])(nhận|gửi|viết|trả lời|xác nhận|đề xuất|giải thích)\s+\2(?=[\s,.)]|$)/giu,
      '$1$2',
    );
}

export function cleanReference(text: string, vi = false) {
  return text.replace(internal, (ref) => {
    const [, kind, n] = ref.toLowerCase().split('_');
    if (kind === 'double') return (vi ? 'văn bản ' : 'Document ') + n?.toUpperCase();
    return (vi ? 'đoạn ' : 'Passage ') + n;
  });
}

export function languageIssue(value: unknown, field = ''): string | null {
  if (Array.isArray(value)) {
    for (const v of value) {
      const error = languageIssue(v, field);
      if (error) return error;
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const error = languageIssue(v, field === 'options' ? field : k);
      if (error) return error;
    }
  } else if (typeof value === 'string') {
    if (['id', 'passage_id', 'group_key', 'kind', 'section'].includes(field)) return null;
    const s = value.normalize('NFC');
    if (foreignScript.test(s) || /\bp_(double|single|cloze)_\w+/i.test(s))
      return 'Unexpected script or identifier in ' + field;
    if (enFields.has(field) && (viet.test(s) || /\b(?:translation_vi|Vietnamese:)/i.test(s)))
      return 'Expected English in ' + field;
    if (
      field === 'explanation_vi' &&
      /(?:đáp án|phương án|lựa chọn|option|answer)\s+["“']?[A-D]\b/iu.test(s)
    )
      return 'Option letters change after permutation';
    if (
      (field.endsWith('_vi') || viFields.has(field)) &&
      !(viet.test(s) || /[ÂâÊêÔôÀàÁáÈèÌìÒòÙùÝý]/u.test(s))
    )
      return 'Expected Vietnamese in ' + field;
  }
  return null;
}

const phrase = z
  .string()
  .trim()
  .min(6)
  .max(140)
  .transform((v) => v.replace(/\.$/u, '').trimEnd())
  .refine((value) => /^[^.!?;:_[\]{}<>\n]+$/u.test(value));
export const grammarContext = z.object({
  theme_label: z.string().trim().min(4).max(120),
  titles_en: z.array(phrase).length(8),
});
const introduction = z
  .string()
  .trim()
  .min(45)
  .max(360)
  .refine((value) => /^[^_[\]{}<>\n]+$/u.test(value))
  .transform((value) => (/[.!?]$/u.test(value) ? value : value + '.'));
const message = z.object({
  context_en: introduction,
  context_vi: introduction,
  action_en: phrase,
  action_vi: phrase,
});
export const clozeContext = z.object({ messages: z.array(message).length(2) });

type Question = AiExamQuestionSnapshot;
type ChoiceSet = [string, string, string, string];
type Frame = [Question['cefr'], string, string, ChoiceSet, string];

function item(frame: Frame, index: number, passage?: string): Question {
  const [cefr, subskill, prompt, [a, b, c, d], why] = frame;
  // The learner-facing option order is already permuted per learner, exam and question.
  return {
    id: 'q' + (index + 1),
    cefr,
    section: !passage
      ? 'grammar_vocab'
      : passage.startsWith('p_single_')
        ? 'reading_single'
        : passage.startsWith('p_double_')
          ? 'reading_double'
          : 'cloze',
    subskill,
    ...(passage ? { passage_id: passage } : {}),
    prompt,
    options: { a, b, c, d },
    correct_answer: 'a',
    explanation_vi: '“' + a + '” ' + why,
  };
}
function ensureContext(data: unknown, values: string[]) {
  const err = languageIssue(data);
  if (err || new Set(values.map((v) => v.toLowerCase())).size !== values.length)
    throw Error(err ?? 'Repeated context');
}

export function grammarFromContext(raw: unknown) {
  const data = grammarContext.parse(raw);
  ensureContext(
    data,
    data.titles_en.map((title) => title.replace(/[“”"]/g, '')),
  );
  // A generated title is quoted as a name, never interpolated as a clause.
  // The finite verb and its subject therefore always agree.
  const verbs = [
    'has received',
    'can locate',
    'has reviewed',
    'needs to update',
    'has approved',
    'can access',
    'has proofread',
    'is ready to publish',
    'has signed off on',
    'can open',
    'has downloaded',
    'plans to revise',
    'has filed',
    'has printed',
    'can share',
    'has read',
  ];
  const seed = createHash('sha256').update(JSON.stringify(data.titles_en)).digest();
  const f = data.titles_en.map((value, i) => {
    const title = value.replace(/^["“]|["”]$/gu, '').trim();
    if (!title || /["“”]/u.test(title)) throw Error('Invalid document title');
    const name = colleagues[(seed.readUInt16BE(0) + i) % colleagues.length];
    const verb = verbs[(seed.readUInt16BE(2) + i) % verbs.length];
    return name + ' ' + verb + ' “' + title + '”';
  });
  const frames: Frame[] = [
    [
      'A2',
      'Modal verbs',
      'Can you ______ whether ' + f[0] + '?',
      ['check', 'checked', 'checks', 'checking'],
      'là động từ nguyên mẫu sau “can”.',
    ],
    [
      'A2',
      'Infinitive',
      'We need ______ confirm that ' + f[1] + '.',
      ['to', 'for', 'by', 'of'],
      'đứng trước động từ nguyên mẫu trong cấu trúc “need to do something”.',
    ],
    [
      'B1',
      'Indirect question',
      'Nobody knows ______ ' + f[2] + ' or not.',
      ['whether', 'what', 'which', 'whose'],
      'mở đầu câu hỏi gián tiếp có hai khả năng, với “or not” ở cuối.',
    ],
    [
      'B1',
      'Past simple',
      'Yesterday the team ______ that ' + f[3] + '.',
      ['confirmed', 'confirms', 'has confirmed', 'will confirm'],
      'diễn tả sự việc đã kết thúc vào hôm qua.',
    ],
    [
      'B2',
      'Subject–verb agreement',
      'The coordinator, together with two assistants, ______ responsible for checking whether ' +
        f[4] +
        '.',
      ['is', 'are', 'be', 'have'],
      'hòa hợp với chủ ngữ số ít “the coordinator”. Cụm chen giữa hai dấu phẩy không đổi số của chủ ngữ.',
    ],
    [
      'B2',
      'Passive voice',
      'We still have not ______ told whether ' + f[5] + '.',
      ['been', 'being', 'be', 'was'],
      'là dạng cần thiết trong cấu trúc bị động hiện tại hoàn thành “have been told”.',
    ],
    [
      'C1',
      'Inversion',
      'Only after a second review ______ we discover that ' + f[6] + '.',
      ['did', 'had', 'were', 'have'],
      'là trợ động từ dùng trước chủ ngữ khi đảo ngữ ở quá khứ đơn với động từ nguyên mẫu “discover”.',
    ],
    [
      'C1',
      'Perfect participle',
      '______ established that ' + f[7] + ', the board proceeded to a vote.',
      ['Having', 'Have', 'Has', 'To have been'],
      'kết hợp với “established” để chỉ việc hội đồng đã xác minh trước khi bỏ phiếu.',
    ],
  ];
  return { theme_label: data.theme_label, grammar_questions: frames.map((x, i) => item(x, i)) };
}

export function clozeFromContext(raw: unknown) {
  const { messages } = clozeContext.parse(raw);
  ensureContext(
    messages,
    messages.flatMap((x) => [x.context_en, x.action_en]),
  );
  const [a, b] = messages;
  if (
    !a ||
    !b ||
    messages.some(
      (x) =>
        /^(?:to|we|please|will|should)\b/i.test(x.action_en) || x.action_en.split(/\s+/).length < 2,
    )
  )
    throw Error('Expected base verb phrases');
  const passages: AiPassageSnapshot[] = [
    {
      id: 'p_cloze_1',
      kind: 'cloze',
      label: 'Thư đề nghị',
      heading: 'Request for help',
      body:
        a.context_en +
        ' I am writing [1] ask for your help. We need someone who can [2] the details before we ' +
        a.action_en +
        '. Please let me know as soon [3] you have an answer.',
      translation_vi:
        alignWeekdays(a.context_en, a.context_vi) +
        ' Tôi viết thư để nhờ bạn hỗ trợ. Chúng tôi cần người kiểm tra thông tin trước khi ' +
        a.action_vi +
        '. Vui lòng báo cho tôi ngay khi có câu trả lời.',
    },
    {
      id: 'p_cloze_2',
      kind: 'cloze',
      label: 'Thông báo nội bộ',
      heading: 'A change of plan',
      body:
        b.context_en +
        ' Because [1] this change, our team has decided to ' +
        b.action_en +
        '. Despite [2] very little time left, we still expect to finish today. If you need assistance, do not hesitate [3] contact me.',
      translation_vi:
        alignWeekdays(b.context_en, b.context_vi) +
        ' Do thay đổi này, nhóm đã quyết định ' +
        b.action_vi +
        '. Dù còn rất ít thời gian, chúng tôi vẫn dự kiến hoàn thành hôm nay. Nếu cần hỗ trợ, hãy liên hệ với tôi.',
    },
  ];
  const keys: Array<[Question['cefr'], string, ChoiceSet, string]> = [
    [
      'A2',
      'Purpose',
      ['to', 'at', 'by', 'for'],
      'đi với động từ nguyên mẫu “ask” để diễn tả mục đích viết thư.',
    ],
    [
      'A2',
      'Modal verbs',
      ['verify', 'verifies', 'verified', 'verifying'],
      'là dạng nguyên mẫu không có “to” sau “can”.',
    ],
    [
      'B1',
      'Time clause',
      ['as', 'than', 'so', 'then'],
      'hoàn thành cụm “as soon as”, nghĩa là ngay khi.',
    ],
    [
      'B1',
      'Cause',
      ['of', 'for', 'to', 'with'],
      'tạo thành “because of”, theo sau là cụm danh từ chỉ nguyên nhân.',
    ],
    [
      'B2',
      'Concession',
      ['having', 'have', 'had', 'to have'],
      'là dạng V-ing sau giới từ “despite”.',
    ],
    [
      'B2',
      'Verb pattern',
      ['to', 'by', 'at', 'of'],
      'đứng trước “contact” theo cấu trúc “hesitate to do something”.',
    ],
  ];
  return {
    cloze_passages: passages,
    cloze_questions: keys.map(([level, skill, choices, why], i) =>
      item(
        [level, skill, 'Choose the best option for blank [' + ((i % 3) + 1) + '].', choices, why],
        i + 8,
        i < 3 ? 'p_cloze_1' : 'p_cloze_2',
      ),
    ),
  };
}

// Generate a different workplace scenario for each text. Assemble explicit
// facts and questions together so neither the addressee nor a motive is guessed.
export const readingContext = z.object({
  heading_en: phrase,
  context_en: introduction,
  context_vi: introduction,
  tasks: z.array(message.pick({ action_en: true, action_vi: true })).length(4),
});
const colleagues = [
  'Maya',
  'Jon',
  'Rita',
  'Omar',
  'Ella',
  'Liam',
  'Hana',
  'Ivan',
  'Nina',
  'Peter',
  'Sara',
  'Ben',
  'Linh',
  'Minh',
  'Anita',
  'Kai',
  'Grace',
  'Noah',
  'Iris',
  'Diego',
];
export function readingFromContext(raw: unknown, index: 1 | 2) {
  const data = readingContext.parse(raw);
  ensureContext(
    data,
    data.tasks.map((t) => t.action_en),
  );
  const english = data.tasks.map((t) => t.action_en.charAt(0).toLowerCase() + t.action_en.slice(1));
  const vietnamese = data.tasks.map(
    (t) => t.action_vi.charAt(0).toLowerCase() + t.action_vi.slice(1),
  );
  if (english.some((x) => x.split(/\s+/).length < 2 || /^(?:will|should|please|we|to)\b/i.test(x)))
    throw Error('Expected distinct actions');
  const seed = createHash('sha256').update(data.context_en).digest();
  const pool = [...colleagues];
  const names = english.map(
    (_, i) => pool.splice(seed.readUInt16BE(i * 2) % pool.length, 1)[0] ?? '',
  );
  const owners = (n: number): ChoiceSet => [...names.slice(n), ...names.slice(0, n)] as ChoiceSet;
  const actions = (n: number): ChoiceSet =>
    [...english.slice(n), ...english.slice(0, n)] as ChoiceSet;
  const number = seed.readUInt16BE(10) % 4;
  const [a, b, c, d] = [0, 1, 2, 3].map((x) => (number + x) % 4) as [
    number,
    number,
    number,
    number,
  ];
  const intro = alignWeekdays(data.context_en, data.context_vi);
  const taskLabel = (i: number) => '“' + english[i] + '”';
  const list = names.map((name, i) => name + ' — ' + english[i]).join('\n');
  const listVi = names.map((name, i) => name + ' sẽ ' + vietnamese[i] + '.').join(' ');
  let frames: Frame[], body: string, vi: string;
  if (index === 1) {
    body =
      'Dear team,\n\n' +
      data.context_en +
      '\n\nPlease complete the following steps in order.\n' +
      list +
      '\n\nWait for the previous step to finish before starting your own. If ' +
      names[d] +
      ' is away, ' +
      names[a] +
      ' will also handle that step.';
    vi =
      'Chào cả nhóm,\n\n' +
      intro +
      '\n\nVui lòng làm theo thứ tự sau. ' +
      listVi +
      ' Hãy chờ bước trước hoàn tất rồi mới bắt đầu phần việc của mình. Nếu ' +
      names[d] +
      ' vắng mặt, ' +
      names[a] +
      ' sẽ phụ trách thêm bước đó.';
    frames = [
      [
        'A2',
        'Responsibility',
        'Who normally handles ' + taskLabel(b) + '?',
        owners(b),
        'là người được giao nhiệm vụ ' + vietnamese[b] + '.',
      ],
      [
        'A2',
        'Task details',
        'What is ' + names[c] + ' assigned to do?',
        actions(c),
        'là nhiệm vụ của ' + names[c] + ' trong thư.',
      ],
      [
        'B1',
        'Sequence',
        'Whose step comes just before ' + taskLabel(2) + '?',
        owners(1),
        'thực hiện bước thứ hai, ngay trước bước ' + vietnamese[2] + '.',
      ],
      [
        'B1',
        'Substitution',
        'If ' + names[d] + ' is away, who covers ' + taskLabel(d) + '?',
        owners(a),
        'được chỉ định làm thay công việc này nếu ' + names[d] + ' vắng mặt.',
      ],
    ];
  } else {
    body =
      data.context_en +
      '\n\nRegular responsibilities:\n' +
      list +
      '\n\nTemporary changes: During training, ' +
      names[a] +
      ' and ' +
      names[c] +
      ' will exchange duties. ' +
      names[b] +
      ' will be on leave, so ' +
      names[d] +
      ' will take over that duty in addition to their own. The regular assignments resume as soon as training ends.';
    vi =
      intro +
      '\n\nPhân công thường lệ như sau. ' +
      listVi +
      '\n\nTrong thời gian tập huấn, ' +
      names[a] +
      ' và ' +
      names[c] +
      ' đổi nhiệm vụ cho nhau. ' +
      names[b] +
      ' nghỉ phép nên ' +
      names[d] +
      ' sẽ kiêm luôn phần việc đó. Ngay khi tập huấn kết thúc, mọi người trở lại công việc thường lệ.';
    frames = [
      [
        'B1',
        'Temporary cover',
        'Who covers ' + taskLabel(b) + ' during ' + names[b] + '’s absence?',
        owners(d),
        'kiêm nhiệm phần việc của ' + names[b] + ' trong thời gian tập huấn.',
      ],
      [
        'B2',
        'Exchange of duties',
        'Which duty passes from ' + names[c] + ' to ' + names[a] + '?',
        actions(c),
        'là việc thường ngày của ' +
          names[c] +
          '. Khi đổi nhiệm vụ, ' +
          names[a] +
          ' đảm nhận việc này.',
      ],
      [
        'B2',
        'Continuity',
        'Who keeps ' + taskLabel(d) + ' while covering for ' + names[b] + '?',
        owners(d),
        'vẫn phụ trách nhiệm vụ này khi làm thay cho ' + names[b] + '.',
      ],
      [
        'B2',
        'End of exception',
        'Who resumes ' + taskLabel(a) + ' after training?',
        owners(a),
        'trở lại nhiệm vụ ' + vietnamese[a] + ' khi kết thúc tập huấn.',
      ],
    ];
  }
  const id = 'p_single_' + index;
  const p: AiPassageSnapshot = {
    id,
    kind: 'single',
    label: 'Bài đọc ' + index,
    heading: data.heading_en,
    body,
    translation_vi: vi,
  };
  return {
    single_passages: [p],
    reading_single_questions: frames.map((frame, i) =>
      item(frame, (index === 1 ? 14 : 18) + i, id),
    ),
  };
}

// Derive both documents and the answer key from one timetable. The model
// supplies the business context only, never the revised times or rooms.
export const scheduleContext = z.object({
  topic_en: phrase,
  topic_vi: phrase,
  agenda_en: introduction,
  agenda_vi: introduction,
  change_en: introduction,
  change_vi: introduction,
});
export function scheduleFromContext(raw: unknown) {
  const c = scheduleContext.parse(raw);
  ensureContext(c, [c.agenda_en, c.change_en]);
  if (
    Object.values(c).some((text) =>
      /\d|\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b|thứ (?:hai|ba|tư|năm|sáu|bảy)|chủ nhật/iu.test(
        text,
      ),
    )
  )
    throw Error('Calendar facts must come from the schedule');
  const seed = createHash('sha256')
    .update(c.agenda_en + c.change_en)
    .digest();
  const slot = (i: number, n: number) => seed.readUInt16BE(i * 2) % n;
  const hour = (n: number) => String(n).padStart(2, '0') + ':00';
  const start = 8 + slot(0, 3),
    after = 14 + slot(1, 3);
  const old = hour(start),
    current = hour(start + 1 + slot(2, 2)),
    review = hour(after);
  const floor = 1 + slot(3, 5);
  const room = (n: number) => 'Room ' + (floor * 100 + 10 + slot(4, 65) + n);
  const original = room(0),
    shared = room(1);
  const deadline = String(after - 1) + ':' + (slot(5, 2) ? '45' : '30');
  const docs: AiPassageSnapshot[] = [
    {
      id: 'p_double_a',
      kind: 'double_a',
      group_key: 'double_1',
      label: 'Lịch ban đầu',
      heading: 'Workshop: ' + c.topic_en,
      body:
        c.agenda_en +
        '\n\nWorkshop: ' +
        old +
        ', ' +
        original +
        '.\nFollow-up review: ' +
        review +
        ', ' +
        shared +
        '.\nPlease send your notes before the review.',
      translation_vi:
        c.agenda_vi +
        '\n\nHội thảo lúc ' +
        old +
        ' tại phòng ' +
        original.slice(5) +
        '. Buổi tổng kết lúc ' +
        review +
        ' tại phòng ' +
        shared.slice(5) +
        '. Vui lòng gửi ghi chú trước buổi tổng kết.',
    },
    {
      id: 'p_double_b',
      kind: 'double_b',
      group_key: 'double_1',
      label: 'Thư cập nhật',
      heading: 'Revised arrangements: ' + c.topic_en,
      body:
        c.change_en +
        '\n\nThe workshop now starts at ' +
        current +
        '. Both sessions will use the room originally reserved for the review. The review time is unchanged. Please send your notes by ' +
        deadline +
        '.',
      translation_vi:
        c.change_vi +
        '\n\nHội thảo về ' +
        c.topic_vi +
        ' chuyển sang ' +
        current +
        '. Cả hai buổi sẽ diễn ra tại phòng đã đặt cho buổi tổng kết. Giờ tổng kết giữ nguyên. Vui lòng gửi ghi chú chậm nhất lúc ' +
        deadline +
        '.',
    },
  ];
  const frames: Frame[] = [
    [
      'B1',
      'Updated time',
      'According to the updated schedule, when does the workshop on ' + c.topic_en + ' start?',
      [current, old, deadline, review],
      'là giờ mới trong thư cập nhật. Lịch ban đầu ghi ' + old + '.',
    ],
    [
      'B1',
      'Unchanged detail',
      'When is the follow-up review for ' + c.topic_en + '?',
      [review, old, current, deadline],
      'là giờ tổng kết trong lịch ban đầu. Thư mới xác nhận giờ này không đổi.',
    ],
    [
      'B2',
      'Cross-reference',
      'Which room replaces ' + original + ' for the workshop?',
      [shared, original, room(2), room(3)],
      'là phòng đã đặt cho buổi tổng kết. Theo thư mới, cả hai buổi đều dùng phòng đó.',
    ],
    [
      'B2',
      'Sequence of events',
      'When are notes due for the ' + review + ' review?',
      [deadline, review, current, old],
      'là hạn gửi ghi chú trong thư mới, trước buổi tổng kết lúc ' + review + '.',
    ],
  ];
  return {
    double_passages: docs,
    reading_double_questions: frames.map((frame, i) => item(frame, 22 + i, 'p_double_a')),
  };
}

export function normalizeTaskLength(task: AiWritingTaskItem): AiWritingTaskItem {
  const min = task.id === 'task1' ? 50 : 100,
    max = task.id === 'task1' ? 120 : 220;
  const range = min + '–' + max;
  const clean = (s: string) =>
    cleanVietnamese(s).replace(
      /\b\d{2,3}\s*(?:[–—-]|to|đến|and|và)\s*\d{2,3}(?=[\s-]*(?:words?\b|từ))/giu,
      range,
    );
  return {
    ...task,
    min_words: min,
    max_words: max,
    prompt_en: clean(task.prompt_en),
    title_vi: clean(task.title_vi),
    scenario_context_vi: clean(task.scenario_context_vi),
    instruction_vi: clean(task.instruction_vi),
    rubric_focus: task.rubric_focus.map((s) => clean(s)),
  };
}

// One authoritative scenario. Localised guidance must not invent entities, dates or conditions.
export function localizeWritingTask(item: AiWritingTaskItem): AiWritingTaskItem {
  const task = normalizeTaskLength(item);
  const first = task.id === 'task1';
  return {
    ...task,
    prompt_en: first
      ? task.prompt_en
      : task.prompt_en.replace(
          /\b((?:give|provide|include|state|offer|present)\s+(?:(?:at least|just)\s+)?(?:a|one|two|three|[123])\s+(?:(?:clear|specific|brief|strong)\s+)?(?:reasons?|examples?))\s+support\s+(?=(?:your|this|the)\s+(?:views?|position|argument|opinion|answer|choice|claim|point|stance|decision)\b)/giu,
          '$1 to support ',
        ),
    title_vi: first ? 'Phản hồi tình huống' : 'Trình bày quan điểm',
    scenario_context_vi: first
      ? 'Đọc yêu cầu tiếng Anh và xác định người nhận trước khi viết.'
      : 'Đọc đề tiếng Anh và xác định vấn đề cần thảo luận.',
    instruction_vi:
      'Viết bằng tiếng Anh, từ ' +
      task.min_words +
      ' đến ' +
      task.max_words +
      ' từ. ' +
      (first
        ? 'Trả lời đủ từng ý, dùng giọng điệu phù hợp với người nhận.'
        : 'Nêu rõ quan điểm và dùng lý do hoặc ví dụ để giải thích.'),
    rubric_focus: ['Đáp ứng yêu cầu', 'Mạch lạc', 'Từ vựng', 'Ngữ pháp'],
  };
}

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const thu = ['thứ hai', 'thứ ba', 'thứ tư', 'thứ năm', 'thứ sáu', 'thứ bảy', 'chủ nhật'];

// A single source date has an unambiguous translation. Reject conflicting
// multi-date sequences instead of guessing which date belongs to which event.
export function alignWeekdays(english: string, vi: string) {
  const days = [
    ...english.matchAll(/\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi),
  ].map((m) => weekdays.findIndex((x) => x.toLowerCase() === m[0].toLowerCase()));
  if (!days.length) return vi;
  const pattern = /(?:thứ (?:hai|ba|tư|năm|sáu|bảy)|chủ nhật)(?!\p{L})/giu;
  const names = vi.match(pattern) ?? [];
  if (names.length !== days.length) throw Error('Weekday count mismatch');
  if (days.length === 1) {
    const name = thu[days[0] ?? -1];
    if (name && names[0]?.toLowerCase() !== name)
      return vi.replace(pattern, (_, index: number) =>
        index ? name : name.charAt(0).toUpperCase() + name.slice(1),
      );
  } else if (days.some((d, i) => thu[d] !== names[i]?.toLowerCase()))
    throw Error('Weekday order mismatch');
  return vi;
}

export function documentIssue(passages: AiPassageSnapshot[], items: Question[]) {
  const docs = passages.map((p) => p.body.toLowerCase()).join(' ');
  for (const q of items) {
    if (
      q.section === 'reading_double' &&
      /\b(?:which|what) (?:specific )?(?:change|detail|aspect|information|difference|statement)\b.*\b(?:changed|change|contradict\w*|different|revised|updated)\b/i.test(
        q.prompt,
      )
    )
      return 'Ambiguous document comparison';
    // In an ordinal such as “bước thứ hai”, “thứ hai” means second, not Monday.
    const why = q.explanation_vi
      .toLowerCase()
      .replace(
        /(?:bước|câu|dòng|đoạn|mục|lần|văn bản|tài liệu) thứ (?:hai|ba|tư|năm|sáu|bảy)(?!\p{L})/gu,
        '',
      );
    for (const [i, day] of weekdays.entries()) {
      const name = thu[i];
      if (name && why.includes(name) && !docs.includes(day.toLowerCase()))
        return 'Weekday absent from source documents';
    }
    const quoted = q.prompt.match(
      /(?:meaning of|word|phrase|closest in meaning to|mean by)\s+["“‘']([^"'”’]+)["'”’]/i,
    )?.[1];
    if (quoted && q.options[q.correct_answer].trim().toLowerCase() === quoted.trim().toLowerCase())
      return 'Definition repeats the term';
  }
  return null;
}
