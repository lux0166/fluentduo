import { useState } from 'react';
import { IconCheck, IconFlagFilled, IconX } from '@tabler/icons-react';
import {
  classifyNavigatorTile,
  type DeepExamData,
  type DeepOptionKey,
  type DeepPartNumber,
} from './deep-assessment-state';

const PART_ORDER: readonly DeepPartNumber[] = [1, 2, 3, 4, 5, 6, 7];

export function PartQuestionNavigator({
  exam,
  mode,
  activeQuestionId,
  activeGroupQuestionIds,
  answers,
  flagged,
  busy = false,
  onSelectQuestion,
  onRequestSubmit,
}: {
  exam: DeepExamData;
  mode: 'exam' | 'review';
  activeQuestionId: string;
  activeGroupQuestionIds?: ReadonlySet<string> | undefined;
  answers: Readonly<Record<string, DeepOptionKey | undefined>>;
  flagged: ReadonlySet<string>;
  busy?: boolean;
  onSelectQuestion: (questionId: string) => void;
  onRequestSubmit?: (() => void) | undefined;
}) {
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong'>('all');
  const total = exam.questions.length;
  const reviewMap = new Map<string, boolean>();
  let correctCount = 0;
  let answeredCount = 0;

  for (const q of exam.questions) {
    if (answers[q.id]) answeredCount += 1;
    if (q.review) {
      reviewMap.set(q.id, q.review.is_correct);
      if (q.review.is_correct) correctCount += 1;
    }
  }

  const wrongCount = Math.max(0, total - correctCount);
  const unansweredCount = Math.max(0, total - answeredCount);
  const progressPercent =
    total > 0 ? Math.round(((mode === 'review' ? correctCount : answeredCount) / total) * 100) : 0;

  return (
    <aside
      className="aw-card aw-nav-sticky flex flex-col gap-2.5"
      aria-label={
        mode === 'review' ? 'Bảng kết quả từng câu theo Part' : 'Bảng điều hướng câu hỏi theo Part'
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold text-[color:var(--aw-text)]">
            {mode === 'review' ? 'Kết quả từng câu' : 'Tiến độ bài làm'}
          </h2>
          <span className="text-sm font-extrabold text-[color:var(--aw-text)] tabular-nums">
            {mode === 'review'
              ? `${correctCount} / ${total}`
              : `${String(answeredCount).padStart(2, '0')} / ${total}`}
          </span>
        </div>

        <div className="aw-progress-track" aria-hidden="true">
          <div
            className="aw-progress-fill"
            data-tone={mode === 'review' ? 'success' : 'coral'}
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        <div className="aw-matrix-legend">
          {mode === 'review' ? (
            <>
              <span className="aw-matrix-legend-item" data-tone="correct">
                <span className="aw-legend-swatch" aria-hidden="true" />
                <span>Đúng ({correctCount})</span>
              </span>
              <span className="aw-matrix-legend-item" data-tone="wrong">
                <span className="aw-legend-swatch" aria-hidden="true" />
                <span>Sai / Bỏ trống ({wrongCount})</span>
              </span>
            </>
          ) : (
            <>
              <span className="aw-matrix-legend-item" data-tone="answered">
                <span className="aw-legend-swatch" aria-hidden="true" />
                <span>Đã làm</span>
              </span>
              <span className="aw-matrix-legend-item" data-tone="flagged">
                <span className="aw-legend-swatch" aria-hidden="true" />
                <span>Xem lại</span>
              </span>
              <span className="aw-matrix-legend-item" data-tone="unanswered">
                <span className="aw-legend-swatch" aria-hidden="true" />
                <span>Chưa làm</span>
              </span>
            </>
          )}
        </div>

        {mode === 'review' && wrongCount > 0 && wrongCount < total && (
          <div className="aw-review-filter" role="group" aria-label="Lọc danh sách câu hỏi">
            <button
              type="button"
              className="aw-review-filter-btn"
              aria-pressed={reviewFilter === 'all'}
              onClick={() => setReviewFilter('all')}
            >
              Tất cả ({total})
            </button>
            <button
              type="button"
              className="aw-review-filter-btn"
              aria-pressed={reviewFilter === 'wrong'}
              onClick={() => setReviewFilter('wrong')}
            >
              Câu sai ({wrongCount})
            </button>
          </div>
        )}
      </div>

      <nav
        className="aw-matrix-scroll flex flex-col gap-2"
        aria-label="Danh sách 40 câu hỏi theo Part"
      >
        {PART_ORDER.map((partNum) => {
          const allPartQuestions = exam.questions.filter((q) => q.part === partNum);
          if (allPartQuestions.length === 0) return null;
          const partQuestions =
            mode === 'review' && reviewFilter === 'wrong'
              ? allPartQuestions.filter((q) => q.review && !q.review.is_correct)
              : allPartQuestions;
          if (partQuestions.length === 0) return null;
          const partDone = allPartQuestions.filter((q) =>
            mode === 'review' ? q.review?.is_correct : Boolean(answers[q.id]),
          ).length;

          return (
            <section key={partNum} className="flex flex-col gap-1.5" aria-label={`Part ${partNum}`}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[color:var(--aw-text)]">Part {partNum}</span>
                <span className="font-semibold text-[color:var(--aw-muted)] tabular-nums">
                  {partDone}/{allPartQuestions.length}
                </span>
              </div>

              <div className="aw-matrix-grid">
                {partQuestions.map((q) => {
                  const tileState = classifyNavigatorTile(
                    mode,
                    q.id,
                    activeQuestionId,
                    answers,
                    flagged,
                    reviewMap,
                  );
                  const isCurrent = q.id === activeQuestionId;
                  const isInGroup =
                    !isCurrent &&
                    Boolean(
                      activeGroupQuestionIds &&
                      activeGroupQuestionIds.size > 1 &&
                      activeGroupQuestionIds.has(q.id),
                    );
                  const isFlagged = flagged.has(q.id);
                  const isAnswered = Boolean(answers[q.id]);

                  const statusText =
                    mode === 'review'
                      ? tileState === 'correct'
                        ? 'đúng'
                        : 'sai hoặc bỏ trống'
                      : isFlagged
                        ? 'đã đánh dấu xem lại'
                        : isAnswered
                          ? 'đã trả lời'
                          : 'chưa trả lời';

                  return (
                    <button
                      key={q.id}
                      type="button"
                      className="aw-matrix-tile"
                      data-state={tileState}
                      data-in-group={isInGroup ? 'true' : undefined}
                      data-answered={isAnswered ? 'true' : 'false'}
                      data-flagged={isFlagged ? 'true' : 'false'}
                      aria-current={isCurrent ? 'step' : undefined}
                      aria-label={`Câu ${q.order_index} · Part ${q.part} (${statusText})`}
                      onClick={() => onSelectQuestion(q.id)}
                    >
                      <span className="tabular-nums">{q.order_index}</span>
                      {mode === 'review' ? (
                        tileState === 'correct' ? (
                          <IconCheck
                            size={11}
                            stroke={2.8}
                            aria-hidden="true"
                            className="aw-tile-badge"
                          />
                        ) : (
                          <IconX
                            size={11}
                            stroke={2.8}
                            aria-hidden="true"
                            className="aw-tile-badge"
                          />
                        )
                      ) : isFlagged ? (
                        <IconFlagFilled size={9} aria-hidden="true" className="aw-tile-flag" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </nav>

      {mode === 'exam' && onRequestSubmit && (
        <div className="flex flex-col gap-1.5 border-t border-[color:var(--aw-border)] pt-2.5">
          <button
            type="button"
            className="journey-button button-primary w-full justify-center"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={onRequestSubmit}
          >
            Nộp bài đánh giá
          </button>
          <p className="text-center text-xs text-[color:var(--aw-muted)]">
            {unansweredCount === 0
              ? `Đã hoàn thành đủ ${total}/${total} câu.`
              : `Còn ${unansweredCount} câu chưa trả lời.`}
          </p>
        </div>
      )}
    </aside>
  );
}
