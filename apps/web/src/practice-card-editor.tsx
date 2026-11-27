import { useRef, useState } from 'react';
import { useAction } from './api';
import type { Input, Output } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { errorMessage } from './copy';
import { Field, Modal, Notice, useFormFocusVisibility } from './ui';

type ReviewCard = Output<'/api/v1/ai-practice/review-cards'>['items'][number];
type CreateCardBody = Input<'/api/v1/ai-practice/review-cards', 'post'>;
type PatchCardBody = Input<'/api/v1/ai-practice/review-cards/{id}', 'patch'>;
type MutationResponse = Output<'/api/v1/ai-practice/review-cards', 'post', 201>;
type CardCategory = CreateCardBody['category'];

export interface PlanGoalOption {
  id: string;
  sequence_no: number;
  skill: Skill;
  objective: string;
}

export interface CardEditorInitial {
  skill?: Skill;
  category?: CardCategory;
  prompt_front?: string;
  answer_back?: string;
  example_sentence?: string | null;
  learning_plan_item_id?: string | null;
}

const CATEGORY_OPTIONS: Array<{ value: CardCategory; label: string }> = [
  { value: 'vocabulary', label: 'Từ vựng' },
  { value: 'grammar', label: 'Ngữ pháp' },
  { value: 'pronunciation', label: 'Phát âm' },
  { value: 'fluency', label: 'Độ trôi chảy' },
  { value: 'comprehension', label: 'Hiểu nội dung' },
  { value: 'coherence', label: 'Mạch lạc' },
];

export function PracticeCardEditor({
  enrollmentId,
  editingCard,
  initial,
  planGoals = [],
  onClose,
  onSaved,
}: {
  enrollmentId: string;
  editingCard?: ReviewCard | undefined;
  initial?: CardEditorInitial | undefined;
  planGoals?: readonly PlanGoalOption[];
  onClose: () => void;
  onSaved: (res: MutationResponse) => void;
}) {
  const isEditing = Boolean(editingCard);
  const isSyncedCard = Boolean(editingCard && editingCard.source_type !== 'learner_saved');
  const action = useAction();
  const visibility = useFormFocusVisibility();
  const formRef = useRef<HTMLFormElement>(null);

  const [promptFront, setPromptFront] = useState(
    editingCard?.prompt_front ?? initial?.prompt_front ?? '',
  );
  const [answerBack, setAnswerBack] = useState(
    editingCard?.answer_back ?? initial?.answer_back ?? '',
  );
  const [exampleSentence, setExampleSentence] = useState(
    editingCard?.example_sentence ?? initial?.example_sentence ?? '',
  );
  const [skill, setSkill] = useState<Skill>(editingCard?.skill ?? initial?.skill ?? 'speaking');
  const [category, setCategory] = useState<CardCategory>(
    editingCard?.category ?? initial?.category ?? 'vocabulary',
  );
  const [goalId, setGoalId] = useState<string>(
    editingCard?.learning_plan_item_id ?? initial?.learning_plan_item_id ?? '',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!isSyncedCard) {
      const frontTrimmed = promptFront.trim();
      const backTrimmed = answerBack.trim();
      const exampleTrimmed = exampleSentence.trim();
      if (!frontTrimmed || frontTrimmed.length > 500) {
        next.prompt_front = 'Nhập từ, cụm từ hoặc lỗi cần nhớ (từ 1 đến 500 ký tự).';
      }
      if (!backTrimmed || backTrimmed.length > 1000) {
        next.answer_back = 'Nhập nghĩa hoặc cách diễn đạt đúng (từ 1 đến 1.000 ký tự).';
      }
      if (exampleTrimmed.length > 500) {
        next.example_sentence = 'Câu ví dụ không được vượt quá 500 ký tự.';
      }
    }
    setErrors(next);
    const firstKey = Object.keys(next)[0];
    if (firstKey) {
      document.getElementById(`card-editor-${firstKey}`)?.focus();
      return false;
    }
    return true;
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (action.busy || !validate()) return;

    void action.run(
      async () => {
        if (editingCard) {
          const nextExample = exampleSentence.trim() || null;
          const nextGoal = goalId || null;
          const body: PatchCardBody = isSyncedCard
            ? {
                version: editingCard.version ?? 1,
                learning_plan_item_id: nextGoal,
              }
            : {
                version: editingCard.version ?? 1,
                prompt_front: promptFront.trim(),
                answer_back: answerBack.trim(),
                example_sentence: nextExample,
                skill,
                category,
                learning_plan_item_id: nextGoal,
              };
          const res = await action.send<MutationResponse>(
            `/ai-practice/review-cards/${editingCard.id}`,
            { method: 'PATCH', body },
          );
          onSaved(res);
          return;
        }

        const createBody: CreateCardBody = {
          enrollment_id: enrollmentId,
          skill,
          category,
          prompt_front: promptFront.trim(),
          answer_back: answerBack.trim(),
          ...(exampleSentence.trim() ? { example_sentence: exampleSentence.trim() } : {}),
          ...(goalId ? { learning_plan_item_id: goalId } : {}),
        };
        const res = await action.send<MutationResponse>(
          '/ai-practice/review-cards',
          { method: 'POST', body: createBody },
          true,
        );
        onSaved(res);
      },
      (caught) => errorMessage(caught),
    );
  }

  return (
    <Modal
      title={isEditing ? 'Chỉnh sửa thẻ từ vựng' : 'Thêm thẻ vào sổ từ'}
      initialFocusId={isSyncedCard ? 'card-editor-goal' : 'card-editor-prompt_front'}
      busy={action.busy}
      close={onClose}
    >
      <form
        ref={formRef}
        className="record-modal-form"
        noValidate
        {...visibility}
        onSubmit={handleSubmit}
      >
        {action.error && <Notice error>{action.error}</Notice>}

        <Field
          id="card-editor-prompt_front"
          label="Mặt trước (Từ / cụm từ / lỗi cần nhớ)"
          error={errors.prompt_front}
        >
          <textarea
            id="card-editor-prompt_front"
            rows={2}
            maxLength={500}
            disabled={action.busy || isSyncedCard}
            value={promptFront}
            onChange={(event) => setPromptFront(event.target.value)}
          />
        </Field>

        <Field
          id="card-editor-answer_back"
          label="Mặt sau (Nghĩa / diễn đạt chuẩn & giải thích)"
          error={errors.answer_back}
        >
          <textarea
            id="card-editor-answer_back"
            rows={3}
            maxLength={1000}
            disabled={action.busy || isSyncedCard}
            value={answerBack}
            onChange={(event) => setAnswerBack(event.target.value)}
          />
        </Field>

        <Field
          id="card-editor-example_sentence"
          label="Câu ví dụ chuẩn (tùy chọn)"
          help="Giúp tạo bài tập điền từ (cloze) và phát âm mẫu."
          error={errors.example_sentence}
        >
          <input
            id="card-editor-example_sentence"
            type="text"
            maxLength={500}
            disabled={action.busy || isSyncedCard}
            value={exampleSentence}
            onChange={(event) => setExampleSentence(event.target.value)}
          />
        </Field>

        <div className="form-grid">
          <Field id="card-editor-skill" label="Kỹ năng">
            <select
              id="card-editor-skill"
              disabled={action.busy || isSyncedCard}
              value={skill}
              onChange={(event) => setSkill(event.target.value as Skill)}
            >
              {assessmentSkills.map((value) => (
                <option key={value} value={value}>
                  {skillNames[value]}
                </option>
              ))}
            </select>
          </Field>

          <Field id="card-editor-category" label="Phân loại">
            <select
              id="card-editor-category"
              disabled={action.busy || isSyncedCard}
              value={category}
              onChange={(event) => setCategory(event.target.value as CardCategory)}
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {(planGoals.length > 0 || goalId) && (
          <Field id="card-editor-goal" label="Gắn với mục tiêu lộ trình (tùy chọn)">
            <select
              id="card-editor-goal"
              disabled={action.busy}
              value={goalId}
              onChange={(event) => setGoalId(event.target.value)}
            >
              <option value="">Không gắn mục tiêu cụ thể</option>
              {goalId && !planGoals.some((goal) => goal.id === goalId) && (
                <option value={goalId}>Mục tiêu lộ trình đang gắn</option>
              )}
              {planGoals.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  Mục tiêu {goal.sequence_no} ({skillNames[goal.skill]}): {goal.objective}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={action.busy}
            onClick={onClose}
          >
            Hủy
          </button>
          <button type="submit" className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang lưu…' : isEditing ? 'Lưu thay đổi' : 'Lưu vào sổ từ'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
