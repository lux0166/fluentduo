import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { version, summarize } from './protocol';

const mode = process.argv.includes('--rehearsal') ? 'rehearsal' : 'participants';
const dir = join('.data', 'study', mode);
const file = join(dir, 'progress.json');
if (!existsSync(file)) throw Error('Chưa có dữ liệu');
const source = z
  .object({
    version: z.literal(version),
    withdrawals: z.int().nonnegative(),
    rows: z
      .array(
        z.object({
          code: z.string().regex(/^[a-f0-9]{8}$/),
          slot: z.object({
            arm: z.enum(['personal', 'standard']),
            form: z.union([z.literal(0), z.literal(1)]),
          }),
          seconds: z.int().min(mode === 'participants' ? 480 : 1),
          target: z.string().regex(/^[a-z-]+$/),
          lesson: z.string().regex(/^[a-z-]+$/),
          marks: z.array(z.object({ correct: z.array(z.boolean()).length(4) })).length(8),
        }),
      )
      .max(10),
  })
  .parse(JSON.parse(readFileSync(file, 'utf8')));
const ids = new Set<string>();
const rows = source.rows.map((row) => {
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
    meanChangeOf16: mean((x) => x.delta16),
    meanChangeOf4: mean((x) => x.delta4),
    meanSeconds: mean((x) => x.seconds),
  };
};
const personal = group('personal'),
  standard = group('standard');
const eligible = mode === 'participants' && personal.n >= 3 && standard.n >= 3;
const summary = {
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
writeFileSync(
  join(dir, 'participants.csv'),
  [Object.keys(rows[0]).join(','), ...rows.map((row) => Object.values(row).join(','))].join('\n') +
    '\n',
);
writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(summary);
