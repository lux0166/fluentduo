import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import {
  IconBook2,
  IconCheck,
  IconChevronDown,
  IconCircleCheckFilled,
  IconCircleDashed,
  IconClock,
  IconHeadphones,
  IconMessageChatbot,
  IconMicrophone,
  IconRefresh,
} from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, ApiError, request, useAction, useLoad } from './api';
import { AiAssessmentWorkspace } from './assessment/ai-assessment-workspace';
import { AiResultsView } from './assessment/ai-results-view';
import { DeepAssessmentWorkspace } from './assessment/deep-assessment-workspace';
import { DeepResultsView } from './assessment/deep-results-view';
import type { SaveSyncState } from './assessment/deep-assessment-state';
import { AiTypewriterText } from './components/ai-typewriter-text';
import {
  AI_TUTOR_LABEL,
  buildLiveAiEvaluationText,
  buildQuickResultFallbackSummary,
} from './components/ai-typewriter-utils';
import { WaveformAudioPlayer } from './components/waveform-audio-player';
import { errorMessage } from './copy';
import { applyLearnerThemeToDocument, useLearnerTheme } from './learner-theme';
import {
  createListeningAutoSaveQueue,
  firstConversationApi,
  firstConversationAssessmentApi,
  firstConversationPath,
  formatOnboardingAccountLabel,
  invalidateFirstConversationCache,
  loadQuickCheck,
  resolveQuickCheckStatusPill,
  useAssessmentPolling,
  type ListeningAutoSaveQueue,
  type QuickCheckUpdate,
  type QuickCheckView,
} from './first-conversation-data';
import {
  placementUiEnabled,
  extractFrameworkRoadmap,
  extractRoadmapAiProfileSummary,
  generateStudentPceRoadmap,
  invalidateStudentPceRoadmapCache,
  loadStudentPceRoadmap,
  normalizeStudentRoadmapResponse,
  type PceRoadmapResponse,
} from './pce/pce-data';
import { StudentRoadmapContent } from './pce/student-roadmap-view';
import { PublicStatus } from './public-page';
import { QuickCheckRecording } from './quick-check-recording';
import { studentPreEnrollmentPath, useStudentEnrollmentGate } from './student-enrollment-gate';
import './public-foundation.css';
import './public-page.css';
import './first-conversation.css';
import './assessment-workspace.css';
import './pce/pce.css';

type Session = NonNullable<QuickCheckView['session']>;
type LegacyListeningView = NonNullable<QuickCheckView['listening']>;
type Answers = Session['listening_answers'];
type ConsentMode = Extract<QuickCheckUpdate, { action: 'set_consent' }>['mode'];
const optionLetters = { a: 'A', b: 'B', c: 'C' } as const;
const skillLabels = {
  task: 'Trả lời đúng trọng tâm',
  organization: 'Sắp xếp ý',
  intelligibility: 'Độ dễ hiểu',
};
const signalLabels = {
  observed: 'Thể hiện được trong mẫu',
  needs_practice: 'Nên luyện thêm',
  insufficient: 'Chưa đủ dữ liệu',
};
const skillTips = {
  task: 'Mở đầu bằng ý chính của tình huống, nêu lý do rõ ràng và kết lại bằng hành động tiếp theo.',
  organization: 'Thử nói theo ba ý: ý chính, ví dụ, kết luận.',
  intelligibility: 'Nói theo cụm ngắn và ngắt nghỉ giữa các ý.',
};

function randomListeningKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function patchListeningDraft(version: number, answers: Answers): Promise<void> {
  await request<void>(firstConversationAssessmentApi, {
    method: 'PATCH',
    body: { action: 'save_listening', version, answers },
    key: randomListeningKey(),
  });
}

function Listening({
  listening,
  session,
  busy,
  exitSaveRef,
  onSaveStateChange,
  onSubmit,
}: {
  listening: LegacyListeningView;
  session: Session;
  busy: boolean;
  exitSaveRef: MutableRefObject<(() => void) | null>;
  onSaveStateChange: (state: SaveSyncState, dirty: boolean) => void;
  onSubmit: (
    answers: Extract<QuickCheckUpdate, { action: 'submit_listening' }>['answers'],
    version: number,
  ) => void;
}) {
  const [answers, setAnswers] = useState(session.listening_answers);
  const [activeIndex, setActiveIndex] = useState(0);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const onSaveStateRef = useRef(onSaveStateChange);
  onSaveStateRef.current = onSaveStateChange;

  const queueRef = useRef<ListeningAutoSaveQueue | null>(null);
  if (queueRef.current === null) {
    queueRef.current = createListeningAutoSaveQueue({
      initialVersion: session.version,
      debounceMs: 400,
      save: patchListeningDraft,
      refetchOnConflict: async () => {
        const fresh = await loadQuickCheck(new AbortController().signal);
        return {
          version: fresh.session?.version ?? session.version,
          answers: fresh.session?.listening_answers ?? {},
        };
      },
      onMerged: (merged) => {
        answersRef.current = merged;
        setAnswers(merged);
      },
      onStateChange: (state, dirty) => {
        onSaveStateRef.current(state, dirty);
      },
    });
  }

  useEffect(() => {
    const queue = queueRef.current;
    if (queue && !queue.isFlushing() && session.version > queue.getVersion()) {
      queue.setVersion(session.version);
    }
  }, [session.version]);

  useEffect(() => {
    exitSaveRef.current = () => {
      void queueRef.current?.flushNow(answersRef.current);
    };
    return () => {
      exitSaveRef.current = null;
    };
  }, [exitSaveRef]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && queueRef.current?.isDirty()) {
        void queueRef.current.flushNow();
      }
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (queueRef.current?.isDirty()) {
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
  }, []);

  function handleSelectAnswer(questionId: keyof Answers, option: 'a' | 'b' | 'c') {
    const nextAnswers: Answers = { ...answersRef.current, [questionId]: option };
    answersRef.current = nextAnswers;
    setAnswers(nextAnswers);
    queueRef.current?.enqueue(nextAnswers);
  }

  const questions = listening.questions;
  const total = questions.length;
  const safeIndex = Math.min(activeIndex, Math.max(0, total - 1));
  const currentQuestion = questions[safeIndex];
  const answeredCount = questions.filter((q) => Boolean(answers[q.id])).length;
  const firstUnansweredIndex = questions.findIndex((q) => !answers[q.id]);
  const { purpose, category, time, preparation } = answers;
  const complete = Boolean(purpose && category && time && preparation);
  const progressPercent = total > 0 ? Math.round((answeredCount / total) * 100) : 0;

  return (
    <div className="aw-grid">
      <form
        className="aw-card flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!purpose || !category || !time || !preparation) return;
          void (async () => {
            await queueRef.current?.flushNow();
            const latestVersion = queueRef.current?.getVersion() ?? session.version;
            onSubmit({ purpose, category, time, preparation }, latestVersion);
          })();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <span className="aw-section-eyebrow">SECTION 01 / LISTENING</span>
          <p className="text-sm text-[color:var(--aw-muted)]">
            Nghe đoạn hội thoại tiếng Anh và chọn một đáp án cho mỗi câu. Bạn có thể nghe lại.
          </p>
        </div>

        <WaveformAudioPlayer
          src={listening.audio_path}
          label="Đoạn hội thoại · Bạn có thể nghe lại"
          ariaLabel="Đoạn hội thoại dùng cho bài Nghe"
        />

        {currentQuestion && (
          <fieldset disabled={busy} className="aw-choice-list">
            <div className="mb-1 text-xs font-semibold tracking-wide text-[color:var(--aw-muted)] uppercase">
              Câu hỏi 0{safeIndex + 1} / 0{total}
            </div>
            <legend>
              {safeIndex + 1}. {currentQuestion.title}
            </legend>
            {(['a', 'b', 'c'] as const).map((option) => (
              <label key={option} className="aw-choice-item">
                <input
                  type="radio"
                  name={currentQuestion.id}
                  value={option}
                  checked={answers[currentQuestion.id] === option}
                  onChange={() => handleSelectAnswer(currentQuestion.id, option)}
                />
                <span>
                  <strong className="mr-1.5 font-semibold">{optionLetters[option]}.</strong>
                  {currentQuestion.options[option]}
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {!complete && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[color:var(--aw-border)] bg-[color:var(--aw-surface-subtle)] px-3.5 py-2.5 text-xs text-[color:var(--aw-muted)]">
            {safeIndex === total - 1 && firstUnansweredIndex >= 0 ? (
              <>
                <span>
                  Còn {total - answeredCount} câu chưa trả lời. Hoàn thành đủ {total} câu để nộp
                  phần Nghe.
                </span>
                <button
                  type="button"
                  className="link-button font-semibold"
                  onClick={() => setActiveIndex(firstUnansweredIndex)}
                >
                  Đến câu chưa trả lời
                </button>
              </>
            ) : (
              <span>
                Còn {total - answeredCount} câu chưa trả lời. Chọn{' '}
                <strong className="font-semibold text-[color:var(--aw-text)]">Câu tiếp theo</strong>{' '}
                để hoàn thành đủ {total}/{total} câu trước khi nộp.
              </span>
            )}
          </div>
        )}

        <div className="aw-footer-actions">
          <div className="flex flex-wrap items-center gap-3">
            {safeIndex > 0 && (
              <button
                type="button"
                className="journey-button button-outline"
                disabled={busy}
                onClick={() => setActiveIndex((idx) => Math.max(0, idx - 1))}
              >
                Câu trước
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {safeIndex < total - 1 && (
              <button
                type="button"
                className={
                  complete ? 'journey-button button-outline' : 'journey-button button-primary'
                }
                disabled={busy}
                onClick={() => setActiveIndex((idx) => Math.min(total - 1, idx + 1))}
              >
                Câu tiếp theo
              </button>
            )}
            <button
              type="submit"
              className={
                complete ? 'journey-button button-primary' : 'journey-button button-outline'
              }
              disabled={busy || !complete}
              aria-busy={busy || undefined}
              title={!complete ? 'Hoàn thành đủ 4 câu hỏi để nộp phần Nghe' : undefined}
            >
              {busy ? 'Đang chấm bài & AI phân tích…' : 'Nộp phần Nghe'}
            </button>
          </div>
        </div>
      </form>

      <aside className="flex flex-col gap-4" aria-label="Tiến độ phần Nghe">
        <div className="aw-card flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold text-[color:var(--aw-text)]">Tiến độ phần Nghe</h2>
            <span className="text-sm font-bold text-[color:var(--aw-text)] tabular-nums">
              0{answeredCount} / 0{total}
            </span>
          </div>
          <p className="text-xs text-[color:var(--aw-muted)]">Đã trả lời {answeredCount} câu hỏi</p>
          <div className="aw-progress-track" aria-hidden="true">
            <div className="aw-progress-fill" style={{ width: `${progressPercent}%` }} />
          </div>

          <div className="aw-qnav-grid" role="navigation" aria-label="Chọn câu hỏi phần Nghe">
            {questions.map((q, idx) => {
              const answered = Boolean(answers[q.id]);
              const active = idx === safeIndex;
              return (
                <button
                  key={q.id}
                  type="button"
                  className="aw-qnav-btn"
                  data-state={answered ? 'answered' : 'unanswered'}
                  aria-current={active ? 'step' : undefined}
                  aria-label={`Câu ${idx + 1}${answered ? ' (đã trả lời)' : ' (chưa trả lời)'}`}
                  onClick={() => setActiveIndex(idx)}
                >
                  <span>0{idx + 1}</span>
                  {answered ? (
                    <IconCircleCheckFilled size={15} aria-hidden="true" className="aw-qnav-icon" />
                  ) : (
                    <IconCircleDashed
                      size={15}
                      stroke={1.9}
                      aria-hidden="true"
                      className="aw-qnav-icon"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="aw-qnav-legend">
            <span className="aw-qnav-legend-item" data-state="answered">
              <IconCircleCheckFilled size={14} aria-hidden="true" />
              <span>Đã trả lời</span>
            </span>
            <span className="aw-qnav-legend-item" data-state="unanswered">
              <IconCircleDashed size={14} stroke={1.9} aria-hidden="true" />
              <span>Chưa trả lời</span>
            </span>
          </div>
        </div>

        <div className="aw-card flex flex-col gap-2 text-xs leading-relaxed text-[color:var(--aw-muted)]">
          <p className="font-semibold text-[color:var(--aw-text)]">Không cần trả lời hoàn hảo.</p>
          <p>
            Kết quả giúp chúng tôi hiểu cách bạn sử dụng tiếng Anh và chọn nội dung phù hợp với mục
            tiêu học 1–1.
          </p>
          <p>Bạn có thể nghe lại đoạn hội thoại và sửa đáp án trước khi nộp phần Nghe.</p>
        </div>
      </aside>
    </div>
  );
}

function Results({
  view,
  session,
  roadmap = null,
  roadmapLoading = false,
  onRegenerateRoadmap,
  regeneratingRoadmap = false,
  regenerateError = null,
  isEnrolled,
  busy,
  onConsent,
  onUpload,
  onOpenProposal,
}: {
  view: QuickCheckView;
  session: Session;
  roadmap?: PceRoadmapResponse | null | undefined;
  roadmapLoading?: boolean | undefined;
  onRegenerateRoadmap?: (() => void) | undefined;
  regeneratingRoadmap?: boolean | undefined;
  regenerateError?: string | null | undefined;
  isEnrolled: boolean;
  busy: boolean;
  onConsent: (mode: ConsentMode | null) => void;
  onUpload: (blob: Blob, fingerprint: string) => void;
  onOpenProposal: () => void;
}) {
  const [replayOpen, setReplayOpen] = useState(false);
  const pending = session.speaking_status === 'queued' || session.speaking_status === 'grading';
  const grade = session.speaking_result?.source === 'ai' ? session.speaking_result : null;
  const speakingLiveEnabled = view.speaking_mode === 'live';
  const gist = session.listening_result?.gist ?? 0;
  const details = session.listening_result?.details ?? 0;
  const listeningTotal = gist + details;
  const ringCircumference = 2 * Math.PI * 22;
  const ringOffset = ringCircumference * (1 - listeningTotal / 4);
  const framework = roadmap?.framework ?? null;
  const plan = framework ? extractFrameworkRoadmap(framework) : null;
  const aiProfileSummary = extractRoadmapAiProfileSummary(roadmap);
  const liveAiText =
    framework?.provenance === 'ai_live' ? buildLiveAiEvaluationText(aiProfileSummary, plan) : null;
  const isAiLive = framework?.provenance === 'ai_live' && Boolean(liveAiText);
  const isFallback = framework?.provenance === 'deterministic_fallback';
  const fallbackSummary = buildQuickResultFallbackSummary({
    correct: listeningTotal,
    total: 4,
    mainIdea: gist,
    details,
    hasSpeakingScore: Boolean(grade),
  });
  const quickSummaryText = liveAiText ?? fallbackSummary;

  const speakingBadgeState = grade ? 'done' : pending ? 'pending' : 'idle';
  const speakingBadgeText = grade ? 'Đã chấm' : pending ? 'Đang chấm…' : 'Buổi 1–1';

  return (
    <div className="flex flex-col gap-5">
      <div className="aw-card aw-result-sheet">
        <section className="aw-result-section" aria-labelledby="quick-listening-result">
          <div className="aw-result-score-header">
            <div className="flex items-center gap-3.5">
              <div className="aw-score-ring" aria-label={`Đúng ${listeningTotal} trên 4 câu`}>
                <svg viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">
                  <circle className="aw-score-ring-track" cx="28" cy="28" r="22" />
                  <circle
                    className="aw-score-ring-fill"
                    cx="28"
                    cy="28"
                    r="22"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <span className="aw-score-ring-label">{listeningTotal}/4</span>
              </div>
              <div className="flex flex-col gap-0.5">
                <h2 id="quick-listening-result" className="aw-result-title">
                  Nghe
                </h2>
                <span className="text-xs font-semibold text-[color:var(--aw-muted)]">
                  {listeningTotal} / 4 câu đúng
                </span>
              </div>
            </div>

            <button
              type="button"
              className="aw-replay-chip"
              aria-expanded={replayOpen}
              onClick={() => setReplayOpen((open) => !open)}
            >
              <IconHeadphones size={15} stroke={1.9} aria-hidden="true" />
              <span>Nghe lại</span>
              <IconChevronDown
                size={14}
                stroke={2}
                aria-hidden="true"
                className="aw-replay-chevron"
                data-open={replayOpen ? 'true' : 'false'}
              />
            </button>
          </div>

          <dl className="aw-metric-grid">
            <div className="aw-metric-compact">
              <div className="aw-metric-top">
                <dt className="aw-metric-label">Hiểu ý chính</dt>
                <dd className="aw-metric-value">{gist} / 2</dd>
              </div>
              <div className="aw-segments" aria-hidden="true">
                {[0, 1].map((slot) => (
                  <span
                    key={slot}
                    className="aw-segment"
                    data-filled={slot < gist ? 'true' : 'false'}
                  />
                ))}
              </div>
            </div>

            <div className="aw-metric-compact">
              <div className="aw-metric-top">
                <dt className="aw-metric-label">Nắm chi tiết</dt>
                <dd className="aw-metric-value">{details} / 2</dd>
              </div>
              <div className="aw-segments" aria-hidden="true">
                {[0, 1].map((slot) => (
                  <span
                    key={slot}
                    className="aw-segment"
                    data-filled={slot < details ? 'true' : 'false'}
                  />
                ))}
              </div>
            </div>
          </dl>

          {replayOpen && view.listening && (
            <div className="pt-1">
              <WaveformAudioPlayer
                compact
                src={view.listening.audio_path}
                label="Đoạn hội thoại"
                ariaLabel="Nghe lại đoạn hội thoại"
              />
            </div>
          )}
        </section>

        <hr className="aw-result-divider" />

        <section className="aw-result-section" aria-labelledby="quick-speaking-result">
          <div className="aw-result-score-header">
            <div className="flex items-center gap-3.5">
              <span
                className="aw-speaking-avatar"
                data-state={speakingBadgeState}
                aria-hidden="true"
              >
                <IconMicrophone size={20} stroke={1.85} />
              </span>
              <div className="flex flex-col gap-0.5">
                <h2 id="quick-speaking-result" className="aw-result-title">
                  Nói
                </h2>
                {grade ? (
                  <span
                    className="text-xs font-semibold text-[color:var(--aw-muted)]"
                    role="status"
                  >
                    Đã có kết quả phần Nói.
                  </span>
                ) : pending ? (
                  <span
                    className="text-xs font-semibold text-[color:var(--aw-muted)]"
                    role="status"
                  >
                    Đang xử lý bản ghi…
                  </span>
                ) : session.speaking_status === 'failed' ? (
                  <span
                    className="text-xs font-semibold text-[color:var(--aw-muted)]"
                    role="status"
                  >
                    Chưa chấm được bản ghi.
                  </span>
                ) : session.speaking_status === 'insufficient' ? (
                  <span
                    className="text-xs font-semibold text-[color:var(--aw-muted)]"
                    role="status"
                  >
                    Bản ghi chưa đủ dữ liệu.
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-[color:var(--aw-muted)]">
                    Nói chưa đánh giá.
                  </span>
                )}
              </div>
            </div>

            <span className="aw-status-badge" data-state={speakingBadgeState}>
              {grade ? (
                <IconCircleCheckFilled size={14} aria-hidden="true" />
              ) : (
                <IconCircleDashed size={14} stroke={1.9} aria-hidden="true" />
              )}
              <span>{speakingBadgeText}</span>
            </span>
          </div>

          {grade ? (
            <dl className="aw-rubric-list">
              {(['task', 'organization', 'intelligibility'] as const).map((criterion) => (
                <div key={criterion} className="aw-rubric-row">
                  <div className="aw-metric-top">
                    <dt className="aw-metric-label">{skillLabels[criterion]}</dt>
                    <dd className="aw-rubric-pill" data-signal={grade.criteria[criterion]}>
                      {signalLabels[grade.criteria[criterion]]}
                    </dd>
                  </div>
                  {grade.criteria[criterion] === 'needs_practice' && (
                    <p className="aw-metric-desc">{skillTips[criterion]}</p>
                  )}
                </div>
              ))}
            </dl>
          ) : !pending && speakingLiveEnabled ? (
            !session.consent_matches_mode ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-[color:var(--aw-muted)]">
                  Cần đồng ý gửi bản ghi AI để chấm Nói.
                </span>
                <button
                  type="button"
                  className="journey-button button-outline"
                  disabled={busy}
                  onClick={() => onConsent('live')}
                >
                  Đồng ý gửi bản ghi cho AI
                </button>
              </div>
            ) : session.can_upload ? (
              <div className="flex flex-col gap-3 pt-1">
                <blockquote className="quick-check-prompt rounded-lg text-sm" lang="en">
                  {view.speaking_prompt}
                </blockquote>
                <QuickCheckRecording busy={busy} onUpload={onUpload} />
              </div>
            ) : (
              <p className="text-xs text-[color:var(--aw-muted)]">Đã hết lượt gửi lại.</p>
            )
          ) : null}

          {session.consent && (
            <button
              type="button"
              className="link-button quick-check-fit"
              disabled={busy}
              onClick={() => onConsent(null)}
            >
              Rút lại đồng ý dùng bản ghi
            </button>
          )}
        </section>
      </div>

      <section
        data-testid="quick-ai-summary"
        aria-label="Nhận xét AI và đề xuất lộ trình"
        className="aw-card flex flex-col gap-2.5 border-l-[3px] border-l-[color:var(--aw-coral)]"
      >
        {roadmapLoading && !framework ? (
          <div className="flex flex-col gap-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--aw-text)]">
              <IconMessageChatbot size={15} stroke={1.9} aria-hidden="true" />
              <span>{AI_TUTOR_LABEL}</span>
            </span>
            <p
              className="m-0 text-xs text-[color:var(--aw-muted)]"
              role="status"
              aria-live="polite"
            >
              Đang tải nhận xét AI…
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[color:var(--aw-text)]">
                  <IconMessageChatbot size={15} stroke={1.9} aria-hidden="true" />
                  <span>{AI_TUTOR_LABEL}</span>
                </span>
                {isAiLive && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--aw-border)] bg-[color:var(--aw-surface-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--aw-text)]">
                    <IconCheck size={12} stroke={2} aria-hidden="true" />
                    <span>Đã cập nhật từ bài kiểm tra</span>
                  </span>
                )}
              </div>
              {isFallback && onRegenerateRoadmap && (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[color:var(--aw-border-strong)] bg-[color:var(--aw-surface)] px-3 py-2 text-xs font-semibold text-[color:var(--aw-text)] transition-colors hover:bg-[color:var(--aw-surface-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--aw-coral)] disabled:opacity-60"
                  disabled={regeneratingRoadmap}
                  onClick={onRegenerateRoadmap}
                >
                  <IconRefresh size={13} stroke={1.9} aria-hidden="true" />
                  <span>
                    {regeneratingRoadmap ? 'Đang phân tích lại…' : 'Phân tích lại bằng AI'}
                  </span>
                </button>
              )}
            </div>
            <AiTypewriterText
              text={quickSummaryText}
              storageKey={`quick-summary:${listeningTotal}:${grade ? 'spk' : 'nospk'}:${framework?.id ?? 'local'}:${framework?.provenance ?? 'fallback'}`}
              className="text-xs leading-relaxed text-[color:var(--aw-text)] sm:text-sm"
            />
            {regenerateError && (
              <p className="m-0 text-xs font-semibold text-[color:var(--aw-coral)]" role="alert">
                {regenerateError}
              </p>
            )}
          </>
        )}
      </section>

      {roadmap?.framework && <StudentRoadmapContent roadmap={roadmap} variant="assessment" />}

      <div className="aw-result-cta-bar">
        <button
          type="button"
          className="journey-button button-primary"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={onOpenProposal}
        >
          <span>
            {view.onboarding_step === 'completed'
              ? isEnrolled
                ? 'Cập nhật lộ trình & về không gian học'
                : 'Cập nhật lộ trình & về đề xuất'
              : 'Xem lộ trình & nhận học thử'}
          </span>
          <span aria-hidden="true">→</span>
        </button>
        <span className="text-xs text-[color:var(--aw-muted)]">
          Kỹ năng chưa làm không tính 0 điểm.
        </span>
      </div>
    </div>
  );
}

const AI_PLACEMENT_TIMEOUT_MS = 120_000;

export function QuickCheckPage({
  userId,
  userDisplayName,
  userEmail,
  onLogout,
}: {
  userId: string;
  userDisplayName?: string | undefined;
  userEmail?: string | undefined;
  onLogout?: (() => Promise<void> | void) | undefined;
}) {
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const accountLabel = formatOnboardingAccountLabel(userDisplayName, userEmail);
  async function handleLogout() {
    if (!onLogout || loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  }
  const { theme: learnerTheme } = useLearnerTheme();
  useEffect(() => {
    if (learnerTheme !== 'dark') return;
    applyLearnerThemeToDocument('dark');
    return () => applyLearnerThemeToDocument(null);
  }, [learnerTheme]);
  const logoSrc =
    learnerTheme === 'dark' ? '/brand/fluentduo-logo-dark.svg' : '/brand/fluentduo-logo.svg';
  const { result, reload, refreshing } = useLoad(
    'quick-check:' + userId,
    async (signal) => {
      try {
        return await loadQuickCheck(signal);
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.code === 'INVALID_STATE' ||
            (placementUiEnabled && error.status === 404 && error.code === 'NOT_FOUND'))
        )
          return null;
        throw error;
      }
    },
    { retainOnReload: true },
  );
  const action = useAction();
  const title = useRef<HTMLHeadingElement>(null);
  const exitSaveRef = useRef<(() => void) | null>(null);
  const deepSaveRef = useRef<(() => void) | null>(null);
  const aiSaveRef = useRef<(() => void) | null>(null);
  const [saveState, setSaveState] = useState<SaveSyncState>('idle');
  const [dirty, setDirty] = useState(false);
  const [resultsTab, setResultsTab] = useState<'overview' | 'review'>('overview');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [retryingGrading, setRetryingGrading] = useState(false);
  const view = result.state === 'ready' ? result.data : null;
  const session = view?.session;
  const isAiUnique = view?.mode === 'ai_unique';
  const isDeep = view?.mode === 'deep';
  const hasSubmitted = Boolean(
    session?.ai_evaluation ?? session?.diagnostic_result ?? session?.listening_result,
  );
  const phase = hasSubmitted
    ? 'results'
    : session
      ? isAiUnique
        ? 'ai_active'
        : isDeep
          ? 'active'
          : 'listening'
      : 'gateway';
  const ready = view !== null;
  const pending = session?.speaking_status === 'queued' || session?.speaking_status === 'grading';
  const checkEnrollment = phase === 'results' && view?.onboarding_step === 'completed';
  const enrollmentGate = useStudentEnrollmentGate(userId, checkEnrollment);
  const isEnrolled = checkEnrollment && enrollmentGate.hasEnrollment === true;
  const returnDestination = isEnrolled ? '/student' : studentPreEnrollmentPath;
  const returnLinkLabel = isEnrolled ? 'Về không gian học' : 'Về đề xuất lộ trình';
  const roadmapScope =
    phase === 'results'
      ? 'quick-check-roadmap:' + userId + ':' + (session?.version ?? 0)
      : 'quick-check-roadmap:skip:' + userId;
  const { result: roadmapResult, reload: reloadRoadmap } = useLoad(
    roadmapScope,
    async (signal) => {
      if (phase !== 'results') return null;
      const raw = await loadStudentPceRoadmap(signal).catch(() => null);
      return normalizeStudentRoadmapResponse(raw);
    },
    { retainOnReload: true },
  );
  const roadmap = roadmapResult.state === 'ready' ? roadmapResult.data : null;
  const roadmapLoading = phase === 'results' && roadmapResult.state === 'loading';
  const [regeneratingRoadmap, setRegeneratingRoadmap] = useState(false);
  const [regenerateError, setRegenerateError] = useState<string | null>(null);

  async function handleRegenerateRoadmap() {
    if (regeneratingRoadmap) return;
    setRegeneratingRoadmap(true);
    setRegenerateError(null);
    try {
      const res = await generateStudentPceRoadmap();
      invalidateFirstConversationCache();
      reloadRoadmap();
      if (res.provenance !== 'ai_live') {
        setRegenerateError(
          'AI hiện đang bận, tạm giữ bản tóm tắt cơ bản. Bạn có thể thử lại sau ít giây.',
        );
      }
    } catch (error) {
      setRegenerateError(errorMessage(error));
    } finally {
      setRegeneratingRoadmap(false);
    }
  }
  useEffect(() => {
    if (ready) title.current?.focus();
  }, [ready, phase]);
  const waitingForWriting =
    !!view?.attempt_id &&
    (view.grading_state === 'pending' ||
      view.grading_state === 'running' ||
      view.grading_state === 'retryable');
  useAssessmentPolling(
    pending || waitingForWriting,
    refreshing || action.busy,
    reload,
    view?.attempt_id,
  );

  if (result.state === 'loading') return <PublicStatus title="Đang mở bài đánh giá…" loading />;
  if (result.state === 'ready' && result.data === null) {
    return <Navigate to={firstConversationPath} replace />;
  }
  if (result.state === 'error' || !view) {
    return (
      <PublicStatus
        title="Chưa mở được bài đánh giá"
        actions={
          <>
            <button type="button" className="journey-button button-primary" onClick={reload}>
              Thử lại
            </button>
            <Link className="journey-text-link" to={firstConversationPath}>
              Về cuộc trò chuyện
            </Link>
            {onLogout && (
              <button
                type="button"
                className="link-button"
                disabled={loggingOut}
                onClick={() => void handleLogout()}
              >
                {loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
              </button>
            )}
          </>
        }
      >
        {result.state === 'error' && <p>{result.message}</p>}
      </PublicStatus>
    );
  }

  const currentView = view;
  const heading =
    phase === 'gateway'
      ? isAiUnique
        ? 'Bài đánh giá năng lực đầu vào'
        : 'Đánh giá đầu vào'
      : phase === 'ai_active'
        ? 'Bài đánh giá năng lực'
        : phase === 'active'
          ? 'Đánh giá năng lực 7 Part'
          : phase === 'listening'
            ? 'Bài Nghe'
            : isAiUnique
              ? 'Phiếu kết quả đánh giá'
              : 'Kết quả đánh giá';
  function update(body: QuickCheckUpdate) {
    const timeoutMs =
      (body.action === 'start' && body.mode === 'ai_unique') ||
      body.action === 'submit_ai_assessment' ||
      body.action === 'retry_ai_grading'
        ? AI_PLACEMENT_TIMEOUT_MS
        : body.action === 'submit_listening' || body.action === 'submit_assessment'
          ? AI_REQUEST_TIMEOUT_MS
          : undefined;
    return action.send<void>(
      firstConversationAssessmentApi,
      {
        method: 'PATCH',
        body,
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      },
      true,
    );
  }

  async function openProposal(useEvidence: boolean) {
    let version = currentView.onboarding_version;
    if (currentView.onboarding_step === 'portrait') {
      if (useEvidence) {
        await action.send<void>(
          firstConversationApi,
          {
            method: 'PATCH',
            body: { action: 'complete', version },
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
          },
          true,
        );
        version += 1;
        if (!currentView.attempt_id && session?.speaking_result?.source === 'ai') {
          await action.send<void>(
            firstConversationApi,
            {
              method: 'PATCH',
              body: { action: 'refresh_proposal', version },
              timeoutMs: AI_REQUEST_TIMEOUT_MS,
            },
            true,
          );
        }
      } else {
        await action.send<void>(
          firstConversationApi,
          {
            method: 'PATCH',
            body: { action: 'confirm', version },
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
          },
          true,
        );
        version += 1;
        await action.send<void>(
          firstConversationApi,
          {
            method: 'PATCH',
            body: { action: 'complete', version },
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
          },
          true,
        );
      }
    } else if (currentView.onboarding_step === 'proposal') {
      if (useEvidence && !currentView.attempt_id) {
        await action.send<void>(
          firstConversationApi,
          {
            method: 'PATCH',
            body: { action: 'refresh_proposal', version },
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
          },
          true,
        );
        version += 1;
      }
      await action.send<void>(
        firstConversationApi,
        {
          method: 'PATCH',
          body: { action: 'complete', version },
          timeoutMs: AI_REQUEST_TIMEOUT_MS,
        },
        true,
      );
    } else if (
      currentView.onboarding_step === 'completed' &&
      useEvidence &&
      !currentView.attempt_id
    ) {
      await action.send<void>(
        firstConversationApi,
        {
          method: 'PATCH',
          body: { action: 'refresh_proposal', version },
          timeoutMs: AI_REQUEST_TIMEOUT_MS,
        },
        true,
      );
    }
    invalidateFirstConversationCache();
    invalidateStudentPceRoadmapCache();
    navigate(returnDestination, { replace: true });
  }

  function run(work: () => Promise<void>) {
    void action.run(work, (error) => {
      if (Boolean(session) && phase !== 'results') setSaveState('error');
      if (error instanceof ApiError && error.code === 'QUICK_CHECK_CONSENT_MODE_CHANGED') {
        reload();
        return 'Chế độ chấm Nói vừa thay đổi. Hãy đọc thông tin mới trước khi đồng ý.';
      }
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') reload();
      return errorMessage(error);
    });
  }

  const listeningStepStatus =
    phase === 'results'
      ? 'done'
      : phase === 'listening' || phase === 'active'
        ? 'active'
        : 'pending';
  const speakingStepStatus = session?.speaking_result
    ? 'done'
    : phase === 'results'
      ? 'active'
      : 'pending';
  const speakingStepText = session?.speaking_result
    ? 'Đã hoàn thành'
    : pending
      ? 'Đang phân tích bản ghi'
      : phase === 'results'
        ? 'Chưa đánh giá'
        : 'Chưa bắt đầu';

  function handleWorkspaceSaveState(next: SaveSyncState) {
    setSaveState(next);
    setDirty(next === 'saving' || next === 'error');
  }

  function handleListeningSaveState(next: SaveSyncState, nextDirty: boolean) {
    setSaveState(next);
    setDirty(nextDirty);
  }

  const statusPill = resolveQuickCheckStatusPill({
    phase,
    hasSession: Boolean(session),
    busy: action.busy,
    generatingAi,
    saveState,
    dirty,
  });
  const statusPillState = statusPill.state;
  const statusPillText = statusPill.text;

  const shellMode = isAiUnique ? 'ai_unique' : isDeep ? 'deep' : 'legacy_quick';

  return (
    <div className="fd-public public-page aw-shell">
      <a className="journey-skip-link" href="#quick-check">
        Đến nội dung chính
      </a>

      <header className="aw-header" data-mode={shellMode}>
        <div className="aw-header-inner">
          <div className="aw-header-brand">
            {phase === 'results' && currentView.onboarding_step === 'completed' ? (
              <Link
                to={returnDestination}
                aria-label={
                  isEnrolled ? 'Về không gian học FluentDuo' : 'Về đề xuất lộ trình FluentDuo'
                }
              >
                <img src={logoSrc} width={148} height={34} alt="FluentDuo" />
              </Link>
            ) : (
              <span>
                <img src={logoSrc} width={148} height={34} alt="FluentDuo" />
              </span>
            )}
            <span className="aw-header-divider" aria-hidden="true" />
            <div className="aw-header-meta">
              <span className="aw-header-title">Đánh giá năng lực</span>
              <span
                className="aw-save-pill"
                data-state={statusPillState}
                role="status"
                aria-live="polite"
              >
                {statusPillText}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {phase === 'ai_active' ? (
              <button
                type="button"
                className="link-button"
                disabled={saveState === 'saving'}
                onClick={() => void aiSaveRef.current?.()}
              >
                Lưu tiến độ
              </button>
            ) : phase === 'active' ? (
              <button
                type="button"
                className="link-button"
                disabled={saveState === 'saving'}
                onClick={() => void deepSaveRef.current?.()}
              >
                Lưu tiến độ
              </button>
            ) : phase === 'listening' ? (
              <button
                type="button"
                className="link-button"
                disabled={action.busy || saveState === 'saving'}
                onClick={() => exitSaveRef.current?.()}
              >
                Lưu tiến độ
              </button>
            ) : phase === 'results' ? (
              currentView.onboarding_step === 'completed' ? (
                <Link className="link-button" to={returnDestination}>
                  {returnLinkLabel}
                </Link>
              ) : null
            ) : (
              <Link className="link-button" to={firstConversationPath}>
                ← Về phỏng vấn
              </Link>
            )}
            {onLogout && (
              <>
                <span className="aw-header-divider" aria-hidden="true" />
                <div className="flex items-center gap-2" data-testid="onboarding-account-controls">
                  {accountLabel && (
                    <span
                      className="hidden max-w-[160px] truncate text-xs font-medium text-[color:var(--aw-muted)] sm:inline"
                      title={userEmail || accountLabel}
                    >
                      {accountLabel}
                    </span>
                  )}
                  <button
                    type="button"
                    className="link-button whitespace-nowrap text-xs font-semibold"
                    disabled={loggingOut}
                    onClick={() => void handleLogout()}
                  >
                    {loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main
        className="aw-main quick-check"
        id="quick-check"
        data-mode={shellMode}
        data-phase={phase}
        data-tab={phase === 'results' ? resultsTab : undefined}
        tabIndex={-1}
      >
        {!isDeep && !isAiUnique && (
          <nav className="aw-skill-nav" aria-label="Các phần đánh giá">
            <div className="aw-skill-step" data-status={listeningStepStatus}>
              <span className="aw-skill-step-title">01 Listening · Nghe</span>
              <span className="aw-skill-step-meta">
                {phase === 'results'
                  ? 'Đã nộp'
                  : phase === 'listening'
                    ? 'Đang thực hiện'
                    : 'Chưa bắt đầu'}
              </span>
            </div>
            <div className="aw-skill-step" data-status={speakingStepStatus}>
              <span className="aw-skill-step-title">02 Speaking · Nói</span>
              <span className="aw-skill-step-meta">{speakingStepText}</span>
            </div>
          </nav>
        )}

        {view.attempt_id && view.exam_source === 'bank' && phase === 'ai_active' && (
          <p className="m-0 text-sm font-medium text-[color:var(--aw-muted)]">
            Đề từ ngân hàng câu hỏi · Bản thử nghiệm, chưa được giáo viên duyệt.
          </p>
        )}
        <div className={phase === 'ai_active' ? 'sr-only' : 'aw-page-header'}>
          <h1 ref={title} tabIndex={-1} className="aw-page-title">
            {heading}
          </h1>
        </div>

        {!session && isAiUnique && (
          <section
            className="flex flex-col gap-5"
            aria-label="Hướng dẫn bài đánh giá năng lực đầu vào"
            data-testid="ai-unique-gateway"
          >
            <div className="aw-cbt-intro-meta">
              <span>30 câu trắc nghiệm</span>
              <span>2 bài Viết (Task 1 &amp; Task 2)</span>
              <span>Thời lượng gợi ý: 25 phút</span>
              <span>Đề riêng theo hồ sơ</span>
            </div>

            <table className="aw-cbt-table" aria-label="Cấu trúc bài thi">
              <thead>
                <tr>
                  <th scope="col">Phần thi</th>
                  <th scope="col">Nội dung đánh giá</th>
                  <th scope="col" className="aw-cbt-table-count">
                    Số lượng
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="aw-cbt-table-part">Part 1</td>
                  <td>Ngữ pháp và Từ vựng trong ngữ cảnh (A2–C1)</td>
                  <td className="aw-cbt-table-count">8 câu</td>
                </tr>
                <tr>
                  <td className="aw-cbt-table-part">Part 2</td>
                  <td>Điền đoạn văn theo ngữ cảnh (2 đoạn)</td>
                  <td className="aw-cbt-table-count">6 câu</td>
                </tr>
                <tr>
                  <td className="aw-cbt-table-part">Part 3</td>
                  <td>Đọc hiểu văn bản đơn (2 bài đọc)</td>
                  <td className="aw-cbt-table-count">8 câu</td>
                </tr>
                <tr>
                  <td className="aw-cbt-table-part">Part 4</td>
                  <td>Đọc đối chiếu văn bản kép &amp; Giao tiếp tình huống</td>
                  <td className="aw-cbt-table-count">8 câu</td>
                </tr>
                <tr>
                  <td className="aw-cbt-table-part">Part 5</td>
                  <td>Viết phản hồi tình huống &amp; Viết đoạn nêu quan điểm</td>
                  <td className="aw-cbt-table-count">2 bài</td>
                </tr>
              </tbody>
            </table>

            {generatingAi && (
              <div
                className="aw-ai-gen-stepper"
                role="status"
                aria-live="polite"
                aria-busy="true"
                data-testid="ai-exam-generating-banner"
              >
                <span className="text-sm font-semibold text-[color:var(--aw-text)]">
                  Đang khởi tạo bài kiểm tra năng lực trên máy chủ…
                </span>
                <div className="aw-ai-gen-bar" aria-hidden="true">
                  <div className="aw-ai-gen-bar-fill aw-ai-gen-bar-indeterminate" />
                </div>
                <p className="m-0 text-xs text-[color:var(--aw-muted)]">
                  Hệ thống đang biên soạn 30 câu trắc nghiệm và 2 đề Viết theo hồ sơ của bạn. Vui
                  lòng giữ trang mở.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="journey-button button-primary"
                disabled={action.busy || generatingAi}
                aria-busy={generatingAi || undefined}
                onClick={() =>
                  run(async () => {
                    setGeneratingAi(true);
                    try {
                      await update({ action: 'start', mode: 'ai_unique' });
                      setSaveState('idle');
                      setDirty(false);
                      reload();
                    } finally {
                      setGeneratingAi(false);
                    }
                  })
                }
              >
                <span>
                  {generatingAi
                    ? 'Đang chuẩn bị đề thi…'
                    : action.error
                      ? 'Thử tạo lại đề thi'
                      : 'Bắt đầu làm bài'}
                </span>
                {!generatingAi && <span aria-hidden="true">→</span>}
              </button>

              {action.error && !generatingAi && (
                <button
                  type="button"
                  className="journey-button button-outline"
                  disabled={action.busy}
                  onClick={() =>
                    run(async () => {
                      await update({ action: 'start', mode: 'deep' });
                      setSaveState('idle');
                      setDirty(false);
                      reload();
                    })
                  }
                >
                  Chuyển sang bài Nghe – Đọc 7 phần
                </button>
              )}
            </div>
          </section>
        )}

        {!session && isDeep && (
          <section
            className="flex flex-col gap-5"
            aria-label="Giới thiệu bài đánh giá đầu vào chuyên sâu"
          >
            <div className="aw-gateway-meta-strip">
              <span className="aw-gateway-meta-pill">40 câu · 7 Part</span>
              <span className="aw-gateway-meta-pill">
                <IconClock size={14} stroke={1.9} aria-hidden="true" />
                <span>~20–25 phút</span>
              </span>
              <span className="aw-gateway-meta-pill">Tự động lưu</span>
            </div>

            <div className="aw-card aw-gateway-sheet">
              <div className="aw-gateway-row">
                <span className="aw-gateway-icon" aria-hidden="true">
                  <IconHeadphones size={18} stroke={1.9} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-bold text-[color:var(--aw-text)]">
                    Listening · Part 1–4
                  </span>
                  <span className="text-xs text-[color:var(--aw-muted)]">
                    Tranh · Hỏi–Đáp · Hội thoại · Bài nói
                  </span>
                </div>
                <span className="aw-gateway-count-pill">20 câu</span>
              </div>

              <div className="aw-gateway-row">
                <span className="aw-gateway-icon" aria-hidden="true">
                  <IconBook2 size={18} stroke={1.9} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-bold text-[color:var(--aw-text)]">
                    Reading · Part 5–7
                  </span>
                  <span className="text-xs text-[color:var(--aw-muted)]">
                    Ngữ pháp · Điền đoạn · Đọc hiểu đơn &amp; kép
                  </span>
                </div>
                <span className="aw-gateway-count-pill">20 câu</span>
              </div>

              <div className="aw-gateway-row">
                <span className="aw-gateway-icon" aria-hidden="true">
                  <IconMicrophone size={18} stroke={1.9} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-bold text-[color:var(--aw-text)]">
                    Speaking · 45–90s
                  </span>
                  <span className="text-xs text-[color:var(--aw-muted)]">
                    Mở sau khi nộp · Không tính 0 nếu để buổi 1–1
                  </span>
                </div>
                <span className="aw-gateway-count-pill" data-tone="muted">
                  Tùy chọn
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="journey-button button-primary"
                disabled={action.busy}
                onClick={() =>
                  run(async () => {
                    await update({ action: 'start', mode: 'deep' });
                    setSaveState('saved');
                    reload();
                  })
                }
              >
                Bắt đầu đánh giá đầu vào <span aria-hidden="true">→</span>
              </button>
              <span className="text-xs text-[color:var(--aw-muted)]">
                Xem đáp án &amp; transcript sau khi nộp.
              </span>
            </div>
          </section>
        )}

        {!session && !isDeep && !isAiUnique && (
          <section className="flex flex-col gap-5" aria-label="Giới thiệu bài đánh giá đầu vào">
            <div className="flex flex-col gap-2">
              <span className="aw-section-eyebrow">ĐÁNH GIÁ ĐẦU VÀO · 2 KỸ NĂNG</span>
              <p className="aw-gateway-lead">
                Kết quả giúp chúng tôi chọn nội dung học phù hợp với bạn. Bạn có thể dừng sau phần
                Nghe hoặc bổ sung phần Nói bất kỳ lúc nào.
              </p>
              {view.speaking_mode !== 'live' && (
                <p className="text-sm text-[color:var(--aw-muted)]">
                  Phần Nghe đã sẵn sàng. Phần Nói sẽ được đánh giá trực tiếp trong buổi 1–1.
                </p>
              )}
            </div>
            <div className="aw-gateway-skills">
              <div className="aw-gateway-skill-tile">
                <div className="text-sm font-bold text-[color:var(--aw-text)]">
                  01 · Listening (Nghe hiểu)
                </div>
                <p className="mt-1 text-sm leading-relaxed text-[color:var(--aw-muted)]">
                  4 câu trắc nghiệm từ hội thoại công sở ngắn. Được nghe lại và tự do chỉnh đáp án
                  trước khi nộp.
                </p>
              </div>
              <div className="aw-gateway-skill-tile">
                <div className="text-sm font-bold text-[color:var(--aw-text)]">
                  02 · Speaking (Tùy chọn)
                </div>
                <p className="mt-1 text-sm leading-relaxed text-[color:var(--aw-muted)]">
                  Trả lời 45–90 giây về một tình huống giao tiếp thực tế. Cần đồng ý rõ ràng trước
                  khi gửi bản ghi.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                className="journey-button button-primary"
                disabled={action.busy}
                onClick={() =>
                  run(async () => {
                    await update({ action: 'start', mode: 'quick' });
                    setSaveState('idle');
                    setDirty(false);
                    reload();
                  })
                }
              >
                Bắt đầu đánh giá nhanh <span aria-hidden="true">→</span>
              </button>
            </div>
          </section>
        )}

        {isAiUnique && session && !hasSubmitted && view.ai_exam && (
          <AiAssessmentWorkspace
            key={session.started_at ?? view.ai_exam.generation_id}
            exam={view.ai_exam}
            session={session}
            saveNowRef={aiSaveRef}
            onSaveStateChange={handleWorkspaceSaveState}
            onSubmitted={() => {
              invalidateFirstConversationCache();
              invalidateStudentPceRoadmapCache();
              setResultsTab('overview');
              reload();
            }}
          />
        )}

        {isAiUnique && session?.ai_evaluation && view.ai_exam && (
          <AiResultsView
            view={view}
            exam={view.ai_exam}
            session={session}
            evaluation={session.ai_evaluation}
            roadmap={roadmap}
            roadmapLoading={roadmapLoading}
            onRegenerateRoadmap={view.attempt_id ? undefined : () => void handleRegenerateRoadmap()}
            regeneratingRoadmap={regeneratingRoadmap}
            regenerateError={regenerateError}
            retryingGrading={retryingGrading}
            onRetryGrading={
              view.attempt_id && view.grading_state !== 'retryable'
                ? undefined
                : () =>
                    run(async () => {
                      setRetryingGrading(true);
                      try {
                        await update({ action: 'retry_ai_grading', version: session.version });
                        invalidateFirstConversationCache();
                        invalidateStudentPceRoadmapCache();
                        setSaveState('saved');
                        reload();
                        reloadRoadmap();
                      } finally {
                        setRetryingGrading(false);
                      }
                    })
            }
            isEnrolled={isEnrolled}
            activeTab={resultsTab}
            busy={action.busy}
            onTabChange={setResultsTab}
            onConsent={(mode) =>
              run(async () => {
                await update(
                  mode === null
                    ? { action: 'revoke_consent' }
                    : { action: 'set_consent', version: session.version, allowed: true, mode },
                );
                setSaveState('saved');
                reload();
              })
            }
            onUpload={(blob, fingerprint) =>
              run(async () => {
                const data = new FormData();
                data.append('audio', blob, 'speaking.wav');
                await action.sendFormData<void>(
                  firstConversationAssessmentApi + '/speaking?version=' + session.version,
                  data,
                  fingerprint,
                );
                setSaveState('saved');
                reload();
              })
            }
            onOpenProposal={() => run(() => openProposal(true))}
          />
        )}

        {isDeep && session && !hasSubmitted && view.deep_exam && (
          <DeepAssessmentWorkspace
            key={session.started_at ?? view.blueprint}
            exam={view.deep_exam}
            session={session}
            saveNowRef={deepSaveRef}
            onSaveStateChange={handleWorkspaceSaveState}
            onSubmitted={() => {
              invalidateFirstConversationCache();
              invalidateStudentPceRoadmapCache();
              setResultsTab('overview');
              reload();
            }}
          />
        )}

        {isDeep && session?.diagnostic_result && view.deep_exam && (
          <DeepResultsView
            view={view}
            exam={view.deep_exam}
            session={session}
            diagnostic={session.diagnostic_result}
            roadmap={roadmap}
            roadmapLoading={roadmapLoading}
            onRegenerateRoadmap={() => void handleRegenerateRoadmap()}
            regeneratingRoadmap={regeneratingRoadmap}
            regenerateError={regenerateError}
            isEnrolled={isEnrolled}
            activeTab={resultsTab}
            busy={action.busy}
            onTabChange={setResultsTab}
            onConsent={(mode) =>
              run(async () => {
                await update(
                  mode === null
                    ? { action: 'revoke_consent' }
                    : { action: 'set_consent', version: session.version, allowed: true, mode },
                );
                setSaveState('saved');
                reload();
              })
            }
            onUpload={(blob, fingerprint) =>
              run(async () => {
                const data = new FormData();
                data.append('audio', blob, 'speaking.wav');
                await action.sendFormData<void>(
                  firstConversationAssessmentApi + '/speaking?version=' + session.version,
                  data,
                  fingerprint,
                );
                setSaveState('saved');
                reload();
              })
            }
            onOpenProposal={() => run(() => openProposal(true))}
          />
        )}

        {!isDeep && !isAiUnique && session && !session.listening_result && view.listening && (
          <Listening
            key={view.blueprint}
            listening={view.listening}
            session={session}
            busy={action.busy}
            exitSaveRef={exitSaveRef}
            onSaveStateChange={handleListeningSaveState}
            onSubmit={(answers, latestVersion) =>
              run(async () => {
                await update({
                  action: 'submit_listening',
                  version: latestVersion,
                  answers,
                });
                invalidateFirstConversationCache();
                invalidateStudentPceRoadmapCache();
                setDirty(false);
                setSaveState('saved');
                reload();
              })
            }
          />
        )}

        {!isDeep && !isAiUnique && session?.listening_result && (
          <Results
            view={view}
            session={session}
            roadmap={roadmap}
            roadmapLoading={roadmapLoading}
            onRegenerateRoadmap={() => void handleRegenerateRoadmap()}
            regeneratingRoadmap={regeneratingRoadmap}
            regenerateError={regenerateError}
            isEnrolled={isEnrolled}
            busy={action.busy}
            onConsent={(mode) =>
              run(async () => {
                await update(
                  mode === null
                    ? { action: 'revoke_consent' }
                    : { action: 'set_consent', version: session.version, allowed: true, mode },
                );
                setSaveState('saved');
                reload();
              })
            }
            onUpload={(blob, fingerprint) =>
              run(async () => {
                const data = new FormData();
                data.append('audio', blob, 'speaking.wav');
                await action.sendFormData<void>(
                  firstConversationAssessmentApi + '/speaking?version=' + session.version,
                  data,
                  fingerprint,
                );
                setSaveState('saved');
                reload();
              })
            }
            onOpenProposal={() => run(() => openProposal(true))}
          />
        )}

        {action.error && (
          <div className="first-conversation-error mt-4 rounded-lg" role="alert">
            <p>{action.error}</p>
          </div>
        )}
      </main>
    </div>
  );
}
