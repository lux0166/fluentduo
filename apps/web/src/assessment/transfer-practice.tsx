import { useRef, useState } from 'react';
import { IconArrowRight, IconCheck, IconChevronDown, IconRefresh } from '@tabler/icons-react';

const exercises = [
  {
    title: 'Xác nhận lịch họp',
    lines: [
      'The team will meet at 9 am on Monday in Room 3.',
      'The room has changed to Room 6.',
      'We’ll start at 10 am instead. Everything else stays the same.',
    ],
    prompt: 'Phòng và giờ họp mới là gì?',
    choices: ['Monday, 10 am · Room 3', 'Monday, 10 am · Room 6', 'Monday, 9 am · Room 6'],
    evidence: ['Thông báo 1 và 2', 'Thông báo 1 và 3', 'Thông báo 2 và 3'],
    action: 1,
    source: 2,
    why: 'Thông báo 2 đổi phòng. Thông báo 3 chỉ đổi giờ. Cuộc họp diễn ra lúc 10 giờ ở phòng 6.',
    tip: 'Thử viết lại lời mời họp, nêu rõ giờ và phòng mới.',
    example: 'The last message changes…',
  },
  {
    title: 'Trả lời khách hàng',
    lines: [
      'Orders confirmed by 2 pm, including 2 pm, leave the same day.',
      'Orders of more than 10 items need an extra day.',
      'The customer confirmed 10 items at 2 pm today.',
    ],
    prompt: 'Bạn sẽ trả lời khách thế nào?',
    choices: [
      'Your order will ship today.',
      'Your order will ship tomorrow.',
      'Please confirm your order again.',
    ],
    evidence: [
      '14 giờ và 10 món đều hợp lệ.',
      'Đơn từ 10 món cần thêm 1 ngày.',
      'Khách phải xác nhận trước 14 giờ.',
    ],
    action: 0,
    source: 0,
    why: '“Including 2 pm” tính cả 14 giờ. “More than 10” chỉ áp dụng từ 11 món. Đơn này được gửi hôm nay.',
    tip: 'Thử giải thích cho khách điều gì sẽ thay đổi nếu đặt thêm 1 món.',
    example: 'The order meets the deadline because…',
  },
] as const;

type Props = { focus: 'reading' | 'writing' };
export function TransferPractice({ focus }: Props) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(focus === 'reading' ? 0 : 1);
  const [answer, setAnswer] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  const trigger = useRef<HTMLButtonElement>(null);
  const exercise = exercises[index] ?? exercises[0];
  const right = answer === String(exercise.action);
  const supported = reason === String(exercise.source);
  const summary = [
    exercise.title,
    ...exercise.lines,
    exercise.prompt,
    exercise.choices[Number(answer)],
    'Căn cứ đã chọn: ' + exercise.evidence[Number(reason)],
    note.trim(),
  ]
    .filter(Boolean)
    .join('\n');
  function change() {
    setIndex(index === 0 ? 1 : 0);
    setAnswer('');
    setReason('');
    setNote('');
    setChecked(false);
    setCopied('idle');
    trigger.current?.focus();
  }
  return (
    <section className="aw-practice" aria-label="Bài vận dụng">
      <button
        ref={trigger}
        type="button"
        className="aw-practice-trigger"
        aria-expanded={open}
        aria-controls="aw-practice-body"
        onClick={() => setOpen(!open)}
      >
        <span>
          <span className="aw-practice-label">Luyện thêm</span>
          <span>{exercise.title}</span>
        </span>
        <span>
          {open ? 'Thu gọn' : checked ? 'Xem lại' : 'Làm thử'}
          <IconChevronDown aria-hidden size={17} />
        </span>
      </button>
      <div hidden={!open} id="aw-practice-body">
        <div className="aw-practice-body">
          <p className="aw-practice-hint">Không tính điểm. Rời mục Tổng quan sẽ xóa câu trả lời.</p>
          <div className="aw-practice-columns">
            <div>
              <h3 className="aw-trf-section-title">Thông báo</h3>
              <ol lang="en">
                {exercise.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setChecked(true);
              }}
            >
              <fieldset disabled={checked}>
                <legend>{exercise.prompt}</legend>
                {exercise.choices.map((option, i) => (
                  <label key={option}>
                    <input
                      type="radio"
                      name="practice-answer"
                      required
                      value={i}
                      checked={answer === String(i)}
                      onChange={(e) => setAnswer(e.target.value)}
                    />
                    <span lang="en">{option}</span>
                  </label>
                ))}
              </fieldset>
              <label className="aw-practice-field">
                Bạn dựa vào đâu?
                <select
                  required
                  value={reason}
                  disabled={checked}
                  onChange={(e) => setReason(e.target.value)}
                >
                  <option value="">Chọn căn cứ</option>
                  {exercise.evidence.map((v, i) => (
                    <option value={i} key={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="aw-practice-field">
                Giải thích bằng tiếng Anh (tùy chọn)
                <textarea
                  readOnly={checked}
                  rows={2}
                  maxLength={400}
                  value={note}
                  placeholder={exercise.example}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              {!checked && (
                <button className="journey-button button-primary" type="submit">
                  Kiểm tra đáp án
                  <IconArrowRight aria-hidden size={16} />
                </button>
              )}
            </form>
          </div>
          {checked && (
            <div className="aw-practice-outcome">
              <div role="status">
                <h3 className="aw-trf-section-title">
                  {right
                    ? supported
                      ? 'Đúng cả đáp án và căn cứ'
                      : 'Đáp án đúng. Xem lại căn cứ.'
                    : supported
                      ? 'Căn cứ đúng. Xem lại đáp án.'
                      : 'Xem lại thông báo'}
                </h3>
                <p>{exercise.why}</p>
                <p>{note.trim() ? 'Sao chép bài làm để gửi giáo viên góp ý.' : exercise.tip}</p>
              </div>
              <div className="aw-practice-actions">
                <button type="button" className="journey-button button-primary" onClick={change}>
                  Đổi tình huống
                  <IconRefresh aria-hidden size={16} />
                </button>
                <button
                  type="button"
                  className="journey-button button-outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(summary);
                      setCopied('ok');
                    } catch {
                      setCopied('fail');
                    }
                  }}
                >
                  {copied === 'ok' ? (
                    <>
                      <IconCheck aria-hidden size={16} />
                      Đã sao chép
                    </>
                  ) : (
                    'Sao chép bài làm'
                  )}
                </button>
              </div>
              {copied === 'fail' && (
                <p role="alert">
                  Trình duyệt chưa cho phép sao chép. Hãy chọn và sao chép câu trả lời trên trang.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
