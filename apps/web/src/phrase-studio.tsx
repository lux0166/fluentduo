import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBookmarkPlus,
  IconCheck,
  IconRefresh,
  IconVolume,
} from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { ClickableTextWithLookup } from './components/word-lookup-popover';
import { errorMessage } from './copy';
import { pickVoiceForAccent } from './lib/bilingual-reading-utils';
import {
  PHRASE_CATEGORIES,
  PHRASE_STUDIO_STEPS,
  buildPhraseReviewCardPayload,
  computePhraseModuleCompletionPercent,
  evaluateLearnerPhraseSentence,
  evaluatePhraseExerciseAnswer,
  filterAndSortPhraseModules,
  getPhraseCategoryMeta,
  mergeCompletedPhraseSteps,
  type PhraseCategory,
  type PhraseStepNumber,
  type PhraseStudioStep,
} from './lib/phrase-studio-utils';
import { Empty, LoadState, Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export type PhraseModulesListDto = Output<'/api/v1/ai-practice/phrase-modules'>;
export type PhraseModuleItemDto = PhraseModulesListDto['items'][number];
export type PhraseGroupSummaryDto = PhraseModulesListDto['groups'][number];
export type PhraseItemDto = PhraseModuleItemDto['phrases'][number];
export type PhraseLearnerSentenceDto = PhraseModuleItemDto['learner_sentences'][number];
type UpdatePhraseProgressBody = Input<
  '/api/v1/ai-practice/phrase-modules/{moduleKey}/progress',
  'put'
>;
type CreateReviewCardBody = Input<'/api/v1/ai-practice/review-cards', 'post'>;

export interface PhraseStudioProps {
  enrollmentId: string;
  canSaveVocab?: boolean;
  onCardSaved?: () => void;
  initialModuleKey?: string | undefined;
}

function speakEnglishPhrase(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 0.95;
    const voices =
      typeof window.speechSynthesis.getVoices === 'function'
        ? window.speechSynthesis.getVoices()
        : [];
    const voice = pickVoiceForAccent(voices, 'en-US');
    if (voice) utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore browser speech synthesis failures
  }
}

export function PhraseStudio({
  enrollmentId,
  canSaveVocab = false,
  onCardSaved,
  initialModuleKey,
}: PhraseStudioProps) {
  const modulesLoad = useLoad(`phrase-modules:${enrollmentId}`, (signal) =>
    request<PhraseModulesListDto>(
      `/ai-practice/phrase-modules?enrollment_id=${encodeURIComponent(enrollmentId)}`,
      { signal },
    ),
  );

  const [activeCategory, setActiveCategory] = useState<PhraseCategory>('collocations');
  const [selectedModuleKey, setSelectedModuleKey] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<PhraseStudioStep>('learn');
  const [overrideByKey, setOverrideByKey] = useState<Record<string, PhraseModuleItemDto>>({});
  const [savedCardKeys, setSavedCardKeys] = useState<Record<string, boolean>>({});
  const [localNotice, setLocalNotice] = useState('');

  // Step 2: Flashcard flip state
  const [flashcardIndex, setFlashcardIndex] = useState(0);
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [seenCardIds, setSeenCardIds] = useState<Record<string, boolean>>({});

  // Step 3: Practice state
  const [practiceInputMode, setPracticeInputMode] = useState<'choice' | 'fill'>('choice');
  const [practiceAnswers, setPracticeAnswers] = useState<Record<string, string>>({});
  const [practiceChecked, setPracticeChecked] = useState<Record<string, boolean>>({});

  // Step 4: Use state (learner's own sentences)
  const [sentenceDrafts, setSentenceDrafts] = useState<Record<string, string>>({});
  const [showModels, setShowModels] = useState(false);

  const saveCardAction = useAction();
  const progressAction = useAction();
  const appliedInitialModuleRef = useRef<string | null>(null);

  const ttsSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function';

  useEffect(() => {
    setSelectedModuleKey(null);
    setOverrideByKey({});
    setSavedCardKeys({});
    setLocalNotice('');
  }, [enrollmentId]);

  const rawItems = modulesLoad.result.state === 'ready' ? modulesLoad.result.data.items : [];
  const rawGroups = modulesLoad.result.state === 'ready' ? modulesLoad.result.data.groups : [];

  const mergedItems = useMemo(
    () => rawItems.map((item) => overrideByKey[item.module_key] ?? item),
    [rawItems, overrideByKey],
  );

  const visibleModules = useMemo(
    () => filterAndSortPhraseModules(mergedItems, activeCategory),
    [mergedItems, activeCategory],
  );

  const activeModule = useMemo(
    () =>
      selectedModuleKey
        ? (mergedItems.find((item) => item.module_key === selectedModuleKey) ?? null)
        : null,
    [mergedItems, selectedModuleKey],
  );

  const activeGroupSummary = useMemo(
    () => rawGroups.find((g) => g.key === activeCategory) ?? null,
    [rawGroups, activeCategory],
  );

  const activeCategoryMeta = getPhraseCategoryMeta(activeCategory);

  useEffect(() => {
    if (!initialModuleKey || appliedInitialModuleRef.current === initialModuleKey) return;
    const matched = mergedItems.find((item) => item.module_key === initialModuleKey);
    if (matched) {
      appliedInitialModuleRef.current = initialModuleKey;
      setActiveCategory(matched.group);
      openModule(matched);
    }
  }, [initialModuleKey, mergedItems]);

  function openModule(mod: PhraseModuleItemDto) {
    setSelectedModuleKey(mod.module_key);
    setActiveStep('learn');
    setFlashcardIndex(0);
    setFlashcardFlipped(false);
    setSeenCardIds({});
    setPracticeInputMode('choice');
    setPracticeAnswers({});
    setPracticeChecked({});
    const initialDrafts: Record<string, string> = {};
    for (const target of mod.use_prompt.target_phrases) {
      const saved = mod.learner_sentences.find(
        (entry) => entry.phrase_en.toLowerCase() === target.toLowerCase(),
      );
      initialDrafts[target] = saved?.sentence_en ?? '';
    }
    setSentenceDrafts(initialDrafts);
    setShowModels(mod.learner_sentences.length > 0);
    setLocalNotice('');
    progressAction.clearError();
    saveCardAction.clearError();
  }

  function persistModuleProgress(
    mod: PhraseModuleItemDto,
    stepCompleted: PhraseStepNumber,
    extra?: {
      practiceScorePct?: number | null;
      learnerSentences?: PhraseLearnerSentenceDto[];
      markCompleted?: boolean;
      nextStep?: PhraseStudioStep;
      successMessage?: string;
    },
  ) {
    const nextSteps = mergeCompletedPhraseSteps(mod.completed_steps, stepCompleted);
    const body: UpdatePhraseProgressBody = {
      enrollment_id: enrollmentId,
      completed_steps: nextSteps,
      ...(extra?.practiceScorePct !== undefined
        ? { practice_score_pct: extra.practiceScorePct }
        : {}),
      ...(extra?.learnerSentences ? { learner_sentences: extra.learnerSentences } : {}),
      ...(extra?.markCompleted ? { mark_completed: true } : {}),
    };

    void progressAction.run(
      async () => {
        const updated = await progressAction.send<PhraseModuleItemDto>(
          `/ai-practice/phrase-modules/${encodeURIComponent(mod.module_key)}/progress`,
          { method: 'PUT', body },
          true,
        );
        setOverrideByKey((prev) => ({
          ...prev,
          [mod.module_key]: {
            ...mod,
            ...updated,
            completed_steps: updated?.completed_steps ?? nextSteps,
            learner_sentences:
              updated?.learner_sentences ?? extra?.learnerSentences ?? mod.learner_sentences,
          },
        }));
        if (extra?.nextStep) {
          setActiveStep(extra.nextStep);
        }
        if (extra?.successMessage) {
          setLocalNotice(extra.successMessage);
        }
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleSavePhraseToDeck(mod: PhraseModuleItemDto, item: PhraseItemDto) {
    const key = `${mod.module_key}:${item.id}`;
    if (!canSaveVocab || saveCardAction.busy || savedCardKeys[key]) return;
    const payload: CreateReviewCardBody = buildPhraseReviewCardPayload({
      enrollmentId,
      phrase: item.phrase_en,
      meaningVi: item.meaning_vi,
      exampleEn: item.example_en,
      exampleVi: item.example_vi,
      moduleTitle: mod.title_vi,
      category: mod.group,
    });

    void saveCardAction.run(
      async () => {
        await saveCardAction.send(
          '/ai-practice/review-cards',
          { method: 'POST', body: payload },
          true,
        );
        setSavedCardKeys((prev) => ({ ...prev, [key]: true }));
        setLocalNotice(`Đã lưu "${item.phrase_en}" vào bộ thẻ ${payload.deck_name}.`);
        onCardSaved?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  if (modulesLoad.result.state !== 'ready') {
    return (
      <Card
        className="rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none"
        data-testid="phrase-studio"
      >
        <CardContent className="p-5 sm:p-6">
          <LoadState
            {...(modulesLoad.result.state === 'error' && {
              message: modulesLoad.result.message,
              retry: modulesLoad.reload,
            })}
          />
        </CardContent>
      </Card>
    );
  }

  if (activeModule) {
    const completedSet = new Set(activeModule.completed_steps);
    const completionPct = computePhraseModuleCompletionPercent(activeModule.completed_steps);
    const currentFlashcard =
      activeModule.phrases[
        Math.min(flashcardIndex, Math.max(0, activeModule.phrases.length - 1))
      ] ?? null;

    const checkedQuestions = activeModule.practice_questions.filter((q) => practiceChecked[q.id]);
    const correctQuestions = checkedQuestions.filter(
      (q) =>
        evaluatePhraseExerciseAnswer(
          { kind: practiceInputMode, correctAnswer: q.correct_option },
          practiceAnswers[q.id] ?? '',
        ).isCorrect,
    );
    const allPracticeChecked =
      activeModule.practice_questions.length > 0 &&
      checkedQuestions.length === activeModule.practice_questions.length;

    const useEvaluations = activeModule.use_prompt.target_phrases.map((target) => ({
      target,
      draft: sentenceDrafts[target] ?? '',
      evalResult: evaluateLearnerPhraseSentence(sentenceDrafts[target] ?? '', target),
    }));
    const validLearnerSentences: PhraseLearnerSentenceDto[] = useEvaluations
      .filter((entry) => entry.draft.trim().length >= 3)
      .map((entry) => ({
        phrase_en: entry.target,
        sentence_en: entry.draft.trim().slice(0, 400),
      }));

    return (
      <section
        className="flex min-w-0 flex-col gap-4"
        aria-label="Học cụm từ theo 4 bước"
        data-testid="phrase-module-workspace"
      >
        {localNotice && <Notice>{localNotice}</Notice>}
        {saveCardAction.error && <Notice error>{saveCardAction.error}</Notice>}
        {progressAction.error && <Notice error>{progressAction.error}</Notice>}

        <Card className="rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none">
          <CardContent className="flex min-w-0 flex-col gap-5 p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => setSelectedModuleKey(null)}
                    data-testid="phrase-back-btn"
                  >
                    <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
                    <span>Danh sách bài</span>
                  </Button>
                  <Badge variant="outline">{activeModule.cefr_level}</Badge>
                  <Badge variant="secondary" className="tabular-nums">
                    {completionPct}% hoàn thành
                  </Badge>
                  {activeModule.assigned_by_teacher_id && (
                    <Badge variant="warning" data-testid="phrase-teacher-assigned-badge">
                      Giáo viên giao
                    </Badge>
                  )}
                </div>
                <h2 className="m-0 text-lg font-semibold tracking-tight text-foreground">
                  {activeModule.title_vi}
                </h2>
                {activeModule.assigned_note && (
                  <p className="m-0 text-xs text-muted-foreground">
                    Ghi chú giáo viên: {activeModule.assigned_note}
                  </p>
                )}
              </div>
            </div>

            <div
              role="tablist"
              aria-label="4 bước học cụm từ"
              data-testid="phrase-step-bar"
              className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border/80 bg-muted/60 p-1.5 sm:grid-cols-4"
            >
              {PHRASE_STUDIO_STEPS.map((step) => {
                const isSelected = activeStep === step.id;
                const isDone = completedSet.has(step.stepNumber);
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    data-testid={`phrase-step-tab-${step.id}`}
                    onClick={() => setActiveStep(step.id)}
                    className={cn(
                      'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                      isSelected
                        ? 'border-border bg-card text-foreground shadow-2xs'
                        : 'border-transparent bg-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{step.label}</span>
                    {isDone && (
                      <IconCheck
                        size={14}
                        className="shrink-0 text-status-success-fg"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {activeStep === 'learn' && (
              <div className="flex flex-col gap-4" data-testid="phrase-step-learn">
                <div className="grid gap-3 rounded-2xl border border-border/80 bg-muted/30 p-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1 rounded-xl border border-status-danger-border/60 bg-status-danger-bg/50 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-status-danger-fg">
                      {activeCategoryMeta.contrastPair.wrongLabel}
                    </span>
                    <span className="text-sm font-medium text-foreground line-through">
                      {activeModule.contrast_pair.wrong_en}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 rounded-xl border border-status-success-border/60 bg-status-success-bg/50 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-status-success-fg">
                      {activeCategoryMeta.contrastPair.rightLabel}
                    </span>
                    <span className="text-sm font-semibold text-foreground">
                      {activeModule.contrast_pair.right_en}
                    </span>
                  </div>
                  {activeModule.contrast_pair.note_vi && (
                    <p className="m-0 text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                      {activeModule.contrast_pair.note_vi}
                    </p>
                  )}
                </div>

                {activeModule.rules_vi.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-card p-4">
                    <h3 className="m-0 text-sm font-semibold text-foreground">Quy tắc nhanh</h3>
                    <ul className="m-0 flex flex-col gap-1.5 pl-4 text-sm text-foreground">
                      {activeModule.rules_vi.map((rule, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {rule}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid gap-3 md:grid-cols-2">
                  {activeModule.phrases.map((item) => {
                    const cardKey = `${activeModule.module_key}:${item.id}`;
                    const isSaved = Boolean(savedCardKeys[cardKey]);
                    return (
                      <article
                        key={item.id}
                        className="flex flex-col justify-between gap-3 rounded-2xl border border-border/80 bg-card p-4"
                      >
                        <div className="flex flex-col gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-base font-semibold text-foreground">
                                {item.phrase_en}
                              </span>
                              {item.ipa && (
                                <span className="font-mono text-xs text-muted-foreground">
                                  {item.ipa}
                                </span>
                              )}
                            </div>
                            {ttsSupported && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="min-h-11 min-w-11 shrink-0 rounded-full"
                                aria-label={`Nghe phát âm ${item.phrase_en}`}
                                onClick={() => speakEnglishPhrase(item.phrase_en)}
                              >
                                <IconVolume aria-hidden="true" />
                              </Button>
                            )}
                          </div>

                          <p className="m-0 text-sm font-medium text-foreground">
                            {item.meaning_vi}
                          </p>

                          <div className="flex flex-col gap-1 rounded-xl border border-border/70 bg-muted/25 px-3 py-2 text-xs">
                            <p className="m-0 font-medium text-foreground">
                              <ClickableTextWithLookup
                                text={item.example_en}
                                enrollmentId={canSaveVocab ? enrollmentId : null}
                                skill="speaking"
                                sourceLabel={activeModule.title_vi}
                                onWordSaved={() => {
                                  setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
                                  onCardSaved?.();
                                }}
                              />
                            </p>
                            <p className="m-0 text-muted-foreground">{item.example_vi}</p>
                          </div>

                          {item.vietnamese_trap_vi && (
                            <p className="m-0 rounded-xl border border-status-warning-border/70 bg-status-warning-bg/50 px-3 py-2 text-xs text-foreground">
                              <strong className="font-semibold text-status-warning-fg">
                                Hay nhầm:{' '}
                              </strong>
                              {item.vietnamese_trap_vi}
                            </p>
                          )}
                        </div>

                        {canSaveVocab && (
                          <Button
                            type="button"
                            variant={isSaved ? 'outline' : 'secondary'}
                            size="sm"
                            disabled={saveCardAction.busy || isSaved}
                            data-testid={`phrase-save-card-${item.id}`}
                            onClick={() => handleSavePhraseToDeck(activeModule, item)}
                            className="self-start rounded-full"
                          >
                            {isSaved ? (
                              <IconCheck data-icon="inline-start" aria-hidden="true" />
                            ) : (
                              <IconBookmarkPlus data-icon="inline-start" aria-hidden="true" />
                            )}
                            <span>{isSaved ? 'Đã lưu vào bộ thẻ' : 'Lưu vào bộ thẻ'}</span>
                          </Button>
                        )}
                      </article>
                    );
                  })}
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-3">
                  <Button
                    type="button"
                    className="rounded-full"
                    disabled={progressAction.busy}
                    data-testid="phrase-complete-learn-btn"
                    onClick={() =>
                      persistModuleProgress(activeModule, 1, {
                        nextStep: 'flashcards',
                      })
                    }
                  >
                    <span>Tiếp sang 2. Lật thẻ</span>
                    <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}

            {activeStep === 'flashcards' && currentFlashcard && (
              <div className="flex flex-col gap-4" data-testid="phrase-step-flashcards">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="outline" className="tabular-nums">
                    Thẻ {flashcardIndex + 1}/{activeModule.phrases.length}
                  </Badge>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Đã xem {Object.keys(seenCardIds).length}/{activeModule.phrases.length} thẻ
                  </span>
                </div>

                <div
                  className="flex min-h-56 flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-6"
                  data-testid="phrase-flashcard-surface"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-xl font-semibold tracking-tight text-foreground">
                        {currentFlashcard.phrase_en}
                      </span>
                      {currentFlashcard.ipa && (
                        <span className="font-mono text-xs text-muted-foreground">
                          {currentFlashcard.ipa}
                        </span>
                      )}
                    </div>
                    {ttsSupported && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full"
                        onClick={() => speakEnglishPhrase(currentFlashcard.phrase_en)}
                      >
                        <IconVolume data-icon="inline-start" aria-hidden="true" />
                        <span>Nghe</span>
                      </Button>
                    )}
                  </div>

                  {flashcardFlipped ? (
                    <div className="flex flex-col gap-2 border-t border-border/70 pt-4">
                      <p className="m-0 text-base font-semibold text-foreground">
                        {currentFlashcard.meaning_vi}
                      </p>
                      <p className="m-0 text-sm text-foreground">{currentFlashcard.example_en}</p>
                      <p className="m-0 text-xs text-muted-foreground">
                        {currentFlashcard.example_vi}
                      </p>
                      {currentFlashcard.vietnamese_trap_vi && (
                        <p className="m-0 text-xs text-status-warning-fg">
                          Hay nhầm: {currentFlashcard.vietnamese_trap_vi}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-center py-4">
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-full"
                        data-testid="phrase-flashcard-flip-btn"
                        onClick={() => {
                          setFlashcardFlipped(true);
                          setSeenCardIds((prev) => ({ ...prev, [currentFlashcard.id]: true }));
                        }}
                      >
                        Lật xem nghĩa và ví dụ
                      </Button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full"
                        disabled={flashcardIndex === 0}
                        onClick={() => {
                          setFlashcardIndex((idx) => Math.max(0, idx - 1));
                          setFlashcardFlipped(false);
                        }}
                      >
                        <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
                        <span>Thẻ trước</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full"
                        disabled={flashcardIndex >= activeModule.phrases.length - 1}
                        onClick={() => {
                          setSeenCardIds((prev) => ({ ...prev, [currentFlashcard.id]: true }));
                          setFlashcardIndex((idx) =>
                            Math.min(activeModule.phrases.length - 1, idx + 1),
                          );
                          setFlashcardFlipped(false);
                        }}
                      >
                        <span>Thẻ tiếp</span>
                        <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                      </Button>
                    </div>

                    {canSaveVocab && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="rounded-full"
                        disabled={
                          saveCardAction.busy ||
                          Boolean(
                            savedCardKeys[`${activeModule.module_key}:${currentFlashcard.id}`],
                          )
                        }
                        onClick={() => handleSavePhraseToDeck(activeModule, currentFlashcard)}
                      >
                        <IconBookmarkPlus data-icon="inline-start" aria-hidden="true" />
                        <span>
                          {savedCardKeys[`${activeModule.module_key}:${currentFlashcard.id}`]
                            ? 'Đã lưu'
                            : 'Lưu vào bộ thẻ'}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-3">
                  <Button
                    type="button"
                    className="rounded-full"
                    disabled={progressAction.busy}
                    data-testid="phrase-complete-flashcards-btn"
                    onClick={() =>
                      persistModuleProgress(activeModule, 2, {
                        nextStep: 'practice',
                      })
                    }
                  >
                    <span>Tiếp sang 3. Luyện tập</span>
                    <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}

            {activeStep === 'practice' && (
              <div className="flex flex-col gap-4" data-testid="phrase-step-practice">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Kiểu trả lời luyện cụm"
                    className="inline-flex gap-1 rounded-full border border-border bg-muted/60 p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={practiceInputMode === 'choice'}
                      onClick={() => setPracticeInputMode('choice')}
                      className={cn(
                        'min-h-9 cursor-pointer rounded-full px-3 text-xs font-semibold transition-colors',
                        practiceInputMode === 'choice'
                          ? 'bg-card text-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Chọn đáp án
                    </button>
                    <button
                      type="button"
                      aria-pressed={practiceInputMode === 'fill'}
                      onClick={() => setPracticeInputMode('fill')}
                      className={cn(
                        'min-h-9 cursor-pointer rounded-full px-3 text-xs font-semibold transition-colors',
                        practiceInputMode === 'fill'
                          ? 'bg-card text-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Tự gõ điền trống
                    </button>
                  </div>

                  {checkedQuestions.length > 0 && (
                    <Badge variant="outline" className="tabular-nums">
                      Đúng {correctQuestions.length}/{activeModule.practice_questions.length} câu
                    </Badge>
                  )}
                </div>

                <div className="flex flex-col gap-3">
                  {activeModule.practice_questions.map((question, idx) => {
                    const userValue = practiceAnswers[question.id] ?? '';
                    const isChecked = Boolean(practiceChecked[question.id]);
                    const evaluation = isChecked
                      ? evaluatePhraseExerciseAnswer(
                          { kind: practiceInputMode, correctAnswer: question.correct_option },
                          userValue,
                        )
                      : null;

                    return (
                      <div
                        key={question.id}
                        className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-4"
                        data-testid={`phrase-practice-q-${idx + 1}`}
                      >
                        <div className="flex flex-col gap-1">
                          <span className="text-xs font-medium text-muted-foreground">
                            Câu {idx + 1}: {question.prompt_vi}
                          </span>
                          <p className="m-0 text-sm font-semibold text-foreground">
                            {question.sentence_with_blank}
                          </p>
                        </div>

                        {practiceInputMode === 'choice' ? (
                          <div
                            className="flex flex-wrap gap-2"
                            role="radiogroup"
                            aria-label={`Đáp án câu ${idx + 1}`}
                          >
                            {question.options.map((opt) => {
                              const selected = userValue === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  onClick={() => {
                                    setPracticeAnswers((prev) => ({ ...prev, [question.id]: opt }));
                                    setPracticeChecked((prev) => ({
                                      ...prev,
                                      [question.id]: true,
                                    }));
                                  }}
                                  className={cn(
                                    'inline-flex min-h-11 cursor-pointer items-center rounded-xl border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                                    selected && evaluation?.isCorrect
                                      ? 'border-status-success-border bg-status-success-bg text-status-success-fg'
                                      : selected && evaluation && !evaluation.isCorrect
                                        ? 'border-status-danger-border bg-status-danger-bg text-status-danger-fg'
                                        : selected
                                          ? 'border-primary bg-primary text-primary-foreground'
                                          : 'border-border bg-background text-foreground hover:bg-muted',
                                  )}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <label htmlFor={`phrase-fill-${question.id}`} className="sr-only">
                              Điền cụm từ câu {idx + 1}
                            </label>
                            <TextInput
                              id={`phrase-fill-${question.id}`}
                              value={userValue}
                              onChange={(event) => {
                                setPracticeAnswers((prev) => ({
                                  ...prev,
                                  [question.id]: event.target.value,
                                }));
                                setPracticeChecked((prev) => ({ ...prev, [question.id]: false }));
                              }}
                              placeholder="Nhập cụm từ cần điền..."
                              className="max-w-xs text-sm"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!userValue.trim()}
                              onClick={() =>
                                setPracticeChecked((prev) => ({ ...prev, [question.id]: true }))
                              }
                            >
                              Kiểm tra
                            </Button>
                          </div>
                        )}

                        {evaluation && (
                          <div
                            className={cn(
                              'rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed',
                              evaluation.isCorrect
                                ? 'border-status-success-border bg-status-success-bg/60 text-foreground'
                                : 'border-status-danger-border bg-status-danger-bg/60 text-foreground',
                            )}
                          >
                            <strong className="font-semibold">{evaluation.feedbackVi} </strong>
                            <span>{question.explanation_vi}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-3">
                  <Button
                    type="button"
                    className="rounded-full"
                    disabled={progressAction.busy || !allPracticeChecked}
                    data-testid="phrase-complete-practice-btn"
                    onClick={() => {
                      const scorePct = Math.round(
                        (correctQuestions.length /
                          Math.max(1, activeModule.practice_questions.length)) *
                          100,
                      );
                      persistModuleProgress(activeModule, 3, {
                        practiceScorePct: scorePct,
                        nextStep: 'use',
                      });
                    }}
                  >
                    <span>Tiếp sang 4. Tự đặt câu</span>
                    <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}

            {activeStep === 'use' && (
              <div className="flex flex-col gap-4" data-testid="phrase-step-use">
                <div className="rounded-2xl border border-border/80 bg-muted/25 px-4 py-3 text-sm text-foreground">
                  {activeModule.use_prompt.prompt_vi}
                </div>

                <div className="flex flex-col gap-3">
                  {useEvaluations.map(({ target, draft, evalResult }, idx) => (
                    <div
                      key={target}
                      className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-card p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor={`phrase-use-input-${idx}`}
                          className="text-sm font-semibold text-foreground"
                        >
                          Đặt câu với: {target}
                        </label>
                        {draft.trim().length > 0 && (
                          <Badge variant={evalResult.isValid ? 'success' : 'warning'}>
                            {evalResult.isValid ? 'Đạt cụm mục tiêu' : 'Cần bổ sung'}
                          </Badge>
                        )}
                      </div>
                      <Textarea
                        id={`phrase-use-input-${idx}`}
                        rows={2}
                        maxLength={400}
                        value={draft}
                        data-testid={`phrase-use-input-${idx}`}
                        onChange={(event) =>
                          setSentenceDrafts((prev) => ({ ...prev, [target]: event.target.value }))
                        }
                        placeholder="Viết câu tiếng Anh của bạn tại đây..."
                        className="text-sm"
                      />
                      {draft.trim().length > 0 && (
                        <p className="m-0 text-xs text-muted-foreground">{evalResult.feedbackVi}</p>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => setShowModels((prev) => !prev)}
                  >
                    {showModels ? 'Ẩn câu mẫu đối chiếu' : 'Xem câu mẫu đối chiếu'}
                  </Button>

                  <Button
                    type="button"
                    className="rounded-full"
                    disabled={progressAction.busy || validLearnerSentences.length === 0}
                    data-testid="phrase-use-save-btn"
                    onClick={() => {
                      setShowModels(true);
                      persistModuleProgress(activeModule, 4, {
                        learnerSentences: validLearnerSentences,
                        markCompleted: true,
                        successMessage:
                          'Đã lưu câu tự đặt. Giáo viên có thể xem câu của bạn để góp ý trong buổi học.',
                      });
                    }}
                  >
                    <IconCheck data-icon="inline-start" aria-hidden="true" />
                    <span>{progressAction.busy ? 'Đang lưu…' : 'Lưu câu tự đặt'}</span>
                  </Button>
                </div>

                {showModels && activeModule.use_prompt.model_sentences.length > 0 && (
                  <div
                    className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-muted/30 p-4"
                    data-testid="phrase-model-sentences"
                  >
                    <h3 className="m-0 text-sm font-semibold text-foreground">Câu mẫu tham khảo</h3>
                    <ul className="m-0 flex flex-col gap-1.5 pl-4 text-sm text-foreground">
                      {activeModule.use_prompt.model_sentences.map((sentence, idx) => (
                        <li key={idx} className="leading-relaxed">
                          <ClickableTextWithLookup
                            text={sentence}
                            enrollmentId={canSaveVocab ? enrollmentId : null}
                            skill="speaking"
                            sourceLabel={activeModule.title_vi}
                            onWordSaved={() => {
                              setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
                              onCardSaved?.();
                            }}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    );
  }

  const bannerWrong =
    activeGroupSummary?.contrast_pair.wrong_en ?? activeCategoryMeta.contrastPair.wrongExample;
  const bannerRight =
    activeGroupSummary?.contrast_pair.right_en ?? activeCategoryMeta.contrastPair.rightExample;
  const bannerNote = activeGroupSummary?.contrast_pair.note_vi ?? '';

  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-label="Cụm từ thực chiến"
      data-testid="phrase-studio"
    >
      {localNotice && <Notice>{localNotice}</Notice>}

      <Card className="rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none">
        <CardContent className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
              Danh mục 4 nhóm cụm từ
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={modulesLoad.reload}
            >
              <IconRefresh data-icon="inline-start" aria-hidden="true" />
              <span>Làm mới</span>
            </Button>
          </div>

          <div
            role="tablist"
            aria-label="Nhóm cụm từ thực chiến"
            data-testid="phrase-category-tabs"
            className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border/80 bg-muted/60 p-1.5 lg:grid-cols-4"
          >
            {PHRASE_CATEGORIES.map((category) => {
              const selected = activeCategory === category.id;
              const summary = rawGroups.find((g) => g.key === category.id);
              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`phrase-category-tab-${category.id}`}
                  onClick={() => setActiveCategory(category.id)}
                  className={cn(
                    'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? 'border-border bg-card text-foreground shadow-2xs'
                      : 'border-transparent bg-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span>{category.label}</span>
                  {summary && (
                    <span className="tabular-nums opacity-70">
                      ({summary.completed_count}/{summary.total_count})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div
            className="grid gap-2.5 rounded-2xl border border-border/80 bg-muted/30 p-4 sm:grid-cols-2"
            data-testid="phrase-contrast-banner"
          >
            <div className="flex flex-col gap-1 rounded-xl border border-status-danger-border/60 bg-status-danger-bg/50 px-3.5 py-2.5">
              <span className="text-xs font-semibold text-status-danger-fg">
                {activeCategoryMeta.contrastPair.wrongLabel}
              </span>
              <span className="text-sm font-medium text-foreground line-through">
                {bannerWrong}
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-xl border border-status-success-border/60 bg-status-success-bg/50 px-3.5 py-2.5">
              <span className="text-xs font-semibold text-status-success-fg">
                {activeCategoryMeta.contrastPair.rightLabel}
              </span>
              <span className="text-sm font-semibold text-foreground">{bannerRight}</span>
            </div>
            {bannerNote && (
              <p className="m-0 text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                {bannerNote}
              </p>
            )}
          </div>

          {visibleModules.length === 0 ? (
            <Empty>Chưa có bài cụm từ trong nhóm này.</Empty>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {visibleModules.map((mod) => {
                const pct = computePhraseModuleCompletionPercent(mod.completed_steps);
                return (
                  <article
                    key={mod.module_key}
                    data-testid={`phrase-module-card-${mod.module_key}`}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-border/80 bg-card p-4"
                  >
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline">{mod.cefr_level}</Badge>
                        <Badge variant="secondary" className="tabular-nums">
                          {mod.phrases.length} cụm
                        </Badge>
                        <Badge variant="outline" className="tabular-nums">
                          {mod.estimated_minutes} phút
                        </Badge>
                        {mod.assigned_by_teacher_id && (
                          <Badge variant="warning" data-testid="phrase-teacher-assigned-badge">
                            Giáo viên giao
                          </Badge>
                        )}
                      </div>

                      <h3 className="m-0 text-sm font-semibold text-foreground">{mod.title_vi}</h3>
                      {mod.assigned_note && (
                        <p className="m-0 text-xs text-muted-foreground">
                          Ghi chú giáo viên: {mod.assigned_note}
                        </p>
                      )}

                      <div className="flex flex-col gap-1 pt-1">
                        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                          <span>Tiến độ 4 bước</span>
                          <span>{mod.completed_steps.length}/4</span>
                        </div>
                        <Progress value={pct} className="h-1.5" />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      {mod.learner_sentences.length > 0 ? (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          Đã đặt {mod.learner_sentences.length} câu
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {mod.practice_score_pct !== null
                            ? `Luyện tập: ${mod.practice_score_pct}%`
                            : 'Chưa bắt đầu'}
                        </span>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant={pct > 0 ? 'outline' : 'default'}
                        className="rounded-full"
                        data-testid={`phrase-open-module-${mod.module_key}`}
                        onClick={() => openModule(mod)}
                      >
                        <span>{pct === 100 ? 'Ôn lại' : pct > 0 ? 'Học tiếp' : 'Bắt đầu'}</span>
                        <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
