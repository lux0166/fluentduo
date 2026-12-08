import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { IconArrowLeft, IconArrowRight, IconClock, IconSend } from '@tabler/icons-react';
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
import { AI_REQUEST_TIMEOUT_MS, request } from '../api';
import {
  firstConversationAssessmentApi,
  loadQuickCheck,
  type QuickCheckUpdate,
  type QuickCheckView,
} from '../first-conversation-data';
import {
  clampSubmittedElapsedSeconds,
  computeInitialElapsedSeconds,
  computePartProgress,
  createSerializedSaveQueue,
  findFirstUnansweredQuestionId,
  isAssessmentTimeoutError,
  isInvalidStateError,
  isVersionConflictError,
  mergeResponsesLocalWins,
  resolveAdjacentQuestion,
  type DeepExamData,
  type DeepOptionKey,
  type DeepPartNumber,
  type SaveSyncState,
  type SerializedSaveQueue,
} from './deep-assessment-state';
import { DeepTaskPanel } from './deep-task-panel';
import { PartQuestionNavigator } from './part-question-navigator';

type Session = NonNullable<QuickCheckView['session']>;

function formatElapsed(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function toDeepOptionRecord(raw: Record<string, string>): Record<string, DeepOptionKey> {
  const out: Record<string, DeepOptionKey> = {};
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

export function DeepAssessmentWorkspace({
  exam,
  session,
  saveNowRef,
  onSaveStateChange,
  onSubmitted,
}: {
  exam: DeepExamData;
  session: Session;
  saveNowRef: MutableRefObject<(() => void) | null>;
  onSaveStateChange: (state: SaveSyncState) => void;
  onSubmitted: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, DeepOptionKey>>(() =>
    toDeepOptionRecord(session.responses),
  );
  const [flagged, setFlagged] = useState<Set<string>>(() => new Set(session.flagged_questions));
  const [activeQuestionId, setActiveQuestionId] = useState<string>(
    () =>
      findFirstUnansweredQuestionId(exam.questions, session.responses) ??
      exam.questions[0]?.id ??
      '',
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mobileMatrixOpen, setMobileMatrixOpen] = useState(false);
  const [mobilePaneIntent, setMobilePaneIntent] = useState<
    { pane: 'passage' | 'questions'; seq: number } | undefined
  >(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(() =>
    computeInitialElapsedSeconds(session.started_at),
  );

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const flaggedRef = useRef(flagged);
  flaggedRef.current = flagged;
  const onSaveStateRef = useRef(onSaveStateChange);
  onSaveStateRef.current = onSaveStateChange;
  const onSubmittedRef = useRef(onSubmitted);
  onSubmittedRef.current = onSubmitted;

  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const queueRef = useRef<SerializedSaveQueue | null>(null);
  if (queueRef.current === null) {
    queueRef.current = createSerializedSaveQueue({
      initialVersion: session.version,
      debounceMs: 1_500,
      save: async (version, payload) => {
        await sendAssessmentPatch({
          action: 'save_responses',
          version,
          responses: payload.responses,
          flagged: payload.flagged,
        });
      },
      refetchOnConflict: async () => {
        const fresh = await loadQuickCheck(new AbortController().signal);
        return {
          version: fresh.session?.version ?? session.version,
          responses: toDeepOptionRecord(fresh.session?.responses ?? {}),
          flagged: fresh.session?.flagged_questions ?? [],
        };
      },
      onMerged: (merged) => {
        answersRef.current = merged.responses;
        flaggedRef.current = new Set(merged.flagged);
        setAnswers(merged.responses);
        setFlagged(new Set(merged.flagged));
      },
      onStateChange: (state, error) => {
        if (state === 'error' && isInvalidStateError(error)) {
          void loadQuickCheck(new AbortController().signal)
            .then((fresh) => {
              if (fresh.session?.submitted_at || fresh.session?.diagnostic_result) {
                onSaveStateRef.current('saved');
                onSubmittedRef.current();
                return;
              }
              onSaveStateRef.current('error');
            })
            .catch(() => {
              onSaveStateRef.current('error');
            });
          return;
        }
        onSaveStateRef.current(state);
      },
    });
  }

  useEffect(() => {
    const queue = queueRef.current;
    if (queue && !queue.isFlushing() && session.version > queue.getVersion()) {
      queue.setVersion(session.version);
    }
  }, [session.version]);

  const flushDraft = useCallback(async (force = false) => {
    const queue = queueRef.current;
    if (!queue) return;
    try {
      await queue.flushNow(
        force
          ? {
              responses: answersRef.current,
              flagged: [...flaggedRef.current],
            }
          : undefined,
      );
    } catch {
      onSaveStateRef.current('error');
    }
  }, []);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && queueRef.current?.hasPending()) {
        void flushDraft(false);
      }
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (queueRef.current?.hasPending()) {
        event.preventDefault();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      queueRef.current?.cancelPending();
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

  const byPart = useMemo(
    () => computePartProgress(exam.questions, answers),
    [exam.questions, answers],
  );
  const answeredCount = useMemo(
    () => exam.questions.filter((q) => Boolean(answers[q.id])).length,
    [exam.questions, answers],
  );
  const unansweredCount = exam.questions.length - answeredCount;
  const firstUnansweredId = useMemo(
    () => findFirstUnansweredQuestionId(exam.questions, answers),
    [exam.questions, answers],
  );

  const activeQuestion = useMemo(
    () => exam.questions.find((q) => q.id === activeQuestionId) ?? exam.questions[0],
    [exam.questions, activeQuestionId],
  );
  const activeGroup = useMemo(
    () => exam.groups.find((g) => g.group_id === activeQuestion?.group_id) ?? exam.groups[0],
    [exam.groups, activeQuestion],
  );
  const activePartMeta = useMemo(
    () => exam.parts.find((p) => p.part === activeGroup?.part) ?? exam.parts[0],
    [exam.parts, activeGroup],
  );
  const groupQuestions = useMemo(
    () => exam.questions.filter((q) => q.group_id === activeGroup?.group_id),
    [exam.questions, activeGroup],
  );
  const activeGroupQuestionIds = useMemo(
    () => new Set(groupQuestions.map((q) => q.id)),
    [groupQuestions],
  );

  const prevQuestion = useMemo(
    () =>
      activeQuestion ? resolveAdjacentQuestion(exam.questions, activeQuestion.id, 'prev') : null,
    [exam.questions, activeQuestion],
  );
  const nextQuestion = useMemo(
    () =>
      activeQuestion ? resolveAdjacentQuestion(exam.questions, activeQuestion.id, 'next') : null,
    [exam.questions, activeQuestion],
  );

  const handleSelectAnswer = useCallback((questionId: string, choice: DeepOptionKey) => {
    const nextAnswers = { ...answersRef.current, [questionId]: choice };
    answersRef.current = nextAnswers;
    setAnswers(nextAnswers);
    queueRef.current?.enqueue({
      responses: nextAnswers,
      flagged: [...flaggedRef.current],
    });
  }, []);

  const handleToggleFlag = useCallback((questionId: string) => {
    const nextFlagged = new Set(flaggedRef.current);
    if (nextFlagged.has(questionId)) nextFlagged.delete(questionId);
    else nextFlagged.add(questionId);
    flaggedRef.current = nextFlagged;
    setFlagged(nextFlagged);
    queueRef.current?.enqueue({
      responses: answersRef.current,
      flagged: [...nextFlagged],
    });
  }, []);

  const handleJumpToQuestion = useCallback(
    (questionId: string, preferQuestionsOnMobile = false) => {
      setActiveQuestionId(questionId);
      if (preferQuestionsOnMobile) {
        setMobilePaneIntent((prev) => ({ pane: 'questions', seq: (prev?.seq ?? 0) + 1 }));
      }
      if (window.scrollY > 140) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [],
  );

  const handleSelectPart = useCallback(
    (part: DeepPartNumber) => {
      const target = exam.questions.find((q) => q.part === part);
      if (target) {
        setActiveQuestionId(target.id);
        setMobilePaneIntent((prev) => ({ pane: 'passage', seq: (prev?.seq ?? 0) + 1 }));
        void flushDraft(false);
      }
    },
    [exam.questions, flushDraft],
  );

  // Keyboard ergonomics: A/B/C/D or 1/2/3/4 on single-question items, Alt+ArrowLeft/Right for navigation.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (confirmOpen || submitting || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const isTextInput =
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tag === 'INPUT' && (target as HTMLInputElement).type !== 'radio') ||
        Boolean(target?.isContentEditable);
      if (isTextInput) return;

      if (event.altKey && event.key === 'ArrowRight' && nextQuestion) {
        event.preventDefault();
        handleJumpToQuestion(nextQuestion.id);
        return;
      }
      if (event.altKey && event.key === 'ArrowLeft' && prevQuestion) {
        event.preventDefault();
        handleJumpToQuestion(prevQuestion.id);
        return;
      }
      if (event.altKey || !activeQuestion) return;

      const keyMap: Record<string, DeepOptionKey> = {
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
    handleJumpToQuestion,
    handleSelectAnswer,
    nextQuestion,
    prevQuestion,
    submitting,
  ]);

  async function handleConfirmSubmit() {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await flushDraft(false);
      const boundedElapsed = clampSubmittedElapsedSeconds(elapsedSeconds);
      const submitWithVersion = (version: number, payload: Record<string, DeepOptionKey>) =>
        sendAssessmentPatch(
          {
            action: 'submit_assessment',
            version,
            responses: payload,
            elapsed_seconds: boundedElapsed,
          },
          AI_REQUEST_TIMEOUT_MS,
        );
      const latestVersion = queueRef.current?.getVersion() ?? session.version;
      try {
        await submitWithVersion(latestVersion, answersRef.current);
      } catch (err) {
        const timeoutErr = isAssessmentTimeoutError(err);
        if (!isVersionConflictError(err) && !isInvalidStateError(err) && !timeoutErr) throw err;
        const fresh = await loadQuickCheck(new AbortController().signal);
        if (fresh.session?.submitted_at || fresh.session?.diagnostic_result) {
          setConfirmOpen(false);
          onSaveStateChange('saved');
          onSubmitted();
          return;
        }
        if (timeoutErr) throw err;
        const refreshedVersion = fresh.session?.version;
        if (!refreshedVersion) throw err;
        const mergedResponses = mergeResponsesLocalWins(
          toDeepOptionRecord(fresh.session?.responses ?? {}),
          answersRef.current,
        );
        answersRef.current = mergedResponses;
        setAnswers(mergedResponses);
        queueRef.current?.setVersion(refreshedVersion);
        await submitWithVersion(refreshedVersion, mergedResponses);
      }
      setConfirmOpen(false);
      onSaveStateChange('saved');
      onSubmitted();
    } catch {
      onSaveStateChange('error');
      setSubmitError('Chưa nộp được bài. Bài làm của bạn vẫn được giữ nguyên, hãy thử lại.');
    } finally {
      setSubmitting(false);
    }
  }

  const listeningParts = exam.parts.filter((p) => p.skill === 'listening');
  const readingParts = exam.parts.filter((p) => p.skill === 'reading');
  const overRecommended = elapsedSeconds > exam.recommended_minutes * 60;

  return (
    <div className="flex flex-col gap-2.5" data-testid="deep-assessment-workspace">
      <div className="aw-part-bar" aria-label="Chuyển đổi nhanh giữa 7 Part">
        <div className="aw-part-bar-inner">
          <div className="aw-part-bar-groups">
            <div className="aw-part-group-row">
              <span className="aw-part-group-label">Nghe</span>
              <div className="aw-part-tabs-scroll">
                {listeningParts.map((partMeta) => {
                  const stat = byPart[partMeta.part];
                  const complete = stat.total > 0 && stat.answered === stat.total;
                  const active = activePartMeta?.part === partMeta.part;
                  return (
                    <button
                      key={partMeta.part}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      data-active={active ? 'true' : undefined}
                      data-complete={complete ? 'true' : undefined}
                      className="aw-part-tab"
                      onClick={() => handleSelectPart(partMeta.part)}
                    >
                      <span>Part {partMeta.part}</span>
                      <span className="aw-part-tab-count">
                        {stat.answered}/{stat.total}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <span className="aw-part-bar-sep" aria-hidden="true" />

            <div className="aw-part-group-row">
              <span className="aw-part-group-label">Đọc</span>
              <div className="aw-part-tabs-scroll">
                {readingParts.map((partMeta) => {
                  const stat = byPart[partMeta.part];
                  const complete = stat.total > 0 && stat.answered === stat.total;
                  const active = activePartMeta?.part === partMeta.part;
                  return (
                    <button
                      key={partMeta.part}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      data-active={active ? 'true' : undefined}
                      data-complete={complete ? 'true' : undefined}
                      className="aw-part-tab"
                      onClick={() => handleSelectPart(partMeta.part)}
                    >
                      <span>Part {partMeta.part}</span>
                      <span className="aw-part-tab-count">
                        {stat.answered}/{stat.total}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <span
            className="aw-timer-pill"
            data-over={overRecommended ? 'true' : undefined}
            aria-label={`Thời gian đã làm ${formatElapsed(elapsedSeconds)}, gợi ý ${exam.recommended_minutes} phút`}
          >
            <IconClock size={14} stroke={1.9} aria-hidden="true" />
            <span>
              {formatElapsed(elapsedSeconds)} / {exam.recommended_minutes}:00
            </span>
          </span>
        </div>
      </div>

      <div className="aw-mobile-matrix-bar">
        <span className="text-xs font-bold text-[color:var(--aw-text)] tabular-nums">
          Tiến độ: {String(answeredCount).padStart(2, '0')} / {exam.questions.length} câu
        </span>
        <button
          type="button"
          className="link-button text-xs font-bold"
          aria-expanded={mobileMatrixOpen}
          onClick={() => setMobileMatrixOpen((open) => !open)}
        >
          {mobileMatrixOpen ? 'Ẩn bảng câu hỏi' : 'Mở bảng câu hỏi'}
        </button>
      </div>

      {mobileMatrixOpen && (
        <div className="aw-mobile-matrix-drawer">
          <PartQuestionNavigator
            exam={exam}
            mode="exam"
            activeQuestionId={activeQuestion?.id ?? ''}
            activeGroupQuestionIds={activeGroupQuestionIds}
            answers={answers}
            flagged={flagged}
            busy={submitting}
            onSelectQuestion={(qid) => {
              handleJumpToQuestion(qid, true);
              setMobileMatrixOpen(false);
            }}
            onRequestSubmit={() => setConfirmOpen(true)}
          />
        </div>
      )}

      <div className="aw-deep-grid">
        <div className="flex min-w-0 flex-col gap-4">
          {activeGroup && (
            <DeepTaskPanel
              exam={exam}
              activeGroup={activeGroup}
              groupQuestions={groupQuestions}
              activeQuestionId={activeQuestion?.id ?? ''}
              mode="exam"
              answers={answers}
              flagged={flagged}
              busy={submitting}
              pausedExternally={confirmOpen || submitting}
              mobilePaneIntent={mobilePaneIntent}
              onSelectAnswer={handleSelectAnswer}
              onToggleFlag={handleToggleFlag}
              onFocusQuestion={setActiveQuestionId}
              footer={
                <>
                  <div>
                    {prevQuestion && (
                      <button
                        type="button"
                        className="journey-button button-outline"
                        disabled={submitting}
                        onClick={() => handleJumpToQuestion(prevQuestion.id)}
                      >
                        <IconArrowLeft size={16} stroke={1.9} aria-hidden="true" />
                        <span>Câu trước</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {nextQuestion ? (
                      <button
                        type="button"
                        className="journey-button button-primary"
                        disabled={submitting}
                        onClick={() => handleJumpToQuestion(nextQuestion.id)}
                      >
                        <span>Câu tiếp theo</span>
                        <IconArrowRight size={16} stroke={1.9} aria-hidden="true" />
                      </button>
                    ) : (
                      <>
                        {firstUnansweredId && (
                          <button
                            type="button"
                            className="journey-button button-outline"
                            disabled={submitting}
                            onClick={() => handleJumpToQuestion(firstUnansweredId, true)}
                          >
                            Đến câu chưa làm
                          </button>
                        )}
                        <button
                          type="button"
                          className="journey-button button-primary"
                          disabled={submitting}
                          onClick={() => setConfirmOpen(true)}
                        >
                          <IconSend size={16} stroke={1.9} aria-hidden="true" />
                          <span>Nộp bài đánh giá</span>
                        </button>
                      </>
                    )}
                  </div>
                </>
              }
            />
          )}

          {submitError && (
            <div className="first-conversation-error rounded-lg" role="alert">
              <p>{submitError}</p>
            </div>
          )}
        </div>

        <div className="aw-deep-aside-desktop">
          <PartQuestionNavigator
            exam={exam}
            mode="exam"
            activeQuestionId={activeQuestion?.id ?? ''}
            activeGroupQuestionIds={activeGroupQuestionIds}
            answers={answers}
            flagged={flagged}
            busy={submitting}
            onSelectQuestion={handleJumpToQuestion}
            onRequestSubmit={() => setConfirmOpen(true)}
          />
        </div>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="aw-dialog sm:max-w-lg" overlayClassName="aw-dialog-overlay">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {unansweredCount > 0
                ? `Bạn còn ${unansweredCount} câu chưa trả lời`
                : 'Xác nhận nộp bài đánh giá đầu vào?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {unansweredCount > 0
                ? `Bạn đã hoàn thành ${answeredCount}/${exam.questions.length} câu. Những câu bỏ trống sẽ tính 0 điểm. Bạn có thể quay lại hoàn thiện hoặc nộp bài ngay để xem phân tích 7 Part và transcript.`
                : 'Sau khi nộp, hệ thống sẽ chấm điểm 7 Part, mở bảng xem lại đáp án kèm dịch & transcript, và gợi ý lộ trình học cá nhân.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2.5 pt-1">
            {unansweredCount > 0 ? (
              <>
                <AlertDialogAction
                  variant="outline"
                  className="aw-dialog-outline"
                  disabled={submitting}
                  onClick={(event) => {
                    event.preventDefault();
                    void handleConfirmSubmit();
                  }}
                >
                  {submitting ? 'Đang chấm bài & AI phân tích lộ trình…' : 'Vẫn nộp bài'}
                </AlertDialogAction>
                <AlertDialogCancel
                  variant="default"
                  className="aw-dialog-primary"
                  disabled={submitting}
                  onClick={() => {
                    if (firstUnansweredId) handleJumpToQuestion(firstUnansweredId, true);
                  }}
                >
                  Đến câu chưa làm
                </AlertDialogCancel>
              </>
            ) : (
              <>
                <AlertDialogCancel className="aw-dialog-outline" disabled={submitting}>
                  Quay lại
                </AlertDialogCancel>
                <AlertDialogAction
                  className="aw-dialog-primary"
                  disabled={submitting}
                  onClick={(event) => {
                    event.preventDefault();
                    void handleConfirmSubmit();
                  }}
                >
                  {submitting ? 'Đang chấm bài & AI phân tích lộ trình…' : 'Nộp bài ngay'}
                </AlertDialogAction>
              </>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
