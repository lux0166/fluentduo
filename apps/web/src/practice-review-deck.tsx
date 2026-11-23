import { useState } from 'react';
import { IconCards, IconCheck, IconRefresh } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Output } from './api';
import { skillNames } from './assessment-data';
import { errorMessage } from './copy';
import { fullDay } from './dates';
import { Empty, LoadState, Notice } from './ui';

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
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [lastFeedback, setLastFeedback] = useState('');
  const reviewAction = useAction();

  const { result, reload } = useLoad(
    `review-cards:${enrollmentId}:${dueOnly ? 'due' : 'all'}`,
    async (signal) =>
      request<ReviewCardListResponse>(
        `/ai-practice/review-cards?enrollment_id=${encodeURIComponent(enrollmentId)}&limit=20${
          dueOnly ? '&due_only=true' : ''
        }`,
        { signal },
      ),
  );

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
      className="panel"
      aria-label="Bộ thẻ ôn tập Leitner"
      data-testid="practice-review-deck"
    >
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Ôn tập ngắt quãng (Spaced Repetition · Leitner 5 hộp)</p>
          <h2>Bộ thẻ ôn tập lỗi &amp; từ vựng</h2>
        </div>
        <div className="practice-badge-row">
          <button
            type="button"
            className="button secondary"
            onClick={() => setDueOnly((prev) => !prev)}
          >
            <span>{dueOnly ? 'Hiện tất cả thẻ' : 'Chỉ thẻ đến hạn'}</span>
          </button>
          <button type="button" className="button secondary" onClick={reload}>
            <IconRefresh size={16} aria-hidden="true" />
            <span>Đồng bộ thẻ</span>
          </button>
        </div>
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
              {dueOnly
                ? 'Bạn đã hoàn thành toàn bộ thẻ ôn tập đến hạn hôm nay!'
                : 'Chưa có thẻ ôn tập nào. Thẻ sẽ tự động đồng bộ từ lỗi buổi học, từ vựng cần nhớ và các phiên tự luyện AI.'}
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
    </section>
  );
}
