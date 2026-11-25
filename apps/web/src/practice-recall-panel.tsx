import { useEffect, useMemo, useState } from 'react';
import { IconCards, IconCheck, IconVolume } from '@tabler/icons-react';
import type { Output } from './api';
import {
  buildClozeChallenge,
  evaluateRecallAnswer,
  extractSpeechText,
  resolveTypedRecallTarget,
} from './practice-active-recall';
import type { RecallEvaluation, RecallMode, SuggestedRating } from './practice-active-recall';

type ReviewCard = Output<'/api/v1/ai-practice/review-cards'>['items'][number];
type Rating = 'again' | 'hard' | 'good' | 'easy';

export function PracticeActiveRecall({
  card,
  isRevealed,
  busy,
  onToggleReveal,
  onReveal,
  onRate,
}: {
  card: ReviewCard;
  isRevealed: boolean;
  busy: boolean;
  onToggleReveal: () => void;
  onReveal: () => void;
  onRate: (rating: Rating, recallMode: RecallMode) => void;
}) {
  const [mode, setMode] = useState<RecallMode>('flip');
  const [answerInput, setAnswerInput] = useState('');
  const [evaluation, setEvaluation] = useState<RecallEvaluation | null>(null);
  const [speechNote, setSpeechNote] = useState('');

  const cloze = useMemo(
    () =>
      buildClozeChallenge({
        prompt_front: card.prompt_front,
        answer_back: card.answer_back,
        example_sentence: card.example_sentence,
      }),
    [card.prompt_front, card.answer_back, card.example_sentence],
  );

  const typedTarget = useMemo(
    () =>
      resolveTypedRecallTarget({
        prompt_front: card.prompt_front,
        answer_back: card.answer_back,
        example_sentence: card.example_sentence,
      }),
    [card.prompt_front, card.answer_back, card.example_sentence],
  );

  const expectedText = useMemo(
    () => (mode === 'cloze' && cloze ? cloze.missingWords.join(' ') : typedTarget.target),
    [mode, cloze, typedTarget.target],
  );

  useEffect(() => {
    setAnswerInput('');
    setEvaluation(null);
    setSpeechNote('');
  }, [card.id, mode]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function handleSpeak() {
    setSpeechNote('');
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      setSpeechNote('Trình duyệt hiện tại chưa hỗ trợ đọc phát âm tự động.');
      return;
    }
    const speech = extractSpeechText({
      prompt_front: card.prompt_front,
      answer_back: card.answer_back,
      example_sentence: card.example_sentence,
    });
    if (!speech.text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(speech.text);
    utterance.lang = speech.lang;
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  }

  function handleCheckRecall(event: React.FormEvent) {
    event.preventDefault();
    const result = evaluateRecallAnswer(answerInput, expectedText);
    setEvaluation(result);
    if (!isRevealed) {
      onReveal();
    }
  }

  const suggestedRating: SuggestedRating | null = evaluation?.suggestedRating ?? null;

  return (
    <div className="practice-writing-layout">
      <div className="recall-mode-bar" role="group" aria-label="Chế độ ôn thẻ chủ động">
        <button
          type="button"
          className={'button ' + (mode === 'flip' ? 'primary' : 'secondary')}
          disabled={busy}
          onClick={() => setMode('flip')}
        >
          Lật thẻ
        </button>
        <button
          type="button"
          className={'button ' + (mode === 'cloze' ? 'primary' : 'secondary')}
          disabled={busy || !cloze}
          title={cloze ? 'Điền từ còn thiếu vào câu ví dụ' : 'Cần câu ví dụ đủ dài để điền từ'}
          onClick={() => setMode('cloze')}
        >
          Điền từ
        </button>
        <button
          type="button"
          className={'button ' + (mode === 'typed' ? 'primary' : 'secondary')}
          disabled={busy}
          onClick={() => setMode('typed')}
        >
          Gõ đáp án
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          aria-label="Nghe phát âm mẫu"
          onClick={handleSpeak}
        >
          <IconVolume size={16} aria-hidden="true" />
          <span>Nghe mẫu</span>
        </button>
      </div>

      {speechNote && <p className="muted">{speechNote}</p>}

      {mode === 'flip' ? (
        <button type="button" className="button secondary" disabled={busy} onClick={onToggleReveal}>
          <IconCards size={16} aria-hidden="true" />
          <span>{isRevealed ? 'Ẩn đáp án' : 'Lật xem đáp án'}</span>
        </button>
      ) : (
        <form className="recall-check-form" onSubmit={handleCheckRecall}>
          {mode === 'cloze' && cloze && (
            <div className="recall-cloze-box">
              <p style={{ margin: '0 0 4px' }}>
                <strong>Hoàn thành câu:</strong> {cloze.maskedSentence}
              </p>
              <small className="muted">Gợi ý: {cloze.hint}</small>
            </div>
          )}
          {mode === 'typed' && <small className="muted">{typedTarget.promptLabel}</small>}
          <div className="recall-input-row">
            <input
              type="text"
              aria-label={mode === 'cloze' ? 'Nhập từ còn thiếu' : 'Gõ đáp án tiếng Anh'}
              placeholder={
                mode === 'cloze' ? 'Gõ từ còn thiếu…' : 'Gõ lại đáp án hoặc câu ví dụ chuẩn…'
              }
              disabled={busy}
              value={answerInput}
              onChange={(event) => setAnswerInput(event.target.value)}
            />
            <button type="submit" className="button primary" disabled={busy}>
              Kiểm tra đáp án
            </button>
          </div>
          {evaluation && (
            <div role="status" className={'recall-feedback recall-feedback-' + evaluation.verdict}>
              {evaluation.feedbackVi}
            </div>
          )}
        </form>
      )}

      {isRevealed && card.status !== 'archived' && (
        <div
          className="practice-leitner-actions"
          role="group"
          aria-label="Đánh giá mức độ ghi nhớ thẻ"
        >
          {(
            [
              { rating: 'again', label: 'Chưa nhớ (Về hộp 1)' },
              { rating: 'hard', label: 'Cần ôn lại (+1 ngày)' },
              { rating: 'good', label: 'Đã nhớ (Tăng hộp)' },
              { rating: 'easy', label: 'Rất nhớ (+2 hộp)' },
            ] as const
          ).map((item) => {
            const isSuggested = suggestedRating === item.rating;
            const usePrimary = suggestedRating !== null ? isSuggested : item.rating === 'good';
            return (
              <button
                key={item.rating}
                type="button"
                className={'button ' + (usePrimary ? 'primary' : 'secondary')}
                data-suggested={isSuggested ? 'true' : undefined}
                disabled={busy}
                onClick={() => onRate(item.rating, mode)}
              >
                {item.rating === 'good' && <IconCheck size={16} aria-hidden="true" />}
                <span>
                  {item.label}
                  {isSuggested ? ' · Gợi ý' : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
