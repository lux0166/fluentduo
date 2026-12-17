import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  IconArrowRight,
  IconBolt,
  IconBook2,
  IconCards,
  IconFileCheck,
  IconFlame,
  IconHeadphones,
  IconMicrophone,
  IconPlayerPlay,
  IconRefresh,
  IconSettings,
  IconTargetArrow,
} from '@tabler/icons-react';
import { ApiError, listPath, request, useAction, useLoad } from './api';
import type { Enrollment, Input, Output } from './api';
import { useAiConsent } from './ai-consent';
import { assessmentSkills, skillNames } from './assessment-data';
import { errorCode, errorMessage } from './copy';
import { usePageCursor } from './cursor-history';
import { fullDay, timeLabel } from './dates';
import { LEARNER_SKILL_META, renderSkillIcon } from './learner-skill-meta';
import { PracticeProgressChart } from './practice-progress-chart';
import { formatScaleSubtitle } from './rubric-catalog';
import {
  appendEnrollmentQuery,
  buildPracticeSkillPath,
  type LearnerPracticeSkill,
} from './components/shell/learner-shell-nav';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Empty, LoadState, Notice, PageControls } from './ui';
import './ai-practice.css';

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;
type StudySummaryResponse = Output<'/api/v1/ai-practice/study-summary'>;
type SessionListResponse = Output<'/api/v1/ai-practice/sessions'>;
type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type CreateSessionBody = Input<'/api/v1/ai-practice/sessions'>;
type PracticeMode = CreateSessionBody['mode'];
type DifficultyBand = NonNullable<CreateSessionBody['difficulty_band']>;

const STUDY_WEEK_DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

const SKILL_HUB_ITEMS: ReadonlyArray<{
  skill: LearnerPracticeSkill;
  title: string;
  meta: string;
}> = [
  { skill: 'listening', title: 'Ôn Nghe', meta: 'Nghe hiểu · Audio' },
  { skill: 'speaking', title: 'Ôn Nói', meta: 'Phản xạ · Phát âm' },
  { skill: 'reading', title: 'Ôn Đọc', meta: 'Đọc hiểu · Song ngữ' },
  { skill: 'writing', title: 'Ôn Viết', meta: 'Viết bài · Sửa lỗi' },
];

const MODE_LABELS: Record<PracticeMode, string> = {
  diagnostic_warmup: 'Khởi động',
  error_drill: 'Sửa lỗi',
  skill_practice: 'Luyện kỹ năng',
  goal_rehearsal: 'Theo mục tiêu',
};

const DIFFICULTY_LABELS: Record<DifficultyBand, string> = {
  foundation: 'Nền tảng',
  core: 'Trọng tâm',
  stretch: 'Mở rộng',
};

const SESSION_STATUS_LABELS: Record<PracticeSession['status'], string> = {
  queued: 'Đang tạo',
  ready: 'Sẵn sàng',
  in_progress: 'Đang làm',
  completed: 'Hoàn thành',
  failed: 'Lỗi tạo đề',
  expired: 'Hết hạn',
};

const LINE_TAB_TRIGGER_CLASS =
  'min-h-11 rounded-none border-x-0 border-t-0 border-b-2 px-3 py-2 text-xs font-medium focus-visible:ring-offset-0 focus-visible:ring-inset data-[state=active]:border-x-0 data-[state=active]:border-t-0 data-[state=active]:border-b-primary sm:text-sm';

function parseHubTab(mucParam: string | null): 'recommended' | 'history' | 'progress' {
  if (mucParam === 'tien-bo') return 'progress';
  if (mucParam === 'lich-su') return 'history';
  return 'recommended';
}

export function StudentStudyHub({ enrollment }: { enrollment: Enrollment }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const returnTo = `${location.pathname}${location.search}`;
  const mucParam = searchParams.get('muc');
  const [activeTab, setActiveTab] = useState<'recommended' | 'history' | 'progress'>(() =>
    parseHubTab(mucParam),
  );
  useEffect(() => {
    setActiveTab(parseHubTab(mucParam));
  }, [mucParam]);

  function handleTabChange(nextTab: 'recommended' | 'history' | 'progress') {
    setActiveTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === 'history') nextParams.set('muc', 'lich-su');
    else if (nextTab === 'progress') nextParams.set('muc', 'tien-bo');
    else nextParams.delete('muc');
    setSearchParams(nextParams, { replace: true });
  }
  const [historySkill, setHistorySkill] = useState<LearnerPracticeSkill | ''>('');
  const [historyStatus, setHistoryStatus] = useState<PracticeSession['status'] | ''>('');
  const historyPages = usePageCursor();

  const createAction = useAction();
  const consentAction = useAction();
  const consent = useAiConsent(enrollment.id);
  const consentState = consent.result.state === 'ready' ? consent.result.data : undefined;

  const recommendations = useLoad(
    `study-hub-recs:${enrollment.id}`,
    (signal) =>
      request<RecommendationsResponse>(
        '/ai-practice/recommendations?enrollment_id=' + encodeURIComponent(enrollment.id),
        { signal },
      ),
    { retainOnReload: true },
  );

  const summaryLoad = useLoad(
    `study-hub-summary:${enrollment.id}`,
    async (signal) => {
      try {
        return await request<StudySummaryResponse>(
          '/ai-practice/study-summary?enrollment_id=' + encodeURIComponent(enrollment.id),
          { signal },
        );
      } catch (caught) {
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 403)) {
          return null;
        }
        throw caught;
      }
    },
    { retainOnReload: true },
  );

  const historyPath = listPath('/ai-practice/sessions', {
    enrollment_id: enrollment.id,
    limit: '10',
    skill: historySkill || undefined,
    status: historyStatus || undefined,
    cursor: historyPages.cursor,
  });
  const history = useLoad(historyPath, (signal) =>
    request<SessionListResponse>(historyPath, { signal }),
  );
  const nextSessionCursor =
    history.result.state === 'ready' ? history.result.data.next_cursor : null;

  function reloadAll() {
    recommendations.reload();
    summaryLoad.reload();
    history.reload();
    consent.reload();
  }

  function toggleConsent(nextAllowed: boolean, currentVersion: number) {
    void consentAction.run(
      async () => {
        await consentAction.send(
          `/enrollments/${encodeURIComponent(enrollment.id)}/ai-consent`,
          {
            method: 'PUT',
            body: { allowed: nextAllowed, version: currentVersion },
          },
          true,
        );
        consent.reload();
        recommendations.reload();
      },
      (caught) => {
        if (errorCode(caught) === 'VERSION_CONFLICT') {
          consent.reload();
          recommendations.reload();
        }
        return errorMessage(caught);
      },
    );
  }

  function startRecommendedSession(body: CreateSessionBody) {
    void createAction.run(
      async () => {
        const created = await createAction.send<PracticeSession>(
          '/ai-practice/sessions',
          { method: 'POST', body },
          true,
        );
        void navigate(buildPracticeSkillPath(created.skill, enrollment.id, { phien: created.id }), {
          state: { returnTo },
        });
      },
      (caught) => errorMessage(caught),
    );
  }

  const recs = recommendations.result.state === 'ready' ? recommendations.result.data : null;
  const summaryData = summaryLoad.result.state === 'ready' ? summaryLoad.result.data : null;

  let creationBlock: string | undefined;
  if (recs) {
    if (recs.practice_access === 'closed') {
      creationBlock =
        enrollment.status === 'paused'
          ? 'Hồ sơ đang tạm dừng. Bạn vẫn có thể xem bài đã làm và ôn thẻ.'
          : 'Hồ sơ đã kết thúc. Bạn vẫn có thể xem bài đã làm và ôn thẻ.';
    } else if (!recs.ai_enabled) {
      creationBlock =
        'Hiện chưa thể tạo bài tự luyện AI mới. Bạn vẫn có thể xem bài đã làm và ôn thẻ.';
    } else if (recs.daily_used >= recs.daily_limit) {
      creationBlock =
        'Bạn đã dùng hết lượt tạo bài hôm nay. Bạn vẫn có thể xem bài đã làm và ôn thẻ.';
    }
  }
  const creationUnavailable = Boolean(creationBlock);

  const weakestBySkill = new Map(
    (recs?.practice_access === 'diagnostic_warmup' ? [] : (recs?.weakest_skills ?? [])).map(
      (item) => [item.skill, item],
    ),
  );
  const recCountBySkill = new Map<LearnerPracticeSkill, number>();
  for (const item of recs?.recommendations ?? []) {
    recCountBySkill.set(item.skill, (recCountBySkill.get(item.skill) ?? 0) + 1);
  }

  const dueReviewCount = recs?.due_review_count ?? 0;

  const studioLaunchers = [
    {
      id: 'sentence',
      title: 'Chép & dịch câu',
      meta: 'Chính tả · Xếp câu · Dịch',
      to: appendEnrollmentQuery('/student/luyen-cau', enrollment.id),
      icon: IconHeadphones,
      tone: 'bg-learner-skill-listening-bg text-learner-skill-listening-fg',
      badge: null as string | null,
    },
    {
      id: 'phrases',
      title: 'Cụm từ thực chiến',
      meta: '4 nhóm cụm từ · 4 bước',
      to: appendEnrollmentQuery('/student/cum-tu', enrollment.id),
      icon: IconBook2,
      tone: 'bg-learner-skill-reading-bg text-learner-skill-reading-fg',
      badge: null as string | null,
    },
    {
      id: 'video',
      title: 'Video & Shadowing',
      meta: 'Nghe video · Shadowing',
      to: appendEnrollmentQuery('/student/video', enrollment.id),
      icon: IconPlayerPlay,
      tone: 'bg-learner-skill-listening-bg text-learner-skill-listening-fg',
      badge: null as string | null,
    },
    {
      id: 'speaking-ai',
      title: 'Luyện nói với AI',
      meta: 'Hội thoại · Nhập vai · IELTS',
      to: appendEnrollmentQuery('/student/luyen-noi', enrollment.id),
      icon: IconMicrophone,
      tone: 'bg-learner-skill-speaking-bg text-learner-skill-speaking-fg',
      badge: null as string | null,
    },
    {
      id: 'review',
      title: 'Ôn tập & Sổ tay',
      meta: 'Flashcard · Lỗi buổi học',
      to: appendEnrollmentQuery('/student/on-tap', enrollment.id),
      icon: IconCards,
      tone: 'bg-learner-skill-reading-bg text-learner-skill-reading-fg',
      badge: dueReviewCount > 0 ? `${dueReviewCount} đến hạn` : null,
    },
    {
      id: 'exams',
      title: 'Thi & Luyện đề',
      meta: 'Đề kiểm tra · Thi bấm giờ',
      to: appendEnrollmentQuery('/student/de-thi', enrollment.id),
      icon: IconFileCheck,
      tone: 'bg-learner-accent-soft text-[color:var(--learner-accent-ink)]',
      badge: null as string | null,
    },
  ] as const;

  return (
    <div className="flex flex-col gap-5" data-testid="student-study-hub">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-[1.375rem]">
            Chọn ôn tập
          </h1>
          <p className="m-0 text-xs text-muted-foreground">
            Chọn kỹ năng hoặc phòng luyện để mở trang học riêng.
          </p>
        </div>

        {recs && (
          <div className="flex items-center gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-11 rounded-lg"
                  aria-label="Cài đặt Tự luyện AI"
                  title="Cài đặt Tự luyện AI"
                  data-testid="ai-practice-settings-btn"
                >
                  <IconSettings aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                workspaceShell="learner"
                align="end"
                sideOffset={8}
                className="w-80 max-w-[92vw] p-4"
              >
                <div className="flex flex-col gap-3.5 text-sm">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                    <strong className="text-sm font-semibold text-foreground">
                      Cài đặt Tự luyện AI
                    </strong>
                    <Link
                      to="/student/ho-so"
                      className="inline-flex min-h-11 items-center text-xs font-semibold text-primary hover:underline"
                    >
                      Cài đặt tài khoản
                    </Link>
                  </div>

                  {consentState ? (
                    <section
                      className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/35 p-3"
                      aria-label="Quyền riêng tư và đồng thuận AI"
                      data-testid="ai-consent-card"
                    >
                      <strong className="text-xs font-semibold text-foreground">
                        {consentState.allowed
                          ? 'Quyền đồng thuận AI: Đang bật'
                          : 'Quyền đồng thuận AI: Đang tắt'}
                      </strong>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        {consentState.allowed
                          ? 'AI hỗ trợ tạo bài tự luyện và gợi ý (dữ liệu định danh được ẩn).'
                          : 'Bật quyền dùng AI để tạo bài mới và gợi ý theo mục tiêu.'}
                      </span>
                      {consentAction.error && <Notice error>{consentAction.error}</Notice>}
                      <Button
                        type="button"
                        variant={
                          consentState.allowed || creationUnavailable ? 'outline' : 'default'
                        }
                        data-testid="ai-consent-toggle-btn"
                        disabled={!consentState.can_update || consentAction.busy}
                        onClick={() => toggleConsent(!consentState.allowed, consentState.version)}
                      >
                        {consentAction.busy
                          ? 'Đang cập nhật…'
                          : consentState.allowed
                            ? 'Tắt đồng thuận AI'
                            : 'Bật lại đồng thuận AI'}
                      </Button>
                    </section>
                  ) : (
                    <LoadState
                      {...(consent.result.state === 'error' && {
                        message: 'Chưa tải được quyền đồng thuận AI.',
                        retry: consent.reload,
                      })}
                    />
                  )}

                  <dl className="grid grid-cols-1 gap-2 border-t border-border pt-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Lượt tạo hôm nay</dt>
                      <dd className="font-semibold text-foreground tabular-nums">
                        {recs.daily_used} / {recs.daily_limit}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Thang đánh giá</dt>
                      <dd className="text-right font-semibold text-foreground">
                        {formatScaleSubtitle(recs.resolved_rubric)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Chế độ Nghe &amp; Nói</dt>
                      <dd className="text-right font-semibold text-foreground">
                        {recs.audio_mode === 'browser_only'
                          ? 'Trình duyệt (3/4 tiêu chí Nói)'
                          : 'Âm thanh máy chủ (4/4 tiêu chí)'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </PopoverContent>
            </Popover>

            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 rounded-lg"
              aria-label="Làm mới"
              title="Làm mới"
              onClick={reloadAll}
            >
              <IconRefresh aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>

      {recommendations.result.state !== 'ready' ? (
        <LoadState
          {...(recommendations.result.state === 'error' && {
            message: recommendations.result.message,
            retry: reloadAll,
          })}
        />
      ) : (
        <>
          {creationBlock && (
            <div
              className="rounded-xl border border-status-warning-border bg-status-warning-bg/70 px-4 py-3 text-sm font-medium text-status-warning-fg"
              role="status"
            >
              {creationBlock}
            </div>
          )}

          {consentState && !consentState.allowed && !creationUnavailable && (
            <div className="flex flex-col gap-2">
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warning-border bg-status-warning-bg/70 px-4 py-2.5 text-sm text-status-warning-fg"
                role="status"
                data-testid="ai-consent-off-banner"
              >
                <span>Quyền đồng thuận AI đang tắt. Bật lại AI để tạo bài mới.</span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!consentState.can_update || consentAction.busy}
                  onClick={() => toggleConsent(true, consentState.version)}
                >
                  {consentAction.busy ? 'Đang cập nhật…' : 'Bật lại đồng thuận AI'}
                </Button>
              </div>
              {consentAction.error && <Notice error>{consentAction.error}</Notice>}
            </div>
          )}

          {recs && recs.practice_access === 'diagnostic_warmup' && (
            <section
              className="rounded-xl border border-status-warning-border bg-status-warning-bg/70 px-4 py-3 text-sm text-status-warning-fg"
              role="status"
              data-testid="practice-warmup-banner"
            >
              <strong className="block font-semibold">
                Bài luyện khởi động (trước khi kiểm tra đầu vào)
              </strong>
              <span className="mt-1 block text-xs leading-relaxed">
                Chọn kỹ năng để làm bài khởi động; gợi ý theo điểm yếu sẽ mở sau khi có lộ trình.
              </span>
            </section>
          )}

          {summaryData?.streak && summaryData?.weekly_goal && (
            <div
              className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3"
              role="group"
              aria-label="Nhịp độ tự luyện"
              data-testid="practice-study-summary"
            >
              <div className="flex flex-col justify-between gap-1.5 bg-[color:var(--learner-surface-card)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Chuỗi học tập</span>
                  <IconFlame size={15} stroke={1.85} className="text-primary" aria-hidden="true" />
                </div>
                <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                  {summaryData.streak.current_streak_days} ngày
                </strong>
                <span className="text-xs text-muted-foreground">
                  {summaryData.streak.studied_today
                    ? 'Hôm nay đã học'
                    : 'Ôn 1 bài hôm nay để giữ chuỗi'}
                </span>
              </div>

              <div className="flex flex-col justify-between gap-1.5 bg-[color:var(--learner-surface-card)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Mục tiêu tuần</span>
                  <IconTargetArrow
                    size={15}
                    stroke={1.85}
                    className="text-primary"
                    aria-hidden="true"
                  />
                </div>
                <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                  {summaryData.weekly_goal.active_days}/{summaryData.weekly_goal.target_days} ngày
                </strong>
                <div className="weekly-dots" aria-label="Tiến độ học từ Thứ Hai đến Chủ Nhật">
                  {summaryData.weekly_goal.days.map((day, idx) => (
                    <span
                      key={day.date}
                      className={
                        'weekly-dot' +
                        (day.active ? ' active' : '') +
                        (day.is_today ? ' today' : '') +
                        (day.is_future ? ' future' : '')
                      }
                      title={`${STUDY_WEEK_DAY_LABELS[idx] ?? ''} (${day.date}): ${day.activity_count} hoạt động`}
                    >
                      {STUDY_WEEK_DAY_LABELS[idx]}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col justify-between gap-1.5 bg-[color:var(--learner-surface-card)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Thẻ đến hạn</span>
                  <IconCards size={15} stroke={1.85} className="text-primary" aria-hidden="true" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                    {dueReviewCount} thẻ
                  </strong>
                  <Button variant="outline" size="sm" className="min-h-11 rounded-lg" asChild>
                    <Link
                      to={appendEnrollmentQuery('/student/on-tap?den-han=1', enrollment.id)}
                      state={{ returnTo }}
                    >
                      Ôn thẻ
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Section 1: 4 Core Skills -> Dedicated standalone skill pages */}
          <section aria-label="Chọn kỹ năng ôn tập" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="m-0 text-sm font-semibold tracking-tight text-foreground">
                Ôn theo 4 kỹ năng
              </h2>
              {recs && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {recs.daily_used}/{recs.daily_limit} lượt hôm nay
                </span>
              )}
            </div>

            <div
              data-testid="study-hub-skills-grid"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              {SKILL_HUB_ITEMS.map(({ skill, title, meta }) => {
                const skillTheme = LEARNER_SKILL_META[skill];
                const weakest = weakestBySkill.get(skill);
                const recCount = recCountBySkill.get(skill) ?? 0;
                return (
                  <Link
                    key={skill}
                    to={buildPracticeSkillPath(skill, enrollment.id)}
                    state={{ returnTo }}
                    data-testid={`study-hub-skill-${skill}`}
                    className="group flex min-h-[124px] flex-col justify-between gap-3 rounded-xl border border-border bg-[color:var(--learner-surface-card)] p-4 transition-colors hover:border-foreground/25 hover:bg-muted/35 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={cn(
                          'flex size-10 shrink-0 items-center justify-center rounded-lg border',
                          skillTheme.chipClass,
                        )}
                        aria-hidden="true"
                      >
                        {renderSkillIcon(skill, 18)}
                      </span>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {weakest && (
                          <Badge variant="warning" className="text-[11px]">
                            Ưu tiên
                            {weakest.latest_score !== null && weakest.scale_max !== null
                              ? ` · ${weakest.latest_score}/${weakest.scale_max}`
                              : ''}
                          </Badge>
                        )}
                        {!weakest && recCount > 0 && (
                          <Badge variant="secondary" className="text-[11px] tabular-nums">
                            {recCount} gợi ý
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex items-end justify-between gap-2">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <strong className="text-base font-semibold tracking-tight text-foreground">
                          {title}
                        </strong>
                        <span className="truncate text-xs text-muted-foreground">{meta}</span>
                      </div>
                      <IconArrowRight
                        size={17}
                        stroke={1.75}
                        className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                        aria-hidden="true"
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Section 2: Specialized Studios -> Dedicated standalone studio pages */}
          <section aria-label="Phòng luyện chuyên sâu" className="flex flex-col gap-3">
            <h2 className="m-0 text-sm font-semibold tracking-tight text-foreground">
              Phòng luyện chuyên sâu
            </h2>

            <div
              data-testid="study-hub-studios-grid"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
            >
              {studioLaunchers.map((studio) => {
                const StudioIcon = studio.icon;
                return (
                  <Link
                    key={studio.id}
                    to={studio.to}
                    state={{ returnTo }}
                    data-testid={`study-hub-studio-${studio.id}`}
                    className="group flex min-h-[82px] items-center justify-between gap-3 rounded-xl border border-border bg-[color:var(--learner-surface-card)] p-4 transition-colors hover:border-foreground/25 hover:bg-muted/35 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          'flex size-10 shrink-0 items-center justify-center rounded-lg',
                          studio.tone,
                        )}
                        aria-hidden="true"
                      >
                        <StudioIcon size={18} stroke={1.85} />
                      </span>
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="truncate text-sm font-semibold text-foreground">
                            {studio.title}
                          </strong>
                          {studio.badge && (
                            <Badge variant="warning" className="text-[11px] tabular-nums">
                              {studio.badge}
                            </Badge>
                          )}
                        </div>
                        <span className="truncate text-xs text-muted-foreground">
                          {studio.meta}
                        </span>
                      </div>
                    </div>
                    <IconArrowRight
                      size={16}
                      stroke={1.75}
                      className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Section 3: Recommended / Recent Sessions / Progress */}
          <Card className="overflow-hidden rounded-xl border-border bg-[color:var(--learner-surface-card)] shadow-none">
            <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
              <Tabs
                value={activeTab}
                onValueChange={(next) =>
                  handleTabChange(next as 'recommended' | 'history' | 'progress')
                }
              >
                <TabsList
                  variant="line"
                  className="w-full justify-start gap-1 overflow-x-auto border-b border-border bg-transparent p-0"
                  data-testid="study-hub-tabs"
                >
                  <TabsTrigger value="recommended" className={LINE_TAB_TRIGGER_CLASS}>
                    Gợi ý cho bạn
                  </TabsTrigger>
                  <TabsTrigger value="history" className={LINE_TAB_TRIGGER_CLASS}>
                    Phiên gần đây
                  </TabsTrigger>
                  <TabsTrigger value="progress" className={LINE_TAB_TRIGGER_CLASS}>
                    Tiến bộ 4 kỹ năng
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="recommended" className="pt-4">
                  {createAction.error && <Notice error>{createAction.error}</Notice>}
                  {!recs || recs.recommendations.length === 0 ? (
                    <Empty>Chưa có bài gợi ý riêng. Chọn một kỹ năng ở trên để bắt đầu ôn.</Empty>
                  ) : (
                    <div
                      role="region"
                      aria-label="Gợi ý bài tự luyện"
                      className="flex flex-col divide-y divide-border/70"
                    >
                      {recs.recommendations.map((rec) => {
                        const meta = LEARNER_SKILL_META[rec.skill];
                        return (
                          <article
                            key={rec.recommendation_id}
                            className="flex flex-col gap-3 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant="outline"
                                  className={meta.chipClass}
                                  icon={renderSkillIcon(rec.skill, 13)}
                                >
                                  <span>{skillNames[rec.skill]}</span>
                                </Badge>
                                <Badge variant="secondary">
                                  {DIFFICULTY_LABELS[rec.difficulty_band]}
                                </Badge>
                                <Badge variant="outline">{MODE_LABELS[rec.mode]}</Badge>
                              </div>
                              <h3 className="m-0 text-sm font-semibold text-foreground">
                                {rec.topic_title}
                              </h3>
                              <p className="m-0 text-xs text-muted-foreground">{rec.rationale}</p>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              className="min-h-11 shrink-0 self-start sm:self-center"
                              disabled={
                                !rec.runnable ||
                                !recs.ai_enabled ||
                                !consentState?.allowed ||
                                recs.practice_access === 'closed' ||
                                creationUnavailable ||
                                createAction.busy
                              }
                              onClick={() =>
                                startRecommendedSession({
                                  enrollment_id: enrollment.id,
                                  skill: rec.skill,
                                  mode: rec.mode,
                                  difficulty_band: rec.difficulty_band,
                                  ...(rec.writing_task_type
                                    ? { writing_task_type: rec.writing_task_type }
                                    : {}),
                                  ...(rec.speaking_part_kind
                                    ? { speaking_part_kind: rec.speaking_part_kind }
                                    : {}),
                                  ...(rec.focus_goal_id
                                    ? { focus_goal_id: rec.focus_goal_id }
                                    : {}),
                                  ...(rec.source_lesson_error_id
                                    ? { source_lesson_error_id: rec.source_lesson_error_id }
                                    : {}),
                                  ...(rec.source_takeaway_id
                                    ? { source_takeaway_id: rec.source_takeaway_id }
                                    : {}),
                                  topic_hint: rec.topic_title,
                                })
                              }
                            >
                              <IconBolt data-icon="inline-start" aria-hidden="true" />
                              <span>{createAction.busy ? 'Đang mở…' : 'Bắt đầu bài này'}</span>
                            </Button>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="history" className="pt-4">
                  <div className="flex flex-col gap-4" id="practice-history">
                    <div className="grid grid-cols-1 gap-2 sm:max-w-md sm:grid-cols-2">
                      <div>
                        <label htmlFor="hub-history-skill" className="sr-only">
                          Kỹ năng của phiên
                        </label>
                        <NativeSelect
                          id="hub-history-skill"
                          value={historySkill}
                          onChange={(event) => {
                            setHistorySkill(event.target.value as LearnerPracticeSkill | '');
                            historyPages.reset();
                          }}
                        >
                          <option value="">Tất cả kỹ năng</option>
                          {assessmentSkills.map((value) => (
                            <option key={value} value={value}>
                              {skillNames[value]}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div>
                        <label htmlFor="hub-history-status" className="sr-only">
                          Trạng thái phiên
                        </label>
                        <NativeSelect
                          id="hub-history-status"
                          value={historyStatus}
                          onChange={(event) => {
                            setHistoryStatus(event.target.value as PracticeSession['status'] | '');
                            historyPages.reset();
                          }}
                        >
                          <option value="">Tất cả trạng thái</option>
                          {Object.entries(SESSION_STATUS_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    </div>

                    {history.result.state !== 'ready' ? (
                      <LoadState
                        {...(history.result.state === 'error' && {
                          message: history.result.message,
                          retry: history.reload,
                        })}
                      />
                    ) : history.result.data.items.length === 0 ? (
                      <Empty>
                        {historySkill || historyStatus
                          ? 'Không có phiên khớp bộ lọc.'
                          : 'Chưa có phiên tự luyện nào.'}
                      </Empty>
                    ) : (
                      <>
                        <div className="flex flex-col divide-y divide-border/70">
                          {history.result.data.items.map((item) => {
                            const meta = LEARNER_SKILL_META[item.skill];
                            return (
                              <div
                                key={item.id}
                                className="flex flex-col gap-2.5 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                              >
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge
                                      variant="outline"
                                      className={meta.chipClass}
                                      icon={renderSkillIcon(item.skill, 13)}
                                    >
                                      <span>{skillNames[item.skill]}</span>
                                    </Badge>
                                    <strong className="truncate text-sm font-semibold text-foreground">
                                      {item.topic_title}
                                    </strong>
                                    <Badge variant="secondary">
                                      {SESSION_STATUS_LABELS[item.status]}
                                    </Badge>
                                  </div>
                                  <span className="text-xs text-muted-foreground tabular-nums">
                                    {MODE_LABELS[item.mode]} · {fullDay(item.created_at)}{' '}
                                    {timeLabel(item.created_at)} · {item.attempts.length} lượt
                                  </span>
                                </div>
                                <Button
                                  variant="outline"
                                  className="min-h-11 shrink-0 self-start sm:self-center"
                                  asChild
                                >
                                  <Link
                                    to={buildPracticeSkillPath(item.skill, enrollment.id, {
                                      phien: item.id,
                                    })}
                                    state={{ returnTo }}
                                  >
                                    Mở phiên
                                  </Link>
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                        <PageControls
                          label="Trang lịch sử tự luyện"
                          previous={historyPages.previous}
                          next={
                            nextSessionCursor
                              ? () => historyPages.next(nextSessionCursor)
                              : undefined
                          }
                        />
                      </>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="progress" className="pt-4">
                  {summaryData?.skill_progress ? (
                    <PracticeProgressChart skills={summaryData.skill_progress} />
                  ) : summaryLoad.result.state === 'error' ? (
                    <LoadState message={summaryLoad.result.message} retry={summaryLoad.reload} />
                  ) : (
                    <Empty>Chưa có dữ liệu tiến bộ 4 kỹ năng.</Empty>
                  )}
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
