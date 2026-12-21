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
  'context_line',
  'prompt_en',
  'speaking_prompt',
  'options',
  'context_en',
  'facts_en',
  'action_en',
  'sentence',
]);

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
  facts_en: z.array(phrase).length(8),
});
const introduction = z
  .string()
  .trim()
  .min(45)
  .max(360)
  .refine((value) => /^[^_[\]{}<>\n]+[.!?]$/u.test(value));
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
    section: passage ? 'cloze' : 'grammar_vocab',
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
  ensureContext(data, data.facts_en);
  if (data.facts_en.some((x) => x.split(/\s+/).length < 4 || /^(?:whether|that|if)\b/i.test(x)))
    throw Error('Expected standalone clauses');
  const f = data.facts_en;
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

export function normalizeTaskLength(task: AiWritingTaskItem): AiWritingTaskItem {
  const min = task.id === 'task1' ? 50 : 100,
    max = task.id === 'task1' ? 120 : 220;
  const range = min + '–' + max;
  const clean = (s: string) =>
    s.replace(/\b\d{2,3}\s*(?:[–—-]|to|đến|and|và)\s*\d{2,3}(?=[\s-]*(?:words?\b|từ))/giu, range);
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
    const why = q.explanation_vi.toLowerCase();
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
