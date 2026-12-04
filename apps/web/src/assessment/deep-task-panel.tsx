import { Fragment, useEffect, useState, type ReactNode } from 'react';
import {
  IconBook2,
  IconCheck,
  IconCircleCheckFilled,
  IconCircleXFilled,
  IconFlag,
  IconFlagFilled,
  IconHeadphones,
  IconLanguage,
  IconListCheck,
  IconX,
} from '@tabler/icons-react';
import { WaveformAudioPlayer } from '../components/waveform-audio-player';
import {
  questionAnchorId,
  type DeepExamData,
  type DeepGroup,
  type DeepOptionKey,
  type DeepQuestion,
} from './deep-assessment-state';

const OPTION_LETTERS: Record<DeepOptionKey, string> = {
  a: 'A',
  b: 'B',
  c: 'C',
  d: 'D',
};

function renderFormattedText(body: string, highlightBlanks: boolean, activeOrderIndex?: number) {
  const paragraphs = body.split('\n\n');
  const activeMarker = activeOrderIndex ? `[${activeOrderIndex}]` : null;
  return paragraphs.map((paragraph, pIdx) => {
    const lines = paragraph.split('\n');
    return (
      <p key={pIdx} className="aw-passage-paragraph">
        {lines.map((line, lIdx) => {
          const parts = highlightBlanks ? line.split(/(\[\d+\])/g) : [line];
          return (
            <Fragment key={lIdx}>
              {lIdx > 0 && <br />}
              {parts.map((part, idx) =>
                highlightBlanks && /^\[\d+\]$/.test(part) ? (
                  <span
                    key={idx}
                    className="aw-blank-chip"
                    data-active={activeMarker === part ? 'true' : undefined}
                  >
                    {part}
                  </span>
                ) : (
                  <Fragment key={idx}>{part}</Fragment>
                ),
              )}
            </Fragment>
          );
        })}
      </p>
    );
  });
}

function renderPart5Prompt(prompt: string) {
  const segments = prompt.split(/(______+)/g);
  return segments.map((seg, idx) =>
    /^______+$/.test(seg) ? (
      <span key={idx} className="aw-blank-chip" aria-label="chỗ trống">
        ______
      </span>
    ) : (
      <Fragment key={idx}>{seg}</Fragment>
    ),
  );
}

function QuestionBlock({
  question,
  mode,
  selected,
  isActive,
  isFlagged,
  showTranscript,
  busy,
  onSelectAnswer,
  onToggleFlag,
  onFocusQuestion,
}: {
  question: DeepQuestion;
  mode: 'exam' | 'review';
  selected: DeepOptionKey | undefined;
  isActive: boolean;
  isFlagged: boolean;
  showTranscript: boolean;
  busy: boolean;
  onSelectAnswer?: ((questionId: string, option: DeepOptionKey) => void) | undefined;
  onToggleFlag?: ((questionId: string) => void) | undefined;
  onFocusQuestion?: ((questionId: string) => void) | undefined;
}) {
  const review = question.review;
  const isAudioOnlyBeforeSubmit = mode === 'exam' && question.audio_only_options;
  const userAnswer = mode === 'review' ? (review?.user_answer ?? null) : (selected ?? null);
  const correctAnswer = review?.correct_answer ?? null;

  return (
    <section
      id={questionAnchorId(question.id)}
      className="aw-question-block"
      data-active={isActive ? 'true' : 'false'}
      onClick={() => onFocusQuestion?.(question.id)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="aw-question-num-pill tabular-nums">
            Câu {String(question.order_index).padStart(2, '0')}
          </span>
          {isAudioOnlyBeforeSubmit && (
            <span className="aw-audio-only-badge">
              <IconHeadphones size={13} stroke={2} aria-hidden="true" />
              <span>
                {question.part === 2
                  ? 'Nghe câu hỏi & A–C trong audio'
                  : 'Nghe 4 mô tả A–D trong audio'}
              </span>
            </span>
          )}
          {mode === 'review' && review && (
            <span
              className="aw-review-status-pill"
              data-correct={review.is_correct ? 'true' : 'false'}
            >
              {review.is_correct ? (
                <IconCircleCheckFilled size={14} aria-hidden="true" />
              ) : (
                <IconCircleXFilled size={14} aria-hidden="true" />
              )}
              <span>
                {review.is_correct ? 'Đúng' : review.user_answer ? 'Chưa đúng' : 'Bỏ trống'}
              </span>
            </span>
          )}
        </div>

        {mode === 'exam' && onToggleFlag && (
          <button
            type="button"
            className="aw-flag-btn"
            aria-pressed={isFlagged}
            aria-label={isFlagged ? 'Đã đánh dấu xem lại' : 'Đánh dấu xem lại'}
            onClick={(event) => {
              event.stopPropagation();
              onToggleFlag(question.id);
            }}
          >
            {isFlagged ? (
              <IconFlagFilled size={14} aria-hidden="true" />
            ) : (
              <IconFlag size={14} stroke={1.9} aria-hidden="true" />
            )}
            <span>{isFlagged ? 'Đã gắn cờ' : 'Xem lại'}</span>
          </button>
        )}
      </div>

      <fieldset
        disabled={mode === 'exam' && busy}
        className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0"
      >
        <legend className="sr-only">
          Câu {question.order_index}: {question.prompt}
        </legend>
        <p className="aw-deep-legend" lang={question.part >= 3 ? 'en' : 'vi'}>
          {question.part === 5 ? renderPart5Prompt(question.prompt) : question.prompt}
        </p>

        {mode === 'review' && showTranscript && review?.spoken_prompt_en && (
          <div className="aw-spoken-prompt-box" lang="en">
            <span className="aw-spoken-prompt-label">Câu hỏi đọc (Part 2):</span>{' '}
            <span>{review.spoken_prompt_en}</span>
          </div>
        )}

        <div className={isAudioOnlyBeforeSubmit ? 'aw-choice-row-grid' : 'aw-choice-list'}>
          {question.options.map((opt) => {
            const isSelected = userAnswer === opt.key;
            const isCorrectChoice = mode === 'review' && correctAnswer === opt.key;
            const isWrongChoice = mode === 'review' && isSelected && correctAnswer !== opt.key;
            const reviewTone = isCorrectChoice ? 'correct' : isWrongChoice ? 'wrong' : 'neutral';

            if (mode === 'review') {
              return (
                <div
                  key={opt.key}
                  className="aw-choice-item aw-review-choice"
                  data-review={reviewTone}
                  data-selected={isSelected ? 'true' : 'false'}
                >
                  <span className="aw-choice-letter" aria-hidden="true">
                    {OPTION_LETTERS[opt.key]}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span lang="en" className="text-sm font-semibold text-[color:var(--aw-text)]">
                      {opt.text || `Phương án ${OPTION_LETTERS[opt.key]}`}
                    </span>
                    {(isCorrectChoice || isWrongChoice) && (
                      <span className="aw-review-choice-tag" data-tone={reviewTone}>
                        {isCorrectChoice
                          ? isSelected
                            ? 'Bạn chọn · Đáp án đúng'
                            : 'Đáp án đúng'
                          : 'Bạn đã chọn'}
                      </span>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <label
                key={opt.key}
                className={
                  isAudioOnlyBeforeSubmit ? 'aw-choice-item aw-choice-audio-tile' : 'aw-choice-item'
                }
                data-selected={isSelected ? 'true' : 'false'}
              >
                <input
                  type="radio"
                  name={`deep-${question.id}`}
                  value={opt.key}
                  checked={isSelected}
                  onChange={() => onSelectAnswer?.(question.id, opt.key)}
                />
                {isAudioOnlyBeforeSubmit ? (
                  <span className="text-base font-bold tracking-wide text-[color:var(--aw-text)]">
                    {OPTION_LETTERS[opt.key]}
                  </span>
                ) : (
                  <span lang="en" className="min-w-0 flex-1">
                    <span className="mr-1.5 font-bold text-[color:var(--aw-text)]">
                      {OPTION_LETTERS[opt.key]}.
                    </span>
                    {opt.text}
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      {mode === 'review' && showTranscript && review?.explanation_vi && (
        <div className="aw-explanation-box">
          <span className="aw-explanation-label">Giải thích:</span>{' '}
          <span>{review.explanation_vi}</span>
        </div>
      )}
    </section>
  );
}

export function DeepTaskPanel({
  exam,
  activeGroup,
  groupQuestions,
  activeQuestionId,
  mode,
  answers,
  flagged,
  busy = false,
  showTranscript = false,
  pausedExternally = false,
  mobilePaneIntent,
  footer,
  onToggleTranscript,
  onSelectAnswer,
  onToggleFlag,
  onFocusQuestion,
}: {
  exam: DeepExamData;
  activeGroup: DeepGroup;
  groupQuestions: readonly DeepQuestion[];
  activeQuestionId: string;
  mode: 'exam' | 'review';
  answers: Readonly<Record<string, DeepOptionKey | undefined>>;
  flagged: ReadonlySet<string>;
  busy?: boolean;
  showTranscript?: boolean;
  pausedExternally?: boolean;
  mobilePaneIntent?: { pane: 'passage' | 'questions'; seq: number } | undefined;
  footer?: ReactNode;
  onToggleTranscript?: (() => void) | undefined;
  onSelectAnswer?: ((questionId: string, option: DeepOptionKey) => void) | undefined;
  onToggleFlag?: ((questionId: string) => void) | undefined;
  onFocusQuestion?: ((questionId: string) => void) | undefined;
}) {
  const [mobilePane, setMobilePane] = useState<'passage' | 'questions'>('passage');
  const [activePassageIdx, setActivePassageIdx] = useState(0);
  const partMeta = exam.parts.find((p) => p.part === activeGroup.part);
  const activeQuestion = groupQuestions.find((q) => q.id === activeQuestionId) ?? groupQuestions[0];
  const firstQ = groupQuestions[0];
  const lastQ = groupQuestions[groupQuestions.length - 1];
  const rangeLabel =
    firstQ && lastQ
      ? firstQ.order_index === lastQ.order_index
        ? `Câu ${String(firstQ.order_index).padStart(2, '0')} / ${exam.total_questions}`
        : `Câu ${String(firstQ.order_index).padStart(2, '0')}–${String(lastQ.order_index).padStart(2, '0')} / ${exam.total_questions}`
      : '';

  const isSplitReading =
    (activeGroup.part === 6 || activeGroup.part === 7) &&
    Boolean(activeGroup.passages && activeGroup.passages.length > 0);
  const passages = activeGroup.passages ?? [];
  const safePassageIdx = Math.min(activePassageIdx, Math.max(0, passages.length - 1));
  const currentPassage = passages[safePassageIdx];

  useEffect(() => {
    setMobilePane('passage');
    setActivePassageIdx(0);
  }, [activeGroup.group_id]);

  useEffect(() => {
    if (mobilePaneIntent) {
      setMobilePane(mobilePaneIntent.pane);
    }
  }, [mobilePaneIntent]);

  const audioLabel =
    activeGroup.part === 1
      ? 'Nghe 4 câu mô tả (A–D) · Bạn có thể nghe lại'
      : activeGroup.part === 2
        ? 'Nghe câu hỏi và 3 phản hồi (A–C) · Bạn có thể nghe lại'
        : activeGroup.part === 3
          ? 'Đoạn hội thoại Part 3 · Bạn có thể nghe lại'
          : 'Bài nói ngắn Part 4 · Bạn có thể nghe lại';

  const hasTranscriptContent = Boolean(
    activeGroup.transcript_en ||
    activeGroup.translation_vi ||
    groupQuestions.some((q) => q.review?.explanation_vi || q.review?.spoken_prompt_en),
  );

  const renderQuestionStepper = () => {
    if (groupQuestions.length <= 1) return null;
    return (
      <div className="aw-group-stepper" role="tablist" aria-label="Chuyển câu trong nhóm hiện tại">
        {groupQuestions.map((q) => {
          const isCurrent = q.id === activeQuestion?.id;
          const isAnswered = Boolean(answers[q.id]);
          const isFlagged = flagged.has(q.id);
          const isCorrect = mode === 'review' ? q.review?.is_correct : undefined;
          const state =
            mode === 'review'
              ? isCorrect
                ? 'correct'
                : 'wrong'
              : isCurrent
                ? 'current'
                : isFlagged
                  ? 'flagged'
                  : isAnswered
                    ? 'answered'
                    : 'unanswered';
          return (
            <button
              key={q.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              className="aw-group-step-btn"
              data-state={state}
              data-active={isCurrent ? 'true' : undefined}
              onClick={() => onFocusQuestion?.(q.id)}
            >
              <span className="tabular-nums">Câu {q.order_index}</span>
              {mode === 'review' ? (
                isCorrect ? (
                  <IconCheck size={12} stroke={2.6} aria-hidden="true" />
                ) : (
                  <IconX size={12} stroke={2.6} aria-hidden="true" />
                )
              ) : isFlagged ? (
                <IconFlagFilled size={11} aria-hidden="true" />
              ) : isAnswered ? (
                <IconCheck size={12} stroke={2.6} aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="aw-card flex flex-col gap-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-[color:var(--aw-border)] pb-2.5">
        <div className="flex flex-col gap-0.5">
          <span className="aw-section-eyebrow">
            PART {activeGroup.part} · {activeGroup.skill === 'listening' ? 'NGHE HIỂU' : 'ĐỌC HIỂU'}
          </span>
          <h2 className="text-base font-bold text-[color:var(--aw-text)]">
            {partMeta?.title ?? activeGroup.title}
          </h2>
          {partMeta?.instruction && (
            <p className="text-xs leading-snug text-[color:var(--aw-muted)]">
              {partMeta.instruction}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rangeLabel && <span className="aw-range-badge tabular-nums">{rangeLabel}</span>}
          {mode === 'review' && hasTranscriptContent && onToggleTranscript && (
            <button
              type="button"
              className="aw-transcript-toggle"
              aria-expanded={showTranscript}
              onClick={onToggleTranscript}
            >
              <IconLanguage size={15} stroke={1.9} aria-hidden="true" />
              <span>{showTranscript ? 'Ẩn dịch & transcript' : 'Hiện dịch & transcript'}</span>
            </button>
          )}
        </div>
      </div>

      <div
        className={
          activeGroup.part === 1 && activeGroup.image_path
            ? 'aw-part1-stage'
            : 'flex flex-col gap-3'
        }
      >
        {activeGroup.part === 1 && activeGroup.image_path && (
          <figure key="aw-part1-photo" className="aw-photo-frame">
            <img
              src={activeGroup.image_path}
              alt={activeGroup.image_alt ?? activeGroup.title}
              width={800}
              height={533}
              loading="eager"
            />
          </figure>
        )}

        <div key="aw-task-body" className="flex min-w-0 flex-col gap-3">
          {activeGroup.audio_path && (
            <div className={activeGroup.part >= 3 ? 'aw-sticky-audio' : undefined}>
              <WaveformAudioPlayer
                compact={activeGroup.part === 1}
                pausedExternally={pausedExternally}
                src={activeGroup.audio_path}
                label={audioLabel}
                ariaLabel={`Âm thanh ${activeGroup.title}`}
              />
            </div>
          )}

          {mode === 'review' &&
            showTranscript &&
            (activeGroup.transcript_en || activeGroup.translation_vi) && (
              <section className="aw-transcript-box" aria-label="Transcript và bản dịch tiếng Việt">
                {activeGroup.transcript_en && (
                  <div className="flex flex-col gap-1.5">
                    <span className="aw-transcript-heading">Transcript (English)</span>
                    <div className="aw-transcript-body" lang="en">
                      {activeGroup.transcript_en}
                    </div>
                  </div>
                )}
                {activeGroup.translation_vi && (
                  <div className="flex flex-col gap-1.5">
                    <span className="aw-transcript-heading">Bản dịch tiếng Việt</span>
                    <div className="aw-transcript-body">{activeGroup.translation_vi}</div>
                  </div>
                )}
              </section>
            )}

          {isSplitReading && currentPassage ? (
            <div className="flex flex-col gap-3">
              <div
                className="aw-mobile-split-tabs"
                role="tablist"
                aria-label="Chuyển đổi đoạn văn và câu hỏi"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobilePane === 'passage'}
                  className="aw-mobile-split-tab"
                  data-active={mobilePane === 'passage' ? 'true' : 'false'}
                  onClick={() => setMobilePane('passage')}
                >
                  <IconBook2 size={15} stroke={1.9} aria-hidden="true" />
                  <span>Đoạn văn ({passages.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobilePane === 'questions'}
                  className="aw-mobile-split-tab"
                  data-active={mobilePane === 'questions' ? 'true' : 'false'}
                  onClick={() => setMobilePane('questions')}
                >
                  <IconListCheck size={15} stroke={1.9} aria-hidden="true" />
                  <span>Câu hỏi ({groupQuestions.length})</span>
                </button>
              </div>

              <div className="aw-split-pane" data-mobile-pane={mobilePane}>
                <div className="aw-passage-pane flex flex-col gap-3" aria-label="Văn bản đọc hiểu">
                  {passages.length > 1 && (
                    <div
                      className="aw-passage-tabs"
                      role="tablist"
                      aria-label="Chuyển đổi giữa các văn bản"
                    >
                      {passages.map((passage, pIdx) => (
                        <button
                          key={pIdx}
                          type="button"
                          role="tab"
                          aria-selected={safePassageIdx === pIdx}
                          data-active={safePassageIdx === pIdx ? 'true' : undefined}
                          className="aw-passage-tab"
                          title={passage.label}
                          onClick={() => setActivePassageIdx(pIdx)}
                        >
                          Văn bản {pIdx + 1}
                        </button>
                      ))}
                    </div>
                  )}

                  <article className="aw-passage-card">
                    <div className="aw-passage-label">{currentPassage.label}</div>
                    {currentPassage.heading && (
                      <h3 className="aw-passage-heading" lang="en">
                        {currentPassage.heading}
                      </h3>
                    )}
                    <div className="aw-passage-content" lang="en">
                      {renderFormattedText(
                        currentPassage.body,
                        activeGroup.part === 6,
                        activeQuestion?.order_index,
                      )}
                    </div>
                  </article>
                </div>

                <div className="aw-questions-pane flex flex-col gap-3">
                  {renderQuestionStepper()}
                  {activeQuestion && (
                    <QuestionBlock
                      key={activeQuestion.id}
                      question={activeQuestion}
                      mode={mode}
                      selected={answers[activeQuestion.id]}
                      isActive={true}
                      isFlagged={flagged.has(activeQuestion.id)}
                      showTranscript={showTranscript}
                      busy={busy}
                      onSelectAnswer={onSelectAnswer}
                      onToggleFlag={onToggleFlag}
                      onFocusQuestion={onFocusQuestion}
                    />
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {renderQuestionStepper()}
              {activeQuestion && (
                <QuestionBlock
                  key={activeQuestion.id}
                  question={activeQuestion}
                  mode={mode}
                  selected={answers[activeQuestion.id]}
                  isActive={true}
                  isFlagged={flagged.has(activeQuestion.id)}
                  showTranscript={showTranscript}
                  busy={busy}
                  onSelectAnswer={onSelectAnswer}
                  onToggleFlag={onToggleFlag}
                  onFocusQuestion={onFocusQuestion}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {footer && <div className="aw-task-footer">{footer}</div>}
    </div>
  );
}
