import { useEffect, useState } from 'react';
import { IconArchive, IconEdit, IconPlus, IconRefresh, IconSearch } from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from './api';
import type { Output } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { usePageCursor } from './cursor-history';
import { errorMessage } from './copy';
import { fullDay } from './dates';
import { PracticeActiveRecall } from './practice-recall-panel';
import type { RecallMode } from './practice-active-recall';
import { PracticeCardEditor } from './practice-card-editor';
import type { PlanGoalOption } from './practice-card-editor';
import { Empty, Field, LoadState, Notice, PageControls } from './ui';

type ReviewCardListResponse = Output<'/api/v1/ai-practice/review-cards'>;
type ReviewCard = ReviewCardListResponse['items'][number];
type ReviewCardDecisionResponse = Output<
  '/api/v1/ai-practice/review-cards/{id}/reviews',
  'post',
  200
>;
type ReviewCardMutationResponse = Output<'/api/v1/ai-practice/review-cards', 'post', 201>;
type Rating = 'again' | 'hard' | 'good' | 'easy';

const SOURCE_LABELS: Record<ReviewCard['source_type'], string> = {
  lesson_error: 'Lỗi buổi học',
  lesson_takeaway: 'Cụm từ buổi học',
  ai_practice_error: 'Lỗi tự luyện AI',
  learner_saved: 'Tự lưu',
  teacher_pushed: 'Giảng viên gửi',
};

const CATEGORY_LABELS: Record<ReviewCard['category'], string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc',
};

export function PracticeReviewDeck({
  enrollmentId,
  onReviewed,
  initialDueOnly = false,
  initialGoalId = '',
  planGoals = [],
  canMutate = true,
}: {
  enrollmentId: string;
  onReviewed?: (() => void) | undefined;
  initialDueOnly?: boolean;
  initialGoalId?: string | undefined;
  planGoals?: readonly PlanGoalOption[];
  canMutate?: boolean;
}) {
  const [dueOnly, setDueOnly] = useState(initialDueOnly);
  const [skill, setSkill] = useState<Skill | ''>('');
  const [status, setStatus] = useState<ReviewCard['status'] | ''>('');
  const [sourceType, setSourceType] = useState<ReviewCard['source_type'] | ''>('');
  const [goalId, setGoalId] = useState<string>(initialGoalId);
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const pages = usePageCursor();
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [lastFeedback, setLastFeedback] = useState('');
  const [editorState, setEditorState] = useState<{ open: boolean; card?: ReviewCard }>({
    open: false,
  });
  const reviewAction = useAction();

  useEffect(() => {
    setDueOnly(initialDueOnly);
    pages.reset();
  }, [initialDueOnly]);

  useEffect(() => {
    setGoalId(initialGoalId);
    pages.reset();
  }, [initialGoalId]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === searchQuery) return;
    const handle = window.setTimeout(() => {
      setSearchQuery(trimmed);
      pages.reset();
    }, 250);
    return () => window.clearTimeout(handle);
  }, [searchInput, searchQuery]);

  const path = listPath('/ai-practice/review-cards', {
    enrollment_id: enrollmentId,
    limit: '20',
    due_only: dueOnly ? 'true' : undefined,
    skill: skill || undefined,
    status: status || undefined,
    source_type: sourceType || undefined,
    learning_plan_item_id: goalId || undefined,
    q: searchQuery || undefined,
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) =>
    request<ReviewCardListResponse>(path, { signal }),
  );
  const nextCursor = result.state === 'ready' ? result.data.next_cursor : null;

  function toggleReveal(cardId: string) {
    setRevealedIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  }

  function revealCard(cardId: string) {
    setRevealedIds((prev) => (prev[cardId] ? prev : { ...prev, [cardId]: true }));
  }

  function submitReview(card: ReviewCard, rating: Rating, recallMode: RecallMode) {
    setLastFeedback('');
    void reviewAction.run(
      async () => {
        const res = await reviewAction.send<ReviewCardDecisionResponse>(
          `/ai-practice/review-cards/${card.id}/reviews`,
          {
            method: 'POST',
            body: { rating, recall_mode: recallMode },
          },
          true,
        );
        setLastFeedback(
          res.card.status === 'mastered'
            ? 'Đã hoàn tất thẻ ở Hộp 5 (Thành thạo)!'
            : `Đã cập nhật thẻ: Hộp ${res.previous_box} → Hộp ${res.next_box} (ôn lại sau ${res.interval_days} ngày).`,
        );
        reload();
        onReviewed?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleArchiveToggle(card: ReviewCard) {
    setLastFeedback('');
    const nextStatus = card.status === 'archived' ? 'active' : 'archived';
    void reviewAction.run(
      async () => {
        await reviewAction.send<ReviewCardMutationResponse>(
          `/ai-practice/review-cards/${card.id}`,
          {
            method: 'PATCH',
            body: {
              status: nextStatus,
              version: card.version ?? 1,
            },
          },
        );
        setLastFeedback(
          nextStatus === 'archived'
            ? 'Đã lưu trữ thẻ khỏi hàng đợi ôn tập.'
            : 'Đã khôi phục thẻ về hàng đợi ôn tập hôm nay.',
        );
        reload();
        onReviewed?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleSearchSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed !== searchQuery) {
      setSearchQuery(trimmed);
      pages.reset();
    }
  }

  const hasFilters = Boolean(skill || status || sourceType || goalId || searchQuery);

  return (
    <section
      className="panel practice-jump-target"
      id="practice-review-deck"
      tabIndex={-1}
      aria-label="Bộ thẻ ôn tập Leitner"
      data-testid="practice-review-deck"
    >
      <div className="panel-heading">
        <h2>Thẻ ôn tập Leitner &amp; Sổ từ</h2>
        <div className="practice-badge-row">
          {canMutate && (
            <button
              type="button"
              className="button primary"
              onClick={() => setEditorState({ open: true })}
            >
              <IconPlus size={16} aria-hidden="true" />
              <span>Thêm thẻ từ vựng</span>
            </button>
          )}
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              setDueOnly((prev) => !prev);
              pages.reset();
            }}
          >
            <span>{dueOnly ? 'Hiện tất cả thẻ' : 'Chỉ thẻ đến hạn'}</span>
          </button>
          <button type="button" className="button secondary" onClick={reload}>
            <IconRefresh size={16} aria-hidden="true" />
            <span>Đồng bộ thẻ</span>
          </button>
        </div>
      </div>

      <form className="deck-filter-grid" onSubmit={handleSearchSubmit}>
        <Field id="deck-search" label="Tìm trong sổ từ">
          <div className="recall-input-row">
            <input
              id="deck-search"
              type="search"
              maxLength={120}
              placeholder="Tìm từ, cụm từ hoặc câu ví dụ…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
            <button type="submit" className="button secondary" aria-label="Tìm kiếm thẻ">
              <IconSearch size={16} aria-hidden="true" />
              <span>Tìm</span>
            </button>
          </div>
        </Field>

        <Field id="deck-skill" label="Kỹ năng của thẻ">
          <select
            id="deck-skill"
            value={skill}
            onChange={(event) => {
              setSkill(event.target.value as Skill | '');
              pages.reset();
            }}
          >
            <option value="">Tất cả kỹ năng</option>
            {assessmentSkills.map((value) => (
              <option key={value} value={value}>
                {skillNames[value]}
              </option>
            ))}
          </select>
        </Field>

        <Field id="deck-source" label="Nguồn thẻ">
          <select
            id="deck-source"
            value={sourceType}
            onChange={(event) => {
              setSourceType(event.target.value as ReviewCard['source_type'] | '');
              pages.reset();
            }}
          >
            <option value="">Tất cả nguồn</option>
            <option value="learner_saved">Tự lưu</option>
            <option value="lesson_error">Lỗi buổi học</option>
            <option value="lesson_takeaway">Cụm từ buổi học</option>
            <option value="ai_practice_error">Lỗi tự luyện AI</option>
            <option value="teacher_pushed">Giảng viên gửi</option>
          </select>
        </Field>

        <Field id="deck-status" label="Trạng thái thẻ">
          <select
            id="deck-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as ReviewCard['status'] | '');
              pages.reset();
            }}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="active">Đang ôn tập</option>
            <option value="mastered">Thành thạo</option>
            <option value="archived">Đã lưu trữ</option>
          </select>
        </Field>

        {(planGoals.length > 0 || goalId) && (
          <Field id="deck-goal" label="Mục tiêu lộ trình">
            <select
              id="deck-goal"
              value={goalId}
              onChange={(event) => {
                setGoalId(event.target.value);
                pages.reset();
              }}
            >
              <option value="">Tất cả mục tiêu</option>
              {planGoals.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  Mục tiêu {goal.sequence_no} ({skillNames[goal.skill]}): {goal.objective}
                </option>
              ))}
            </select>
          </Field>
        )}
      </form>

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <div className="practice-stats-strip" data-testid="leitner-box-summary">
            <div className="practice-stat-card">
              <span className="practice-stat-label">Đến hạn hôm nay</span>
              <span className="practice-stat-value">{result.data.summary.due_count} thẻ</span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Hộp 1 · Ôn ngay</span>
              <span className="practice-stat-value">
                {result.data.summary.box_counts.box_1} thẻ
              </span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Hộp 2–4 · Đang củng cố</span>
              <span className="practice-stat-value">
                {result.data.summary.box_counts.box_2 +
                  result.data.summary.box_counts.box_3 +
                  result.data.summary.box_counts.box_4}{' '}
                thẻ
              </span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Hộp 5 · Thành thạo</span>
              <span className="practice-stat-value">
                {result.data.summary.box_counts.box_5} thẻ · {result.data.summary.mastered_count}/
                {result.data.summary.box_counts.box_1 +
                  result.data.summary.box_counts.box_2 +
                  result.data.summary.box_counts.box_3 +
                  result.data.summary.box_counts.box_4 +
                  result.data.summary.box_counts.box_5}{' '}
                đã thuộc
              </span>
            </div>
          </div>

          {lastFeedback && <Notice>{lastFeedback}</Notice>}
          {reviewAction.error && <Notice error>{reviewAction.error}</Notice>}

          {result.data.items.length === 0 ? (
            <Empty>
              {pages.cursor
                ? 'Không còn thẻ ở trang này. Quay lại trang trước để xem các thẻ khác.'
                : hasFilters
                  ? 'Không có thẻ khớp với bộ lọc.'
                  : dueOnly
                    ? 'Chưa có thẻ đến hạn hôm nay.'
                    : 'Chưa có thẻ ôn tập. Thẻ được tạo từ lỗi trong buổi học, từ vựng cần nhớ và bài tự luyện.'}
            </Empty>
          ) : (
            <div className="practice-rec-grid">
              {result.data.items.map((card) => {
                const isRevealed = Boolean(revealedIds[card.id]);
                const linkedGoal = card.learning_plan_item_id
                  ? planGoals.find((g) => g.id === card.learning_plan_item_id)
                  : undefined;

                return (
                  <article
                    key={card.id}
                    className="practice-rec-card"
                    data-testid="leitner-review-card"
                  >
                    <div className="practice-writing-layout">
                      <div className="practice-rec-badges">
                        <span className="pill">{skillNames[card.skill]}</span>
                        <span className="pill">{CATEGORY_LABELS[card.category]}</span>
                        <span className="pill">{SOURCE_LABELS[card.source_type]}</span>
                        {linkedGoal && (
                          <span className="pill">Mục tiêu {linkedGoal.sequence_no}</span>
                        )}
                        <span
                          className={
                            'pill ' +
                            (card.status === 'mastered' ? 'positive' : card.is_due ? 'pending' : '')
                          }
                        >
                          Hộp {card.leitner_box}/5 ·{' '}
                          {card.status === 'mastered'
                            ? 'Thành thạo'
                            : card.status === 'archived'
                              ? 'Đã lưu trữ'
                              : card.is_due
                                ? 'Đến hạn'
                                : `Hẹn ${fullDay(card.due_at)}`}
                        </span>
                      </div>

                      <div>
                        <strong style={{ display: 'block', marginBottom: 4 }}>
                          Mặt trước (Câu hỏi / Lỗi cần sửa):
                        </strong>
                        <p style={{ margin: 0 }}>{card.prompt_front}</p>
                      </div>

                      {isRevealed && (
                        <div
                          className="practice-question-explanation"
                          data-testid="leitner-card-back"
                        >
                          <strong style={{ display: 'block', marginBottom: 4 }}>
                            Đáp án &amp; giải thích:
                          </strong>
                          <p style={{ margin: 0 }}>{card.answer_back}</p>
                          {card.example_sentence && (
                            <p className="muted" style={{ margin: '6px 0 0' }}>
                              Ví dụ chuẩn: “{card.example_sentence}”
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <PracticeActiveRecall
                      card={card}
                      isRevealed={isRevealed}
                      busy={reviewAction.busy}
                      onToggleReveal={() => toggleReveal(card.id)}
                      onReveal={() => revealCard(card.id)}
                      onRate={(rating, recallMode) => submitReview(card, rating, recallMode)}
                    />

                    {canMutate && (
                      <div className="deck-card-manage-row">
                        {card.source_type === 'learner_saved' && (
                          <button
                            type="button"
                            className="button secondary"
                            disabled={reviewAction.busy}
                            onClick={() => setEditorState({ open: true, card })}
                          >
                            <IconEdit size={16} aria-hidden="true" />
                            <span>Sửa thẻ</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="button secondary"
                          disabled={reviewAction.busy}
                          onClick={() => handleArchiveToggle(card)}
                        >
                          <IconArchive size={16} aria-hidden="true" />
                          <span>{card.status === 'archived' ? 'Khôi phục' : 'Lưu trữ'}</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <PageControls
        label="Trang bộ thẻ ôn tập"
        previous={pages.previous}
        next={nextCursor ? () => pages.next(nextCursor) : undefined}
      />

      {editorState.open && (
        <PracticeCardEditor
          enrollmentId={enrollmentId}
          editingCard={editorState.card}
          initial={goalId ? { learning_plan_item_id: goalId } : undefined}
          planGoals={planGoals}
          onClose={() => setEditorState({ open: false })}
          onSaved={() => {
            setLastFeedback(
              editorState.card ? 'Đã cập nhật thẻ từ vựng.' : 'Đã lưu thẻ mới vào sổ từ.',
            );
            setEditorState({ open: false });
            reload();
            onReviewed?.();
          }}
        />
      )}
    </section>
  );
}
