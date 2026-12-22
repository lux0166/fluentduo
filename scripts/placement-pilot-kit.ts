/** Local facilitator tool. No environment credentials, network clients or database. */
import { randomBytes, randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import {
  buildSkillProfile,
  proposeNextTask,
  officeGoal,
  catalog,
} from '../apps/api/src/modules/pce/domain/placement-evidence.policy';
import {
  allocate,
  audit,
  roster,
  requestedHour,
  formFor,
  protocol,
  validateVotes,
  online,
  trial,
  transfer,
  ratings,
  recommendation,
  score,
  hash,
  evidenceKey,
  seal,
  summarizePilot,
  renderReport,
  type Condition,
  type Phase,
  type Rating,
  type PilotRow,
} from './placement-pilot-report';

const conditions = ['C0', 'C1'] as const;
const off: Rating = {
  status: 'not_run',
  prediction: null,
  priority: null,
  latencyMs: null,
  costMicros: null,
};
const assignment = z.strictObject({ protocol, ids: z.array(z.string()) });
type Assignment = z.infer<typeof assignment>;
const input = z.strictObject({ id: z.string(), C0: online, C1: online });
const observed = trial.extend({ id: z.string() });
const assisted = transfer.extend({ id: z.string() });
const votes = z.array(ratings);
const stages = z.enum([
  'blind-before',
  'seal-before',
  'blind-after',
  'seal-after',
  'transfer',
  'finish',
  'report',
]);
type Stage = z.infer<typeof stages>;

function write(dir: string, file: string, value: unknown) {
  const path = join(dir, file);
  const data =
    typeof value === 'string' && !file.endsWith('.json')
      ? value
      : JSON.stringify(value, null, 2) + '\n';
  // Replay is idempotent but must never silently replace facilitator input.
  if (existsSync(path)) {
    if (readFileSync(path, 'utf8') !== data) throw Error('Existing file differs: ' + file);
    return;
  }
  writeFileSync(path, data, { flag: 'wx', mode: 0o600 });
}
function read(dir: string, file: string): unknown {
  return JSON.parse(readFileSync(join(dir, file), 'utf8').replace(/^\uFEFF/, ''));
}
function check(dir: string, file: string, value: unknown) {
  if (hash(read(dir, file)) !== hash(value)) throw Error('Inconsistent snapshot: ' + file);
}
function folder(dir: string, name: string) {
  const path = join(dir, name);
  if (!existsSync(path)) mkdirSync(path, { mode: 0o700 });
  if (!lstatSync(path).isDirectory()) throw Error('Expected a local directory');
  return path;
}

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const hours = ['09:15', '10:30', '11:45', '13:15', '14:30', '15:45', '16:15'];
const items = [
  'budget sheet',
  'sales report',
  'project plan',
  'staff roster',
  'client brief',
  'design notes',
  'price list',
];
function at<T>(list: readonly T[], index: number): T {
  const value = list[index];
  if (value === undefined) throw Error('Missing indexed pilot data');
  return value;
}
export function notice(code: string) {
  if (!/^(?:A|B|[VRT]\d)$/.test(code)) throw Error('Unknown form');
  const index =
    code === 'A' ? 0 : code === 'B' ? 1 : 2 + 'VRT'.indexOf(code.charAt(0)) + 3 * Number(code[1]);
  // Coprime step spreads successive messages across the 35 distinct schedules.
  const k = (index * 8) % 35;
  const day = at(days, k % 5),
    time = at(hours, Math.floor(k / 5));
  const room = String(201 + ((index * 7) % 19)),
    preparation = at(items, (3 * index + 1) % 7);
  const old = days[(k + 2) % 5] + ' at ' + hours[(Math.floor(k / 5) + 3) % 7];
  const topic = ['team update', 'client call', 'sales review', 'staff meeting'][index % 4];
  const text =
    'The ' +
    topic +
    ' scheduled for ' +
    old +
    ' has moved to ' +
    day +
    ' at ' +
    time +
    '. Please meet in room ' +
    room +
    ' and bring the ' +
    preparation +
    '.';
  return { text, day, time, room, preparation };
}
const spaces = '\n\nNgày ______   Giờ ______   Phòng ______   Chuẩn bị ______________\n';
function cards(
  dir: string,
  plan: ReturnType<typeof allocate>,
  phase: 'online' | 'verify' | 'reference' | 'transfer',
) {
  const path = folder(dir, phase);
  const keys = [];
  for (const r of plan) {
    const tasks =
      phase === 'online'
        ? (r.order % 2 ? (['C1', 'C0'] as const) : conditions).map((c) => ({
            code: formFor(r.order, c),
            condition: c,
          }))
        : [{ code: r[phase], condition: 'private' }];
    for (const [j, t] of tasks.entries()) {
      const { text, day, time, room, preparation } = notice(t.code);
      const key = [day, time, room, preparation].join(' • ');
      const header = r.id + ' · ' + (j + 1) + ' · ' + t.code;
      const tag = r.id + '-' + (j + 1);
      keys.push(header + ' · ' + t.condition + ' · ' + key);
      write(
        path,
        tag + '-read.md',
        '# ' +
          header +
          '\n\n' +
          (t.condition === 'C1'
            ? 'Được dùng AI. Đánh dấu nếu thực sự dùng [ ]'
            : 'Tự làm, không dùng AI.') +
          '\n\n' +
          text +
          '\n\nCập nhật ngày và giờ họp. Ghi thêm phòng và tài liệu.' +
          spaces,
      );
      if (phase !== 'online') {
        write(
          path,
          tag + '-speak.md',
          '# ' +
            header +
            ' → ' +
            r.listener +
            '\n\nBáo lịch mới bằng tiếng Anh, gồm cả bốn mục. Không cho xem phiếu.\n\n' +
            key +
            '\n',
        );
        write(
          path,
          tag + '-listen.md',
          '# ' +
            r.listener +
            ' nghe ' +
            r.id +
            '\n\nNghe và ghi lại lịch mới. Không xem thông báo.' +
            spaces,
        );
      }
    }
  }
  write(path, 'coordinator.md', keys.join('\n\n') + '\n');
}

const prompt =
  'Predict whether the learner will independently recover both new day and time on a fresh schedule change. Four bits give correctness of day, time, room and preparation. Missing and tech are unobserved. Supervised evidence, when present, is independent. Return pass, fail or insufficient. Use reading or null as priority. Do not infer speech.';
export const guide =
  [
    '# Điều phối thử nghiệm FluentDuo',
    'Chỉ dùng cục bộ. Tạo thư mục mới bằng lệnh node --import tsx scripts/placement-pilot-kit.ts init dot1 8. Thêm hai mã phiên bản mô hình khác nhau sau số người nếu chấm thật. Mặc định cả hai tắt. Dùng demo thay init với tên khác để tập. Tuyệt đối không nhập khóa API ở đây.',
    'Chạy các bước bằng node --import tsx scripts/placement-pilot-kit.ts <bước> dot1 từ thư mục gốc worktree. Mọi phiếu nằm ở .data/placement-pilot/dot1. Giữ nguyên thứ tự dòng. Không gửi cả thư mục cho người học hoặc AI.',
    '## Trước buổi',
    'Tập bấm giờ với người hỗ trợ. Ghi số phút thực tế và sự cố ngoài phiếu chấm, điều chỉnh rồi cố định cùng thời lượng cho các nhóm. Kịch bản 50 phút chia 4/12/10/10/8/6. Nếu 45 phút dùng 4/10/9/9/8/5. Nhóm ba ưu tiên 60 phút với 4/12/14/14/10/6.',
    'Đăng ký trước rubric schedule-v1, ngân hàng office-v1, prompt reading-v1 và mã mô hình thực. Đổi cấu hình cần đợt mới. Dự đoán theo quy tắc dùng ngày và giờ của bài gần nhất ở giai đoạn đó. Khóa bằng bản sao và mã kiểm tra để phát hiện sửa nhầm. Đây không phải chữ ký chống giả mạo.',
    'Mỗi dòng lần lượt yêu cầu 18h, 19h, 20h rồi lặp lại. Hồ sơ R dạy Đọc trống 18h và 19h, S dạy Nói trống 18h, busy bận. Không có người phù hợp ghi none. Các hồ sơ chỉ dùng để kiểm tra từng lựa chọn độc lập. Thiếu bằng chứng chọn warm-up chờ xác minh. So khớp học liệu theo mã nhiệm vụ của hoạt động đầu. Thử nghiệm không đặt lịch thật.',
    '## 0–4 phút',
    'Nêu mục tiêu, quyền từ chối và rút lui, việc dùng AI, người được xem dữ liệu và ngày xóa đã thống nhất trước khi nhận đồng ý. Không ghi âm, tên hoặc email. Rút thăm mã ngẫu nhiên, kiểm tra âm thanh. Chỉ điều phối viên xem assignment.json và coordinator.md. Không giữ bảng nối mã với tên. Hủy phiếu theo thỏa thuận. Nếu rút lui, xóa dữ liệu theo yêu cầu và không dùng phiên chưa đủ đồng ý.',
    '## 4–16 phút',
    'Phát riêng online/*-1-read.md rồi thu trước khi phát *-2-read.md. Mỗi đề sáu phút. Không trả kết quả. C0 tự làm, C1 được dùng AI. Ghi usedAI theo khai báo, không suy diễn. Nhập online.json.',
    'Ghi theo thứ tự ngày, giờ, phòng, chuẩn bị. Mỗi mục đúng ghi 1, sai hoặc bỏ trống trên phiếu đã nộp ghi 0. Ví dụ 1011 sai giờ nên chưa đạt. Chấp nhận viết tắt ba chữ đầu ngày, 24 giờ hoặc 12 giờ đúng AM/PM, số phòng có hoặc không có room, tên tài liệu có hoặc không có the. Bỏ qua hoa thường và khoảng trắng thừa. Ghi missing nếu thiếu phiếu, tech nếu có gián đoạn. Không thay bằng 0000. Thử lại bằng đề mới ngoài phân tích chính.',
    'Chạy blind-before. Mỗi mã trong blind-before là một lượt riêng. Chỉ đưa nội dung một tệp cho mỗi AI trong phiên mới, không gửi tên tệp. Không cho hai bên thấy nhau. Ghi đúng phiên bản đã đăng ký vào nhật ký điều phối. Nhập kết quả vào votes-before.json theo key và cột A hoặc B. Không chạy giữ not_run. Lỗi dùng error, prediction và priority đều null. Thành công dùng ok, prediction là pass, fail hoặc insufficient và priority là reading hoặc null. latencyMs tính bằng ms và costMicros bằng phần triệu USD. Không biết ghi null. Chạy seal-before.',
    '## 16–26 phút',
    'Trong verify phát riêng read, thu hết trước khi phát speak với lịch đúng. Mỗi người nghe chỉ nhận listen. Luân phiên theo cặp hoặc vòng ba. Người chờ không được xem hay nghe. Duy trì cùng người nghe và hướng ở các vòng. Nhập verify.json theo mã người NÓI, speaking là phiếu của người NGHE. Chạy blind-after, làm như trước với votes-after.json, rồi seal-after để lưu đề xuất và mở bài đối chiếu. Không dùng dữ liệu nói để dự đoán đọc.',
    '## 26–36 phút',
    'Lặp lại trong reference với đề mới, chưa hướng dẫn. Nhập reference.json rồi chạy transfer để khóa kết quả độc lập.',
    '## 36–44 phút',
    'Gợi ý khoanh cụm has moved to khi sai Đọc, nhắc nói rõ từng mốc và yêu cầu nhắc lại khi truyền sai. Trong transfer dùng đề mới. Ghi help là none, reading, speaking hoặc both trong transfer.json. Nếu cần làm rõ, kiểm tra riêng với người nghe khác và đề mới, không gộp vào đối chiếu.',
    '## 44–50 phút',
    'Hỏi phần nào khó, có nghe lén hoặc mất tiếng không, đã dùng trợ giúp gì. Kiểm tra phiếu, ghi sự cố không định danh. Trong audit.json ghi tổng người bỏ cuộc ngoài tập phân tích vào withdrawals, tổng lượt sai quy trình vào deviations. Loại lượt bị lộ đáp án hoặc vi phạm điều kiện bằng missing, ghi lý do ở nhật ký. Chạy finish rồi report để đối chiếu báo cáo từ rows.json và các bản đã khóa. Giữ riêng bản gốc. Chỉ chia sẻ kết quả tổng hợp nếu nhóm nhỏ có nguy cơ bị nhận ra.',
  ].join('\n\n') + '\n';

function create(dir: string, config: Assignment) {
  const a = assignment.parse(config);
  const plan = allocate(a.ids);
  protocol.parse(a.protocol);
  if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 });
  if (!lstatSync(dir).isDirectory() || readdirSync(dir).length)
    throw Error('Use an empty local folder');
  write(dir, 'assignment.json', a);
  write(dir, 'audit.json', { withdrawals: 0, deviations: 0 });
  write(dir, 'registered.json', { digest: hash(a) });
  write(dir, 'HUONG-DAN.md', guide);
  cards(dir, plan, 'online');
  const blank = (order: number, c: Condition) => ({
    form: formFor(order, c),
    usedAI: false,
    score: 'missing',
  });
  write(
    dir,
    'online.json',
    plan.map((r) => ({ id: r.id, C0: blank(r.order, 'C0'), C1: blank(r.order, 'C1') })),
  );
}
export function prepare(dir: string, n: number, modelA = 'offline-A', modelB = 'offline-B') {
  z.number().int().min(6).max(10).parse(n);
  create(dir, {
    ids: Array.from({ length: n }, () => randomBytes(4).toString('hex')),
    protocol: {
      mode: 'study',
      modelA,
      modelB,
      rubric: 'schedule-v1',
      bank: 'office-v1',
      prompt: 'reading-v1',
    },
  });
}
function collect<T extends { id: string }>(ids: string[], rows: T[]) {
  if (rows.length !== ids.length || rows.some((r, i) => r.id !== ids[i]))
    throw Error('Invalid participant order');
  return rows;
}
async function propose(v: PilotRow['verify'], index: number) {
  const profile = buildSkillProfile(
    (['reading', 'speaking'] as const).map((skill) => ({
      id: randomUUID(),
      skill,
      phase: 'independent',
      ...score(v[skill]),
    })),
  );
  const rec = await proposeNextTask(profile, officeGoal, catalog);
  const material = catalog.find((item) => item.activity === rec.activity);
  return recommendation.parse({
    lesson: rec.task_id,
    material: material?.task_id,
    teacher:
      rec.task_id === 'warm-up'
        ? 'none'
        : (roster.find(
            (t) => t.skill === rec.skill && t.hours.some((h) => h === requestedHour(index)),
          )?.id ?? 'none'),
  });
}

function snapshotTime(dir: string, file: string, creating: boolean) {
  if (creating && !existsSync(join(dir, file))) return new Date().toISOString();
  return z.object({ sealedAt: z.iso.datetime() }).parse(read(dir, file)).sealedAt;
}
function freeze(dir: string, file: string, data: unknown, now: boolean) {
  if (now) write(dir, file, data);
  else check(dir, file, data);
}
function blind(
  a: Assignment,
  entries: z.infer<typeof input>[],
  verification?: PilotRow['verify'][],
) {
  const plan = allocate(a.ids);
  return entries.flatMap((r, i) =>
    conditions.map((c) => {
      const key = evidenceKey(a.protocol, at(plan, i), c, r[c], verification?.[i]?.reading);
      const payload = {
        prompt,
        online: r[c].score,
        supervised: verification?.[i]?.reading ?? null,
      };
      return { key, payload };
    }),
  );
}
function openVoting(dir: string, p: Phase, items: ReturnType<typeof blind>) {
  const path = folder(dir, 'blind-' + p);
  write(dir, 'blind-' + p + '.json', hash(items));
  for (const { key, payload } of items) write(path, key + '.json', payload);
  write(
    dir,
    'votes-' + p + '.json',
    items.map(({ key }) => ({ key, A: off, B: off })),
  );
}
function readVotes(dir: string, p: Phase, a: Assignment, items: ReturnType<typeof blind>) {
  check(dir, 'blind-' + p + '.json', hash(items));
  const data = votes.parse(read(dir, 'votes-' + p + '.json'));
  if (data.length !== items.length) throw Error('Missing votes');
  data.forEach((r, i) => {
    if (r.key !== items[i]?.key) throw Error('Wrong vote key');
    check(dir, 'blind-' + p + '/' + r.key + '.json', items[i].payload);
    const { online, supervised } = items[i].payload;
    validateVotes(a.protocol, r, online, supervised);
  });
  return data;
}
function openRound(
  dir: string,
  plan: ReturnType<typeof allocate>,
  p: 'verify' | 'reference' | 'transfer',
) {
  const blank = plan.map(({ id }) => ({
    id,
    reading: 'missing',
    speaking: 'missing',
    ...(p === 'transfer' ? { help: 'none' } : {}),
  }));
  write(dir, p + '.json', blank);
  cards(dir, plan, p);
}
function round(dir: string, ids: string[], p: 'verify' | 'reference') {
  return collect(ids, z.array(observed).parse(read(dir, p + '.json'))).map(
    ({ reading, speaking }) => ({ reading, speaking }),
  );
}
export async function advance(dir: string, step: Stage) {
  const a = assignment.parse(read(dir, 'assignment.json'));
  check(dir, 'registered.json', { digest: hash(a) });
  const plan = allocate(a.ids);
  const entries = collect(a.ids, z.array(input).parse(read(dir, 'online.json')));
  entries.forEach((r, i) => {
    if (r.C0.usedAI || conditions.some((c) => r[c].form !== formFor(at(plan, i).order, c)))
      throw Error('Incorrect condition');
  });
  const first = blind(a, entries);
  if (step === 'blind-before') return openVoting(dir, 'before', first);
  const firstTime = snapshotTime(dir, 'sealed-before.json', step === 'seal-before');
  const before = readVotes(dir, 'before', a, first).map((v) => seal(v, firstTime));
  freeze(dir, 'sealed-before.json', { sealedAt: firstTime, before }, step === 'seal-before');
  if (step === 'seal-before') return openRound(dir, plan, 'verify');

  const verify = round(dir, a.ids, 'verify');
  const second = blind(a, entries, verify);
  if (step === 'blind-after') return openVoting(dir, 'after', second);
  const recommendations = await Promise.all(verify.map(propose));
  const secondTime = snapshotTime(dir, 'sealed-after.json', step === 'seal-after');
  if (Date.parse(secondTime) < Date.parse(firstTime)) throw Error('Inconsistent clock');
  const after = readVotes(dir, 'after', a, second).map((v, i) =>
    seal(v, secondTime, {
      verify: at(verify, Math.floor(i / 2)),
      recommendation: at(recommendations, Math.floor(i / 2)),
    }),
  );
  freeze(
    dir,
    'sealed-after.json',
    { sealedAt: secondTime, after, recommendations },
    step === 'seal-after',
  );
  if (step === 'seal-after') return openRound(dir, plan, 'reference');

  const reference = round(dir, a.ids, 'reference');
  freeze(dir, 'sealed-reference.json', reference, step === 'transfer');
  if (step === 'transfer') return openRound(dir, plan, 'transfer');
  const last = collect(a.ids, z.array(assisted).parse(read(dir, 'transfer.json')));
  const counts = audit.parse(read(dir, 'audit.json'));
  const rows = plan.map((person, i) => {
    const condition = (c: Condition) => {
      const index = i * 2 + (c === 'C0' ? 0 : 1);
      return { ...at(entries, i)[c], before: at(before, index), after: at(after, index) };
    };
    const { reading, speaking, help } = at(last, i);
    return {
      protocol: a.protocol,
      audit: counts,
      person,
      C0: condition('C0'),
      C1: condition('C1'),
      verify: at(verify, i),
      reference: at(reference, i),
      transfer: { reading, speaking, help },
      recommendation: at(recommendations, i),
    };
  });
  freeze(dir, 'rows.json', rows, step === 'finish');
  const summary = summarizePilot(rows);
  write(dir, 'summary.json', summary);
  write(dir, 'report.md', renderReport(summary));
  return rows;
}

// Fixed fixtures exercise shared errors, abstentions, order effects and loss reversals.
function example(i: number, c: Condition, p: Phase, slot: 'A' | 'B'): Rating {
  if (c === 'C0' && p === 'before') {
    if (i === 6 && slot === 'A') return { ...off, status: 'error' };
    if (i === 7 && slot === 'B') return { ...off, status: 'ok', prediction: 'insufficient' };
  }
  if (c === 'C1' && p === 'after' && i === 7 && slot === 'A') return off;
  const wrong =
    p === 'after'
      ? slot === 'A'
        ? [4]
        : [1, 4]
      : c === 'C0'
        ? slot === 'A'
          ? [3, 5]
          : [3, 4]
        : slot === 'A'
          ? [0, 1, 2]
          : [0, 1, 3];
  const pass = (i % 2 === 1) !== wrong.includes(i);
  return {
    status: 'ok',
    prediction: pass ? 'pass' : 'fail',
    priority: pass ? null : 'reading',
    latencyMs: 300 + i * 23,
    costMicros: 200 + i,
  };
}
export async function rehearse(dir: string, n: number) {
  z.number().int().min(6).max(10).parse(n);
  const ids = Array.from({ length: n }, (_, i) => i.toString(16).padStart(8, '0'));
  create(dir, {
    ids,
    protocol: {
      mode: 'demo',
      modelA: 'sim-A',
      modelB: 'sim-B',
      rubric: 'schedule-v1',
      prompt: 'reading-v1',
      bank: 'office-v1',
    },
  });
  // Only populate new, blank demo worksheets created in this invocation.
  function fill<T>(file: string, schema: z.ZodType<T>, fn: (r: T, i: number) => T) {
    const path = join(dir, file + '.json');
    const values = z.array(schema).parse(read(dir, file + '.json'));
    writeFileSync(path, JSON.stringify(values.map(fn), null, 2) + '\n');
  }
  fill('online', input, (r, i) => ({
    ...r,
    C0: { ...r.C0, score: i % 3 ? '1101' : '1011' },
    C1: { ...r.C1, usedAI: i % 4 !== 0, score: '1111' },
  }));
  for (const p of ['before', 'after'] as const) {
    await advance(dir, p === 'before' ? 'blind-before' : 'blind-after');
    fill('votes-' + p, ratings, (r, j) => {
      const vote = (slot: 'A' | 'B') => example(Math.floor(j / 2), j % 2 ? 'C1' : 'C0', p, slot);
      return { key: r.key, A: vote('A'), B: vote('B') };
    });
    await advance(dir, p === 'before' ? 'seal-before' : 'seal-after');
    if (p === 'before')
      fill('verify', observed, (r, i) => ({
        ...r,
        reading: i % 2 || i === 2 ? '1110' : '1011',
        speaking: i % 3 ? '1101' : '0111',
      }));
  }
  fill('reference', observed, (r, i) => ({
    ...r,
    reading: i % 2 ? '1101' : '1011',
    speaking: i === 6 ? 'tech' : i === 7 ? 'missing' : i % 3 ? '1111' : '1011',
  }));
  await advance(dir, 'transfer');
  fill('transfer', assisted, (r, i) => ({
    ...r,
    reading: i === 2 ? '1011' : '1111',
    speaking: '1101',
    help: i % 2 ? ('speaking' as const) : ('reading' as const),
  }));
  await advance(dir, 'finish');
  const rows = await advance(dir, 'report');
  if (!rows) throw Error('Missing report');
  return rows;
}

async function main([step, name, count, a, b, ...rest]: string[]) {
  if (!name || !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(name) || rest.length)
    throw Error('Expected a new local session name');
  const root = resolve('.data', 'placement-pilot');
  if (!existsSync(root)) mkdirSync(root, { recursive: true, mode: 0o700 });
  const dir = join(root, name);
  if (!lstatSync(root).isDirectory() || (existsSync(dir) && !lstatSync(dir).isDirectory()))
    throw Error('Use local directories');
  if (step === 'init') prepare(dir, Number(count), a, b);
  else if (step === 'demo') await rehearse(dir, Number(count));
  else await advance(dir, stages.parse(step));
  console.log('OK', step, dir);
}
if (require.main === module)
  void main(process.argv.slice(2)).catch(() => {
    console.error('Kiểm tra lệnh, mã đợt, số phiếu, thứ tự bước và bản đã khóa. Xem HUONG-DAN.md.');
    process.exitCode = 1;
  });
