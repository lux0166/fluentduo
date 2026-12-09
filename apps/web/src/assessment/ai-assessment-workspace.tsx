import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconClock,
  IconFlag,
  IconFlagFilled,
} from '@tabler/icons-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { request } from '../api';
import { errorMessage } from '../copy';
import {
  firstConversationAssessmentApi,
  loadQuickCheck,
  type QuickCheckUpdate,
  type QuickCheckView,
} from '../first-conversation-data';
import {
  AI_SECTION_LABELS_VI,
  combineWritingDraftsForCompat,
  countAiEnglishWords,
  countCompletedWritingTasks,
  describeAiWritingReadiness,
  extractClozeBlankNumber,
  formatAiExamShortCode,
  getAiExamParts,
  initWritingDrafts,
  mergeWritingDraftsLocalWins,
  resolvePartForQuestionSection,
  resolvePassagesForQuestion,
  splitClozePassageBody,
  type AiExamPartDescriptor,
  type AiWritingDraftsState,
  type AiWritingTaskId,
} from './ai-assessment-state';
import {
  clampSubmittedElapsedSeconds,
  computeInitialElapsedSeconds,
  isAssessmentTimeoutError,
  isInvalidStateError,
  isVersionConflictError,
  mergeResponsesLocalWins,
  type SaveSyncState,
} from './deep-assessment-state';

export type AiExamData = NonNullable<QuickCheckView['ai_exam']>;
export type AiExamQuestion = AiExamData['questions'][number];
export type AiOptionKey = 'a' | 'b' | 'c' | 'd';

type Session = NonNullable<QuickCheckView['session']>;
type DoubleDocView = 'both' | 'doc1' | 'doc2';

const AI_SUBMIT_TIMEOUT_MS = 120_000;
const OPTION_LETTERS: Record<AiOptionKey, string> = { a: 'A', b: 'B', c: 'C', d: 'D' };

function formatElapsed(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function toAiOptionRecord(raw: Record<string, string>): Record<string, AiOptionKey> {
  const out: Record<string, AiOptionKey> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === 'a' || v === 'b' || v === 'c' || v === 'd') out[k] = v;
  }
  return out;
}

function randomKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function sendAssessmentPatch(body: QuickCheckUpdate, timeoutMs?: number): Promise<void> {
  await request<void>(firstConversationAssessmentApi, {
    method: 'PATCH',
    body,
    key: randomKey(),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  });
}

type DraftSnapshot = {
  responses: Record<string, AiOptionKey>;
  writing_drafts: AiWritingDraftsState;
  flagged: string[];
};

function renderClozeBody(body: string, activeBlankNumber: number | null) {
  const segments = splitClozePassageBody(body);
  return segments.map((seg, index) => {
    if (seg.type === 'text') {
      return <span key={`txt-${index}`}>{seg.text}</span>;
    }
    const isActive = activeBlankNumber !== null && seg.number === activeBlankNumber;
    return (
      <span
        key={`blank-${seg.number}-${index}`}
        className="aw-cbt-blank"
        data-active={isActive ? 'true' : undefined}
        data-testid={isActive ? 'ai-cloze-active-blank' : undefined}
      >
        [{seg.number}]
      </span>
    );
  });
}

export function AiAssessmentWorkspace({
  exam,
  session,
  saveNowRef,
  onSaveStateChange,
  onSubmitted,
}: {
  exam: AiExamData;
  session: Session;
  saveNowRef: MutableRefObject<(() => void) | null>;
  onSaveStateChange: (state: SaveSyncState) => void;
  onSubmitted: () => void;
}) {
  const isV2 = exam.version === 'ai-placement-v2';
  const fallbackWritingTask = useMemo(
    () => ({
      ...exam.writing_task,
      id: 'task1' as const,
      weight: 1,
    }),
    [exam.writing_task],
  );
  const writingTasks = useMemo(() => {
    if (Array.isArray(exam.writing_tasks) && exam.writing_tasks.length > 0) {
      return exam.writing_tasks;
    }
    return [fallbackWritingTask];
  }, [exam.writing_tasks, fallbackWritingTask]);
  const hasDualWriting = writingTasks.length >= 2;
  const minRequiredWritingWords = isV2 ? 15 : 10;

  const initialDrafts = useMemo(() => initWritingDrafts(session), [session]);

  const [answers, setAnswers] = useState<Record<string, AiOptionKey>>(() =>
    toAiOptionRecord(session.responses),
  );
  const [writingDrafts, setWritingDrafts] = useState<AiWritingDraftsState>(() => initialDrafts);
  const [flagged, setFlagged] = useState<Set<string>>(() => new Set(session.flagged_questions));
  const [activeSlot, setActiveSlot] = useState<string>(() => {
    const firstUnanswered = exam.questions.find((q) => !session.responses[q.id]);
    if (firstUnanswered) return firstUnanswered.id;
    if (!initialDrafts.task1.trim()) return 'writing:task1';
    if (hasDualWriting && !initialDrafts.task2.trim()) return 'writing:task2';
    return exam.questions[0]?.id ?? 'writing:task1';
  });
  const [mobileReadingPane, setMobileReadingPane] = useState<'passage' | 'questions'>('passage');
  const [doubleDocView, setDoubleDocView] = useState<DoubleDocView>('both');
  const [mobileMatrixOpen, setMobileMatrixOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitStepIndex, setSubmitStepIndex] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() =>
    computeInitialElapsedSeconds(session.started_at),
  );

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const writingDraftsRef = useRef(writingDrafts);
  writingDraftsRef.current = writingDrafts;
  const flaggedRef = useRef(flagged);
  flaggedRef.current = flagged;
  const versionRef = useRef(session.version);
  const flushingRef = useRef(false);
  const pendingDraftRef = useRef<DraftSnapshot | null>(null);
  const timerRef = useRef<number | null>(null);
  const onSaveStateRef = useRef(onSaveStateChange);
  onSaveStateRef.current = onSaveStateChange;
  const onSubmittedRef = useRef(onSubmitted);
  onSubmittedRef.current = onSubmitted;

  const submitSteps = useMemo(
    () => [
      `Đang chấm ${exam.total_questions} câu trắc nghiệm theo mã đề`,
      hasDualWriting
        ? 'Đang đánh giá 2 bài Viết theo 4 tiêu chí'
        : 'Đang đánh giá bài Viết theo 4 tiêu chí',
      'Đang tổng hợp kết quả CEFR và lộ trình học',
    ],
    [exam.total_questions, hasDualWriting],
  );

  useEffect(() => {
    if (!flushingRef.current && session.version > versionRef.current) {
      versionRef.current = session.version;
    }
  }, [session.version]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!submitting) {
      setSubmitStepIndex(0);
      return;
    }
    const id = window.setInterval(() => {
      setSubmitStepIndex((prev) => (prev < submitSteps.length - 1 ? prev + 1 : prev));
    }, 3_800);
    return () => window.clearInterval(id);
  }, [submitting, submitSteps.length]);

  const flushDraft = useCallback(
    async (force = false) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (force) {
        pendingDraftRef.current = {
          responses: { ...answersRef.current },
          writing_drafts: { ...writingDraftsRef.current },
          flagged: [...flaggedRef.current],
        };
      }
      if (flushingRef.current || !pendingDraftRef.current) return;
      flushingRef.current = true;
      onSaveStateRef.current('saving');
      try {
        while (pendingDraftRef.current) {
          const snapshot = pendingDraftRef.current;
          pendingDraftRef.current = null;
          const combinedDraft = combineWritingDraftsForCompat(snapshot.writing_drafts, isV2);
          try {
            await sendAssessmentPatch({
              action: 'save_ai_draft',
              version: versionRef.current,
              responses: snapshot.responses,
              writing_draft: combinedDraft,
              writing_drafts: {
                task1: snapshot.writing_drafts.task1,
                task2: snapshot.writing_drafts.task2,
              },
              flagged: snapshot.flagged,
            });
            versionRef.current += 1;
          } catch (err) {
            if (isInvalidStateError(err)) {
              const fresh = await loadQuickCheck(new AbortController().signal).catch(() => null);
              if (fresh?.session?.submitted_at || fresh?.session?.ai_evaluation) {
                onSaveStateRef.current('saved');
                onSubmittedRef.current();
                return;
              }
              throw err;
            }
            if (isVersionConflictError(err)) {
              const fresh = await loadQuickCheck(new AbortController().signal);
              const serverVersion = fresh.session?.version;
              if (!serverVersion) throw err;
              versionRef.current = serverVersion;
              const mergedResponses = mergeResponsesLocalWins(
                toAiOptionRecord(fresh.session?.responses ?? {}),
                answersRef.current,
              );
              const serverDrafts = initWritingDrafts(fresh.session ?? {});
              const mergedDrafts = mergeWritingDraftsLocalWins(
                serverDrafts,
                writingDraftsRef.current,
              );
              const mergedFlagged = Array.from(
                new Set([...(fresh.session?.flagged_questions ?? []), ...flaggedRef.current]),
              );
              answersRef.current = mergedResponses;
              writingDraftsRef.current = mergedDrafts;
              flaggedRef.current = new Set(mergedFlagged);
              setAnswers(mergedResponses);
              setWritingDrafts(mergedDrafts);
              setFlagged(new Set(mergedFlagged));
              await sendAssessmentPatch({
                action: 'save_ai_draft',
                version: versionRef.current,
                responses: mergedResponses,
                writing_draft: combineWritingDraftsForCompat(mergedDrafts, isV2),
                writing_drafts: {
                  task1: mergedDrafts.task1,
                  task2: mergedDrafts.task2,
                },
                flagged: mergedFlagged,
              });
              versionRef.current += 1;
            } else {
              throw err;
            }
          }
        }
        onSaveStateRef.current('saved');
      } catch {
        onSaveStateRef.current('error');
      } finally {
        flushingRef.current = false;
      }
    },
    [isV2],
  );

  const scheduleDraftSave = useCallback(
    (nextSnapshot: DraftSnapshot) => {
      pendingDraftRef.current = nextSnapshot;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void flushDraft(false);
      }, 1_400);
    },
    [flushDraft],
  );

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && pendingDraftRef.current) {
        void flushDraft(false);
      }
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (pendingDraftRef.current) {
        event.preventDefault();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [flushDraft]);

  useEffect(() => {
    saveNowRef.current = () => {
      void flushDraft(true);
    };
    return () => {
      saveNowRef.current = null;
    };
  }, [saveNowRef, flushDraft]);

  const examParts = useMemo(() => getAiExamParts(exam.version), [exam.version]);
  const isWritingActive = activeSlot === 'writing' || activeSlot.startsWith('writing:');
  const activeWritingTaskId: AiWritingTaskId =
    hasDualWriting && activeSlot === 'writing:task2' ? 'task2' : 'task1';
  const activeWritingTask = useMemo(
    () =>
      writingTasks.find((t) => t.id === activeWritingTaskId) ??
      writingTasks[0] ??
      fallbackWritingTask,
    [writingTasks, activeWritingTaskId, fallbackWritingTask],
  );

  const activeQuestion = useMemo(
    () =>
      isWritingActive
        ? null
        : (exam.questions.find((q) => q.id === activeSlot) ?? exam.questions[0] ?? null),
    [exam.questions, activeSlot, isWritingActive],
  );

  const activePart: AiExamPartDescriptor = useMemo(() => {
    if (isWritingActive) {
      return (
        examParts.find((part) => part.isWriting) ??
        examParts[examParts.length - 1] ?? {
          id: 'part5',
          partLabel: isV2 ? 'Part 5' : 'Part 4',
          label: 'Viết',
          sections: [],
          isWriting: true,
        }
      );
    }
    return resolvePartForQuestionSection(exam.version, activeQuestion?.section ?? 'grammar_vocab');
  }, [exam.version, examParts, isWritingActive, activeQuestion, isV2]);

  const answeredCount = useMemo(
    () => exam.questions.filter((q) => Boolean(answers[q.id])).length,
    [exam.questions, answers],
  );
  const unansweredCount = exam.questions.length - answeredCount;

  const task1WordCount = useMemo(
    () => countAiEnglishWords(writingDrafts.task1),
    [writingDrafts.task1],
  );
  const task2WordCount = useMemo(
    () => countAiEnglishWords(writingDrafts.task2),
    [writingDrafts.task2],
  );
  const activeWritingDraft = writingDrafts[activeWritingTaskId];
  const activeWritingWordCount = activeWritingTaskId === 'task2' ? task2WordCount : task1WordCount;
  const completedWritingTaskCount = useMemo(
    () => countCompletedWritingTasks(writingDrafts, minRequiredWritingWords),
    [writingDrafts, minRequiredWritingWords],
  );

  const partCounts = useMemo(() => {
    const map = new Map<string, { answered: number; total: number }>();
    for (const part of examParts) {
      if (part.isWriting) continue;
      let total = 0;
      let answered = 0;
      for (const q of exam.questions) {
        if (part.sections.includes(q.section)) {
          total += 1;
          if (answers[q.id]) answered += 1;
        }
      }
      map.set(part.id, { answered, total });
    }
    return map;
  }, [examParts, exam.questions, answers]);

  const slotSequence = useMemo(() => {
    const questionSlots = exam.questions.map((q) => q.id);
    const writingSlots = hasDualWriting ? ['writing:task1', 'writing:task2'] : ['writing:task1'];
    return [...questionSlots, ...writingSlots];
  }, [exam.questions, hasDualWriting]);

  const activeSlotIndex = slotSequence.indexOf(
    activeSlot === 'writing' ? 'writing:task1' : activeSlot,
  );
  const prevSlot = activeSlotIndex > 0 ? (slotSequence[activeSlotIndex - 1] ?? null) : null;
  const nextSlot =
    activeSlotIndex >= 0 && activeSlotIndex < slotSequence.length - 1
      ? (slotSequence[activeSlotIndex + 1] ?? null)
      : null;

  const activePassages = useMemo(() => {
    if (!activeQuestion) return [];
    return resolvePassagesForQuestion(exam, activeQuestion);
  }, [exam, activeQuestion]);

  const activeClozeBlankNumber = useMemo(() => {
    if (!activeQuestion || activeQuestion.section !== 'cloze') return null;
    const siblings = exam.questions.filter(
      (q) => q.section === 'cloze' && q.passage_id === activeQuestion.passage_id,
    );
    const idxWithin = siblings.findIndex((q) => q.id === activeQuestion.id);
    return extractClozeBlankNumber(activeQuestion.prompt, idxWithin >= 0 ? idxWithin : undefined);
  }, [exam.questions, activeQuestion]);

  const handleSelectAnswer = useCallback(
    (questionId: string, choice: AiOptionKey) => {
      const nextAnswers = { ...answersRef.current, [questionId]: choice };
      answersRef.current = nextAnswers;
      setAnswers(nextAnswers);
      scheduleDraftSave({
        responses: nextAnswers,
        writing_drafts: writingDraftsRef.current,
        flagged: [...flaggedRef.current],
      });
    },
    [scheduleDraftSave],
  );

  const handleWritingChange = useCallback(
    (taskId: AiWritingTaskId, nextText: string) => {
      const capped = nextText.slice(0, 4000);
      const nextDrafts: AiWritingDraftsState = {
        ...writingDraftsRef.current,
        [taskId]: capped,
      };
      writingDraftsRef.current = nextDrafts;
      setWritingDrafts(nextDrafts);
      scheduleDraftSave({
        responses: answersRef.current,
        writing_drafts: nextDrafts,
        flagged: [...flaggedRef.current],
      });
    },
    [scheduleDraftSave],
  );

  const handleToggleFlag = useCallback(
    (questionId: string) => {
      const nextFlagged = new Set(flaggedRef.current);
      if (nextFlagged.has(questionId)) nextFlagged.delete(questionId);
      else nextFlagged.add(questionId);
      flaggedRef.current = nextFlagged;
      setFlagged(nextFlagged);
      scheduleDraftSave({
        responses: answersRef.current,
        writing_drafts: writingDraftsRef.current,
        flagged: [...nextFlagged],
      });
    },
    [scheduleDraftSave],
  );

  const jumpToSlot = useCallback((slotId: string) => {
    setActiveSlot(slotId);
    if (window.scrollY > 140) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleSelectPart = useCallback(
    (part: AiExamPartDescriptor) => {
      if (part.isWriting) {
        jumpToSlot(
          activeWritingTaskId === 'task2' && hasDualWriting ? 'writing:task2' : 'writing:task1',
        );
      } else {
        const firstInPart = exam.questions.find((q) => part.sections.includes(q.section));
        if (firstInPart) jumpToSlot(firstInPart.id);
      }
      void flushDraft(false);
    },
    [activeWritingTaskId, hasDualWriting, exam.questions, jumpToSlot, flushDraft],
  );

  // Keyboard shortcuts for MCQ items (never hijacks textarea typing)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (confirmOpen || submitting || event.ctrlKey || event.metaKey || isWritingActive) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const isTextInput =
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && (target as HTMLInputElement).type !== 'radio') ||
        Boolean(target?.isContentEditable);
      if (isTextInput) return;

      if (event.altKey && event.key === 'ArrowRight' && nextSlot) {
        event.preventDefault();
        jumpToSlot(nextSlot);
        return;
      }
      if (event.altKey && event.key === 'ArrowLeft' && prevSlot) {
        event.preventDefault();
        jumpToSlot(prevSlot);
        return;
      }
      if (event.altKey || !activeQuestion) return;

      const keyMap: Record<string, AiOptionKey> = {
        a: 'a',
        '1': 'a',
        b: 'b',
        '2': 'b',
        c: 'c',
        '3': 'c',
        d: 'd',
        '4': 'd',
      };
      const mapped = keyMap[event.key.toLowerCase()];
      if (!mapped) return;
      if (!activeQuestion.options.some((opt) => opt.key === mapped)) return;
      event.preventDefault();
      handleSelectAnswer(activeQuestion.id, mapped);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeQuestion,
    confirmOpen,
    handleSelectAnswer,
    isWritingActive,
    jumpToSlot,
    nextSlot,
    prevSlot,
    submitting,
  ]);

  async function handleConfirmSubmit() {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await flushDraft(false);
      const boundedElapsed = clampSubmittedElapsedSeconds(elapsedSeconds);
      const submitPayload = (
        version: number,
        responses: Record<string, AiOptionKey>,
        drafts: AiWritingDraftsState,
      ) =>
        sendAssessmentPatch(
          {
            action: 'submit_ai_assessment',
            version,
            responses,
            writing_draft: combineWritingDraftsForCompat(drafts, isV2),
            writing_drafts: {
              task1: drafts.task1,
              task2: drafts.task2,
            },
            elapsed_seconds: boundedElapsed,
          },
          AI_SUBMIT_TIMEOUT_MS,
        );

      try {
        await submitPayload(versionRef.current, answersRef.current, writingDraftsRef.current);
      } catch (err) {
        const timeoutErr = isAssessmentTimeoutError(err);
        if (!isVersionConflictError(err) && !isInvalidStateError(err) && !timeoutErr) throw err;
        const fresh = await loadQuickCheck(new AbortController().signal);
        if (fresh.session?.submitted_at || fresh.session?.ai_evaluation) {
          setConfirmOpen(false);
          onSaveStateChange('saved');
          onSubmitted();
          return;
        }
        if (timeoutErr) throw err;
        const refreshedVersion = fresh.session?.version;
        if (!refreshedVersion) throw err;
        versionRef.current = refreshedVersion;
        const mergedResponses = mergeResponsesLocalWins(
          toAiOptionRecord(fresh.session?.responses ?? {}),
          answersRef.current,
        );
        const mergedDrafts = mergeWritingDraftsLocalWins(
          initWritingDrafts(fresh.session ?? {}),
          writingDraftsRef.current,
        );
        answersRef.current = mergedResponses;
        writingDraftsRef.current = mergedDrafts;
        setAnswers(mergedResponses);
        setWritingDrafts(mergedDrafts);
        await submitPayload(refreshedVersion, mergedResponses, mergedDrafts);
      }

      setConfirmOpen(false);
      onSaveStateChange('saved');
      onSubmitted();
    } catch (err) {
      onSaveStateChange('error');
      setSubmitError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const shortCode = formatAiExamShortCode(exam.generation_id);
  const overRecommended = elapsedSeconds > exam.recommended_minutes * 60;
  const writingWordTarget = activeWritingTask.min_words;
  const writingProgressPct = Math.min(
    100,
    Math.round((activeWritingWordCount / Math.max(1, writingWordTarget)) * 100),
  );
  const activeWritingReadiness = describeAiWritingReadiness(
    activeWritingWordCount,
    writingWordTarget,
    minRequiredWritingWords,
  );
  const writingPartLabel = isV2 ? 'Part 5' : 'Part 4';
  const lastQuestion = exam.questions[exam.questions.length - 1];

  const isSplitReadingQuestion = Boolean(
    activeQuestion &&
    (activeQuestion.section === 'cloze' ||
      activeQuestion.section === 'reading_single' ||
      activeQuestion.section === 'reading_double' ||
      activeQuestion.section === 'reading'),
  );
  const isDoublePassageQuestion = activeQuestion?.section === 'reading_double';
  const isClozeQuestion = activeQuestion?.section === 'cloze';

  const visibleDoublePassages = useMemo(() => {
    if (!isDoublePassageQuestion) return activePassages;
    if (doubleDocView === 'doc1') return activePassages.slice(0, 1);
    if (doubleDocView === 'doc2') return activePassages.slice(1, 2);
    return activePassages;
  }, [isDoublePassageQuestion, activePassages, doubleDocView]);

  const navigatorCard = (
    <aside className="aw-omr-card" aria-label="Phiếu trả lời bài thi">
      <div className="aw-omr-head">
        <span className="aw-omr-title">Phiếu trả lời</span>
        <span className="aw-omr-ratio">
          {answeredCount}/{exam.total_questions} câu
        </span>
      </div>

      <div
        className="aw-omr-grid"
        data-density={exam.total_questions > 10 ? 'v2' : 'v1'}
        role="navigation"
        aria-label={`Danh sách ${exam.total_questions} câu trắc nghiệm`}
      >
        {exam.questions.map((q) => {
          const isAnswered = Boolean(answers[q.id]);
          const isFlagged = flagged.has(q.id);
          const isActive = !isWritingActive && activeQuestion?.id === q.id;
          const qPart = resolvePartForQuestionSection(exam.version, q.section);
          return (
            <button
              key={q.id}
              type="button"
              className="aw-omr-tile"
              data-state={isAnswered ? 'answered' : 'unanswered'}
              data-flagged={isFlagged ? 'true' : undefined}
              aria-current={isActive ? 'step' : undefined}
              title={`Câu ${q.order_index} · ${qPart.partLabel}: ${AI_SECTION_LABELS_VI[q.section]}`}
              aria-label={`Câu ${q.order_index} (${qPart.partLabel})${isAnswered ? ' (đã chọn)' : ' (chưa chọn)'}${isFlagged ? ' (đánh dấu xem lại)' : ''}`}
              onClick={() => {
                jumpToSlot(q.id);
                setMobileMatrixOpen(false);
              }}
            >
              {q.order_index}
            </button>
          );
        })}
      </div>

      {hasDualWriting ? (
        <div className="aw-omr-writing-group" role="group" aria-label="Phần Viết">
          <button
            type="button"
            className="aw-omr-writing-btn"
            data-active={isWritingActive && activeWritingTaskId === 'task1' ? 'true' : undefined}
            data-done={task1WordCount >= minRequiredWritingWords ? 'true' : undefined}
            onClick={() => {
              jumpToSlot('writing:task1');
              setMobileMatrixOpen(false);
            }}
          >
            <span>Part 5 · Task 1</span>
            <span className="tabular-nums">
              {task1WordCount > 0 ? `${task1WordCount} từ` : 'Chưa làm'}
            </span>
          </button>
          <button
            type="button"
            className="aw-omr-writing-btn"
            data-active={isWritingActive && activeWritingTaskId === 'task2' ? 'true' : undefined}
            data-done={task2WordCount >= minRequiredWritingWords ? 'true' : undefined}
            onClick={() => {
              jumpToSlot('writing:task2');
              setMobileMatrixOpen(false);
            }}
          >
            <span>Part 5 · Task 2</span>
            <span className="tabular-nums">
              {task2WordCount > 0 ? `${task2WordCount} từ` : 'Chưa làm'}
            </span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="aw-omr-writing-btn"
          data-active={isWritingActive ? 'true' : undefined}
          data-done={task1WordCount >= minRequiredWritingWords ? 'true' : undefined}
          onClick={() => {
            jumpToSlot('writing:task1');
            setMobileMatrixOpen(false);
          }}
        >
          <span>Part 4: Viết</span>
          <span className="tabular-nums">
            {task1WordCount > 0 ? `${task1WordCount} từ` : 'Chưa làm'}
          </span>
        </button>
      )}

      <div className="aw-omr-legend" aria-hidden="true">
        <span className="aw-omr-legend-item">
          <span className="aw-omr-swatch" data-kind="answered" />
          <span>Đã làm</span>
        </span>
        <span className="aw-omr-legend-item">
          <span className="aw-omr-swatch" data-kind="flagged" />
          <span>Đánh dấu</span>
        </span>
        <span className="aw-omr-legend-item">
          <span className="aw-omr-swatch" />
          <span>Chưa làm</span>
        </span>
      </div>

      <div className="border-t border-[color:var(--aw-border)] pt-3">
        <button
          type="button"
          className="journey-button button-primary aw-omr-submit"
          disabled={submitting}
          onClick={() => {
            setSubmitError('');
            setConfirmOpen(true);
          }}
        >
          Nộp bài thi
        </button>
      </div>
    </aside>
  );

  return (
    <div className="flex flex-col gap-3" data-testid="ai-assessment-workspace">
      <div className="aw-cbt-bar" role="region" aria-label="Điều hướng phần thi và đồng hồ">
        <div className="aw-cbt-part-tabs" role="navigation" aria-label="Các phần bài thi">
          {examParts.map((part) => {
            const active = activePart.id === part.id;
            const stat = part.isWriting ? null : (partCounts.get(part.id) ?? null);
            const complete = part.isWriting
              ? hasDualWriting
                ? writingTasks.every(
                    (task) =>
                      (task.id === 'task2' ? task2WordCount : task1WordCount) >= task.min_words,
                  )
                : task1WordCount >= (writingTasks[0]?.min_words ?? 30)
              : Boolean(stat && stat.total > 0 && stat.answered === stat.total);
            const countLabel = part.isWriting
              ? hasDualWriting
                ? `${completedWritingTaskCount}/${writingTasks.length} bài`
                : `${task1WordCount} từ`
              : `${stat?.answered ?? 0}/${stat?.total ?? 0}`;
            return (
              <button
                key={part.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                data-active={active ? 'true' : undefined}
                data-complete={complete ? 'true' : undefined}
                className="aw-cbt-part-tab"
                onClick={() => handleSelectPart(part)}
              >
                <span>
                  {part.partLabel}: {part.label}
                </span>
                <span className="aw-cbt-part-count">{countLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="aw-cbt-bar-meta">
          <span className="aw-cbt-code" data-testid="ai-exam-code">
            Mã đề #{shortCode}
          </span>
          <span
            className="aw-cbt-clock"
            data-over={overRecommended ? 'true' : undefined}
            aria-label={`Thời gian đã làm ${formatElapsed(elapsedSeconds)}, gợi ý ${exam.recommended_minutes} phút`}
          >
            <IconClock size={14} stroke={1.8} aria-hidden="true" />
            <span>
              {formatElapsed(elapsedSeconds)} / {exam.recommended_minutes}:00
            </span>
          </span>
        </div>
      </div>

      <div className="aw-cbt-topic-line" data-testid="ai-exam-theme-strip">
        <span>
          Chủ đề bài thi: <span className="aw-cbt-topic-label">{exam.theme_label}</span>
        </span>
        <span className="tabular-nums">Phím A–D chọn đáp án, Alt+←/→ chuyển câu</span>
      </div>

      <div className="aw-mobile-matrix-bar">
        <span className="text-xs font-semibold text-[color:var(--aw-text)] tabular-nums">
          {hasDualWriting
            ? `${answeredCount}/${exam.total_questions} câu · Viết: ${completedWritingTaskCount}/2 bài`
            : `${answeredCount}/${exam.total_questions} câu, Viết: ${task1WordCount} từ`}
        </span>
        <button
          type="button"
          className="link-button text-xs font-semibold"
          aria-expanded={mobileMatrixOpen}
          onClick={() => setMobileMatrixOpen((open) => !open)}
        >
          {mobileMatrixOpen ? 'Ẩn phiếu trả lời' : 'Phiếu trả lời'}
        </button>
      </div>

      {mobileMatrixOpen && <div className="aw-mobile-matrix-drawer">{navigatorCard}</div>}

      <div className="aw-cbt-grid">
        <div className="flex min-w-0 flex-col gap-4">
          {!isWritingActive && activeQuestion && (
            <section
              className="aw-cbt-sheet flex flex-col gap-5"
              aria-label={`Câu ${activeQuestion.order_index}`}
              data-testid="ai-question-card"
            >
              <div className="aw-cbt-q-header">
                <div className="aw-cbt-q-title">
                  <span>
                    Câu {activeQuestion.order_index} / {exam.total_questions}
                  </span>
                  <span className="aw-cbt-q-part">
                    {activePart.partLabel}: {AI_SECTION_LABELS_VI[activeQuestion.section]}
                  </span>
                </div>
                <button
                  type="button"
                  className="aw-cbt-flag-btn"
                  data-flagged={flagged.has(activeQuestion.id) ? 'true' : undefined}
                  aria-pressed={flagged.has(activeQuestion.id)}
                  onClick={() => handleToggleFlag(activeQuestion.id)}
                >
                  {flagged.has(activeQuestion.id) ? (
                    <IconFlagFilled size={14} aria-hidden="true" />
                  ) : (
                    <IconFlag size={14} stroke={1.8} aria-hidden="true" />
                  )}
                  <span>{flagged.has(activeQuestion.id) ? 'Đã đánh dấu' : 'Đánh dấu'}</span>
                </button>
              </div>

              {isSplitReadingQuestion ? (
                <>
                  <div className="aw-mobile-split-tabs">
                    <button
                      type="button"
                      className="aw-mobile-split-tab"
                      data-active={mobileReadingPane === 'passage' ? 'true' : undefined}
                      onClick={() => setMobileReadingPane('passage')}
                    >
                      {isDoublePassageQuestion
                        ? 'Văn bản đối chiếu'
                        : isClozeQuestion
                          ? 'Đoạn văn'
                          : 'Bài đọc'}
                    </button>
                    <button
                      type="button"
                      className="aw-mobile-split-tab"
                      data-active={mobileReadingPane === 'questions' ? 'true' : undefined}
                      onClick={() => setMobileReadingPane('questions')}
                    >
                      Câu {activeQuestion.order_index}
                    </button>
                  </div>

                  <div className="aw-split-pane" data-mobile-pane={mobileReadingPane}>
                    <div
                      className="aw-passage-pane aw-cbt-passage flex flex-col gap-3"
                      aria-label={
                        isDoublePassageQuestion
                          ? 'Cặp văn bản đọc đối chiếu'
                          : isClozeQuestion
                            ? 'Đoạn văn điền từ'
                            : 'Bài đọc hiểu'
                      }
                      data-testid="ai-reading-passage"
                      data-passage-kind={activePassages[0]?.kind ?? 'single'}
                    >
                      {isDoublePassageQuestion && activePassages.length >= 2 && (
                        <div
                          className="aw-double-doc-tabs"
                          role="tablist"
                          aria-label="Chọn văn bản đối chiếu"
                          data-testid="ai-double-passage-tabs"
                        >
                          {(
                            [
                              { id: 'both', label: 'Xem cả 2' },
                              { id: 'doc1', label: 'Văn bản 1' },
                              { id: 'doc2', label: 'Văn bản 2' },
                            ] as const
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              aria-selected={doubleDocView === tab.id}
                              data-active={doubleDocView === tab.id ? 'true' : undefined}
                              className="aw-double-doc-tab"
                              onClick={() => setDoubleDocView(tab.id)}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {isDoublePassageQuestion ? (
                        <div className="aw-double-doc-stack">
                          {visibleDoublePassages.map((doc) => {
                            const docNumber = doc.kind === 'double_b' ? 2 : 1;
                            return (
                              <article
                                key={doc.id}
                                className="aw-double-doc-item"
                                data-testid={`ai-double-doc-${docNumber}`}
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="aw-double-doc-badge">Văn bản {docNumber}</span>
                                  <span className="aw-cbt-passage-meta">{doc.label}</span>
                                </div>
                                <h2 className="aw-cbt-passage-heading" lang="en">
                                  {doc.heading}
                                </h2>
                                <p className="aw-cbt-passage-body" lang="en">
                                  {doc.body}
                                </p>
                              </article>
                            );
                          })}
                        </div>
                      ) : activePassages[0] ? (
                        <article data-passage-id={activePassages[0].id}>
                          <span className="aw-cbt-passage-meta">{activePassages[0].label}</span>
                          <h2 className="aw-cbt-passage-heading" lang="en">
                            {activePassages[0].heading}
                          </h2>
                          <p className="aw-cbt-passage-body" lang="en">
                            {isClozeQuestion
                              ? renderClozeBody(activePassages[0].body, activeClozeBlankNumber)
                              : activePassages[0].body}
                          </p>
                        </article>
                      ) : null}
                    </div>

                    <div className="aw-questions-pane flex flex-col gap-3">
                      <fieldset disabled={submitting} className="aw-cbt-fieldset">
                        <legend className="aw-cbt-stem" lang="en" data-testid="ai-question-prompt">
                          {activeQuestion.order_index}. {activeQuestion.prompt}
                        </legend>
                        {activeQuestion.options.map((opt) => (
                          <label
                            key={opt.key}
                            className="aw-opt-row"
                            data-selected={
                              answers[activeQuestion.id] === opt.key ? 'true' : undefined
                            }
                          >
                            <input
                              type="radio"
                              className="sr-only"
                              name={activeQuestion.id}
                              value={opt.key}
                              checked={answers[activeQuestion.id] === opt.key}
                              onChange={() => handleSelectAnswer(activeQuestion.id, opt.key)}
                            />
                            <span className="aw-opt-key" aria-hidden="true">
                              {OPTION_LETTERS[opt.key]}
                            </span>
                            <span className="aw-opt-text" lang="en">
                              {opt.text}
                            </span>
                          </label>
                        ))}
                      </fieldset>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-4">
                  {activeQuestion.context_line && (
                    <blockquote
                      className="aw-cbt-dialogue"
                      lang="en"
                      data-testid="ai-pragmatics-context"
                    >
                      {activeQuestion.context_line}
                    </blockquote>
                  )}

                  <fieldset disabled={submitting} className="aw-cbt-fieldset">
                    <legend className="aw-cbt-stem" lang="en" data-testid="ai-question-prompt">
                      {activeQuestion.order_index}. {activeQuestion.prompt}
                    </legend>
                    {activeQuestion.options.map((opt) => (
                      <label
                        key={opt.key}
                        className="aw-opt-row"
                        data-selected={answers[activeQuestion.id] === opt.key ? 'true' : undefined}
                      >
                        <input
                          type="radio"
                          className="sr-only"
                          name={activeQuestion.id}
                          value={opt.key}
                          checked={answers[activeQuestion.id] === opt.key}
                          onChange={() => handleSelectAnswer(activeQuestion.id, opt.key)}
                        />
                        <span className="aw-opt-key" aria-hidden="true">
                          {OPTION_LETTERS[opt.key]}
                        </span>
                        <span className="aw-opt-text" lang="en">
                          {opt.text}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                </div>
              )}

              <div className="aw-footer-actions">
                <div>
                  {prevSlot && (
                    <button
                      type="button"
                      className="journey-button button-outline"
                      disabled={submitting}
                      onClick={() => jumpToSlot(prevSlot)}
                    >
                      <IconArrowLeft size={16} stroke={1.8} aria-hidden="true" />
                      <span>Câu trước</span>
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {nextSlot?.startsWith('writing:') ? (
                    <button
                      type="button"
                      className="journey-button button-primary"
                      disabled={submitting}
                      onClick={() => jumpToSlot(nextSlot)}
                    >
                      <span>Sang {writingPartLabel}: Viết</span>
                      <IconArrowRight size={16} stroke={1.8} aria-hidden="true" />
                    </button>
                  ) : nextSlot ? (
                    <button
                      type="button"
                      className="journey-button button-primary"
                      disabled={submitting}
                      onClick={() => jumpToSlot(nextSlot)}
                    >
                      <span>Câu tiếp theo</span>
                      <IconArrowRight size={16} stroke={1.8} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            </section>
          )}

          {isWritingActive && (
            <section
              className="aw-cbt-sheet flex flex-col gap-5"
              aria-labelledby="ai-writing-heading"
              data-testid="ai-writing-card"
            >
              {hasDualWriting && (
                <div
                  className="aw-writing-task-tabs"
                  role="tablist"
                  aria-label="Chọn bài Viết"
                  data-testid="ai-writing-task-tabs"
                >
                  {writingTasks.map((task) => {
                    const selected = activeWritingTaskId === task.id;
                    const count = task.id === 'task2' ? task2WordCount : task1WordCount;
                    const isReady = count >= minRequiredWritingWords;
                    const shortLabel =
                      task.id === 'task1' ? 'Task 1: Phản hồi tình huống' : 'Task 2: Nêu quan điểm';
                    return (
                      <button
                        key={task.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        data-active={selected ? 'true' : undefined}
                        data-ready={isReady ? 'true' : undefined}
                        data-testid={`ai-writing-tab-${task.id}`}
                        className="aw-writing-task-tab"
                        onClick={() => jumpToSlot(`writing:${task.id}`)}
                      >
                        <span className="aw-writing-task-tab-label">{shortLabel}</span>
                        <span className="aw-writing-task-tab-meta tabular-nums">
                          {count} từ · {Math.round(task.weight * 100)}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="aw-cbt-q-header">
                <div className="aw-cbt-q-title">
                  <h2 id="ai-writing-heading" className="m-0 text-base font-semibold">
                    {writingPartLabel}: {activeWritingTask.title_vi}
                  </h2>
                </div>
                <span
                  className="text-xs font-semibold tabular-nums"
                  data-testid="ai-writing-word-count"
                  style={{
                    color:
                      activeWritingReadiness === 'target_met'
                        ? 'var(--aw-success)'
                        : activeWritingReadiness === 'minimum_met'
                          ? 'var(--aw-text)'
                          : 'var(--aw-muted)',
                  }}
                >
                  {activeWritingWordCount} từ (mục tiêu {activeWritingTask.min_words}–
                  {activeWritingTask.max_words})
                </span>
              </div>

              <div className="aw-writing-split">
                <div className="aw-writing-prompt-pane">
                  <p className="m-0 text-sm leading-relaxed text-[color:var(--aw-muted)]">
                    {activeWritingTask.scenario_context_vi}
                  </p>
                  <blockquote
                    className="m-0 border-l-2 border-[color:var(--aw-border-strong)] pl-3 text-sm leading-relaxed font-medium text-[color:var(--aw-text)]"
                    lang="en"
                    data-testid="ai-writing-prompt"
                  >
                    {activeWritingTask.prompt_en}
                  </blockquote>
                  <p className="m-0 text-xs leading-relaxed text-[color:var(--aw-muted)]">
                    {activeWritingTask.instruction_vi}
                  </p>
                  <div className="flex flex-col gap-1.5 border-t border-[color:var(--aw-border)] pt-3 text-xs text-[color:var(--aw-muted)]">
                    <span className="font-semibold text-[color:var(--aw-text)]">
                      Tiêu chí đánh giá
                    </span>
                    <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
                      {activeWritingTask.rubric_focus.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="aw-writing-editor-pane">
                  <label
                    htmlFor={
                      hasDualWriting
                        ? `ai-writing-input-${activeWritingTask.id}`
                        : 'ai-writing-input'
                    }
                    className="text-sm font-medium text-[color:var(--aw-text)]"
                  >
                    {hasDualWriting
                      ? `Bài làm tiếng Anh (${activeWritingTask.id === 'task1' ? 'Task 1' : 'Task 2'})`
                      : 'Bài làm tiếng Anh'}
                  </label>

                  <textarea
                    id={
                      hasDualWriting
                        ? `ai-writing-input-${activeWritingTask.id}`
                        : 'ai-writing-input'
                    }
                    data-testid={
                      hasDualWriting
                        ? `ai-writing-textarea-${activeWritingTask.id}`
                        : 'ai-writing-textarea'
                    }
                    lang="en"
                    rows={10}
                    maxLength={4000}
                    disabled={submitting}
                    className="aw-ai-writing-textarea"
                    placeholder={
                      activeWritingTask.id === 'task2'
                        ? 'Write a well-structured paragraph (100–220 words) in English...'
                        : 'Write your response in English...'
                    }
                    value={activeWritingDraft}
                    onChange={(event) =>
                      handleWritingChange(activeWritingTaskId, event.target.value)
                    }
                  />

                  <div className="aw-writing-meter-bar" aria-hidden="true">
                    <div
                      className="aw-writing-meter-fill"
                      style={{
                        transform: `scaleX(${writingProgressPct / 100})`,
                        background:
                          activeWritingWordCount >= writingWordTarget
                            ? 'var(--aw-success)'
                            : 'var(--aw-coral)',
                      }}
                    />
                  </div>

                  <p className="m-0 text-xs text-[color:var(--aw-muted)]">
                    {activeWritingReadiness === 'empty'
                      ? 'Không bắt buộc viết ngay. Nếu để trống, phần này không bị tính 0 điểm.'
                      : activeWritingReadiness === 'too_short'
                        ? `Cần thêm tối thiểu ${minRequiredWritingWords - activeWritingWordCount} từ tiếng Anh để đủ dữ liệu chấm 4 tiêu chí.`
                        : activeWritingReadiness === 'minimum_met'
                          ? `Đã đủ mức tối thiểu để chấm. Có thể viết thêm khoảng ${writingWordTarget - activeWritingWordCount} từ để đánh giá sát hơn.`
                          : 'Đã đạt độ dài mục tiêu.'}
                  </p>
                </div>
              </div>

              <div className="aw-footer-actions">
                <button
                  type="button"
                  className="journey-button button-outline"
                  disabled={submitting}
                  onClick={() =>
                    jumpToSlot(
                      hasDualWriting && activeWritingTaskId === 'task2'
                        ? 'writing:task1'
                        : (lastQuestion?.id ?? 'q1'),
                    )
                  }
                >
                  <IconArrowLeft size={16} stroke={1.8} aria-hidden="true" />
                  <span>
                    {hasDualWriting && activeWritingTaskId === 'task2'
                      ? 'Quay lại Task 1'
                      : `Quay lại Câu ${lastQuestion?.order_index ?? exam.total_questions}`}
                  </span>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  {hasDualWriting && activeWritingTaskId === 'task1' && (
                    <button
                      type="button"
                      className="journey-button button-outline"
                      disabled={submitting}
                      onClick={() => jumpToSlot('writing:task2')}
                    >
                      <span>Sang Task 2</span>
                      <IconArrowRight size={16} stroke={1.8} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="journey-button button-primary"
                    disabled={submitting}
                    onClick={() => {
                      setSubmitError('');
                      setConfirmOpen(true);
                    }}
                  >
                    Nộp bài thi
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>

        <div className="aw-deep-aside-desktop">{navigatorCard}</div>
      </div>

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!submitting) setConfirmOpen(open);
        }}
      >
        <AlertDialogContent className="aw-dialog" overlayClassName="aw-dialog-overlay">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {submitting ? 'Đang chấm bài thi' : 'Xác nhận nộp bài thi?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {submitting ? (
                'Hệ thống đang chấm điểm và tổng hợp phiếu kết quả (khoảng 10–30 giây). Vui lòng giữ nguyên trang này.'
              ) : hasDualWriting ? (
                <>
                  Bạn đã chọn{' '}
                  <strong>
                    {answeredCount}/{exam.total_questions} câu trắc nghiệm
                  </strong>
                  {unansweredCount > 0 ? ` (còn ${unansweredCount} câu bỏ trống)` : ''}, bài Viết{' '}
                  <strong>Task 1: {task1WordCount} từ</strong> và{' '}
                  <strong>Task 2: {task2WordCount} từ</strong>. Sau khi nộp, bạn không thể sửa bài
                  và sẽ xem ngay phiếu kết quả kèm đáp án chi tiết.
                </>
              ) : (
                <>
                  Bạn đã chọn{' '}
                  <strong>
                    {answeredCount}/{exam.total_questions} câu trắc nghiệm
                  </strong>
                  {unansweredCount > 0 ? ` (còn ${unansweredCount} câu bỏ trống)` : ''} và viết{' '}
                  <strong>{task1WordCount} từ tiếng Anh</strong>. Sau khi nộp, bạn không thể sửa bài
                  và sẽ xem ngay phiếu kết quả kèm đáp án chi tiết.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {submitting && (
            <div className="aw-ai-gen-stepper" role="status" aria-live="polite">
              <div className="aw-ai-gen-bar" aria-hidden="true">
                <div
                  className="aw-ai-gen-bar-fill"
                  style={{ transform: `scaleX(${Math.min(95, (submitStepIndex + 1) * 32) / 100})` }}
                />
              </div>
              <ol className="m-0 flex list-none flex-col gap-1.5 p-0 text-xs">
                {submitSteps.map((label, idx) => (
                  <li
                    key={label}
                    className="aw-ai-gen-step"
                    data-state={
                      idx < submitStepIndex
                        ? 'done'
                        : idx === submitStepIndex
                          ? 'active'
                          : 'pending'
                    }
                  >
                    <span>
                      {idx + 1}. {label}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {submitError && (
            <p className="m-0 text-xs font-semibold text-[color:var(--aw-coral)]" role="alert">
              {submitError}
            </p>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel className="aw-dialog-outline" disabled={submitting}>
              Kiểm tra lại
            </AlertDialogCancel>
            <AlertDialogAction
              className="aw-dialog-primary"
              disabled={submitting}
              onClick={(event) => {
                event.preventDefault();
                void handleConfirmSubmit();
              }}
            >
              {submitting ? 'Đang chấm bài…' : 'Nộp bài thi'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
