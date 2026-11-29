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
import type { Enrollment, Output } from '@/api';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;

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
      if (!enrollmentId) return { enrollmentId: undefined, recs: undefined };
      const recs = await request<RecommendationsResponse>(
        '/ai-practice/recommendations?enrollment_id=' + encodeURIComponent(enrollmentId),
        { signal },
      ).catch(() => undefined);
      return { enrollmentId, recs };
    },
    { retainOnReload: true },
  );

  const enrollmentId =
    enrollmentParam ??
    (ctxLoad.result.state === 'ready' ? ctxLoad.result.data.enrollmentId : undefined);
  const recs = ctxLoad.result.state === 'ready' ? ctxLoad.result.data.recs : undefined;
  const recList = Array.isArray(recs?.recommendations) ? recs.recommendations : [];
  const hasRealRecs = Array.isArray(recs?.recommendations);
  const suffix = enrollmentId ? '?ho-so=' + encodeURIComponent(enrollmentId) : '';
  const practiceHref = '/student/tu-luyen' + suffix;
  const convoBaseHref =
    '/student/tu-luyen' + (suffix ? suffix + '&che-do=tro-chuyen' : '?che-do=tro-chuyen');
  const topRec = recList[0];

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

        <TabsContent value="chat" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {topRec
              ? topRec.rationale
              : 'Hỏi Gia sư AI về bài tập, lộ trình mục tiêu hoặc mở nhanh phiên luyện nói 1-1.'}
          </p>

          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-xs font-semibold text-foreground">
                {topRec ? topRec.topic_title : 'Ưu tiên tự luyện hôm nay'}
              </strong>
              <Badge variant="info">
                {typeof recs?.due_review_count === 'number'
                  ? `${recs.due_review_count} thẻ`
                  : 'FSRS-6'}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {recs && typeof recs.daily_used === 'number' && typeof recs.daily_limit === 'number'
                ? `Đã dùng ${recs.daily_used}/${recs.daily_limit} lượt AI hôm nay.`
                : 'Chọn trực tiếp một kỹ năng bên dưới để bắt đầu phiên luyện.'}
            </p>
            <div className="flex flex-wrap gap-2 pt-0.5">
              <Button size="sm" className="rounded-full" asChild>
                <Link to={practiceHref}>Mở Tự luyện AI</Link>
              </Button>
              <Button variant="outline" size="sm" className="rounded-full" asChild>
                <Link to={'/student/nang-luc' + suffix}>Bản đồ tri thức</Link>
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-1 border-t border-border pt-2">
            {(
              [
                ['Hôm nay nên luyện kỹ năng nào trước?', practiceHref],
                ['Mở nhanh phiên Nói 1-1 với AI', convoBaseHref],
                ['Mở Bảng học Kanban', '/student/bang-hoc' + suffix],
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

        <TabsContent value="feed" className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
          {recList.length > 0 ? (
            recList.slice(0, 5).map((item, idx) => (
              <div
                key={item.topic_title + idx}
                className="flex flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <strong className="text-xs font-semibold text-foreground">
                    {item.topic_title}
                  </strong>
                  <Badge variant="outline">{item.skill}</Badge>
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
                      Luyện ngay
                    </Link>
                  </Button>
                </div>
              </div>
            ))
          ) : (
            <div className="rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3 text-xs text-muted-foreground">
              Chưa có gợi ý mới; mở Tự luyện AI để tạo bài luyện theo kỹ năng.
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
