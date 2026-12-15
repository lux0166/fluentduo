import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconBook2,
  IconBookmarkPlus,
  IconCheck,
  IconMessageChatbot,
  IconPlayerStop,
  IconVolume,
} from '@tabler/icons-react';
import { useAction } from './api';
import type { Output } from './api';
import {
  WordLookupPopover,
  ClickableTextWithLookup,
  SelectionTranslateWrapper,
} from './components/word-lookup-popover';
import { errorMessage } from './copy';
import {
  alignBilingualParagraphs,
  extractKeyVocabulary,
  findParagraphIndexForSnippet,
  mapHighlightKeywordsByParagraph,
  pickVoiceForAccent,
  type SpeechAccent,
} from './lib/bilingual-reading-utils';
import {
  isSelectionTranslatable,
  lookupDictionaryBatch,
  type DictionaryEntry,
} from './lib/dictionary-api';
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

  // Sprint 3: Bilingual paragraph reading controls
  const [readingMode, setReadingMode] = useState<'en' | 'bilingual'>('en');
  const [accent, setAccent] = useState<SpeechAccent>('en-US');
  const [passageTab, setPassageTab] = useState<'passage' | 'vocab'>('passage');
  const [playingParagraph, setPlayingParagraph] = useState<number | null>(null);
  const [focusedParagraph, setFocusedParagraph] = useState<number | null>(null);
  const [openVocabWord, setOpenVocabWord] = useState<string | null>(null);
  const [vocabGlosses, setVocabGlosses] = useState<Record<string, DictionaryEntry>>({});
  const [glossesLoading, setGlossesLoading] = useState(false);

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const submitAction = useAction();
  const completeAction = useAction();

  const ttsSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function';

  const paragraphs = useMemo(
    () => (prompt ? alignBilingualParagraphs(prompt.passage_text) : []),
    [prompt?.passage_text],
  );

  const keyVocab = useMemo(() => extractKeyVocabulary(paragraphs, 8), [paragraphs]);
  const highlightByParagraph = useMemo(() => mapHighlightKeywordsByParagraph(keyVocab), [keyVocab]);

  function stopParagraphAudio() {
    utteranceRef.current = null;
    setPlayingParagraph(null);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speechSynthesis errors
      }
    }
  }

  useEffect(() => {
    stopParagraphAudio();
    setAnswers({});
    setLocalNotice('');
    setHighlightedSnippet(null);
    setQuickSelection(null);
    setFocusedParagraph(null);
    setOpenVocabWord(null);
    setPassageTab('passage');
    setViewedAttemptNum(latestAttempt?.attempt_number ?? null);
    return () => {
      stopParagraphAudio();
    };
  }, [session.id]);

  useEffect(() => {
    if (latestAttempt) {
      setViewedAttemptNum(latestAttempt.attempt_number);
    }
  }, [latestAttempt?.id]);

  // Preload all passage keyword glosses in one batch call as soon as the reading session opens.
  useEffect(() => {
    if (keyVocab.length === 0) {
      setGlossesLoading(false);
      return;
    }
    const missing = keyVocab.filter((item) => !vocabGlosses[item.normalized]);
    if (missing.length === 0) {
      setGlossesLoading(false);
      return;
    }

    const controller = new AbortController();
    setGlossesLoading(true);

    void lookupDictionaryBatch(
      missing.map((item) => item.word),
      controller.signal,
    )
      .then((batch) => {
        if (controller.signal.aborted) return;
        if (Object.keys(batch).length > 0) {
          setVocabGlosses((prev) => ({ ...prev, ...batch }));
        }
        setGlossesLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setGlossesLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [session.id, keyVocab]);

  const viewedAttempt: PracticeAttempt | undefined =
    attempts.find((a) => a.attempt_number === viewedAttemptNum) ?? latestAttempt;
  const viewedFeedback =
    viewedAttempt?.ai_feedback_payload?.kind === 'reading_feedback'
      ? viewedAttempt.ai_feedback_payload
      : null;

  const paragraphExplanations = useMemo(() => {
    const map: Record<number, string[]> = {};
    if (!prompt) return map;
    for (const q of prompt.questions) {
      const resultForQ = viewedFeedback?.question_results.find(
        (r) => r.question_id === q.question_id,
      );
      const explanation = q.explanation ?? resultForQ?.explanation;
      if (!explanation) continue;
      const snippet = findEvidenceSnippet(prompt.passage_text, explanation);
      const targetIdx = findParagraphIndexForSnippet(paragraphs, snippet ?? q.prompt);
      if (!targetIdx) continue;
      const existing = map[targetIdx] ?? [];
      if (!existing.includes(explanation)) {
        existing.push(explanation);
      }
      map[targetIdx] = existing;
    }
    return map;
  }, [prompt, viewedFeedback, paragraphs]);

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

  const hasSucceededAttempt = attempts.some((a) => a.status === 'succeeded');
  const canSubmitAttempt =
    (session.status === 'ready' || session.status === 'in_progress') && attempts.length < 3;
  const canComplete = session.status === 'in_progress' && hasSucceededAttempt;

  const answeredCount = prompt.questions.filter((q) => Boolean(answers[q.question_id])).length;
  const allAnswered = prompt.questions.length > 0 && answeredCount === prompt.questions.length;

  function handleSelect(questionId: string, key: OptionKey) {
    setAnswers((prev) => ({ ...prev, [questionId]: key }));
  }

  function handleToggleParagraphAudio(paragraphIndex: number, text: string) {
    if (!ttsSupported) return;
    if (playingParagraph === paragraphIndex) {
      stopParagraphAudio();
      return;
    }
    stopParagraphAudio();
    try {
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = accent;
      utterance.rate = 0.94;
      const voices =
        typeof window.speechSynthesis.getVoices === 'function'
          ? window.speechSynthesis.getVoices()
          : [];
      const chosenVoice = pickVoiceForAccent(voices, accent);
      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }
      utterance.onend = () => {
        if (utteranceRef.current === utterance) {
          utteranceRef.current = null;
          setPlayingParagraph(null);
        }
      };
      utterance.onerror = () => {
        if (utteranceRef.current === utterance) {
          utteranceRef.current = null;
          setPlayingParagraph(null);
        }
      };
      utteranceRef.current = utterance;
      setPlayingParagraph(paragraphIndex);
      window.speechSynthesis.speak(utterance);
    } catch {
      setPlayingParagraph(null);
    }
  }

  function jumpToParagraph(paragraphIndex: number) {
    setPassageTab('passage');
    setFocusedParagraph(paragraphIndex);
    window.setTimeout(() => {
      document
        .getElementById(`reading-paragraph-${session.id}-${paragraphIndex}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  }

  function renderParagraphBody(paragraphText: string, paragraphIndex: number) {
    const enrollmentForLookup = canSaveVocab ? session.enrollment_id : null;
    const highlightWords = highlightByParagraph[paragraphIndex];
    const onWordSaved = () => {
      setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
      onCardSaved?.();
    };

    if (highlightedSnippet) {
      const idx = paragraphText.indexOf(highlightedSnippet);
      if (idx !== -1) {
        const before = paragraphText.slice(0, idx);
        const match = paragraphText.slice(idx, idx + highlightedSnippet.length);
        const after = paragraphText.slice(idx + highlightedSnippet.length);
        return (
          <>
            {before && (
              <ClickableTextWithLookup
                text={before}
                enrollmentId={enrollmentForLookup}
                skill="reading"
                sourceLabel={prompt?.passage_title}
                highlightWords={highlightWords}
                onWordSaved={onWordSaved}
              />
            )}
            <mark className="learner-evidence-span">
              <ClickableTextWithLookup
                text={match}
                enrollmentId={enrollmentForLookup}
                skill="reading"
                sourceLabel={prompt?.passage_title}
                highlightWords={highlightWords}
                onWordSaved={onWordSaved}
              />
            </mark>
            {after && (
              <ClickableTextWithLookup
                text={after}
                enrollmentId={enrollmentForLookup}
                skill="reading"
                sourceLabel={prompt?.passage_title}
                highlightWords={highlightWords}
                onWordSaved={onWordSaved}
              />
            )}
          </>
        );
      }
    }

    return (
      <ClickableTextWithLookup
        text={paragraphText}
        enrollmentId={enrollmentForLookup}
        skill="reading"
        sourceLabel={prompt?.passage_title}
        highlightWords={highlightWords}
        onWordSaved={onWordSaved}
      />
    );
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
      {localNotice && <Notice>{localNotice}</Notice>}
      {submitAction.error && <Notice error>{submitAction.error}</Notice>}
      {completeAction.error && <Notice error>{completeAction.error}</Notice>}

      <div className="practice-reading-grid">
        <article
          className="practice-passage-card practice-passage-sticky fleet-canvas-card min-w-0"
          aria-label="Đoạn văn luyện đọc"
          onMouseUp={() => {
            if (!canSaveVocab || typeof window === 'undefined') return;
            const picked = window.getSelection()?.toString().trim().slice(0, 120) ?? '';
            if (picked.length >= 2 && picked.includes(' ') && !isSelectionTranslatable(picked)) {
              setQuickSelection(picked);
            } else {
              setQuickSelection(null);
            }
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="practice-badge-row min-w-0">
              <IconBook2 size={18} aria-hidden="true" />
              <strong className="min-w-0 break-words">{prompt.passage_title}</strong>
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
                    className="fleet-segmented-btn min-h-11 min-w-11 px-2.5"
                    onClick={() => setFolioScale(scale)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {canSaveVocab && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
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
                  <IconBookmarkPlus data-icon="inline-start" aria-hidden="true" />
                  <span>Lưu vào sổ từ</span>
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border/70 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="fleet-segmented"
                role="group"
                aria-label="Chế độ đọc song ngữ"
                data-testid="reading-bilingual-toggle"
              >
                <button
                  type="button"
                  aria-pressed={readingMode === 'en'}
                  data-testid="reading-mode-en"
                  className="fleet-segmented-btn min-h-11 px-3 text-xs font-semibold"
                  onClick={() => setReadingMode('en')}
                >
                  Chỉ tiếng Anh
                </button>
                <button
                  type="button"
                  aria-pressed={readingMode === 'bilingual'}
                  data-testid="reading-mode-bilingual"
                  className="fleet-segmented-btn min-h-11 px-3 text-xs font-semibold"
                  onClick={() => setReadingMode('bilingual')}
                >
                  Song ngữ
                </button>
              </div>

              {ttsSupported && (
                <div
                  className="fleet-segmented"
                  role="group"
                  aria-label="Chọn giọng đọc đoạn văn"
                  data-testid="reading-accent-toggle"
                >
                  <button
                    type="button"
                    aria-pressed={accent === 'en-US'}
                    data-testid="reading-accent-us"
                    className="fleet-segmented-btn min-h-11 min-w-11 px-2.5 text-xs font-semibold"
                    onClick={() => {
                      stopParagraphAudio();
                      setAccent('en-US');
                    }}
                  >
                    US
                  </button>
                  <button
                    type="button"
                    aria-pressed={accent === 'en-GB'}
                    data-testid="reading-accent-uk"
                    className="fleet-segmented-btn min-h-11 min-w-11 px-2.5 text-xs font-semibold"
                    onClick={() => {
                      stopParagraphAudio();
                      setAccent('en-GB');
                    }}
                  >
                    UK
                  </button>
                </div>
              )}
            </div>

            <div className="fleet-segmented" role="group" aria-label="Xem bài đọc hoặc từ vựng">
              <button
                type="button"
                aria-pressed={passageTab === 'passage'}
                data-testid="reading-tab-passage"
                className="fleet-segmented-btn min-h-11 px-3 text-xs font-semibold"
                onClick={() => setPassageTab('passage')}
              >
                Bài đọc
              </button>
              <button
                type="button"
                aria-pressed={passageTab === 'vocab'}
                data-testid="reading-tab-vocab"
                className="fleet-segmented-btn min-h-11 px-3 text-xs font-semibold tabular-nums"
                onClick={() => setPassageTab('vocab')}
              >
                Từ vựng ({keyVocab.length})
              </button>
            </div>
          </div>

          {passageTab === 'passage' ? (
            <SelectionTranslateWrapper
              enabled={true}
              enrollmentId={canSaveVocab ? session.enrollment_id : null}
              sourceLabel={prompt.passage_title}
              skill="reading"
              onSaved={() => {
                setLocalNotice('Đã lưu đoạn dịch vào sổ tay ôn tập.');
                onCardSaved?.();
              }}
            >
              <div className="learner-folio flex flex-col gap-3.5" data-scale={folioScale}>
                {paragraphs.map((para) => {
                  const isPlaying = playingParagraph === para.index;
                  const isFocused = focusedParagraph === para.index;
                  const paraVocab = keyVocab.filter((item) => item.paragraphIndex === para.index);
                  const paraNotes = paragraphExplanations[para.index] ?? [];

                  return (
                    <div
                      key={para.index}
                      id={`reading-paragraph-${session.id}-${para.index}`}
                      data-testid={`reading-paragraph-${para.index}`}
                      className={cn(
                        'flex flex-col gap-2 rounded-2xl border p-3.5 transition-colors duration-150',
                        isFocused ? 'border-primary bg-muted/35' : 'border-border/75 bg-card/60',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="inline-flex min-h-7 items-center justify-center rounded-full border border-border bg-secondary px-2.5 text-xs font-semibold text-secondary-foreground tabular-nums"
                          aria-label={`Đoạn ${para.index}`}
                        >
                          [{para.index}]
                        </span>

                        {ttsSupported && (
                          <Button
                            type="button"
                            variant={isPlaying ? 'default' : 'outline'}
                            size="sm"
                            className="rounded-full"
                            aria-pressed={isPlaying}
                            data-testid={`reading-paragraph-audio-${para.index}`}
                            onClick={() => handleToggleParagraphAudio(para.index, para.english)}
                          >
                            {isPlaying ? (
                              <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
                            ) : (
                              <IconVolume data-icon="inline-start" aria-hidden="true" />
                            )}
                            <span>
                              {isPlaying
                                ? `Dừng đoạn [${para.index}]`
                                : `Nghe đoạn [${para.index}]`}
                            </span>
                          </Button>
                        )}
                      </div>

                      <p className="m-0 min-w-0 whitespace-pre-wrap leading-relaxed text-foreground">
                        {renderParagraphBody(para.english, para.index)}
                      </p>

                      {readingMode === 'bilingual' && (
                        <div
                          className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-muted/35 px-3 py-2.5 font-sans text-xs leading-relaxed text-muted-foreground"
                          data-testid={`reading-bilingual-support-${para.index}`}
                        >
                          {para.vietnamese ? (
                            <p className="m-0 text-foreground">{para.vietnamese}</p>
                          ) : (
                            <>
                              {(() => {
                                const resolvedVocab = paraVocab.filter((item) => {
                                  const entry = vocabGlosses[item.normalized];
                                  if (!entry) return true;
                                  if (
                                    entry.source === 'fallback' &&
                                    /^Chưa có trong từ điển lõi/i.test(entry.primary_meaning_vi)
                                  ) {
                                    return false;
                                  }
                                  return true;
                                });
                                if (resolvedVocab.length > 0) {
                                  return (
                                    <div className="flex flex-col gap-1">
                                      <span className="font-semibold text-foreground">
                                        Nghĩa từ khóa đoạn [{para.index}]
                                      </span>
                                      <ul className="m-0 flex list-none flex-col gap-1 p-0">
                                        {resolvedVocab.map((item) => {
                                          const entry = vocabGlosses[item.normalized];
                                          return (
                                            <li
                                              key={item.normalized}
                                              className="flex flex-wrap items-baseline gap-1"
                                            >
                                              <span className="font-semibold text-foreground">
                                                {item.word}
                                                {entry?.ipa ? ` ${entry.ipa}` : ''}:
                                              </span>
                                              <span>
                                                {entry
                                                  ? entry.primary_meaning_vi
                                                  : glossesLoading
                                                    ? 'Đang tải nghĩa nhanh…'
                                                    : 'Chạm vào từ để tra chi tiết.'}
                                              </span>
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    </div>
                                  );
                                }
                                return (
                                  <span>
                                    Chạm bất kỳ từ nào trong đoạn [{para.index}] để tra nghĩa và lưu
                                    kèm câu gốc.
                                  </span>
                                );
                              })()}
                              {paraNotes.length > 0 && (
                                <div className="border-t border-border/60 pt-1.5 text-foreground">
                                  {paraNotes.map((note) => (
                                    <p key={note} className="m-0">
                                      {note}
                                    </p>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </SelectionTranslateWrapper>
          ) : (
            <div className="flex flex-col gap-2.5" data-testid="reading-vocab-panel">
              {keyVocab.length === 0 ? (
                <Empty>Chưa trích xuất được từ khóa riêng cho bài đọc này.</Empty>
              ) : (
                keyVocab.map((item) => {
                  const entry = vocabGlosses[item.normalized];
                  const isOpen = openVocabWord === item.normalized;
                  return (
                    <div
                      key={item.normalized}
                      className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-card/70 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <WordLookupPopover
                          word={item.word}
                          contextSentence={item.contextSentence}
                          enrollmentId={canSaveVocab ? session.enrollment_id : null}
                          skill="reading"
                          sourceLabel={prompt.passage_title}
                          open={isOpen}
                          onOpenChange={(nextOpen) =>
                            setOpenVocabWord(nextOpen ? item.normalized : null)
                          }
                          onSaved={() => {
                            setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
                            onCardSaved?.();
                          }}
                          trigger={
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-auto min-h-11 justify-start px-2 text-left font-semibold text-foreground"
                            >
                              <span>{item.word}</span>
                              {entry?.ipa && (
                                <span className="font-mono text-xs font-normal text-muted-foreground">
                                  {entry.ipa}
                                </span>
                              )}
                            </Button>
                          }
                        />

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="rounded-full tabular-nums"
                          aria-label={`Xem từ ${item.word} trong đoạn ${item.paragraphIndex}`}
                          onClick={() => jumpToParagraph(item.paragraphIndex)}
                        >
                          Đoạn [{item.paragraphIndex}]
                        </Button>
                      </div>

                      {entry && (
                        <p className="m-0 text-xs leading-relaxed text-foreground">
                          {entry.primary_meaning_vi}
                        </p>
                      )}
                      <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                        “{item.contextSentence}”
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {quickSelection && canSaveVocab && (
            <div className="fleet-row-wrap flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-sm text-foreground">{quickSelection}</strong>
                <span className="text-xs text-muted-foreground">Cụm từ đang chọn</span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => setQuickSelection(null)}
                >
                  Đóng
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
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
                  <span>Lưu vào sổ từ</span>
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
            <div className="flex flex-wrap items-center gap-2">
              {session.status === 'completed' && (
                <span className="pill positive">Đã hoàn thành</span>
              )}
              {highlightedSnippet && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    setHighlightedSnippet(null);
                    setFocusedParagraph(null);
                  }}
                >
                  Bỏ tô dẫn chứng
                </Button>
              )}
            </div>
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
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      const snippet = findEvidenceSnippet(
                        prompt.passage_text,
                        question.explanation ?? resultForQuestion?.explanation ?? question.prompt,
                      );
                      setHighlightedSnippet(snippet);
                      const paraIdx = findParagraphIndexForSnippet(paragraphs, snippet);
                      if (paraIdx) {
                        jumpToParagraph(paraIdx);
                      }
                    }}
                  >
                    Soi dẫn chứng
                  </Button>
                </div>

                {resultForQuestion && (
                  <div className="practice-question-explanation">
                    <div className="practice-badge-row mb-1">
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
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="rounded-full"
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
                          <IconBookmarkPlus data-icon="inline-start" aria-hidden="true" />
                          <span>Lưu vào sổ từ</span>
                        </Button>
                      )}
                    </div>
                    <p className="m-0">{question.explanation ?? resultForQuestion.explanation}</p>
                  </div>
                )}

                {!resultForQuestion && revealedCorrectOption && question.explanation && (
                  <div className="practice-question-explanation">
                    <div className="practice-badge-row mb-1">
                      <span className="pill positive">Đáp án: {revealedCorrectOption}</span>
                      {canSaveVocab && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="rounded-full"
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
                          <IconBookmarkPlus data-icon="inline-start" aria-hidden="true" />
                          <span>Lưu vào sổ từ</span>
                        </Button>
                      )}
                    </div>
                    <p className="m-0">{question.explanation}</p>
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
                  className="rounded-full"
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
                  <p className="m-0 w-full">{viewedFeedback.summary}</p>
                </section>
              )}
            </TabsContent>
          ))}
        </Tabs>
      )}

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
