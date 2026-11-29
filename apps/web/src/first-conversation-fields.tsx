import { useRef } from 'react';
import type {
  ConversationCapacity,
  ConversationBarrier,
  ConversationDeadline,
  ConversationGoal,
  ConversationGuidance,
  ConversationScenario,
} from './first-conversation-data';

export const conversationGoals: Record<ConversationGoal, { label: string; question: string }> = {
  work: { label: 'Công việc', question: 'Bạn muốn luyện tình huống công việc nào trước?' },
  communication: {
    label: 'Giao tiếp hằng ngày',
    question: 'Bạn muốn tự tin hơn trong cuộc trò chuyện nào?',
  },
  study: { label: 'Học tập', question: 'Tiếng Anh có thể giúp bạn trong việc học nào?' },
  ielts: { label: 'Luyện IELTS', question: 'Bạn muốn luyện kỹ năng IELTS nào trước?' },
  travel: { label: 'Du lịch', question: 'Bạn muốn tự xử lý tình huống nào khi đi du lịch?' },
  explore: { label: 'Mình chưa rõ', question: 'Có lúc nào bạn từng muốn dùng tiếng Anh không?' },
};

const goals = Object.entries(conversationGoals) as [ConversationGoal, { label: string }][];
const days = Array.from({ length: 8 }, (_, index) => index);
const bands = Array.from({ length: 17 }, (_, index) => 1 + index / 2);
const minutes = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];

export const deadlineLabels: Record<ConversationDeadline, string> = {
  week: 'Trong 7 ngày tới',
  month: 'Trong tháng tới',
  later: 'Sau tháng tới',
  no_deadline: 'Chưa có mốc cụ thể',
};

export const barrierLabels: Record<ConversationBarrier, string> = {
  finding_words: 'Biết ý nhưng khó tìm từ',
  confidence: 'Ngại nói hoặc sợ nói sai',
  listening: 'Khó nghe kịp người khác',
  organizing: 'Khó sắp xếp ý cho rõ',
  unsure: 'Mình chưa rõ',
};

export function ContextFields<T extends string>({
  name,
  legend,
  labels,
  value,
  onChange,
  busy,
}: {
  name: string;
  legend: string;
  labels: Record<T, string>;
  value: T | null | undefined;
  onChange: (value: T | null) => void;
  busy: boolean;
}) {
  return (
    <fieldset
      disabled={busy}
      className="first-conversation-choices first-conversation-choices-grid"
    >
      <legend className="sr-only">{legend}</legend>
      {(Object.entries(labels) as [T, string][]).map(([id, label]) => (
        <label key={id}>
          <input type="radio" name={name} checked={value === id} onChange={() => onChange(id)} />
          {label}
        </label>
      ))}
      <label>
        <input type="radio" name={name} checked={value === null} onChange={() => onChange(null)} />
        Bỏ qua câu này
      </label>
    </fieldset>
  );
}

export function GoalFields({
  value,
  onChange,
  targetBand,
  onBandChange,
  busy,
}: {
  value: ConversationGoal | undefined;
  onChange: (value: ConversationGoal) => void;
  targetBand: number | undefined;
  onBandChange: (value: number | undefined) => void;
  busy: boolean;
}) {
  return (
    <>
      <fieldset
        disabled={busy}
        className="first-conversation-choices first-conversation-choices-grid"
      >
        <legend className="sr-only">Mục tiêu học tiếng Anh</legend>
        {goals.map(([id, { label }]) => (
          <label key={id}>
            <input
              type="radio"
              name="goal"
              value={id}
              checked={value === id}
              onChange={() => onChange(id)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {value === 'ielts' && (
        <label className="grid gap-2">
          <span>Band IELTS mục tiêu (không bắt buộc)</span>
          <select
            disabled={busy}
            value={targetBand ?? ''}
            onChange={(event) =>
              onBandChange(event.target.value ? Number(event.target.value) : undefined)
            }
            className="w-full max-w-56 rounded border bg-background p-2"
          >
            <option value="">Chưa rõ</option>
            {bands.map((band) => (
              <option key={band} value={band}>
                {band.toFixed(1)}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

export function ScenarioFields({
  guidance,
  choice,
  onChoice,
  note,
  onNote,
  fromRegistration,
  busy,
}: {
  guidance: ConversationGuidance | null;
  choice: ConversationScenario | null | undefined;
  onChoice: (choice: ConversationScenario | null) => void;
  note: string;
  onNote: (note: string) => void;
  fromRegistration: boolean;
  busy: boolean;
}) {
  const choicesRef = useRef<HTMLFieldSetElement>(null);
  const suggestion =
    choice === undefined
      ? guidance?.scenarios.find((option) => option.id === guidance.suggested)
      : undefined;
  const selected = guidance?.scenarios.find((option) => option.id === choice);
  const sample = selected?.sample ?? suggestion?.sample ?? guidance?.sample;
  return (
    <div className="first-conversation-form">
      {suggestion && (
        <div className="first-conversation-suggestion">
          <p>
            Từ ghi chú của bạn, <strong>{suggestion.label}</strong> có vẻ phù hợp.
          </p>
          <button
            type="button"
            className="link-button"
            disabled={busy}
            onClick={() => {
              choicesRef.current
                ?.querySelector<HTMLInputElement>('input[value="' + suggestion.id + '"]')
                ?.focus();
              onChoice(suggestion.id);
            }}
          >
            Chọn {suggestion.label.toLocaleLowerCase('vi')}
          </button>
        </div>
      )}
      {sample && (
        <div className="first-conversation-tip" aria-live="polite" aria-atomic="true">
          <p className="first-conversation-tip-label">Câu có thể dùng ngay</p>
          <p className="first-conversation-tip-phrase" lang="en">
            {sample.english}
          </p>
          <p>{sample.vietnamese}</p>
        </div>
      )}
      {!!guidance?.scenarios.length && (
        <fieldset
          ref={choicesRef}
          disabled={busy}
          className="first-conversation-choices first-conversation-choices-grid"
        >
          <legend className="sr-only">Tình huống muốn luyện</legend>
          {guidance.scenarios.map((option) => (
            <label key={option.id}>
              <input
                type="radio"
                name="scenario-choice"
                value={option.id}
                checked={choice === option.id}
                onChange={() => onChoice(option.id)}
              />
              {option.label}
            </label>
          ))}
          <label>
            <input
              type="radio"
              name="scenario-choice"
              checked={choice === 'other'}
              onChange={() => onChoice('other')}
            />
            Tình huống khác
          </label>
          <label>
            <input
              type="radio"
              name="scenario-choice"
              checked={choice === null}
              onChange={() => onChoice(null)}
            />
            Chưa chọn tình huống
          </label>
        </fieldset>
      )}
      <label className="first-conversation-field">
        <span>Ghi chú tình huống (không bắt buộc)</span>
        <textarea
          value={note}
          onChange={(event) => onNote(event.target.value)}
          aria-describedby="first-conversation-scenario-hint"
          maxLength={2000}
          rows={2}
          disabled={busy}
        />
      </label>
      <p id="first-conversation-scenario-hint" className="first-conversation-field-hint">
        {fromRegistration
          ? 'Ghi chú lấy từ form đăng ký. Bạn có thể sửa hoặc xóa.'
          : 'Bạn có thể mô tả việc cụ thể, ví dụ trình bày kết quả dự án trong 5 phút.'}
      </p>
    </div>
  );
}

export function CapacityFields({
  value,
  onChange,
  busy,
}: {
  value: ConversationCapacity | undefined;
  onChange: (value: ConversationCapacity) => void;
  busy: boolean;
}) {
  return (
    <div className="first-conversation-form">
      <fieldset disabled={busy} className="first-conversation-choices">
        <legend className="sr-only">Quỹ thời gian tự học</legend>
        <label>
          <input
            type="radio"
            name="capacity"
            checked={value?.mode === 'known'}
            onChange={() => onChange({ mode: 'known', days: null, minutes: null })}
          />
          Mình biết thời gian rảnh
        </label>
        <label>
          <input
            type="radio"
            name="capacity"
            checked={value?.mode === 'unknown'}
            onChange={() => onChange({ mode: 'unknown' })}
          />
          Mình chưa biết thời gian
        </label>
      </fieldset>
      {value?.mode === 'known' && (
        <div className="first-conversation-capacity">
          <label className="first-conversation-field">
            <span>Số ngày mỗi tuần</span>
            <select
              value={value.days ?? ''}
              disabled={busy}
              onChange={(event) =>
                onChange({
                  ...value,
                  days: event.target.value === '' ? null : Number(event.target.value),
                })
              }
            >
              <option value="">Chọn số ngày</option>
              {days.map((day) => (
                <option key={day} value={day}>
                  {day} ngày
                </option>
              ))}
            </select>
          </label>
          <label className="first-conversation-field">
            <span>Số phút mỗi ngày</span>
            <select
              value={value.minutes ?? ''}
              disabled={busy}
              onChange={(event) =>
                onChange({
                  ...value,
                  minutes: event.target.value === '' ? null : Number(event.target.value),
                })
              }
            >
              <option value="">Chọn số phút</option>
              {minutes.map((minute) => (
                <option key={minute} value={minute}>
                  {minute} phút
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
