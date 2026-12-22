import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, existsSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { catalog } from '../../apps/api/src/modules/pce/domain/placement-evidence.policy';
import {
  allocate,
  chooseTask,
  mark,
  options,
  question,
  summarize,
  version,
  type Slot,
} from './protocol';

const rehearsal = process.argv.includes('--rehearsal');
if (
  process.env.NODE_ENV === 'production' ||
  (!rehearsal && !process.argv.includes('--participants'))
)
  throw Error('Choose an explicit local study mode');
const port = rehearsal ? 8491 : 8490;
const origin = 'http://127.0.0.1:' + port;
const dir = join('.data', 'study', rehearsal ? 'rehearsal' : 'participants');
mkdirSync(dir, { recursive: true });
const file = join(dir, 'progress.json');
type RecordRow = {
  code: string;
  slot: Slot;
  target: string;
  lesson: string;
  seconds: number;
  marks: ReturnType<typeof mark>[];
  scores: ReturnType<typeof summarize>;
};
type Active = {
  code: string;
  slot: Slot;
  marks: ReturnType<typeof mark>[];
  target: string;
  started: number;
  seconds: number;
  listener: boolean;
  handoff: boolean;
};
type State = {
  version: string;
  mode: 'participants' | 'rehearsal';
  slots: Slot[];
  rows: RecordRow[];
  active: Active | null;
  withdrawals: number;
};
const mode = rehearsal ? 'rehearsal' : 'participants';
const state: State = existsSync(file)
  ? JSON.parse(readFileSync(file, 'utf8'))
  : { version, mode, slots: allocate(), rows: [], active: null, withdrawals: 0 };
if (!state.mode && rehearsal) state.mode = 'rehearsal';
if (state.version !== version || state.mode !== mode)
  throw Error('Use the matching study protocol');
let token = randomUUID();
function persist() {
  writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
  renameSync(file + '.tmp', file);
  token = randomUUID();
}
function form(content: string, action: string, label: string) {
  return (
    '<form method="post"><input type="hidden" name="nonce" value="' +
    token +
    '"><input type="hidden" name="step" value="' +
    action +
    '">' +
    content +
    '<button>' +
    label +
    '</button></form>'
  );
}
function page() {
  const active = state.active;
  if (!active) {
    if (state.rows.length >= 10)
      return '<h1>Đã đủ 10 lượt</h1><p>Đã khóa thu thập. Người điều phối xem báo cáo trên máy này.</p>';
    return (
      '<h1>Đọc và nhắn lại lịch họp</h1><p>Bạn sẽ làm hai bài ngắn, một trước và một sau khi luyện. Một người nghe sẽ ghi lại nội dung bạn nói. Cách luyện được phân ngẫu nhiên. Hoạt động kéo dài khoảng 25–35 phút.</p><p>Chỉ lưu mã ngẫu nhiên, nhóm bài, thời gian luyện và kết quả từng chi tiết trên máy này. Không ghi âm, quay hình hay lưu tên. Bạn có thể dừng và xóa lượt đang làm. Kết quả chỉ phục vụ đồ án, không dùng để xếp lớp.</p>' +
      form(
        '<label class="consent"><input type="checkbox" required name="agree" value="yes"> Tôi từ 18 tuổi và tự nguyện tham gia.</label>',
        'begin',
        'Bắt đầu',
      )
    );
  }
  const i = active.marks.length;
  const stop = form('', 'stop', 'Dừng và xóa lượt này');
  if (active.handoff) {
    return (
      '<h1>Chuyển máy cho người học</h1><p>Đã ghi nhận câu trả lời. Người nghe hãy trả máy và quay đi. Chỉ người học bấm nút bên dưới.</p>' +
      form('', 'resume', 'Tôi đã nhận lại máy') +
      stop
    );
  }
  if (i === 4 && !active.seconds) {
    const rec = catalog.find((x) => x.task_id === active.target);
    if (!rec) throw Error('Missing lesson');
    const personal = active.slot.arm === 'personal';
    const remain = Math.max(
      0,
      Math.ceil((active.started + (rehearsal ? 0 : 480000) - Date.now()) / 1000),
    );
    return (
      '<h1>Luyện tập cùng người hướng dẫn</h1><p>Dành hai phút xem ví dụ, bốn phút luyện hai lượt và hai phút tự sửa. Không dùng lại các thẻ kiểm tra.</p>' +
      '<article><h2>' +
      (personal ? rec.title : 'Đọc và thông báo lịch họp') +
      '</h2><p>' +
      (personal
        ? rec.activity
        : 'Đọc thư mời. Xác định ngày, giờ, phòng và tài liệu cần mang. Nói lại cho đồng nghiệp bằng một câu hoàn chỉnh.') +
      '</p><p>' +
      (personal ? rec.hint : 'Kiểm tra lại bốn chi tiết trước khi xác nhận.') +
      '</p></article>' +
      '<p lang="en">1. The check-in on Friday at noon has moved to Monday at 3 PM in Room E. Bring the summary.</p><p lang="en">2. The team now meets on Tuesday at 4:30 PM in Room F instead of Monday at 5 PM. Bring the contract.</p><p>' +
      (remain ? 'Còn ' + remain + ' giây luyện tập.' : 'Đã đủ thời gian luyện.') +
      '</p>' +
      form('', 'practice', remain ? 'Kiểm tra thời gian' : 'Bắt đầu bài sau học') +
      stop
    );
  }
  const task = question(active.slot, i);
  const heading =
    '<h1>' + (i < 4 ? 'Trước khi học' : 'Sau khi học') + ' · ' + ((i % 4) + 1) + '/4</h1>';
  const prompt = '<article lang="en">' + task.prompt + '</article>';
  if (task.spoken && !active.listener)
    return (
      heading +
      '<h2>Người nói</h2><p>Giữ riêng thẻ này. Nói một lần bằng tiếng Anh để người nghe biết lịch cuối cùng và tài liệu cần mang. Người nghe không nhìn màn hình.</p>' +
      prompt +
      form('', 'listen', 'Ẩn thẻ và chuyển cho người nghe') +
      stop
    );
  const fields = options
    .map(
      (values, k) =>
        '<label>' +
        ['Ngày', 'Giờ', 'Phòng', 'Tài liệu'][k] +
        '<select required name="f' +
        k +
        '"><option value="">Chọn</option>' +
        values.map((s, j) => '<option value="' + j + '">' + s + '</option>').join('') +
        '<option value="-1">Không rõ</option></select></label>',
    )
    .join('');
  return (
    heading +
    (task.spoken
      ? '<h2>Người nghe</h2><p>Chỉ ghi điều bạn thực sự nghe được. Nếu không nghe rõ, chọn “Không rõ”. Trả máy cho người nói ngay sau khi lưu.</p>'
      : '<h2>Đọc thông báo</h2><p>Tự xác định lịch cuối cùng và tài liệu cần mang.</p>' + prompt) +
    form('<div class="fields">' + fields + '</div>', 'answer', 'Lưu câu trả lời') +
    stop
  );
}
async function advance(data: URLSearchParams) {
  const a = state.active,
    step = data.get('step');
  if (data.get('nonce') !== token) throw Error('Expired');
  if (!a) {
    const slot = state.slots[state.rows.length];
    if (step !== 'begin' || data.get('agree') !== 'yes' || !slot) throw Error('Consent');
    state.active = {
      code: randomUUID().slice(0, 8),
      slot,
      marks: [],
      target: '',
      started: 0,
      seconds: 0,
      listener: false,
      handoff: false,
    };
  } else if (step === 'stop') {
    state.active = null;
    state.withdrawals++;
  } else if (a.handoff) {
    if (step !== 'resume') throw Error('Return device');
    a.handoff = false;
    if (a.marks.length === 4) a.started = Date.now();
  } else if (a.marks.length === 4 && !a.seconds) {
    if (step !== 'practice') throw Error('Practice');
    const seconds = Math.floor((Date.now() - a.started) / 1000);
    if (rehearsal || seconds >= 480) a.seconds = Math.max(1, seconds);
  } else {
    const i = a.marks.length,
      task = question(a.slot, i);
    if (task.spoken && !a.listener) {
      if (step !== 'listen') throw Error('Listener');
      a.listener = true;
    } else {
      if (step !== 'answer') throw Error('Answer');
      const answers = options.map((_, k) =>
        Number(
          z
            .string()
            .regex(/^(?:-1|[0-7])$/)
            .parse(data.get('f' + k)),
        ),
      );
      const marks = [...a.marks, mark(a.slot, i, answers)];
      if (marks.length === 4) {
        a.target = await chooseTask(marks);
        // Practice time starts after the learner has the device back.
      }
      a.handoff = task.spoken && marks.length < 8;
      a.marks = marks;
      a.listener = false;
      if (marks.length === 8) {
        const { code, slot, target, seconds } = a;
        state.rows.push({
          code,
          slot,
          target,
          lesson: slot.arm === 'personal' ? target : 'standard',
          seconds,
          marks,
          scores: summarize(marks),
        });
        state.active = null;
      }
    }
  }
  persist();
}
const css =
  'body{background:#faf9f6;color:#1c2625;font:17px/1.55 system-ui;margin:auto;max-width:670px;padding:36px 20px}header{display:flex;justify-content:space-between;font-size:15px;color:#0f766e}h1{font-size:clamp(25px,5vw,35px);line-height:1.2;margin:36px 0 18px}h2{font-size:20px}article{background:white;border:1px solid #d6d8d7;border-radius:12px;padding:22px;margin:18px 0;font-size:19px}article p{font-size:16px}.fields{display:grid;grid-template-columns:1fr 1fr;gap:12px}select,button{border:1px solid #788483;background:white;border-radius:8px;padding:12px;width:100%;font-size:16px;min-height:46px}button{background:#0f766e;color:white;font-weight:600;margin-top:18px;cursor:pointer;border:0}form+form button{background:none;color:#9a3412}.consent{display:block;margin:20px 0}input[type=checkbox]{width:18px;height:18px}';
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (req.headers.host !== '127.0.0.1:' + port || req.url !== '/') {
    res.writeHead(404).end();
    return;
  }
  if (req.method === 'GET') {
    const message =
      '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FluentDuo · Thực nghiệm</title><style>' +
      css +
      '</style><header><strong>FluentDuo</strong><span>' +
      (rehearsal ? 'Diễn tập' : 'Thực nghiệm') +
      ' · ' +
      version.split('-').at(-1) +
      '</span></header><main>' +
      page() +
      '</main></html>';
    res.end(message);
    return;
  }
  if (
    req.method !== 'POST' ||
    req.headers.origin !== origin ||
    busy ||
    Number(req.headers['content-length']) > 1024
  ) {
    res.writeHead(403).end();
    return;
  }
  busy = true;
  const previous = structuredClone(state);
  try {
    let body = '';
    for await (const part of req) {
      body += String(part);
      if (body.length > 1024) throw Error('Too large');
    }
    const count = state.rows.length;
    await advance(new URLSearchParams(body));
    if (state.rows.length > count)
      res.end(
        '<html lang="vi"><meta charset="utf-8"><style>' +
          css +
          '</style><h1>Đã lưu kết quả</h1><p>Cảm ơn bạn. Hãy trả máy cho người điều phối.</p><a href="/">Về trang bắt đầu</a></html>',
      );
    else res.writeHead(303, { Location: '/' }).end();
  } catch {
    Object.assign(state, previous);
    res.writeHead(409).end('<a href="/">Tải lại lượt hiện tại</a>');
  } finally {
    busy = false;
  }
});
server.listen(port, '127.0.0.1', () => console.log(origin));
