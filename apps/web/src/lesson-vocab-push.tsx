import { useId, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import type { PlanGoalOption } from './practice-card-editor';
import {
  Empty,
  Field,
  keepFocusedControlVisible,
  LoadState,
  Notice,
  useFormFocusVisibility,
} from './ui';
import './lesson-workbench.css';

type VocabListResponse = Output<'/api/v1/lessons/{id}/vocab-cards'>;
type VocabCard = VocabListResponse['items'][number];
type PushVocabBody = Input<'/api/v1/lessons/{id}/vocab-cards', 'post'>;
type PushVocabResponse = Output<'/api/v1/lessons/{id}/vocab-cards', 'post', 201>;
type VocabCategory = PushVocabBody['cards'][number]['category'];

const MAX_ROWS = 5;

const CATEGORY_OPTIONS: Array<{ value: VocabCategory; label: string }> = [
  { value: 'vocabulary', label: 'Từ vựng' },
  { value: 'grammar', label: 'Ngữ pháp' },
  { value: 'pronunciation', label: 'Phát âm' },
  { value: 'fluency', label: 'Độ trôi chảy' },
  { value: 'comprehension', label: 'Hiểu nội dung' },
  { value: 'coherence', label: 'Mạch lạc' },
];

const CATEGORY_LABELS: Record<VocabCategory, string> = {
  vocabulary: 'Từ vựng',
  grammar: 'Ngữ pháp',
  pronunciation: 'Phát âm',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc',
};

interface VocabDraftRow {
  key: string;
  prompt_front: string;
  answer_back: string;
  example_sentence: string;
  skill: Skill;
  category: VocabCategory;
  learning_plan_item_id: string;
}

let nextRowCounter = 0;

function createEmptyRow(): VocabDraftRow {
  nextRowCounter += 1;
  return {
    key: `vocab-row-${nextRowCounter}`,
    prompt_front: '',
    answer_back: '',
    example_sentence: '',
    skill: 'speaking',
    category: 'vocabulary',
    learning_plan_item_id: '',
  };
}

export function LessonVocabPushPanel({
  lessonId,
  enrollmentId,
  revision,
  canTeach,
  enrollmentClosed,
  lessonCancelled,
  planGoals = [],
}: {
  lessonId: string;
  enrollmentId: string;
  revision: number;
  canTeach: boolean;
  enrollmentClosed: boolean;
  lessonCancelled: boolean;
  planGoals?: PlanGoalOption[];
}) {
  const titleId = useId();
  const focusVisibility = useFormFocusVisibility();
  const action = useAction();
  const [rows, setRows] = useState<VocabDraftRow[]>(() => [createEmptyRow()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');

  const { result, reload } = useLoad(
    `${lessonId}:vocab-cards:${revision}`,
    (signal) =>
      request<VocabListResponse>(`/lessons/${encodeURIComponent(lessonId)}/vocab-cards`, {
        signal,
      }),
    { retainOnReload: true },
  );

  const items: VocabCard[] = result.state === 'ready' ? (result.data.items ?? []) : [];
  const canEdit = canTeach && !enrollmentClosed && !lessonCancelled;

  function updateRow<K extends keyof VocabDraftRow>(
    rowKey: string,
    field: K,
    value: VocabDraftRow[K],
  ) {
    setRows((prev) => prev.map((row) => (row.key === rowKey ? { ...row, [field]: value } : row)));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canEdit || action.busy) return;
    setNotice('');

    const nextErrors: Record<string, string> = {};
    const cards: PushVocabBody['cards'] = [];

    rows.forEach((row, index) => {
      const promptFront = row.prompt_front.trim();
      const answerBack = row.answer_back.trim();
      const exampleSentence = row.example_sentence.trim();

      if (!promptFront || promptFront.length > 500) {
        nextErrors[`${index}-prompt_front`] = 'Nhập từ hoặc cụm từ (từ 1 đến 500 ký tự).';
      }
      if (!answerBack || answerBack.length > 1000) {
        nextErrors[`${index}-answer_back`] = 'Nhập nghĩa hoặc cách dùng (từ 1 đến 1.000 ký tự).';
      }
      if (exampleSentence.length > 500) {
        nextErrors[`${index}-example_sentence`] = 'Câu ví dụ không được vượt quá 500 ký tự.';
      }

      cards.push({
        prompt_front: promptFront,
        answer_back: answerBack,
        ...(exampleSentence ? { example_sentence: exampleSentence } : {}),
        skill: row.skill,
        category: row.category,
        ...(row.learning_plan_item_id ? { learning_plan_item_id: row.learning_plan_item_id } : {}),
      });
    });

    setErrors(nextErrors);
    const firstErrorKey = Object.keys(nextErrors)[0];
    if (firstErrorKey) {
      const el = document.getElementById(`lesson-vocab-${firstErrorKey}`);
      if (el) {
        el.focus();
        keepFocusedControlVisible(el);
      }
      return;
    }

    void action.run(async () => {
      const response = await action.send<PushVocabResponse>(
        `/lessons/${encodeURIComponent(lessonId)}/vocab-cards`,
        {
          method: 'POST',
          body: { cards },
        },
        true,
      );
      setNotice(
        `Đã lưu ${response.created_count} thẻ vào Sổ ôn tập của học viên${
          response.skipped_duplicate_count > 0
            ? ` (bỏ qua ${response.skipped_duplicate_count} thẻ trùng)`
            : ''
        }.`,
      );
      setRows([createEmptyRow()]);
      setErrors({});
      reload();
    });
  }

  return (
    <section
      className="panel section-gap lesson-vocab-panel"
      aria-labelledby={titleId}
      data-enrollment-id={enrollmentId}
    >
      <div className="panel-heading">
        <div>
          <h2 id={titleId}>Sổ từ vựng buổi học</h2>
          <p className="muted">
            {canTeach
              ? 'Lưu nhanh 1–5 thẻ từ vựng hoặc mẫu câu vào Sổ ôn tập của học viên.'
              : 'Danh sách thẻ từ vựng đã được lưu vào Sổ ôn tập từ buổi học này.'}
          </p>
        </div>
        <span className="pill">{items.length} thẻ</span>
      </div>

      {canTeach && lessonCancelled && (
        <Notice>Buổi học đã bị hủy nên không thể đẩy thêm thẻ từ vựng mới.</Notice>
      )}
      {canTeach && !lessonCancelled && enrollmentClosed && (
        <Notice>Hồ sơ học đã kết thúc nên không thể đẩy thêm thẻ từ vựng mới.</Notice>
      )}

      {notice && <Notice>{notice}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}

      {canEdit && (
        <form className="lesson-vocab-form" noValidate {...focusVisibility} onSubmit={handleSubmit}>
          {rows.map((row, index) => (
            <fieldset className="lesson-fieldset-row" key={row.key}>
              <legend>Thẻ {index + 1}</legend>
              <Field
                id={`lesson-vocab-${index}-prompt_front`}
                label="Từ / cụm từ (Mặt trước)"
                error={errors[`${index}-prompt_front`]}
              >
                <input
                  id={`lesson-vocab-${index}-prompt_front`}
                  type="text"
                  maxLength={500}
                  disabled={action.busy}
                  aria-invalid={Boolean(errors[`${index}-prompt_front`])}
                  value={row.prompt_front}
                  onChange={(event) => updateRow(row.key, 'prompt_front', event.target.value)}
                />
              </Field>
              <Field
                id={`lesson-vocab-${index}-answer_back`}
                label="Nghĩa / cách dùng (Mặt sau)"
                error={errors[`${index}-answer_back`]}
              >
                <input
                  id={`lesson-vocab-${index}-answer_back`}
                  type="text"
                  maxLength={1000}
                  disabled={action.busy}
                  aria-invalid={Boolean(errors[`${index}-answer_back`])}
                  value={row.answer_back}
                  onChange={(event) => updateRow(row.key, 'answer_back', event.target.value)}
                />
              </Field>
              <Field
                id={`lesson-vocab-${index}-example_sentence`}
                label="Câu ví dụ (không bắt buộc)"
                error={errors[`${index}-example_sentence`]}
              >
                <input
                  id={`lesson-vocab-${index}-example_sentence`}
                  type="text"
                  maxLength={500}
                  disabled={action.busy}
                  aria-invalid={Boolean(errors[`${index}-example_sentence`])}
                  value={row.example_sentence}
                  onChange={(event) => updateRow(row.key, 'example_sentence', event.target.value)}
                />
              </Field>
              <div className="form-grid">
                <Field id={`lesson-vocab-${index}-skill`} label="Kỹ năng">
                  <select
                    id={`lesson-vocab-${index}-skill`}
                    disabled={action.busy}
                    value={row.skill}
                    onChange={(event) => updateRow(row.key, 'skill', event.target.value as Skill)}
                  >
                    {assessmentSkills.map((value) => (
                      <option key={value} value={value}>
                        {skillNames[value]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field id={`lesson-vocab-${index}-category`} label="Phân loại">
                  <select
                    id={`lesson-vocab-${index}-category`}
                    disabled={action.busy}
                    value={row.category}
                    onChange={(event) =>
                      updateRow(row.key, 'category', event.target.value as VocabCategory)
                    }
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {planGoals.length > 0 && (
                <Field
                  id={`lesson-vocab-${index}-goal`}
                  label="Gắn với mục tiêu lộ trình (tùy chọn)"
                >
                  <select
                    id={`lesson-vocab-${index}-goal`}
                    disabled={action.busy}
                    value={row.learning_plan_item_id}
                    onChange={(event) =>
                      updateRow(row.key, 'learning_plan_item_id', event.target.value)
                    }
                  >
                    <option value="">Không gắn mục tiêu cụ thể</option>
                    {planGoals.map((goal) => (
                      <option key={goal.id} value={goal.id}>
                        Mục tiêu {goal.sequence_no} ({skillNames[goal.skill]}): {goal.objective}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {rows.length > 1 && (
                <div className="lesson-vocab-row-actions">
                  <button
                    type="button"
                    className="button secondary"
                    disabled={action.busy}
                    onClick={() => {
                      setRows((prev) => prev.filter((item) => item.key !== row.key));
                      setErrors({});
                    }}
                  >
                    Xóa dòng {index + 1}
                  </button>
                </div>
              )}
            </fieldset>
          ))}

          <div className="lesson-vocab-form-actions">
            <button
              type="button"
              className="button secondary"
              disabled={action.busy || rows.length >= MAX_ROWS}
              onClick={() => setRows((prev) => [...prev, createEmptyRow()])}
            >
              + Thêm dòng từ
            </button>
            <button type="submit" className="button primary" disabled={action.busy}>
              {action.busy ? 'Đang lưu thẻ…' : 'Lưu vào Sổ ôn tập của học viên'}
            </button>
          </div>
        </form>
      )}

      <div className="lesson-vocab-pushed">
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : items.length === 0 ? (
          <Empty>Chưa có thẻ từ vựng nào được đẩy từ buổi học này.</Empty>
        ) : (
          <ul className="lesson-structured-list" data-testid="lesson-vocab-pushed-list">
            {items.map((card) => (
              <li key={card.id}>
                <div className="lesson-structured-head">
                  <strong>{card.prompt_front}</strong>
                  <div className="lesson-vocab-badges">
                    <span className="pill">{skillNames[card.skill]}</span>
                    <span className="pill">{CATEGORY_LABELS[card.category]}</span>
                    <span className="pill">Mức ghi nhớ {card.leitner_box}/5</span>
                  </div>
                </div>
                <p>{card.answer_back}</p>
                {card.example_sentence && <p className="muted">Ví dụ: “{card.example_sentence}”</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function StudentLessonVocabList({
  lessonId,
  enrollmentId,
  revision,
}: {
  lessonId: string;
  enrollmentId?: string | undefined;
  revision: number;
}) {
  const titleId = useId();
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;
  const reviewHref = enrollmentId
    ? `/student/on-tap?ho-so=${encodeURIComponent(enrollmentId)}`
    : '/student/on-tap';
  const { result, reload } = useLoad(
    `${lessonId}:student-vocab-cards:${revision}`,
    (signal) =>
      request<VocabListResponse>(`/lessons/${encodeURIComponent(lessonId)}/vocab-cards`, {
        signal,
      }),
    { retainOnReload: true },
  );
  const items: VocabCard[] = result.state === 'ready' ? (result.data.items ?? []) : [];

  return (
    <section className="panel section-gap" aria-labelledby={titleId}>
      <div className="panel-heading">
        <div>
          <h2 id={titleId}>Từ vựng và cấu trúc từ buổi học</h2>
          <p className="muted">Các thẻ giáo viên đã lưu vào Sổ ôn tập của bạn từ buổi học này.</p>
        </div>
        <Link className="button secondary" to={reviewHref} state={{ returnTo }}>
          Mở Sổ ôn tập
        </Link>
      </div>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : items.length === 0 ? (
        <Empty>Chưa có thẻ từ vựng nào được đẩy từ buổi học này.</Empty>
      ) : (
        <ul className="lesson-structured-list" data-testid="student-lesson-vocab-list">
          {items.map((card) => (
            <li key={card.id}>
              <div className="lesson-structured-head">
                <strong>{card.prompt_front}</strong>
                <div className="lesson-vocab-badges">
                  <span className="pill">{skillNames[card.skill]}</span>
                  <span className="pill">{CATEGORY_LABELS[card.category]}</span>
                  <span className="pill">Mức ghi nhớ {card.leitner_box}/5</span>
                </div>
              </div>
              <p>{card.answer_back}</p>
              {card.example_sentence && <p className="muted">Ví dụ: “{card.example_sentence}”</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
