import { useEffect, useMemo, useState } from 'react';
import { IconBook2, IconBookmarkPlus, IconCheck, IconMessageChatbot } from '@tabler/icons-react';
import { useAction } from './api';
import type { Output } from './api';
import { errorMessage } from './copy';
import { PracticeCardEditor } from './practice-card-editor';
import type { CardEditorInitial, PlanGoalOption } from './practice-card-editor';
import { Empty, Notice } from './ui';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type PracticeAttempt = PracticeSession['attempts'][number];
type AttemptSubmitResponse = Output<'/api/v1/ai-practice/sessions/{id}/attempts', 'post', 201>;
type OptionKey = 'A' | 'B' | 'C' | 'D';

const DIFFICULTY_LABELS: Record<PracticeSession['difficulty_band'], string> = {
  foundation: 'Nền tảng',
  core: 'Trọng tâm',
  stretch: 'Mở rộng',
};

function formatDeltaBadge(
  delta: number | null,
  unitLabel: string,
): {
  text: string;
  tone: 'positive' | 'neutral' | 'negative';
} | null {
  if (delta === null) return null;
  if (delta > 0) {
    return { text: `+${delta} ${unitLabel} so với lượt trước`, tone: 'positive' };
  }
  if (delta < 0) {
    return { text: `${delta} ${unitLabel} so với lượt trước`, tone: 'negative' };
  }
  return { text: `Giữ nguyên (${delta} ${unitLabel}) so với lượt trước`, tone: 'neutral' };
}

function findEvidenceSnippet(passageText: string, queryText: string): string | null {
  const sentences = passageText.match(/[^.!?\n]+[.!?]?(?:\s|$)/g) ?? [passageText];
  const tokens = Array.from(
    new Set(
      queryText
        .toLowerCase()
        .replace(/[^a-z0-9\s]/gi, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 4),
    ),
  );
  let bestSentence: string | null = null;
  let bestScore = 0;
  for (const raw of sentences) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (lower.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestSentence = trimmed;
    }
  }
  if (bestScore >= 1 && bestSentence) return bestSentence;
  return sentences.find((s) => s.trim().length > 0)?.trim() ?? null;
}

function renderPassageWithHighlight(text: string, snippet: string | null) {
  if (!snippet) return text;
  const idx = text.indexOf(snippet);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="learner-evidence-span">{snippet}</mark>
      {text.slice(idx + snippet.length)}
    </>
  );
}

export function PracticeReadingWorkspace({
  session,
  onSessionUpdated,
  canSaveVocab = false,
  planGoals = [],
  onCardSaved,
}: {
  session: PracticeSession;
  onSessionUpdated: (next: PracticeSession) => void;
  canSaveVocab?: boolean;
  planGoals?: readonly PlanGoalOption[];
  onCardSaved?: () => void;
}) {
  const prompt = session.prompt_payload?.skill === 'reading' ? session.prompt_payload : null;
  const attempts = useMemo(
    () => [...session.attempts].sort((a, b) => a.attempt_number - b.attempt_number),
    [session.attempts],
  );
  const latestAttempt = attempts[attempts.length - 1];
  const [viewedAttemptNum, setViewedAttemptNum] = useState<number | null>(
    latestAttempt?.attempt_number ?? null,
  );
  const [answers, setAnswers] = useState<Record<string, OptionKey>>({});
  const [localNotice, setLocalNotice] = useState('');
  const [saveCardInitial, setSaveCardInitial] = useState<CardEditorInitial | null>(null);
  const [folioScale, setFolioScale] = useState<'sm' | 'md' | 'lg'>('md');
  const [highlightedSnippet, setHighlightedSnippet] = useState<string | null>(null);
  const [quickSelection, setQuickSelection] = useState<string | null>(null);

  const submitAction = useAction();
  const completeAction = useAction();

  useEffect(() => {
    setAnswers({});
    setLocalNotice('');
    setHighlightedSnippet(null);
    setQuickSelection(null);
    setViewedAttemptNum(latestAttempt?.attempt_number ?? null);
  }, [session.id]);

  useEffect(() => {
    if (latestAttempt) {
      setViewedAttemptNum(latestAttempt.attempt_number);
    }
  }, [latestAttempt?.id]);

  if (!prompt) {
    return (
      <Empty>
        {session.status === 'queued'
          ? 'Hệ thống đang tạo bài đọc và câu hỏi luyện tập…'
          : session.status === 'expired'
            ? 'Phiên luyện Đọc này đã hết hạn (quá 7 ngày). Hãy tạo phiên mới để tiếp tục luyện tập.'
            : 'Không tìm thấy nội dung bài đọc cho phiên này.'}
      </Empty>
    );
  }

  const viewedAttempt: PracticeAttempt | undefined =
    attempts.find((a) => a.attempt_number === viewedAttemptNum) ?? latestAttempt;
  const viewedFeedback =
    viewedAttempt?.ai_feedback_payload?.kind === 'reading_feedback'
      ? viewedAttempt.ai_feedback_payload
      : null;

  const hasSucceededAttempt = attempts.some((a) => a.status === 'succeeded');
  const canSubmitAttempt =
    (session.status === 'ready' || session.status === 'in_progress') && attempts.length < 3;
  const canComplete = session.status === 'in_progress' && hasSucceededAttempt;

  const answeredCount = prompt.questions.filter((q) => Boolean(answers[q.question_id])).length;
  const allAnswered = prompt.questions.length > 0 && answeredCount === prompt.questions.length;

  function handleSelect(questionId: string, key: OptionKey) {
    setAnswers((prev) => ({ ...prev, [questionId]: key }));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!prompt || !allAnswered || !canSubmitAttempt || submitAction.busy) return;
    setLocalNotice('');
    const payload = {
      answers: prompt.questions.map((q) => ({
        question_id: q.question_id,
        selected_option: answers[q.question_id] as OptionKey,
      })),
    };
    void submitAction.run(
      async () => {
        const res = await submitAction.send<AttemptSubmitResponse>(
          `/ai-practice/sessions/${encodeURIComponent(session.id)}/attempts`,
          {
            method: 'POST',
            body: payload,
          },
          true,
        );
        onSessionUpdated(res.session);
        setViewedAttemptNum(res.attempt.attempt_number);
        setLocalNotice(
          res.session.status === 'completed'
            ? 'Đã chấm xong và mở khóa đáp án chuẩn.'
            : `Đã chấm lượt ${res.attempt.attempt_number}/3. Bạn có thể xem giải thích hoặc làm lại để cải thiện điểm.`,
        );
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleComplete() {
    if (!canComplete || completeAction.busy) return;
    setLocalNotice('');
    void completeAction.run(
      async () => {
        const updated = await completeAction.send<PracticeSession>(
          `/ai-practice/sessions/${encodeURIComponent(session.id)}/complete`,
          {
            method: 'POST',
            body: {},
          },
          true,
        );
        onSessionUpdated(updated);
        setLocalNotice('Đã hoàn thành phiên luyện Đọc và hiển thị đáp án đầy đủ.');
      },
      (caught) => errorMessage(caught),
    );
  }

  const deltaBadge = viewedFeedback
    ? formatDeltaBadge(viewedFeedback.delta_from_previous, viewedFeedback.unit_label)
    : null;

  return (
    <div className="practice-writing-layout" data-testid="practice-reading-workspace">
      <div className="practice-workspace-header">
        <div>
          <h3>{prompt.passage_title}</h3>
          <p className="muted">
            Luyện Đọc · {DIFFICULTY_LABELS[prompt.difficulty_band]} · {prompt.instructions}
          </p>
        </div>
        <div className="practice-badge-row">
          <span className="pill">{session.resolved_rubric.title}</span>
          <span className="pill">Lượt {attempts.length}/3</span>
          {session.status === 'completed' && <span className="pill positive">Đã hoàn thành</span>}
        </div>
      </div>

      {localNotice && <Notice>{localNotice}</Notice>}
      {submitAction.error && <Notice error>{submitAction.error}</Notice>}
      {completeAction.error && <Notice error>{completeAction.error}</Notice>}

      {attempts.length > 0 && (
        <Tabs
          value={String(viewedAttempt?.attempt_number ?? '')}
          onValueChange={(value) => setViewedAttemptNum(Number(value))}
        >
          <TabsList className="practice-attempt-tabs" aria-label="Các lượt nộp bài Đọc">
            {attempts.map((att) => (
              <TabsTrigger
                key={att.id}
                value={String(att.attempt_number)}
                className="practice-attempt-tab"
              >
                Lượt {att.attempt_number}
              </TabsTrigger>
            ))}
          </TabsList>
          {attempts.map((att) => (
            <TabsContent key={att.id} value={String(att.attempt_number)}>
              {viewedFeedback && (
                <section className="ai-score-summary" aria-label="Kết quả lượt làm bài Đọc">
                  <div className="ai-score-highlight">
                    <strong>
                      {viewedFeedback.correct_count}/{viewedFeedback.total_questions} câu đúng
                    </strong>
                    <span>
                      ({viewedFeedback.score_percent}% · {viewedFeedback.rubric_score}{' '}
                      {viewedFeedback.unit_label})
                    </span>
                  </div>
                  {deltaBadge && (
                    <span className={`practice-delta-badge ${deltaBadge.tone}`}>
                      {deltaBadge.text}
                    </span>
                  )}
                  <p style={{ margin: 0, width: '100%' }}>{viewedFeedback.summary}</p>
                </section>
              )}
            </TabsContent>
          ))}
        </Tabs>
      )}

      <div className="practice-reading-grid">
        <article
          className="practice-passage-card practice-passage-sticky fleet-canvas-card"
          aria-label="Đoạn văn luyện đọc"
          onMouseUp={() => {
            if (!canSaveVocab || typeof window === 'undefined') return;
            const picked = window.getSelection()?.toString().trim().slice(0, 120) ?? '';
            if (picked.length >= 2) {
              setQuickSelection(picked);
            }
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="practice-badge-row">
              <IconBook2 size={18} aria-hidden="true" />
              <strong>{prompt.passage_title}</strong>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="fleet-segmented" role="group" aria-label="Cỡ chữ bài đọc">
                {(
                  [
                    ['sm', 'A-'],
                    ['md', 'A'],
                    ['lg', 'A+'],
                  ] as const
                ).map(([scale, label]) => (
                  <button
                    key={scale}
                    type="button"
                    aria-pressed={folioScale === scale}
                    className="fleet-segmented-btn min-w-11 px-2.5"
                    onClick={() => setFolioScale(scale)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {canSaveVocab && (
                <button
                  type="button"
                  className="fleet-pill-btn"
                  onClick={() => {
                    const selectedText =
                      quickSelection ??
                      (typeof window !== 'undefined'
                        ? (window.getSelection()?.toString().trim().slice(0, 120) ?? '')
                        : '');
                    setSaveCardInitial({
                      skill: 'reading',
                      category: 'vocabulary',
                      prompt_front: selectedText,
                      learning_plan_item_id: session.focus_goal_id,
                    });
                  }}
                >
                  <IconBookmarkPlus size={15} stroke={1.75} aria-hidden="true" />
                  <span>Lưu vào sổ từ</span>
                </button>
              )}
            </div>
          </div>
          {(() => {
            const paragraphs = prompt.passage_text
              .split(/\n{2,}/)
              .map((p) => p.trim())
              .filter(Boolean);
            if (paragraphs.length > 1) {
              return (
                <div className="learner-folio flex flex-col gap-3" data-scale={folioScale}>
                  {paragraphs.map((para, pIdx) => (
                    <p key={pIdx} className="m-0 flex items-start gap-2.5">
                      <span className="mt-1 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--learner-teal-soft)] text-xs font-bold text-[color:var(--learner-accent-ink)]">
                        {String.fromCharCode(65 + (pIdx % 26))}
                      </span>
                      <span className="min-w-0 flex-1 whitespace-pre-wrap">
                        {renderPassageWithHighlight(para, highlightedSnippet)}
                      </span>
                    </p>
                  ))}
                </div>
              );
            }
            return (
              <div className="learner-folio" data-scale={folioScale}>
                <p className="practice-passage-text">
                  {renderPassageWithHighlight(prompt.passage_text, highlightedSnippet)}
                </p>
              </div>
            );
          })()}

          {quickSelection && canSaveVocab && (
            <div className="fleet-row-wrap flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-sm text-foreground">{quickSelection}</strong>
                <span className="text-xs text-muted-foreground">
                  Cụm từ đang chọn trong bài đọc
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="fleet-pill-btn"
                  onClick={() => setQuickSelection(null)}
                >
                  Đóng
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  className="learner-btn-yellow rounded-full border border-[color:var(--learner-highlight)] bg-[color:var(--learner-highlight)] font-bold text-[color:var(--learner-highlight-foreground)] hover:bg-[color:var(--learner-highlight)]/90 hover:text-[color:var(--learner-highlight-foreground)]"
                  onClick={() =>
                    setSaveCardInitial({
                      skill: 'reading',
                      category: 'vocabulary',
                      prompt_front: quickSelection,
                      learning_plan_item_id: session.focus_goal_id,
                    })
                  }
                >
                  <IconBookmarkPlus data-icon="inline-start" aria-hidden="true" />
                  <span>+ Lưu vào FSRS</span>
                </Button>
              </div>
            </div>
          )}
        </article>

        <form className="practice-question-list fleet-canvas-card" onSubmit={handleSubmit}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-base font-semibold text-foreground">
              Câu hỏi theo dẫn chứng
            </strong>
            {highlightedSnippet && (
              <button
                type="button"
                className="fleet-pill-btn"
                onClick={() => setHighlightedSnippet(null)}
              >
                Bỏ tô dẫn chứng
              </button>
            )}
          </div>
          {prompt.questions.map((question, idx) => {
            const selected = answers[question.question_id];
            const resultForQuestion = viewedFeedback?.question_results.find(
              (r) => r.question_id === question.question_id,
            );
            const revealedCorrectOption =
              question.correct_option ?? resultForQuestion?.correct_option ?? null;

            return (
              <fieldset key={question.question_id} className="practice-question-card">
                <legend>
                  Câu {idx + 1}: {question.prompt}
                </legend>
                <div className="practice-options-stack">
                  {question.options.map((opt) => {
                    const isPickedInDraft = selected === opt.key;
                    const isPickedInViewed = resultForQuestion?.selected_option === opt.key;
                    const isCorrectOption = revealedCorrectOption === opt.key;
                    const isWrongPick =
                      resultForQuestion && isPickedInViewed && !resultForQuestion.is_correct;
                    const isRightPick =
                      (resultForQuestion && isPickedInViewed && resultForQuestion.is_correct) ||
                      isCorrectOption;

                    const stateClass = isRightPick
                      ? ' correct'
                      : isWrongPick
                        ? ' incorrect'
                        : isPickedInDraft
                          ? ' selected'
                          : '';

                    return (
                      <label key={opt.key} className={`practice-option-label${stateClass}`}>
                        <input
                          type="radio"
                          name={`reading-${session.id}-${question.question_id}`}
                          value={opt.key}
                          checked={isPickedInDraft}
                          disabled={!canSubmitAttempt || submitAction.busy}
                          onChange={() => handleSelect(question.question_id, opt.key)}
                        />
                        <span>
                          <strong>{opt.key}.</strong> {opt.text}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div>
                  <button
                    type="button"
                    className="fleet-pill-btn"
                    onClick={() =>
                      setHighlightedSnippet(
                        findEvidenceSnippet(
                          prompt.passage_text,
                          question.explanation ?? resultForQuestion?.explanation ?? question.prompt,
                        ),
                      )
                    }
                  >
                    Soi dẫn chứng
                  </button>
                </div>

                {resultForQuestion && (
                  <div className="practice-question-explanation">
                    <div className="practice-badge-row" style={{ marginBottom: 4 }}>
                      <span
                        className={cn('pill', resultForQuestion.is_correct ? 'positive' : 'danger')}
                      >
                        {resultForQuestion.is_correct
                          ? `Lượt ${viewedAttempt?.attempt_number}: Đúng (${resultForQuestion.selected_option})`
                          : `Lượt ${viewedAttempt?.attempt_number}: Chưa đúng (đã chọn ${resultForQuestion.selected_option})`}
                      </span>
                      {revealedCorrectOption && (
                        <span className="pill positive">Đáp án: {revealedCorrectOption}</span>
                      )}
                      {canSaveVocab && (
                        <button
                          type="button"
                          className="fleet-pill-btn"
                          onClick={() =>
                            setSaveCardInitial({
                              skill: 'reading',
                              category: 'comprehension',
                              prompt_front: question.prompt.slice(0, 500),
                              answer_back: (
                                question.explanation ?? resultForQuestion.explanation
                              ).slice(0, 1000),
                              learning_plan_item_id: session.focus_goal_id,
                            })
                          }
                        >
                          <IconBookmarkPlus size={16} aria-hidden="true" />
                          <span>Lưu vào sổ từ</span>
                        </button>
                      )}
                    </div>
                    <p style={{ margin: 0 }}>
                      {question.explanation ?? resultForQuestion.explanation}
                    </p>
                  </div>
                )}

                {!resultForQuestion && revealedCorrectOption && question.explanation && (
                  <div className="practice-question-explanation">
                    <div className="practice-badge-row" style={{ marginBottom: 4 }}>
                      <span className="pill positive">Đáp án: {revealedCorrectOption}</span>
                      {canSaveVocab && (
                        <button
                          type="button"
                          className="fleet-pill-btn"
                          onClick={() =>
                            setSaveCardInitial({
                              skill: 'reading',
                              category: 'comprehension',
                              prompt_front: question.prompt.slice(0, 500),
                              answer_back: (question.explanation ?? '').slice(0, 1000),
                              learning_plan_item_id: session.focus_goal_id,
                            })
                          }
                        >
                          <IconBookmarkPlus size={16} aria-hidden="true" />
                          <span>Lưu vào sổ từ</span>
                        </button>
                      )}
                    </div>
                    <p style={{ margin: 0 }}>{question.explanation}</p>
                  </div>
                )}
              </fieldset>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {canSubmitAttempt ? (
                <Button
                  type="submit"
                  variant="ghost"
                  className="learner-btn-yellow rounded-full border border-[color:var(--learner-highlight)] bg-[color:var(--learner-highlight)] font-bold text-[color:var(--learner-highlight-foreground)] hover:bg-[color:var(--learner-highlight)]/90 hover:text-[color:var(--learner-highlight-foreground)]"
                  disabled={!allAnswered || submitAction.busy}
                >
                  <IconMessageChatbot data-icon="inline-start" aria-hidden="true" />
                  <span>
                    {submitAction.busy
                      ? 'Đang chấm bài…'
                      : `Nộp bài Đọc (lượt ${attempts.length + 1}/3 · ${answeredCount}/${prompt.questions.length} câu)`}
                  </span>
                </Button>
              ) : (
                <span className="muted text-xs">
                  {session.status === 'completed'
                    ? 'Phiên luyện Đọc đã hoàn thành.'
                    : 'Bạn đã dùng hết 3 lượt làm bài trong phiên này.'}
                </span>
              )}

              {canComplete && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  disabled={completeAction.busy}
                  onClick={handleComplete}
                >
                  <IconCheck data-icon="inline-start" aria-hidden="true" />
                  <span>{completeAction.busy ? 'Đang hoàn tất…' : 'Hoàn thành & xem đáp án'}</span>
                </Button>
              )}
            </div>

            {viewedFeedback && (
              <span className="fleet-teal-pill tabular-nums">
                Đúng {viewedFeedback.correct_count}/{viewedFeedback.total_questions} câu
              </span>
            )}
          </div>
        </form>
      </div>

      {saveCardInitial && (
        <PracticeCardEditor
          enrollmentId={session.enrollment_id}
          initial={saveCardInitial}
          planGoals={planGoals}
          onClose={() => setSaveCardInitial(null)}
          onSaved={() => {
            setSaveCardInitial(null);
            setLocalNotice('Đã lưu thẻ vào sổ từ ôn tập.');
            onCardSaved?.();
          }}
        />
      )}
    </div>
  );
}
