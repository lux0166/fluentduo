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
import { countAiEnglishWords, formatAiExamShortCode } from './ai-assessment-state';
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
export type AiSectionId = 'grammar_vocab' | 'reading' | 'pragmatics' | 'writing';

type Session = NonNullable<QuickCheckView['session']>;

const AI_SUBMIT_TIMEOUT_MS = 120_000;
const OPTION_LETTERS: Record<AiOptionKey, string> = { a: 'A', b: 'B', c: 'C', d: 'D' };

const SECTION_META: ReadonlyArray<{
  id: AiSectionId;
  partLabel: string;
  label: string;
}> = [
  { id: 'grammar_vocab', partLabel: 'Part 1', label: 'Ngữ pháp & Từ vựng' },
  { id: 'reading', partLabel: 'Part 2', label: 'Đọc hiểu' },
  { id: 'pragmatics', partLabel: 'Part 3', label: 'Giao tiếp' },
  { id: 'writing', partLabel: 'Part 4', label: 'Viết' },
];

const SUBMIT_STEPS = [
  'Đang chấm 10 câu trắc nghiệm theo mã đề',
  'Đang đánh giá bài Viết theo 4 tiêu chí',
  'Đang tổng hợp kết quả CEFR và lộ trình học',
] as const;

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
  writing_draft: string;
  flagged: string[];
};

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
  const [answers, setAnswers] = useState<Record<string, AiOptionKey>>(() =>
    toAiOptionRecord(session.responses),
  );
  const [writingDraft, setWritingDraft] = useState<string>(() => session.writing_draft ?? '');
  const [flagged, setFlagged] = useState<Set<string>>(() => new Set(session.flagged_questions));
  const [activeSlot, setActiveSlot] = useState<string>(() => {
    const firstUnanswered = exam.questions.find((q) => !session.responses[q.id]);
    return (
      firstUnanswered?.id ??
      (session.writing_draft?.trim() ? (exam.questions[0]?.id ?? 'writing') : 'writing')
    );
  });
  const [mobileReadingPane, setMobileReadingPane] = useState<'passage' | 'questions'>('passage');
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
  const writingRef = useRef(writingDraft);
  writingRef.current = writingDraft;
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
      setSubmitStepIndex((prev) => (prev < SUBMIT_STEPS.length - 1 ? prev + 1 : prev));
    }, 3_800);
    return () => window.clearInterval(id);
  }, [submitting]);

  const flushDraft = useCallback(async (force = false) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (force) {
      pendingDraftRef.current = {
        responses: { ...answersRef.current },
        writing_draft: writingRef.current,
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
        try {
          await sendAssessmentPatch({
            action: 'save_ai_draft',
            version: versionRef.current,
            responses: snapshot.responses,
            writing_draft: snapshot.writing_draft,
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
            const mergedWriting =
              writingRef.current.length > 0
                ? writingRef.current
                : (fresh.session?.writing_draft ?? '');
            const mergedFlagged = Array.from(
              new Set([...(fresh.session?.flagged_questions ?? []), ...flaggedRef.current]),
            );
            answersRef.current = mergedResponses;
            writingRef.current = mergedWriting;
            flaggedRef.current = new Set(mergedFlagged);
            setAnswers(mergedResponses);
            setWritingDraft(mergedWriting);
            setFlagged(new Set(mergedFlagged));
            await sendAssessmentPatch({
              action: 'save_ai_draft',
              version: versionRef.current,
              responses: mergedResponses,
              writing_draft: mergedWriting,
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
  }, []);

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

  const isWritingActive = activeSlot === 'writing';
  const activeQuestion = useMemo(
    () =>
      isWritingActive
        ? null
        : (exam.questions.find((q) => q.id === activeSlot) ?? exam.questions[0] ?? null),
    [exam.questions, activeSlot, isWritingActive],
  );
  const activeSection: AiSectionId = isWritingActive
    ? 'writing'
    : (activeQuestion?.section ?? 'grammar_vocab');

  const answeredCount = useMemo(
    () => exam.questions.filter((q) => Boolean(answers[q.id])).length,
    [exam.questions, answers],
  );
  const unansweredCount = exam.questions.length - answeredCount;
  const writingWordCount = useMemo(() => countAiEnglishWords(writingDraft), [writingDraft]);

  const sectionCounts = useMemo(() => {
    const stats: Record<
      'grammar_vocab' | 'reading' | 'pragmatics',
      { answered: number; total: number }
    > = {
      grammar_vocab: { answered: 0, total: 0 },
      reading: { answered: 0, total: 0 },
      pragmatics: { answered: 0, total: 0 },
    };
    for (const q of exam.questions) {
      stats[q.section].total += 1;
      if (answers[q.id]) stats[q.section].answered += 1;
    }
    return stats;
  }, [exam.questions, answers]);

  const handleSelectAnswer = useCallback(
    (questionId: string, choice: AiOptionKey) => {
      const nextAnswers = { ...answersRef.current, [questionId]: choice };
      answersRef.current = nextAnswers;
      setAnswers(nextAnswers);
      scheduleDraftSave({
        responses: nextAnswers,
        writing_draft: writingRef.current,
        flagged: [...flaggedRef.current],
      });
    },
    [scheduleDraftSave],
  );

  const handleWritingChange = useCallback(
    (nextText: string) => {
      const capped = nextText.slice(0, 4000);
      writingRef.current = capped;
      setWritingDraft(capped);
      scheduleDraftSave({
        responses: answersRef.current,
        writing_draft: capped,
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
        writing_draft: writingRef.current,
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

  const handleSelectSection = useCallback(
    (sectionId: AiSectionId) => {
      if (sectionId === 'writing') {
        jumpToSlot('writing');
      } else {
        const firstInSection = exam.questions.find((q) => q.section === sectionId);
        if (firstInSection) jumpToSlot(firstInSection.id);
      }
      void flushDraft(false);
    },
    [exam.questions, jumpToSlot, flushDraft],
  );

  const activeQuestionIndex = activeQuestion
    ? exam.questions.findIndex((q) => q.id === activeQuestion.id)
    : -1;
  const prevSlot = isWritingActive
    ? (exam.questions[exam.questions.length - 1]?.id ?? null)
    : activeQuestionIndex > 0
      ? (exam.questions[activeQuestionIndex - 1]?.id ?? null)
      : null;
  const nextSlot = isWritingActive
    ? null
    : activeQuestionIndex >= 0 && activeQuestionIndex < exam.questions.length - 1
      ? (exam.questions[activeQuestionIndex + 1]?.id ?? null)
      : 'writing';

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
        draftText: string,
      ) =>
        sendAssessmentPatch(
          {
            action: 'submit_ai_assessment',
            version,
            responses,
            writing_draft: draftText,
            elapsed_seconds: boundedElapsed,
          },
          AI_SUBMIT_TIMEOUT_MS,
        );

      try {
        await submitPayload(versionRef.current, answersRef.current, writingRef.current);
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
        const mergedWriting =
          writingRef.current.length > 0 ? writingRef.current : (fresh.session?.writing_draft ?? '');
        answersRef.current = mergedResponses;
        writingRef.current = mergedWriting;
        setAnswers(mergedResponses);
        setWritingDraft(mergedWriting);
        await submitPayload(refreshedVersion, mergedResponses, mergedWriting);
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
  const writingWordTarget = exam.writing_task.min_words;
  const writingProgressPct = Math.min(
    100,
    Math.round((writingWordCount / writingWordTarget) * 100),
  );

  const navigatorCard = (
    <aside className="aw-omr-card" aria-label="Phiếu trả lời bài thi">
      <div className="aw-omr-head">
        <span className="aw-omr-title">Phiếu trả lời</span>
        <span className="aw-omr-ratio">
          {answeredCount}/{exam.total_questions} câu
        </span>
      </div>

      <div className="aw-omr-grid" role="navigation" aria-label="Danh sách 10 câu trắc nghiệm">
        {exam.questions.map((q) => {
          const isAnswered = Boolean(answers[q.id]);
          const isFlagged = flagged.has(q.id);
          const isActive = !isWritingActive && activeQuestion?.id === q.id;
          return (
            <button
              key={q.id}
              type="button"
              className="aw-omr-tile"
              data-state={isAnswered ? 'answered' : 'unanswered'}
              data-flagged={isFlagged ? 'true' : undefined}
              aria-current={isActive ? 'step' : undefined}
              aria-label={`Câu ${q.order_index}${isAnswered ? ' (đã chọn)' : ' (chưa chọn)'}${isFlagged ? ' (đánh dấu xem lại)' : ''}`}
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

      <button
        type="button"
        className="aw-omr-writing-btn"
        data-active={isWritingActive ? 'true' : undefined}
        data-done={writingWordCount >= 10 ? 'true' : undefined}
        onClick={() => {
          jumpToSlot('writing');
          setMobileMatrixOpen(false);
        }}
      >
        <span>Part 4: Viết</span>
        <span className="tabular-nums">
          {writingWordCount > 0 ? `${writingWordCount} từ` : 'Chưa làm'}
        </span>
      </button>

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

  const activeSectionMeta = SECTION_META.find((sec) => sec.id === activeSection) ?? SECTION_META[0];

  return (
    <div className="flex flex-col gap-3" data-testid="ai-assessment-workspace">
      <div className="aw-cbt-bar" role="region" aria-label="Điều hướng phần thi và đồng hồ">
        <div className="aw-cbt-part-tabs" role="navigation" aria-label="Các phần bài thi">
          {SECTION_META.map((sec) => {
            const active = activeSection === sec.id;
            const stat = sec.id === 'writing' ? null : sectionCounts[sec.id];
            const complete =
              sec.id === 'writing'
                ? writingWordCount >= exam.writing_task.min_words
                : Boolean(stat && stat.total > 0 && stat.answered === stat.total);
            return (
              <button
                key={sec.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                data-active={active ? 'true' : undefined}
                data-complete={complete ? 'true' : undefined}
                className="aw-cbt-part-tab"
                onClick={() => handleSelectSection(sec.id)}
              >
                <span>
                  {sec.partLabel}: {sec.label}
                </span>
                <span className="aw-cbt-part-count">
                  {sec.id === 'writing'
                    ? `${writingWordCount} từ`
                    : `${stat?.answered ?? 0}/${stat?.total ?? 0}`}
                </span>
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
          {answeredCount}/{exam.total_questions} câu, Viết: {writingWordCount} từ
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
                    {activeSectionMeta?.partLabel}: {activeSectionMeta?.label}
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

              {activeQuestion.section === 'reading' ? (
                <>
                  <div className="aw-mobile-split-tabs">
                    <button
                      type="button"
                      className="aw-mobile-split-tab"
                      data-active={mobileReadingPane === 'passage' ? 'true' : undefined}
                      onClick={() => setMobileReadingPane('passage')}
                    >
                      Bài đọc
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
                    <article
                      className="aw-passage-pane aw-cbt-passage"
                      aria-label="Bài đọc hiểu"
                      data-testid="ai-reading-passage"
                    >
                      <span className="aw-cbt-passage-meta">{exam.reading_passage.label}</span>
                      <h2 className="aw-cbt-passage-heading" lang="en">
                        {exam.reading_passage.heading}
                      </h2>
                      <p className="aw-cbt-passage-body" lang="en">
                        {exam.reading_passage.body}
                      </p>
                    </article>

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
                    <blockquote className="aw-cbt-dialogue" lang="en">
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
                  {nextSlot === 'writing' ? (
                    <button
                      type="button"
                      className="journey-button button-primary"
                      disabled={submitting}
                      onClick={() => jumpToSlot('writing')}
                    >
                      <span>Sang Part 4: Viết</span>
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
              <div className="aw-cbt-q-header">
                <div className="aw-cbt-q-title">
                  <h2 id="ai-writing-heading" className="m-0 text-base font-semibold">
                    Part 4: {exam.writing_task.title_vi}
                  </h2>
                </div>
                <span
                  className="text-xs font-semibold tabular-nums"
                  data-testid="ai-writing-word-count"
                  style={{
                    color:
                      writingWordCount >= writingWordTarget
                        ? 'var(--aw-success)'
                        : writingWordCount >= 10
                          ? 'var(--aw-text)'
                          : 'var(--aw-muted)',
                  }}
                >
                  {writingWordCount} từ (mục tiêu {exam.writing_task.min_words}–
                  {exam.writing_task.max_words})
                </span>
              </div>

              <div className="aw-writing-split">
                <div className="aw-writing-prompt-pane">
                  <p className="m-0 text-sm leading-relaxed text-[color:var(--aw-muted)]">
                    {exam.writing_task.scenario_context_vi}
                  </p>
                  <blockquote
                    className="m-0 border-l-2 border-[color:var(--aw-border-strong)] pl-3 text-sm leading-relaxed font-medium text-[color:var(--aw-text)]"
                    lang="en"
                    data-testid="ai-writing-prompt"
                  >
                    {exam.writing_task.prompt_en}
                  </blockquote>
                  <div className="flex flex-col gap-1.5 border-t border-[color:var(--aw-border)] pt-3 text-xs text-[color:var(--aw-muted)]">
                    <span className="font-semibold text-[color:var(--aw-text)]">
                      Tiêu chí đánh giá
                    </span>
                    <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
                      {exam.writing_task.rubric_focus.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="aw-writing-editor-pane">
                  <label
                    htmlFor="ai-writing-input"
                    className="text-sm font-medium text-[color:var(--aw-text)]"
                  >
                    Bài làm tiếng Anh
                  </label>

                  <textarea
                    id="ai-writing-input"
                    data-testid="ai-writing-textarea"
                    lang="en"
                    rows={10}
                    maxLength={4000}
                    disabled={submitting}
                    className="aw-ai-writing-textarea"
                    placeholder="Write 3–6 sentences in English..."
                    value={writingDraft}
                    onChange={(event) => handleWritingChange(event.target.value)}
                  />

                  <div className="aw-writing-meter-bar" aria-hidden="true">
                    <div
                      className="aw-writing-meter-fill"
                      style={{
                        transform: `scaleX(${writingProgressPct / 100})`,
                        background:
                          writingWordCount >= writingWordTarget
                            ? 'var(--aw-success)'
                            : 'var(--aw-coral)',
                      }}
                    />
                  </div>

                  <p className="m-0 text-xs text-[color:var(--aw-muted)]">
                    {writingWordCount === 0
                      ? 'Không bắt buộc viết ngay. Nếu để trống, kỹ năng Viết không bị tính 0 điểm.'
                      : writingWordCount < 10
                        ? `Cần thêm tối thiểu ${10 - writingWordCount} từ tiếng Anh để đủ dữ liệu chấm 4 tiêu chí.`
                        : writingWordCount < writingWordTarget
                          ? `Đã đủ mức tối thiểu để chấm. Có thể viết thêm khoảng ${writingWordTarget - writingWordCount} từ để đánh giá sát hơn.`
                          : 'Đã đạt độ dài mục tiêu.'}
                  </p>
                </div>
              </div>

              <div className="aw-footer-actions">
                <button
                  type="button"
                  className="journey-button button-outline"
                  disabled={submitting}
                  onClick={() => jumpToSlot(exam.questions[exam.questions.length - 1]?.id ?? 'q10')}
                >
                  <IconArrowLeft size={16} stroke={1.8} aria-hidden="true" />
                  <span>Quay lại Câu 10</span>
                </button>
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
              ) : (
                <>
                  Bạn đã chọn{' '}
                  <strong>
                    {answeredCount}/{exam.total_questions} câu trắc nghiệm
                  </strong>
                  {unansweredCount > 0 ? ` (còn ${unansweredCount} câu bỏ trống)` : ''} và viết{' '}
                  <strong>{writingWordCount} từ tiếng Anh</strong>. Sau khi nộp, bạn không thể sửa
                  bài và sẽ xem ngay phiếu kết quả kèm đáp án chi tiết.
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
                {SUBMIT_STEPS.map((label, idx) => (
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
