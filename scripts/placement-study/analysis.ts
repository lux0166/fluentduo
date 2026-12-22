import { z } from 'zod';
import { version, summarize } from './protocol';
export function analyseStudy(raw: unknown, mode: 'participants' | 'rehearsal') {
  const allocation = z.object({
    arm: z.enum(['personal', 'standard']),
    form: z.union([z.literal(0), z.literal(1)]),
    variant: z.int().min(0).max(9),
  });
  const source = z
    .object({
      version: z.literal(version),
      mode: z.literal(mode),
      slots: z
        .array(allocation)
        .length(10)
        .refine((slots) => new Set(slots.map((x) => x.variant)).size === 10),
      withdrawals: z.int().nonnegative(),
      rows: z
        .array(
          z.object({
            code: z.string().regex(/^[a-f0-9]{8}$/),
            slot: allocation,
            seconds: z.int().min(mode === 'participants' ? 480 : 1),
            target: z.string().regex(/^[a-z-]+$/),
            lesson: z.string().regex(/^[a-z-]+$/),
            marks: z.array(z.object({ correct: z.array(z.boolean()).length(4) })).length(8),
          }),
        )
        .max(10),
    })
    .parse(raw);
  const ids = new Set<string>();
  const rows = source.rows.map((row, index) => {
    const assigned = source.slots[index];
    if (
      !assigned ||
      assigned.arm !== row.slot.arm ||
      assigned.form !== row.slot.form ||
      assigned.variant !== row.slot.variant
    )
      throw Error('Unexpected allocation');
    if (ids.has(row.code) || row.lesson !== (row.slot.arm === 'personal' ? row.target : 'standard'))
      throw Error('Duplicate ID or inconsistent lesson');
    ids.add(row.code);
    const scores = summarize(
      row.marks.map(({ correct }) => ({
        correct,
        total: correct.filter(Boolean).length,
        met: !!(correct[0] && correct[1]),
      })),
    );
    return {
      mode,
      id: row.code,
      group: row.slot.arm,
      firstForm: row.slot.form,
      lesson: row.lesson,
      seconds: row.seconds,
      before16: scores.before.details,
      after16: scores.after.details,
      delta16: scores.deltaDetails,
      before4: scores.before.met,
      after4: scores.after.met,
      delta4: scores.deltaMet,
      readingDelta8: scores.after.reading - scores.before.reading,
      speakingDelta8: scores.after.speaking - scores.before.speaking,
    };
  });
  if (!rows[0]) throw Error('Chưa có lượt hoàn thành');
  const group = (name: string) => {
    const samples = rows.filter((x) => x.group === name);
    const mean = (f: (v: (typeof rows)[number]) => number) =>
      samples.length ? samples.reduce((s, x) => s + f(x), 0) / samples.length : null;
    return {
      n: samples.length,
      meanBeforeOf16: mean((x) => x.before16),
      meanAfterOf16: mean((x) => x.after16),
      readingChangeOf8: mean((x) => x.readingDelta8),
      speakingChangeOf8: mean((x) => x.speakingDelta8),
      meanChangeOf16: mean((x) => x.delta16),
      meanChangeOf4: mean((x) => x.delta4),
      meanSeconds: mean((x) => x.seconds),
    };
  };
  const personal = group('personal'),
    standard = group('standard');
  const eligible = mode === 'participants' && personal.n >= 3 && standard.n >= 3;
  const difference = (p: number | null, s: number | null) =>
    eligible && p !== null && s !== null ? p - s : null;
  const summary = {
    differenceInTasksMetOf4: difference(personal.meanChangeOf4, standard.meanChangeOf4),
    readingDifferenceOf8: difference(personal.readingChangeOf8, standard.readingChangeOf8),
    speakingDifferenceOf8: difference(personal.speakingChangeOf8, standard.speakingChangeOf8),
    mode,
    version,
    n: rows.length,
    withdrawn: source.withdrawals,
    personal,
    standard,
    differenceInMeanChangeOf16: eligible
      ? Number(personal.meanChangeOf16) - Number(standard.meanChangeOf16)
      : null,
    note:
      mode === 'rehearsal'
        ? 'Dữ liệu chạy thử. Loại khỏi nghiên cứu.'
        : eligible
          ? 'Mô tả mẫu nhỏ, chưa chứng minh quan hệ nhân quả hoặc trình độ CEFR.'
          : 'Cần ít nhất ba người hoàn thành mỗi nhóm.',
  };

  return { rows, summary };
}
