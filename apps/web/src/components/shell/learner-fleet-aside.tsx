import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useSearchParams } from 'react-router';
import {
  IconArrowRight,
  IconArrowUp,
  IconHelpCircle,
  IconMessageChatbot,
  IconMicrophone,
  IconMicrophoneOff,
  IconPlus,
  IconSparkles,
} from '@tabler/icons-react';
import { ApiError, request, useLoad } from '@/api';
import type { Enrollment, Output, Plan } from '@/api';
import { skillNames } from '@/assessment-data';
import { errorMessage } from '@/copy';
import type { StageReport } from '@/stage-data';
import { Notice } from '@/ui';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  askLearnerCoach,
  buildContextualPrompts,
  type CoachReply,
  type CoachSnapshot,
} from './learner-coach-engine';

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;
type LearningPlansResponse = Output<'/api/v1/enrollments/{id}/learning-plans'>;
type StudySummaryResponse = Output<'/api/v1/ai-practice/study-summary'>;

interface LearnerAsideContextValue {
  asideHost: HTMLDivElement | null;
  setAsideHost: (node: HTMLDivElement | null) => void;
  hasCustomAside: boolean;
  setHasCustomAside: (active: boolean) => void;
  openTour?: (() => void) | undefined;
}

const LearnerAsideContext = createContext<LearnerAsideContextValue | null>(null);

export function useLearnerAside() {
  return useContext(LearnerAsideContext);
}

export function LearnerAsideProvider({
  children,
  onOpenTour,
}: {
  children: ReactNode;
  onOpenTour?: (() => void) | undefined;
}) {
  const [asideHost, setAsideHost] = useState<HTMLDivElement | null>(null);
  const [hasCustomAside, setHasCustomAside] = useState(false);
  return (
    <LearnerAsideContext.Provider
      value={{ asideHost, setAsideHost, hasCustomAside, setHasCustomAside, openTour: onOpenTour }}
    >
      {children}
    </LearnerAsideContext.Provider>
  );
}

export function LearnerAsidePortal({ isXl, children }: { isXl: boolean; children: ReactNode }) {
  const ctx = useContext(LearnerAsideContext);
  const setHasCustomAside = ctx?.setHasCustomAside;

  useEffect(() => {
    if (!setHasCustomAside) return;
    setHasCustomAside(true);
    return () => setHasCustomAside(false);
  }, [setHasCustomAside]);

  if (isXl && ctx?.asideHost) {
    return createPortal(children, ctx.asideHost);
  }
  return <>{children}</>;
}

interface BrowserSpeechRecognitionResult {
  readonly 0?: { readonly transcript?: string };
}

interface BrowserSpeechRecognitionEvent {
  readonly results?: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface CoachAskErrorState {
  message: string;
  needsConsent: boolean;
}

export function useLearnerCoachChat(enrollmentId: string | undefined, pathname: string) {
  const [replies, setReplies] = useState<CoachReply[]>([]);
  const [dismissedActionIds, setDismissedActionIds] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [coachError, setCoachError] = useState<CoachAskErrorState | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    requestSeqRef.current += 1;
    setAsking(false);
    setCoachError(null);
    setReplies([]);
    setDismissedActionIds(new Set());
  }, [enrollmentId]);

  async function submitQuestion(rawQuery: string, onBeforeSend?: () => void): Promise<boolean> {
    const query = rawQuery.trim();
    if (!query || asking) return false;
    onBeforeSend?.();
    if (!enrollmentId) {
      setCoachError({
        message: 'Chưa có hồ sơ học đang hoạt động để hỏi Gia sư AI.',
        needsConsent: false,
      });
      return false;
    }

    const reqId = ++requestSeqRef.current;
    setAsking(true);
    setCoachError(null);
    try {
      const reply = await askLearnerCoach({
        enrollmentId,
        question: query,
        pathname,
      });
      if (reqId !== requestSeqRef.current) return false;
      setReplies((prev) => [reply, ...prev].slice(0, 4));
      return true;
    } catch (caught) {
      if (reqId !== requestSeqRef.current) return false;
      const needsConsent = caught instanceof ApiError && caught.code === 'AI_CONSENT_REQUIRED';
      setCoachError({
        message: errorMessage(caught),
        needsConsent,
      });
      return false;
    } finally {
      if (reqId === requestSeqRef.current) {
        setAsking(false);
      }
    }
  }

  function dismissAction(replyId: string) {
    setDismissedActionIds((prev) => {
      const next = new Set(prev);
      next.add(replyId);
      return next;
    });
  }

  function clearReplies() {
    setReplies([]);
    setCoachError(null);
  }

  return {
    replies,
    dismissedActionIds,
    asking,
    coachError,
    submitQuestion,
    dismissAction,
    clearReplies,
  };
}

export function LearnerCoachInlineReplies({
  replies,
  dismissedActionIds,
  onDismissAction,
  onClearReplies,
  asking = false,
  error,
  profileHref,
}: {
  replies: ReadonlyArray<CoachReply>;
  dismissedActionIds: ReadonlySet<string>;
  onDismissAction: (replyId: string) => void;
  onClearReplies?: (() => void) | undefined;
  asking?: boolean;
  error?: CoachAskErrorState | null;
  profileHref?: string | undefined;
}) {
  if (replies.length === 0 && !asking && !error) return null;

  return (
    <div
      className="flex shrink-0 flex-col gap-2.5"
      data-testid="learner-coach-live-replies"
      aria-live="polite"
    >
      {asking && (
        <div
          className="rounded-xl border border-border bg-muted/45 px-3 py-2 text-xs text-muted-foreground"
          role="status"
          data-testid="learner-coach-asking"
        >
          Gia sư AI đang phân tích dữ liệu học của bạn…
        </div>
      )}
      {error && (
        <div className="flex flex-col gap-2" data-testid="learner-coach-error">
          <Notice error>{error.message}</Notice>
          {error.needsConsent && profileHref && (
            <div>
              <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                <Link to={profileHref}>Mở Quyền riêng tư AI</Link>
              </Button>
            </div>
          )}
        </div>
      )}
      {replies.map((reply) => {
        const showAction = Boolean(reply.actionCard) && !dismissedActionIds.has(reply.id);
        return (
          <div
            key={reply.id}
            className="flex flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">{reply.question}</span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-learner-accent-soft px-2 py-0.5 text-[0.6875rem] font-medium text-[color:var(--learner-accent-ink)]">
                <IconSparkles size={12} stroke={1.75} aria-hidden="true" />
                <span>{reply.thoughtSummary}</span>
              </span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{reply.answer}</p>
            {showAction && reply.actionCard && (
              <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/45 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {reply.actionCard.title}
                  </span>
                  <Badge variant="info">{reply.actionCard.badge}</Badge>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {reply.actionCard.detail}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 rounded-full bg-learner-accent-soft text-[color:var(--learner-accent-ink)]"
                    asChild
                  >
                    <Link to={reply.actionCard.primaryTo}>{reply.actionCard.primaryLabel}</Link>
                  </Button>
                  {reply.actionCard.secondaryTo && reply.actionCard.secondaryLabel && (
                    <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                      <Link to={reply.actionCard.secondaryTo}>
                        {reply.actionCard.secondaryLabel}
                      </Link>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 rounded-full"
                    onClick={() => onDismissAction(reply.id)}
                  >
                    Để sau
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {onClearReplies && replies.length > 1 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClearReplies}
            className="min-h-11 cursor-pointer rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            Xóa lịch sử hỏi nhanh
          </button>
        </div>
      )}
    </div>
  );
}

export function LearnerCoachComposer({
  inputId,
  value,
  onChange,
  onSubmitQuery,
  convoBaseHref,
  busy = false,
}: {
  inputId: string;
  value: string;
  onChange: (next: string) => void;
  onSubmitQuery: (query: string) => boolean | void | Promise<boolean | void>;
  convoBaseHref: string;
  busy?: boolean;
}) {
  const [listening, setListening] = useState(false);
  const [micMessage, setMicMessage] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore browser teardown errors when unmounting.
      }
      recognitionRef.current = null;
    };
  }, []);

  function stopDictation() {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore already stopped recognizer.
    }
    recognitionRef.current = null;
    setListening(false);
  }

  function handleToggleDictation() {
    if (listening) {
      stopDictation();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicMessage(
        'Trình duyệt chưa hỗ trợ nhập giọng nói trực tiếp; bạn hãy gõ câu hỏi hoặc mở Nói 1-1.',
      );
      return;
    }

    setMicMessage(null);
    try {
      const recognizer = new Ctor();
      recognizer.lang = 'vi-VN';
      recognizer.interimResults = false;
      recognizer.maxAlternatives = 1;
      recognizer.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          onChange(value ? `${value.trim()} ${transcript}` : transcript);
        }
      };
      recognizer.onerror = (event) => {
        setListening(false);
        recognitionRef.current = null;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setMicMessage('Chưa có quyền micro; hãy cấp quyền trình duyệt để đọc câu hỏi.');
        } else {
          setMicMessage('Không nhận diện được giọng nói, bạn thử nói lại hoặc gõ trực tiếp.');
        }
      };
      recognizer.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = recognizer;
      setListening(true);
      recognizer.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setMicMessage('Không thể khởi tạo micro trên trình duyệt này.');
    }
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    if (listening) stopDictation();
    const cleaned = value.trim();
    if (!cleaned) return;
    setMicMessage(null);
    onChange('');
    const ok = await onSubmitQuery(cleaned);
    if (ok === false && latestValueRef.current === '') {
      onChange(cleaned);
    }
  }

  return (
    <form
      onSubmit={(ev) => {
        void handleSubmit(ev);
      }}
      className="mt-auto flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-2.5"
    >
      {listening && (
        <div
          className="flex items-center justify-between gap-2 rounded-xl bg-learner-accent-soft px-2.5 py-1.5 text-xs text-[color:var(--learner-accent-ink)]"
          role="status"
          data-testid="learner-coach-listening"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <span className="flex h-3 items-end gap-0.5" aria-hidden="true">
              <span className="h-2 w-0.5 animate-pulse rounded-full bg-primary" />
              <span className="h-3 w-0.5 animate-pulse rounded-full bg-primary" />
              <span className="h-1.5 w-0.5 animate-pulse rounded-full bg-primary" />
            </span>
            <span>Đang nghe giọng nói…</span>
          </span>
          <button
            type="button"
            onClick={stopDictation}
            className="min-h-8 cursor-pointer rounded-full px-2 text-xs font-semibold underline-offset-2 hover:underline"
          >
            Dừng nghe
          </button>
        </div>
      )}

      {micMessage && (
        <p
          className="rounded-xl border border-status-warning-border bg-status-warning-bg px-2.5 py-1.5 text-[11px] leading-relaxed text-status-warning-fg"
          role="status"
          data-testid="learner-coach-mic-fallback"
        >
          {micMessage}
        </p>
      )}

      <label htmlFor={inputId} className="sr-only">
        Hỏi Gia sư AI điều gì...
      </label>
      <input
        id={inputId}
        type="text"
        value={value}
        onChange={(ev) => onChange(ev.target.value)}
        placeholder="Hỏi Gia sư AI điều gì..."
        className="min-h-9 w-full border-0 bg-transparent px-1 text-xs text-foreground outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="icon" className="min-h-11 min-w-11 rounded-full" asChild>
          <Link to={convoBaseHref} aria-label="Tạo hội thoại mới">
            <IconPlus aria-hidden="true" />
          </Link>
        </Button>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant={listening ? 'default' : 'outline'}
            size="icon"
            className="min-h-11 min-w-11 rounded-full"
            aria-label={listening ? 'Dừng thu giọng nói AI' : 'Thu giọng nói AI'}
            aria-pressed={listening}
            data-testid="learner-coach-mic-btn"
            onClick={handleToggleDictation}
          >
            {listening ? (
              <IconMicrophoneOff aria-hidden="true" />
            ) : (
              <IconMicrophone aria-hidden="true" />
            )}
          </Button>
          <Button
            type="submit"
            size="icon"
            disabled={busy}
            className={cn('min-h-11 min-w-11 rounded-full')}
            aria-label={busy ? 'Đang gửi câu hỏi cho Gia sư AI' : 'Đặt câu hỏi cho Gia sư AI'}
          >
            <IconArrowUp aria-hidden="true" />
          </Button>
        </div>
      </div>
    </form>
  );
}

export function LearnerTourTriggerButton({
  onOpenTour,
}: {
  onOpenTour?: (() => void) | undefined;
}) {
  if (!onOpenTour) return null;
  return (
    <button
      type="button"
      data-testid="learner-tour-trigger"
      onClick={onOpenTour}
      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <IconHelpCircle size={15} stroke={1.75} aria-hidden="true" />
      <span>Hướng dẫn nhanh</span>
    </button>
  );
}

export function LearnerDefaultCoachPanel() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const asideCtx = useLearnerAside();
  const enrollmentParam = searchParams.get('ho-so') ?? undefined;
  const [coachTab, setCoachTab] = useState<'chat' | 'feed'>('chat');
  const [draft, setDraft] = useState('');
  const [dismissedIndex, setDismissedIndex] = useState(0);

  const ctxLoad = useLoad(
    'fleet-aside:' + (enrollmentParam ?? 'first'),
    async (signal) => {
      let enrollmentId = enrollmentParam;
      if (!enrollmentId) {
        const list = await request<Output<'/api/v1/enrollments'>>('/enrollments?limit=1', {
          signal,
        });
        const first: Enrollment | undefined = Array.isArray(list?.items)
          ? list.items[0]
          : undefined;
        enrollmentId = first?.id;
      }
      if (!enrollmentId) {
        return {
          enrollmentId: undefined,
          recs: undefined,
          plan: undefined,
          stage: undefined,
          studySummary: undefined,
        };
      }
      const encodedId = encodeURIComponent(enrollmentId);
      const [recs, plansRes, studySummary] = await Promise.all([
        request<RecommendationsResponse>(
          '/ai-practice/recommendations?enrollment_id=' + encodedId,
          {
            signal,
          },
        ).catch(() => undefined),
        request<LearningPlansResponse>('/enrollments/' + encodedId + '/learning-plans?limit=1', {
          signal,
        }).catch(() => undefined),
        request<StudySummaryResponse>('/ai-practice/study-summary?enrollment_id=' + encodedId, {
          signal,
        }).catch(() => undefined),
      ]);
      const plan: Plan | undefined = Array.isArray(plansRes?.items) ? plansRes.items[0] : undefined;
      const stage =
        plan?.id && !studySummary
          ? await request<StageReport>(
              '/learning-plans/' + encodeURIComponent(plan.id) + '/stage-progress',
              { signal },
            ).catch(() => undefined)
          : undefined;
      return { enrollmentId, recs, plan, stage, studySummary };
    },
    { retainOnReload: true },
  );

  const enrollmentId =
    enrollmentParam ??
    (ctxLoad.result.state === 'ready' ? ctxLoad.result.data.enrollmentId : undefined);
  const recs = ctxLoad.result.state === 'ready' ? ctxLoad.result.data.recs : undefined;
  const plan = ctxLoad.result.state === 'ready' ? ctxLoad.result.data.plan : undefined;
  const stage = ctxLoad.result.state === 'ready' ? ctxLoad.result.data.stage : undefined;
  const studySummary =
    ctxLoad.result.state === 'ready' ? ctxLoad.result.data.studySummary : undefined;
  const recList = Array.isArray(recs?.recommendations) ? recs.recommendations : [];
  const hasRealRecs = Array.isArray(recs?.recommendations);
  const suffix = enrollmentId ? '?ho-so=' + encodeURIComponent(enrollmentId) : '';
  const practiceHref = '/student/tu-luyen' + suffix;
  const convoBaseHref =
    '/student/tu-luyen' + (suffix ? suffix + '&che-do=tro-chuyen' : '?che-do=tro-chuyen');
  const activeRec = recList.length > 0 ? recList[dismissedIndex % recList.length] : undefined;
  const applyHref = activeRec
    ? practiceHref +
      (practiceHref.includes('?') ? '&' : '?') +
      'ky-nang=' +
      encodeURIComponent(activeRec.skill) +
      '&chu-de=' +
      encodeURIComponent(activeRec.topic_title)
    : practiceHref;

  const planTotal =
    studySummary?.roadmap?.total_goals ?? (Array.isArray(plan?.items) ? plan.items.length : 0);
  const stageItems = Array.isArray(stage?.items) ? stage.items : [];
  const completedStages =
    studySummary?.roadmap?.completed_goals ??
    stageItems.filter((item) => item.status === 'completed').length;
  const currentRatio =
    planTotal > 0 ? Math.min(100, Math.round((completedStages / planTotal) * 100)) : 0;
  const dailyPlanCompleted = studySummary?.daily_plan?.completed_steps ?? 0;
  const dailyPlanTotal = studySummary?.daily_plan?.total_steps ?? 0;
  const dailyPlanRatio =
    dailyPlanTotal > 0 ? Math.min(100, Math.round((dailyPlanCompleted / dailyPlanTotal) * 100)) : 0;
  const dailyUsed = typeof recs?.daily_used === 'number' ? recs.daily_used : 0;
  const dailyLimit =
    typeof recs?.daily_limit === 'number' && recs.daily_limit > 0 ? recs.daily_limit : null;
  const dailyRatio =
    dailyLimit !== null ? Math.min(100, Math.round((dailyUsed / dailyLimit) * 100)) : 0;
  const dueReviewCount =
    studySummary?.vocab_deck?.due_count ??
    (typeof recs?.due_review_count === 'number' ? recs.due_review_count : 0);
  const activeCardCount =
    typeof studySummary?.vocab_deck?.active_count === 'number'
      ? studySummary.vocab_deck.active_count
      : null;
  const fsrsRatio =
    activeCardCount !== null && activeCardCount > 0
      ? Math.min(100, Math.round((dueReviewCount / activeCardCount) * 100))
      : 0;

  const coachSnapshot: CoachSnapshot = {
    pathname,
    enrollmentId,
    dueReviewCount,
    dailyUsed,
    dailyLimit,
    completedStages,
    totalStages: planTotal,
    topRec: activeRec
      ? {
          skill: activeRec.skill,
          topicTitle: activeRec.topic_title,
          rationale: activeRec.rationale,
        }
      : undefined,
  };
  const contextualPrompts = buildContextualPrompts(coachSnapshot);
  const reviewHref =
    '/student/on-tap' + suffix + (dueReviewCount > 0 ? (suffix ? '&' : '?') + 'den-han=1' : '');
  const coachChat = useLearnerCoachChat(enrollmentId, pathname);

  function handleAskCoach(query: string) {
    return coachChat.submitQuestion(query, () => setCoachTab('chat'));
  }

  return (
    <Card
      role="region"
      aria-label="Gia sư AI"
      className="learner-fleet-aside-panel flex h-full min-h-0 flex-col justify-between gap-3 rounded-[20px] border border-border p-4"
    >
      <Tabs
        value={coachTab}
        onValueChange={(value) => setCoachTab(value === 'feed' ? 'feed' : 'chat')}
        className="flex min-h-0 flex-1 flex-col gap-3"
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-accent-soft text-[color:var(--learner-accent-ink)]">
              <IconMessageChatbot size={17} stroke={1.8} aria-hidden="true" />
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">Gia sư AI</h2>
          </div>
          <TabsList aria-label="Chế độ Gia sư AI">
            <TabsTrigger value="chat">Chat</TabsTrigger>
            <TabsTrigger value="feed">
              {hasRealRecs ? `Gợi ý ${recList.length}` : 'Gợi ý'}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="chat"
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pt-0.5"
        >
          <p className="shrink-0 text-xs leading-relaxed text-muted-foreground">
            {activeRec
              ? activeRec.rationale
              : 'Hỏi Gia sư AI về bài tập, lộ trình mục tiêu hoặc mở nhanh phiên luyện nói 1-1.'}
          </p>

          <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-xs font-semibold text-foreground">Tiến độ mục tiêu</strong>
              <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                {planTotal > 0
                  ? `${completedStages}/${planTotal} chặng`
                  : `${dueReviewCount} thẻ đến hạn`}
              </span>
            </div>
            {planTotal > 0 ? (
              <>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Lộ trình hiện tại</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {completedStages}/{planTotal}
                    </span>
                  </div>
                  <div className="learner-bar-track" aria-hidden="true">
                    <div className="learner-bar-fill-amber" style={{ width: `${currentRatio}%` }} />
                  </div>
                </div>
                {dailyPlanTotal > 0 && (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Kế hoạch hôm nay</span>
                      <span className="font-semibold text-learner-teal tabular-nums">
                        {dailyPlanCompleted}/{dailyPlanTotal} bước
                      </span>
                    </div>
                    <div className="learner-bar-track" aria-hidden="true">
                      <div
                        className="learner-bar-fill-teal"
                        style={{ width: `${dailyPlanRatio}%` }}
                      />
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Lượt tự luyện AI hôm nay</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {dailyLimit !== null ? `${dailyUsed}/${dailyLimit}` : `${dailyUsed} lượt`}
                    </span>
                  </div>
                  {dailyLimit !== null && (
                    <div className="learner-bar-track" aria-hidden="true">
                      <div className="learner-bar-fill-amber" style={{ width: `${dailyRatio}%` }} />
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Sổ từ FSRS cần ôn</span>
                    <span className="font-semibold text-learner-teal tabular-nums">
                      {activeCardCount !== null
                        ? `${dueReviewCount}/${activeCardCount} thẻ`
                        : `${dueReviewCount} thẻ`}
                    </span>
                  </div>
                  {activeCardCount !== null && activeCardCount > 0 && (
                    <div className="learner-bar-track" aria-hidden="true">
                      <div className="learner-bar-fill-teal" style={{ width: `${fsrsRatio}%` }} />
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-xs font-semibold text-foreground">
                {activeRec ? activeRec.topic_title : 'Ưu tiên tự luyện hôm nay'}
              </strong>
              <Badge variant="info">
                {activeRec
                  ? (skillNames[activeRec.skill] ?? activeRec.skill)
                  : dueReviewCount > 0
                    ? 'Sổ từ FSRS'
                    : 'Tự luyện AI'}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {recs && typeof recs.daily_used === 'number' && typeof recs.daily_limit === 'number'
                ? `Đã dùng ${recs.daily_used}/${recs.daily_limit} lượt AI hôm nay · ${dueReviewCount} thẻ đến hạn.`
                : 'Chọn trực tiếp một kỹ năng bên dưới để bắt đầu phiên luyện.'}
            </p>
            <div className="flex flex-wrap gap-2 pt-0.5">
              <Button
                variant="outline"
                size="sm"
                className="rounded-full bg-[color:var(--secondary)]"
                asChild
              >
                <Link to={applyHref}>{activeRec ? 'Áp dụng' : 'Mở Tự luyện AI'}</Link>
              </Button>
              {recList.length > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => setDismissedIndex((n) => n + 1)}
                >
                  Để sau
                </Button>
              ) : (
                <Button variant="outline" size="sm" className="rounded-full" asChild>
                  <Link to={'/student/nang-luc' + suffix}>Bản đồ tri thức</Link>
                </Button>
              )}
            </div>
          </div>

          <LearnerCoachInlineReplies
            replies={coachChat.replies}
            dismissedActionIds={coachChat.dismissedActionIds}
            onDismissAction={coachChat.dismissAction}
            onClearReplies={coachChat.clearReplies}
            asking={coachChat.asking}
            error={coachChat.coachError}
            profileHref={'/student/ho-so' + suffix}
          />

          <div className="flex shrink-0 flex-col gap-1 border-t border-border pt-2">
            {contextualPrompts.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => handleAskCoach(item.query)}
                className="inline-flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <IconArrowRight size={14} stroke={1.75} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>

          {asideCtx?.openTour && (
            <div className="flex shrink-0 justify-start pt-0.5">
              <LearnerTourTriggerButton onOpenTour={asideCtx.openTour} />
            </div>
          )}
        </TabsContent>

        <TabsContent
          value="feed"
          className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pt-0.5"
        >
          {recList.length > 0 ? (
            recList.slice(0, 5).map((item, idx) => {
              const skLabel = skillNames[item.skill] ?? item.skill;
              return (
                <div
                  key={item.topic_title + idx}
                  className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <strong className="text-xs font-semibold text-foreground">
                      {item.topic_title}
                    </strong>
                    <Badge variant="outline">{skLabel}</Badge>
                  </div>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{item.rationale}</p>
                  <div>
                    <Button variant="outline" size="sm" className="rounded-full" asChild>
                      <Link
                        to={
                          practiceHref +
                          (practiceHref.includes('?') ? '&' : '?') +
                          'ky-nang=' +
                          encodeURIComponent(item.skill)
                        }
                      >
                        Mở {skLabel}
                      </Link>
                    </Button>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="shrink-0 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3 text-xs text-muted-foreground">
              Chưa có gợi ý mới; mở Tự luyện AI để tạo bài luyện theo kỹ năng.
            </div>
          )}

          {dueReviewCount > 0 && (
            <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
              <div className="flex items-start justify-between gap-2">
                <strong className="text-xs font-semibold text-foreground">
                  {dueReviewCount} thẻ từ vựng FSRS đến hạn
                </strong>
                <Badge variant="info">FSRS</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Ôn lại thẻ ghi nhớ ngắt quãng ngay hôm nay để giữ nhịp ghi nhớ.
              </p>
              <div>
                <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                  <Link to={reviewHref}>Mở Sổ từ</Link>
                </Button>
              </div>
            </div>
          )}

          {planTotal > 0 && (
            <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
              <div className="flex items-start justify-between gap-2">
                <strong className="text-xs font-semibold text-foreground">
                  Tiến độ năng lực {completedStages}/{planTotal} mục tiêu
                </strong>
                <Badge variant="outline">{currentRatio}%</Badge>
              </div>
              <div>
                <Button variant="outline" size="sm" className="rounded-full" asChild>
                  <Link to={'/student/lo-trinh' + suffix}>Xem lộ trình</Link>
                </Button>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <LearnerCoachComposer
        inputId="learner-fleet-coach-input"
        value={draft}
        onChange={setDraft}
        onSubmitQuery={handleAskCoach}
        convoBaseHref={convoBaseHref}
        busy={coachChat.asking}
      />
    </Card>
  );
}
