import { createContext, useContext, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  IconArrowRight,
  IconArrowUp,
  IconMessageChatbot,
  IconMicrophone,
  IconPlus,
} from '@tabler/icons-react';
import { request, useLoad } from '@/api';
import type { Enrollment, Output, Plan } from '@/api';
import { skillNames } from '@/assessment-data';
import type { StageReport } from '@/stage-data';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;
type LearningPlansResponse = Output<'/api/v1/enrollments/{id}/learning-plans'>;

interface LearnerAsideContextValue {
  asideHost: HTMLDivElement | null;
  setAsideHost: (node: HTMLDivElement | null) => void;
  hasCustomAside: boolean;
  setHasCustomAside: (active: boolean) => void;
}

const LearnerAsideContext = createContext<LearnerAsideContextValue | null>(null);

export function useLearnerAside() {
  return useContext(LearnerAsideContext);
}

export function LearnerAsideProvider({ children }: { children: ReactNode }) {
  const [asideHost, setAsideHost] = useState<HTMLDivElement | null>(null);
  const [hasCustomAside, setHasCustomAside] = useState(false);
  return (
    <LearnerAsideContext.Provider
      value={{ asideHost, setAsideHost, hasCustomAside, setHasCustomAside }}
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

export function LearnerDefaultCoachPanel() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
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
        };
      }
      const encodedId = encodeURIComponent(enrollmentId);
      const [recs, plansRes] = await Promise.all([
        request<RecommendationsResponse>(
          '/ai-practice/recommendations?enrollment_id=' + encodedId,
          {
            signal,
          },
        ).catch(() => undefined),
        request<LearningPlansResponse>('/enrollments/' + encodedId + '/learning-plans?limit=1', {
          signal,
        }).catch(() => undefined),
      ]);
      const plan: Plan | undefined = Array.isArray(plansRes?.items) ? plansRes.items[0] : undefined;
      const stage = plan?.id
        ? await request<StageReport>(
            '/learning-plans/' + encodeURIComponent(plan.id) + '/stage-progress',
            { signal },
          ).catch(() => undefined)
        : undefined;
      return { enrollmentId, recs, plan, stage };
    },
    { retainOnReload: true },
  );

  const enrollmentId =
    enrollmentParam ??
    (ctxLoad.result.state === 'ready' ? ctxLoad.result.data.enrollmentId : undefined);
  const recs = ctxLoad.result.state === 'ready' ? ctxLoad.result.data.recs : undefined;
  const plan = ctxLoad.result.state === 'ready' ? ctxLoad.result.data.plan : undefined;
  const stage = ctxLoad.result.state === 'ready' ? ctxLoad.result.data.stage : undefined;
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

  const planTotal = Array.isArray(plan?.items) ? plan.items.length : 0;
  const stageItems = Array.isArray(stage?.items) ? stage.items : [];
  const completedStages = stageItems.filter((item) => item.status === 'completed').length;
  const currentRatio =
    planTotal > 0 ? Math.min(100, Math.round((completedStages / planTotal) * 100)) : 0;
  const projectedDone =
    planTotal > 0 ? Math.min(planTotal, completedStages + (activeRec ? 1 : 0)) : 0;
  const projectedRatio =
    planTotal > 0 ? Math.min(100, Math.round((projectedDone / planTotal) * 100)) : 0;
  const dailyUsed = typeof recs?.daily_used === 'number' ? recs.daily_used : 0;
  const dailyLimit =
    typeof recs?.daily_limit === 'number' && recs.daily_limit > 0 ? recs.daily_limit : 10;
  const dailyRatio = Math.min(100, Math.round((dailyUsed / dailyLimit) * 100));
  const dueReviewCount = typeof recs?.due_review_count === 'number' ? recs.due_review_count : 0;

  function handleSend(ev: FormEvent) {
    ev.preventDefault();
    const q = draft.trim();
    const target = q ? convoBaseHref + '&chu-de=' + encodeURIComponent(q) : convoBaseHref;
    setDraft('');
    void navigate(target);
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
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Sau lượt luyện hôm nay</span>
                    <span className="font-semibold text-learner-teal tabular-nums">
                      {projectedDone}/{planTotal}
                    </span>
                  </div>
                  <div className="learner-bar-track" aria-hidden="true">
                    <div
                      className="learner-bar-fill-teal"
                      style={{ width: `${projectedRatio}%` }}
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Lượt tự luyện AI hôm nay</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {dailyUsed}/{dailyLimit}
                    </span>
                  </div>
                  <div className="learner-bar-track" aria-hidden="true">
                    <div className="learner-bar-fill-amber" style={{ width: `${dailyRatio}%` }} />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Sổ từ FSRS-6 cần ôn</span>
                    <span className="font-semibold text-learner-teal tabular-nums">
                      {dueReviewCount} thẻ
                    </span>
                  </div>
                  <div className="learner-bar-track" aria-hidden="true">
                    <div
                      className="learner-bar-fill-teal"
                      style={{
                        width: `${Math.min(100, dueReviewCount > 0 ? Math.max(18, dueReviewCount * 15) : 12)}%`,
                      }}
                    />
                  </div>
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
                {activeRec ? (skillNames[activeRec.skill] ?? activeRec.skill) : 'FSRS-6'}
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

          <div className="flex shrink-0 flex-col gap-1 border-t border-border pt-2">
            {(
              [
                ['Hôm nay nên luyện kỹ năng nào trước?', practiceHref],
                ['Mở nhanh phiên Nói 1-1 với AI', convoBaseHref],
                ['Mở Bản đồ tri thức & Kanban', '/student/bang-hoc' + suffix],
              ] as const
            ).map(([label, to]) => (
              <Link
                key={to}
                to={to}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <IconArrowRight size={14} stroke={1.75} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </Link>
            ))}
          </div>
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
                <Badge variant="info">FSRS-6</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Ôn lại thẻ ghi nhớ ngắt quãng ngay hôm nay để giữ nhịp ghi nhớ.
              </p>
              <div>
                <Button variant="outline" size="sm" className="rounded-full" asChild>
                  <Link
                    to={
                      practiceHref + (practiceHref.includes('?') ? '&' : '?') + 'muc=so-tu&on-the=1'
                    }
                  >
                    Mở Sổ từ
                  </Link>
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

      <form
        onSubmit={handleSend}
        className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-2.5"
      >
        <label htmlFor="learner-fleet-coach-input" className="sr-only">
          Hỏi Gia sư AI điều gì...
        </label>
        <input
          id="learner-fleet-coach-input"
          type="text"
          value={draft}
          onChange={(ev) => setDraft(ev.target.value)}
          placeholder="Hỏi Gia sư AI điều gì..."
          className="min-h-9 w-full border-0 bg-transparent px-1 text-xs text-foreground outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="icon" className="rounded-full" asChild>
            <Link to={convoBaseHref} aria-label="Tạo hội thoại mới">
              <IconPlus aria-hidden="true" />
            </Link>
          </Button>
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="icon" className="rounded-full" asChild>
              <Link to={convoBaseHref} aria-label="Thu giọng nói AI">
                <IconMicrophone aria-hidden="true" />
              </Link>
            </Button>
            <Button
              type="submit"
              size="icon"
              className={cn('rounded-full')}
              aria-label="Đặt câu hỏi cho Gia sư AI"
            >
              <IconArrowUp aria-hidden="true" />
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
