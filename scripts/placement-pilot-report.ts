import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  combineRatings,
  comparePredictions,
  type PlacementRating,
} from '../apps/api/src/modules/first-conversation/placement-prediction.policy';
import { scoreTask } from '../apps/api/src/modules/first-conversation/placement-task.policy';

const id = z.string().regex(/^[0-9a-f]{8}$/);
const model = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9./_-]{1,79}$/);
export const protocol = z
  .strictObject({
    mode: z.enum(['demo', 'study']),
    modelA: model,
    modelB: model,
    rubric: z.literal('schedule-v1'),
    prompt: z.literal('reading-v1'),
    bank: z.literal('office-v1'),
  })
  .refine(
    (p) =>
      p.modelA.toLowerCase() !== p.modelB.toLowerCase() &&
      [p.modelA, p.modelB].every((m) => m.startsWith('sim-') === (p.mode === 'demo')),
  );
const person = z.strictObject({
  id,
  listener: id,
  group: z.string().regex(/^G[1-5]$/),
  order: z.number().int().min(0).max(3),
  verify: z.string().regex(/^V\d$/),
  reference: z.string().regex(/^R\d$/),
  transfer: z.string().regex(/^T\d$/),
});
export function allocate(ids: string[]) {
  z.array(id).min(6).max(10).parse(ids);
  if (new Set(ids).size !== ids.length) throw Error('Duplicate participant');
  const last = Math.floor(ids.length / 2) - 1;
  return ids.map((code, i) => {
    const group = Math.min(last, Math.floor(i / 2));
    const end = group === last ? ids.length : 2 * group + 2;
    return person.parse({
      id: code,
      listener: ids[i + 1 < end ? i + 1 : group * 2],
      group: 'G' + (group + 1),
      order: [0, 3, 1, 2][i % 4],
      verify: 'V' + i,
      reference: 'R' + i,
      transfer: 'T' + i,
    });
  });
}
export const mask = z.string().regex(/^(?:[01]{4}|missing|tech)$/);
export const trial = z.strictObject({ reading: mask, speaking: mask });
export const transfer = trial.extend({ help: z.enum(['none', 'reading', 'speaking', 'both']) });
const rating = z
  .strictObject({
    status: z.enum(['ok', 'error', 'not_run']),
    prediction: z.enum(['pass', 'fail', 'insufficient']).nullable(),
    priority: z.literal('reading').nullable(),
    latencyMs: z.number().int().nonnegative().nullable(),
    costMicros: z.number().int().nonnegative().nullable(),
  })
  .refine((r) =>
    r.status === 'ok'
      ? r.prediction !== null
      : r.prediction === null &&
        r.priority === null &&
        (r.status !== 'not_run' || (r.latencyMs === null && r.costMicros === null)),
  );
export type Rating = z.infer<typeof rating>;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const ratings = z.strictObject({ key: digest, A: rating, B: rating });
const block = ratings.extend({ seal: digest, sealedAt: z.iso.datetime() });
export const online = z.strictObject({
  form: z.enum(['A', 'B']),
  usedAI: z.boolean(),
  score: mask,
});
const condition = online.extend({ before: block, after: block });
const lesson = z.enum(['read-changes', 'recheck-speaking', 'conditional-schedule', 'warm-up']);
export const recommendation = z.strictObject({
  lesson,
  material: lesson,
  teacher: z.enum(['R', 'S', 'busy', 'none']),
});
export const audit = z.strictObject({
  withdrawals: z.number().int().nonnegative(),
  deviations: z.number().int().nonnegative(),
});
export const roster = [
  { id: 'busy', skill: 'reading', hours: [] },
  { id: 'R', skill: 'reading', hours: [18, 19] },
  { id: 'S', skill: 'speaking', hours: [18] },
] as const;
export function requestedHour(index: number) {
  return 18 + (index % 3);
}
const row = z.strictObject({
  audit,
  protocol,
  person,
  C0: condition,
  C1: condition,
  verify: trial,
  reference: trial,
  transfer,
  recommendation,
});
export type PilotRow = z.infer<typeof row>;
export type Condition = 'C0' | 'C1';
export type Phase = 'before' | 'after';

export function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export function evidenceKey(
  config: PilotRow['protocol'],
  subject: PilotRow['person'],
  c: Condition,
  input: z.infer<typeof online>,
  verification?: string,
) {
  return hash([
    protocol.parse(config),
    person.parse(subject),
    c,
    online.parse(input),
    verification ?? null,
  ]);
}
export function seal(
  input: z.infer<typeof ratings>,
  sealedAt: string,
  verified?: { verify: PilotRow['verify']; recommendation: PilotRow['recommendation'] },
) {
  const clean = ratings.parse(input);
  return {
    ...clean,
    sealedAt,
    seal: hash([
      sealedAt,
      clean,
      verified ? trial.parse(verified.verify) : null,
      verified ? recommendation.parse(verified.recommendation) : null,
    ]),
  };
}
export function formFor(order: number, c: Condition) {
  return order < 2 === (c === 'C0') ? 'A' : 'B';
}
export function validateVotes(
  config: PilotRow['protocol'],
  v: z.infer<typeof ratings>,
  initial: string,
  supervised: string | null,
) {
  for (const slot of ['A', 'B'] as const) {
    const modelId = slot === 'A' ? config.modelA : config.modelB;
    if (modelId.startsWith('offline-') && v[slot].status !== 'not_run')
      throw Error('Unconfigured model');
    if (
      score(initial).completed === null &&
      (!supervised || score(supervised).completed === null) &&
      (v[slot].prediction === 'pass' || v[slot].prediction === 'fail')
    )
      throw Error('Missing evidence');
  }
}
function validate(input: PilotRow[]) {
  const rows = z.array(row).parse(input);
  if (!rows.length) return rows;
  const plan = allocate(rows.map((r) => r.person.id));
  rows.forEach((r, i) => {
    if (
      hash(plan[i]) !== hash(r.person) ||
      hash(r.protocol) !== hash(rows[0]?.protocol) ||
      hash(r.audit) !== hash(rows[0]?.audit) ||
      r.C0.usedAI
    )
      throw Error('Invalid assignment or protocol');
    for (const c of ['C0', 'C1'] as const) {
      const { before, after, ...data } = r[c];
      if (
        Date.parse(before.sealedAt) > Date.parse(after.sealedAt) ||
        before.sealedAt !== rows[0]?.C0.before.sealedAt ||
        after.sealedAt !== rows[0]?.C0.after.sealedAt
      )
        throw Error('Invalid snapshot time');
      if (data.form !== formFor(r.person.order, c)) throw Error('Wrong form');
      for (const b of [before, after]) {
        const later = b === after;
        const { seal: stored, sealedAt, ...v } = b;
        const key = evidenceKey(
          r.protocol,
          r.person,
          c,
          data,
          later ? r.verify.reading : undefined,
        );
        if (v.key !== key || seal(v, sealedAt, later ? r : undefined).seal !== stored)
          throw Error('Prediction or input changed');
        validateVotes(r.protocol, v, data.score, later ? r.verify.reading : null);
      }
    }
  });
  return rows;
}

const fields = ['day', 'time', 'room', 'preparation'];
const task = {
  answers: Object.fromEntries(fields.map((f) => [f, ['1']])),
  required: ['day', 'time'],
};
export function score(value: string) {
  return scoreTask(
    task,
    Object.fromEntries(fields.map((f, i) => [f, value.charAt(i)])),
    value === 'tech' || value === 'missing',
  );
}
function ratio(n: number, total: number) {
  return { n, total, rate: total ? n / total : null };
}
function outcomes(masks: string[]) {
  const valid = masks.filter((m) => score(m).completed !== null);
  return {
    technical: masks.filter((m) => m === 'tech').length,
    missing: masks.filter((m) => m === 'missing').length,
    details: ratio(
      valid.reduce((n, m) => n + (score(m).correct ?? 0), 0),
      4 * valid.length,
    ),
    completion: ratio(valid.filter((m) => score(m).completed).length, valid.length),
    missed: Object.fromEntries(fields.map((f, i) => [f, valid.filter((m) => m[i] === '0').length])),
  };
}

const methods = ['rule', 'A', 'B', 'joint'] as const;
type Method = (typeof methods)[number];
type Verdict = 'pass' | 'fail' | null;
function prediction(r: PilotRow, c: Condition, p: Phase) {
  const b = r[c][p];
  function read(slot: 'A' | 'B'): PlacementRating | null {
    const v = b[slot];
    if (!v.prediction) return null;
    return {
      slot,
      model: slot === 'A' ? r.protocol.modelA : r.protocol.modelB,
      skill: 'reading',
      evidenceKind: 'reading_task',
      evidenceHash: b.key,
      revision: p === 'before' ? 1 : 2,
      prediction: v.prediction,
      priority: v.priority,
    };
  }
  const cross = combineRatings(read('A'), read('B'));
  const baseline = score(p === 'before' ? r[c].score : r.verify.reading).completed;
  const rule: Verdict = baseline === null ? null : baseline ? 'pass' : 'fail';
  return {
    actual: score(r.reference.reading).completed,
    rule,
    A: b.A.prediction === 'insufficient' ? null : b.A.prediction,
    B: b.B.prediction === 'insufficient' ? null : b.B.prediction,
    joint: cross.prediction,
    cross,
    b,
  };
}
type Case = ReturnType<typeof prediction>;
function perMethod<T>(fn: (m: Method) => T) {
  return { rule: fn('rule'), A: fn('A'), B: fn('B'), joint: fn('joint') };
}
function correct(x: Case, m: Method) {
  return (x[m] === 'pass') === x.actual;
}
const weights = [
  { over: 1, under: 1 },
  { over: 2, under: 1 },
  { over: 1, under: 2 },
];
function losses(data: Case[], m: Method) {
  const rows = data.map((x) => ({ actual: x.actual, prediction: x[m], otherPrediction: x[m] }));
  return weights.map((w) => comparePredictions(rows, w).loss);
}
function compare(data: Case[], required: readonly Method[]) {
  const matched = data.filter((x) => required.every((m) => x[m] !== null));
  const loss = perMethod((m) => (required.includes(m) ? losses(matched, m) : [null, null, null]));
  const [first, second] = required;
  const diff =
    first && second && required.length === 2 && matched.length
      ? loss[first].map((v, i) => Number(v) - Number(loss[second][i]))
      : [];
  return {
    n: matched.length,
    excluded: data.length - matched.length,
    loss,
    reversal: Math.min(...diff) < 0 && Math.max(...diff) > 0,
  };
}
function slice(all: Case[]) {
  const valid = all.filter((x) => x.actual !== null);
  const both = valid.filter((x) => x.A && x.B);
  const disagree = both.filter((x) => x.A !== x.B);
  function metrics(m: Method) {
    const rated = valid.filter((x) => x[m] !== null);
    const calls = m === 'A' || m === 'B' ? all.map((x) => x.b[m]) : [];
    const timed = calls.flatMap((x) => (x.latencyMs === null ? [] : [x.latencyMs]));
    const invoiced = calls.flatMap((x) => (x.costMicros === null ? [] : [x.costMicros]));
    const attempted = calls.filter((x) => x.status !== 'not_run').length;
    return {
      coverage: ratio(rated.length, valid.length),
      accuracy: ratio(rated.filter((x) => correct(x, m)).length, rated.length),
      over: rated.filter((x) => x[m] === 'pass' && !x.actual).length,
      under: rated.filter((x) => x[m] === 'fail' && x.actual).length,
      errors: calls.filter((x) => x.status === 'error').length,
      notRun: calls.filter((x) => x.status === 'not_run').length,
      insufficient: calls.filter((x) => x.prediction === 'insufficient').length,
      attempted,
      timed: timed.length,
      meanMs: timed.length ? timed.reduce((a, b) => a + b, 0) / timed.length : null,
      invoiced: invoiced.length,
      costMicros: invoiced.length ? invoiced.reduce((a, b) => a + b, 0) : null,
    };
  }
  return {
    methods: perMethod(metrics),
    invalid: all.length - valid.length,
    agreement: ratio(both.length - disagree.length, both.length),
    bothWrong: ratio(both.filter((x) => !correct(x, 'A') && !correct(x, 'B')).length, both.length),
    aRightOnly: disagree.filter((x) => correct(x, 'A')).length,
    bRightOnly: disagree.filter((x) => correct(x, 'B')).length,
    priorityMismatch: both.filter((x) => x.cross.priorityMismatch).length,
    review: ratio(valid.filter((x) => !x.joint || x.cross.priorityMismatch).length, valid.length),
    common: compare(valid, methods),
    pairs: {
      'A/B': compare(valid, ['A', 'B']),
      'rule/A': compare(valid, ['rule', 'A']),
      'rule/B': compare(valid, ['rule', 'B']),
      'rule/joint': compare(valid, ['rule', 'joint']),
      'A/joint': compare(valid, ['A', 'joint']),
      'B/joint': compare(valid, ['B', 'joint']),
    },
  };
}
function changes(rows: PilotRow[], c: Condition) {
  return perMethod((m) => {
    const verified = rows.filter((r) => score(r.verify.reading).completed !== null);
    const matched = verified
      .filter((r) => score(r[c].score).completed !== null)
      .map((r) => ({ before: prediction(r, c, 'before'), after: prediction(r, c, 'after') }))
      .filter((x) => x.before.actual !== null && x.before[m] && x.after[m]);
    const better = matched.filter((x) => !correct(x.before, m) && correct(x.after, m)).length;
    const worse = matched.filter((x) => correct(x.before, m) && !correct(x.after, m)).length;
    return {
      better,
      worse,
      same: matched.length - better - worse,
      excluded: rows.length - matched.length,
      unverified: rows.length - verified.length,
      before: losses(
        matched.map((x) => x.before),
        m,
      ),
      after: losses(
        matched.map((x) => x.after),
        m,
      ),
    };
  });
}

// Compare only against unseen performance. A single failed transmission warrants a recheck.
function personalization(rows: PilotRow[]) {
  const evaluated = rows.flatMap((r) => {
    const read = score(r.reference.reading).completed,
      speak = score(r.reference.speaking).completed;
    if (read === null || speak === null) return [];
    const expected = !read ? 'read-changes' : !speak ? 'recheck-speaking' : 'conditional-schedule';
    return [{ ...r.recommendation, expected }];
  });
  const chosen = rows.flatMap((r, i) =>
    r.recommendation.lesson === 'warm-up' ? [] : [{ ...r.recommendation, hour: requestedHour(i) }],
  );
  return {
    lesson: ratio(evaluated.filter((r) => r.lesson === r.expected).length, evaluated.length),
    material: ratio(evaluated.filter((r) => r.material === r.expected).length, evaluated.length),
    teacher: ratio(
      chosen.filter((r) =>
        roster.some(
          (t) =>
            t.id === r.teacher &&
            t.skill === (r.lesson === 'read-changes' ? 'reading' : 'speaking') &&
            t.hours.some((h) => h === r.hour),
        ),
      ).length,
      chosen.length,
    ),
    unmatched: chosen.filter((r) => r.teacher === 'none').length,
    pending: rows.length - chosen.length,
    invalid: rows.length - evaluated.length,
  };
}
export function summarizePilot(input: PilotRow[]) {
  const rows = validate(input);
  const groups = new Set(rows.map((r) => r.person.group)).size;
  const reading = (c: Condition) => ({
    before: slice(rows.map((r) => prediction(r, c, 'before'))),
    after: slice(rows.map((r) => prediction(r, c, 'after'))),
  });
  const code = (i: number) => 'P' + (i + 1);
  function trace(r: PilotRow, c: Condition) {
    const show = (p: Phase) => {
      const x = prediction(r, c, p);
      return methods.map((m) => (x[m] === 'pass' ? '+' : x[m] === 'fail' ? '−' : '·')).join(' ');
    };
    return show('before') + ' → ' + show('after');
  }
  return {
    protocol: rows[0]?.protocol ?? null,
    people: rows.length,
    audit: rows[0]?.audit ?? { withdrawals: 0, deviations: 0 },
    groups,
    pairs: groups - (rows.length % 2),
    triads: rows.length % 2,
    usedAI: rows.filter((r) => r.C1.usedAI).length,
    outcomes: {
      C0: outcomes(rows.map((r) => r.C0.score)),
      C1: outcomes(rows.map((r) => r.C1.score)),
      verifyReading: outcomes(rows.map((r) => r.verify.reading)),
      verifySpeaking: outcomes(rows.map((r) => r.verify.speaking)),
      referenceReading: outcomes(rows.map((r) => r.reference.reading)),
      referenceSpeaking: outcomes(rows.map((r) => r.reference.speaking)),
      transferReading: outcomes(rows.map((r) => r.transfer.reading)),
      transferSpeaking: outcomes(rows.map((r) => r.transfer.speaking)),
    },
    reading: { C0: reading('C0'), C1: reading('C1') },
    changes: { C0: changes(rows, 'C0'), C1: changes(rows, 'C1') },
    personalization: personalization(rows),
    speaking: rows.map((r, i) => ({
      group: r.person.group,
      direction: code(i) + ' → ' + code(rows.findIndex((s) => s.person.id === r.person.listener)),
      verify: r.verify.speaking,
      reference: r.reference.speaking,
      transfer: r.transfer.speaking,
      help: r.transfer.help,
    })),
    peopleDetail: rows.map((r, i) => ({
      code: code(i),
      order: r.person.order,
      form: r.C0.form,
      used: r.C1.usedAI,
      masks: [r.C0.score, r.C1.score, r.verify.reading, r.reference.reading, r.transfer.reading],
      C0: trace(r, 'C0'),
      C1: trace(r, 'C1'),
      ...r.recommendation,
    })),
  };
}
export type PilotSummary = ReturnType<typeof summarizePilot>;
const fmt = (x: number | null) => (x === null ? '—' : x.toFixed(3));
const lossesText = (values: (number | null)[]) => values.map(fmt).join(' / ');
function pct(x: ReturnType<typeof ratio>) {
  return (
    x.n +
    '/' +
    x.total +
    (x.rate === null ? ' (chưa đủ dữ liệu)' : ' (' + (100 * x.rate).toFixed(1) + '%)')
  );
}
export function renderReport(s: PilotSummary) {
  const out: string[] = [];
  function line(...lines: string[]) {
    out.push(...lines);
  }
  function table(...columns: string[]) {
    line('', '| ' + columns.join(' | ') + ' |', '|' + columns.map(() => '---').join('|') + '|');
  }
  function add(...cells: (string | number)[]) {
    line('| ' + cells.join(' | ') + ' |');
  }
  line(
    '# FluentDuo · Xác nhận lịch họp thay đổi',
    '',
    s.protocol?.mode === 'demo'
      ? '> **MÔ PHỎNG** · Toàn bộ người, điểm, dự đoán, thời gian và chi phí đều giả lập. Chỉ dùng kiểm tra quy trình.'
      : s.people
        ? '> Thăm dò trên phiếu do điều phối viên nhập. Chưa có giáo viên thẩm định.'
        : '> Chưa có dữ liệu.',
    '',
    s.people +
      ' người · ' +
      s.pairs +
      ' cặp · ' +
      s.triads +
      ' nhóm ba · ' +
      s.usedAI +
      ' người khai đã dùng AI ở C1.',
    'Bỏ cuộc ' +
      s.audit.withdrawals +
      ' người ngoài tập phân tích. Sai lệch giao thức ' +
      s.audit.deviations +
      ' lượt.',
    'C0 tự làm. C1 được phép dùng AI. Hai điều kiện dùng chung một bài đối chiếu độc lập mỗi người.',
  );
  if (s.protocol)
    line(
      '',
      'AI A dùng ' +
        s.protocol.modelA +
        ' và AI B dùng ' +
        s.protocol.modelB +
        '. Cả hai chỉ dự đoán Đọc. Phiên bản ' +
        [s.protocol.bank, s.protocol.rubric, s.protocol.prompt].join(' / ') +
        '.',
    );
  line(
    '',
    '## Kết quả nhiệm vụ',
    '',
    'Mục tiêu là đúng ngày và giờ. Bốn chi tiết theo thứ tự ngày, giờ, phòng, chuẩn bị. Lượt thiếu và sự cố được loại khỏi mẫu số.',
  );
  table('Lượt', 'Chi tiết đúng', 'Hoàn thành', 'Sai từng mục', 'Thiếu', 'Sự cố');
  for (const [name, x] of Object.entries(s.outcomes))
    add(
      name,
      pct(x.details),
      pct(x.completion),
      Object.values(x.missed).join(' / '),
      x.missing,
      x.technical,
    );
  line(
    '',
    '## Mức 1 · Dự đoán Đọc',
    '',
    'Quy tắc dùng lượt trực tuyến trước xác minh và lượt tự đọc trực tiếp sau xác minh. Kết luận chung cần hai dự đoán trùng nhau. Thiếu kết luận hoặc lệch ưu tiên cần xem lại. Mọi học viên vẫn cần giáo viên xác minh khi triển khai.',
    'Bao phủ tính trên lượt đối chiếu hợp lệ. Độ chính xác tính trên dự đoán có đối chiếu. Mất mát trung bình theo trọng số quá cao và quá thấp lần lượt 1:1, 2:1, 1:2. Giá trị nhỏ hơn tốt hơn. Dấu — là chưa đủ dữ liệu.',
  );
  for (const c of ['C0', 'C1'] as const) {
    for (const p of ['before', 'after'] as const) {
      const x = s.reading[c][p];
      line(
        '',
        '### ' + c + ' · ' + (p === 'before' ? 'Trước' : 'Sau') + ' xác minh',
        '',
        'Đồng thuận ' +
          pct(x.agreement) +
          '. Cùng sai ' +
          pct(x.bothWrong) +
          '. Khi bất đồng, chỉ A đúng ' +
          x.aRightOnly +
          ' lượt, chỉ B đúng ' +
          x.bRightOnly +
          ' lượt.',
        'Lệch ưu tiên ' +
          x.priorityMismatch +
          ' lượt có hai dự đoán. Cần xem lại ' +
          pct(x.review) +
          '. Đối chiếu thiếu hoặc lỗi ' +
          x.invalid +
          '.',
      );
      table(
        'Phương pháp',
        'Bao phủ',
        'Chính xác',
        'Quá cao',
        'Quá thấp',
        'Mất mát trên ' + x.common.n + ' lượt chung',
      );
      for (const m of methods) {
        const v = x.methods[m];
        add(m, pct(v.coverage), pct(v.accuracy), v.over, v.under, lossesText(x.common.loss[m]));
      }
      table(
        'Toàn bộ lượt',
        'Chưa chạy',
        'Lỗi',
        'Chưa đủ bằng chứng',
        'Độ trễ TB ms (biết/đã gọi)',
        'Tổng µUSD đã biết (biết/đã gọi)',
      );
      for (const m of ['A', 'B'] as const) {
        const v = x.methods[m];
        add(
          m,
          v.notRun,
          v.errors,
          v.insufficient,
          fmt(v.meanMs) + ' (' + v.timed + '/' + v.attempted + ')',
          (v.costMicros ?? '—') + ' (' + v.invoiced + '/' + v.attempted + ')',
        );
      }
      table('So sánh', 'N chung', 'Loại do thiếu dự đoán', 'Bên trái', 'Bên phải', 'Đảo hạng');
      for (const [name, v] of Object.entries(x.pairs)) {
        const [a, b] = name.split('/') as [Method, Method];
        add(
          name,
          v.n,
          v.excluded,
          lossesText(v.loss[a]),
          lossesText(v.loss[b]),
          v.n ? (v.reversal ? 'Có' : 'Không') : '—',
        );
      }
    }
    line(
      '',
      '### ' + c + ' · Thay đổi trên cùng người',
      '',
      'Trong tổng số bị loại có ' +
        s.changes[c].rule.unverified +
        ' lượt thiếu bằng chứng xác minh Đọc. Mỗi so sánh cần đủ bài Đọc của điều kiện đó, xác minh, đối chiếu và dự đoán trước–sau.',
    );
    table('Phương pháp', 'Tốt hơn', 'Giữ nguyên', 'Kém đi', 'Loại', 'Mất mát trước', 'Mất mát sau');
    for (const m of methods) {
      const v = s.changes[c][m];
      add(m, v.better, v.same, v.worse, v.excluded, lossesText(v.before), lossesText(v.after));
    }
  }
  const u = s.personalization;
  line(
    '',
    '## Mức 2 · Cá nhân hóa',
    '',
    'Bài đầu khớp ' +
      pct(u.lesson) +
      '. Học liệu khớp ' +
      pct(u.material) +
      '. Loại ' +
      u.invalid +
      ' lượt thiếu đối chiếu. Sai ngày hoặc giờ khi Đọc ưu tiên đọc lịch mới. Một lượt truyền sai cần kiểm tra lại. Đạt cả hai thì tập xử lý điều kiện.',
    'Hồ sơ giáo viên mẫu đúng chuyên môn bài đề xuất và còn lịch ' +
      pct(u.teacher) +
      '. Không ghép được ' +
      u.unmatched +
      ' lượt. Chờ thêm bằng chứng ' +
      u.pending +
      ' lượt. Đây là kiểm tra quy tắc ghép trên hồ sơ giả định. Chất lượng sư phạm cần chuyên gia đánh giá.',
    '',
    '## Phiếu đối chiếu theo người',
    '',
    '1 là đúng, 0 là sai, tech là sự cố và missing là thiếu. Mỗi dãy dự đoán gồm quy tắc, A, B và kết luận chung trước → sau. Dấu + là đạt, − là chưa đạt, · là chưa kết luận.',
  );
  table(
    'Mã',
    'Lượt đầu',
    'Dùng AI C1',
    'C0 / C1 / xác minh / đối chiếu / vận dụng',
    'Dự đoán C0',
    'Dự đoán C1',
    'Bài / học liệu / GV',
  );
  for (const r of s.peopleDetail)
    add(
      r.code,
      r.order % 2 ? 'C1 ' + (r.form === 'A' ? 'B' : 'A') : 'C0 ' + r.form,
      r.used ? 'Có' : 'Không',
      r.masks.join(' / '),
      r.C0,
      r.C1,
      [r.lesson, r.material, r.teacher].join(' / '),
    );
  line('', '### Nói · Thông tin người nghe nhận được');
  table('Nhóm', 'Chiều', 'Xác minh', 'Đối chiếu', 'Gợi ý', 'Vận dụng');
  for (const r of s.speaking) add(r.group, r.direction, r.verify, r.reference, r.help, r.transfer);
  line(
    '',
    '## Giới hạn và thiết kế mức 3',
    '',
    'Mẫu nhỏ, các chiều truyền cùng nhóm phụ thuộc nhau. Khác biệt độ khó đề, thứ tự, người nghe và thiết bị có thể ảnh hưởng kết quả. Chưa thể quy lỗi cho riêng người nói. Đồng thuận có thể cùng sai. Không suy ra gian lận, trình độ CEFR hoặc độ chính xác của bài 30 câu.',
    'Mức 3 chưa đo. Dùng hai đề song song đổi thứ tự đầu và cuối học phần, cùng thời lượng, người chấm độc lập và mức trợ giúp. So sánh thay đổi theo người về chi tiết và hoàn thành với nhóm học giáo trình chuẩn tương đương. Ghi số phút giáo viên sửa bài, số lần và lý do điều chỉnh, số bỏ cuộc. Tách lượt vận dụng có gợi ý khỏi bằng chứng tiến bộ.',
    '',
  );
  return out.join('\n');
}
