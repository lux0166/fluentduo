import { useState } from 'react';
import { IconCards, IconCheck, IconRefresh } from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from './api';
import type { Output } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { usePageCursor } from './cursor-history';
import { errorMessage } from './copy';
import { fullDay } from './dates';
import { Empty, Field, LoadState, Notice, PageControls } from './ui';

type ReviewCardListResponse = Output<'/api/v1/ai-practice/review-cards'>;
type ReviewCard = ReviewCardListResponse['items'][number];
type ReviewCardDecisionResponse = Output<
  '/api/v1/ai-practice/review-cards/{id}/reviews',
  'post',
  200
>;
type Rating = 'again' | 'hard' | 'good' | 'easy';

const SOURCE_LABELS: Record<ReviewCard['source_type'], string> = {
  lesson_error: 'Lỗi buổi học',
  lesson_takeaway: 'Cụm từ buổi học',
  ai_practice_error: 'Lỗi tự luyện AI',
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
}: {
  enrollmentId: string;
  onReviewed?: () => void;
}) {
  const [dueOnly, setDueOnly] = useState(false);
  const [skill, setSkill] = useState<Skill | ''>('');
  const [status, setStatus] = useState<ReviewCard['status'] | ''>('');
  const pages = usePageCursor();
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [lastFeedback, setLastFeedback] = useState('');
  const reviewAction = useAction();

  const path = listPath('/ai-practice/review-cards', {
    enrollment_id: enrollmentId,
    limit: '20',
    due_only: dueOnly ? 'true' : undefined,
    skill: skill || undefined,
    status: status || undefined,
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) =>
    request<ReviewCardListResponse>(path, { signal }),
  );
  const nextCursor = result.state === 'ready' ? result.data.next_cursor : null;

  function toggleReveal(cardId: string) {
    setRevealedIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  }

  function submitReview(card: ReviewCard, rating: Rating) {
    setLastFeedback('');
    void reviewAction.run(
      async () => {
        const res = await reviewAction.send<ReviewCardDecisionResponse>(
          `/ai-practice/review-cards/${card.id}/reviews`,
          {
            method: 'POST',
            body: { rating },
          },
          true,
        );
        setLastFeedback(
          res.card.status === 'mastered'
            ? `Đã hoàn tất thẻ ở Hộp 5 (Thành thạo)!`
            : `Đã cập nhật thẻ: Hộp ${res.previous_box} → Hộp ${res.next_box} (ôn lại sau ${res.interval_days} ngày).`,
        );
        reload();
        onReviewed?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  return (
    <section
      className="panel practice-jump-target"
      id="practice-review-deck"
      tabIndex={-1}
      aria-label="Bộ thẻ ôn tập Leitner"
      data-testid="practice-review-deck"
    >
      <div className="panel-heading">
        <h2>Thẻ ôn tập Leitner</h2>
        <div className="practice-badge-row">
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
      <div className="form-grid">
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
      </div>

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
                : skill || status
                  ? 'Không có thẻ khớp với bộ lọc.'
                  : dueOnly
                    ? 'Chưa có thẻ đến hạn hôm nay.'
                    : 'Chưa có thẻ ôn tập. Thẻ được tạo từ lỗi trong buổi học, từ vựng cần nhớ và bài tự luyện.'}
            </Empty>
          ) : (
            <div className="practice-rec-grid">
              {result.data.items.map((card) => {
                const isRevealed = Boolean(revealedIds[card.id]);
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
                        <span
                          className={
                            'pill ' +
                            (card.status === 'mastered' ? 'positive' : card.is_due ? 'pending' : '')
                          }
                        >
                          Hộp {card.leitner_box}/5 ·{' '}
                          {card.status === 'mastered'
                            ? 'Thành thạo'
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

                    <div className="practice-writing-layout">
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => toggleReveal(card.id)}
                      >
                        <IconCards size={16} aria-hidden="true" />
                        <span>{isRevealed ? 'Ẩn đáp án' : 'Lật xem đáp án'}</span>
                      </button>

                      {isRevealed && card.status !== 'archived' && (
                        <div
                          className="practice-leitner-actions"
                          role="group"
                          aria-label="Đánh giá mức độ ghi nhớ thẻ"
                        >
                          <button
                            type="button"
                            className="button secondary"
                            disabled={reviewAction.busy}
                            onClick={() => submitReview(card, 'again')}
                          >
                            Chưa nhớ (Về hộp 1)
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            disabled={reviewAction.busy}
                            onClick={() => submitReview(card, 'hard')}
                          >
                            Cần ôn lại (+1 ngày)
                          </button>
                          <button
                            type="button"
                            className="button primary"
                            disabled={reviewAction.busy}
                            onClick={() => submitReview(card, 'good')}
                          >
                            <IconCheck size={16} aria-hidden="true" />
                            <span>Đã nhớ (Tăng hộp)</span>
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            disabled={reviewAction.busy}
                            onClick={() => submitReview(card, 'easy')}
                          >
                            <span>Rất nhớ (+2 hộp)</span>
                          </button>
                        </div>
                      )}
                    </div>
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
    </section>
  );
}
