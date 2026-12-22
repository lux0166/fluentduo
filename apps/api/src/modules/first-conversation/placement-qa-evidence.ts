import { scoreTask } from './placement-task.policy';

export const repeatedExcerpt =
  'Chưa xác minh riêng tiêu chí này vì trùng dẫn chứng. Giáo viên cần kiểm tra bài gốc.';
export const missingExcerpt = 'Chưa xác minh được trích dẫn. Giáo viên cần kiểm tra bài gốc.';
export function qaExcerpt(quote: string, original: string, submitted: string) {
  if (
    (quote.startsWith('"') && quote.endsWith('"')) ||
    (quote.startsWith('“') && quote.endsWith('”'))
  ) {
    quote = quote.slice(1, -1);
  }
  if (
    quote.length > 80 ||
    !/^[^\r\n“”]+$/u.test(quote) ||
    (quote.match(/[a-z]+/gi)?.length ?? 0) < 3 ||
    !original.includes(quote) ||
    !submitted.includes(quote)
  )
    return missingExcerpt;
  return 'Trích bài làm “' + quote + '”';
}

export function resolveMixed(first: boolean | null, second: boolean | null, probe: boolean | null) {
  if (first === null || second === null) return null;
  const pass = first === second ? first : probe;
  return pass === null ? null : pass ? 'pass' : 'fail';
}

// QA only. The probe is never one of the four evaluation items.
export const probePrompt =
  'If the client replies before noon, meet Monday at 09:00. Otherwise meet Wednesday at 13:45. The reply came at 12:20.';
export const newPrompts = [
  'Dispatch on Monday at 08:45 unless stock is low. If low, use Wednesday at 10:00. Stock is sufficient.',
  'If approval arrives before 14:00, meet Wednesday at 09:00. Otherwise meet Thursday at 15:15. Approval was logged at 14:00.',
  'Training was moved to Friday at 11:30. Only remote staff should join on Tuesday at 09:15. You work on site.',
  'If the invoice is overdue and unpaid, review it Monday at 12:30. Otherwise review it Tuesday at 16:45. It is overdue but paid.',
] as const;
type Answer = { day: string; time: string };
function match(fields: Answer, day: string, time: string, alternate: string) {
  return scoreTask(
    { answers: { day: [day], time: [time, alternate] }, required: ['day', 'time'] },
    fields,
    false,
  ).completed;
}
export function scoreProbe(fields: Answer) {
  return match(fields, 'Wednesday', '13:45', '1:45 PM');
}
export function scoreNewCards(fields: readonly Answer[]) {
  const [a, b, c, d] = fields;
  if (fields.length !== 4 || !a || !b || !c || !d) throw Error('Expected four QA cards');
  return [
    match(a, 'Monday', '08:45', '8:45 AM'),
    match(b, 'Thursday', '15:15', '3:15 PM'),
    match(c, 'Friday', '11:30', '11:30 AM'),
    match(d, 'Tuesday', '16:45', '4:45 PM'),
  ];
}
