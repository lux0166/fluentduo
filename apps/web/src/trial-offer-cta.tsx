import { useState } from 'react';
import { Link } from 'react-router';
import { IconArrowRight, IconCheck, IconMap2, IconRefresh } from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { formatVnd } from './billing-types';
import { errorMessage } from './copy';
import { invalidateFirstConversationCache } from './first-conversation-data';
import { FirstConversationEntry } from './first-conversation-entry';
import {
  generateStudentPceRoadmap,
  loadStudentPceRoadmap,
  type PceRoadmapResponse,
} from './pce/pce-data';
import { StudentRoadmapContent } from './pce/student-roadmap-view';
import {
  complimentaryTrialUnits,
  placementFromRoadmap,
  resolveJourneyRoadmapSubtitle,
  resolveNextPaidCourse,
  resolveTrialExhausted,
  resolveTrialJourneyForEnrollment,
  resolveTrialOffer,
  type TrialJourneyStepId,
  type TrialOfferResult,
} from './trial-offer';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { Skeleton } from './components/ui/skeleton';

type StudentCatalog = Output<'/api/v1/student/catalog'>;
type CatalogCourse = StudentCatalog['items'][number];
type CreditLedger = Output<'/api/v1/enrollments/{id}/credit-ledger'>;

function buildTrialMicroSteps(durationMinutes: number): readonly string[] {
  return [
    'Chọn giáo viên & khung giờ rảnh phù hợp',
    `Học 1–1 trực tiếp ${durationMinutes} phút · xác nhận Nói & Viết`,
    'Chốt lộ trình cá nhân · chỉ trả phí khi chọn gói',
  ];
}

export function useTrialOffer(scopeKey: string, enabled = true) {
  const { result, reload } = useLoad(
    enabled ? 'trial-offer:' + scopeKey : 'trial-offer:skip:' + scopeKey,
    async (signal) => {
      if (!enabled) return null;
      const [catalog, roadmap] = await Promise.all([
        request<StudentCatalog>('/student/catalog', { signal }).catch(() => null),
        loadStudentPceRoadmap(signal).catch(() => null),
      ]);
      return { catalog, roadmap };
    },
    { retainOnReload: true },
  );

  const catalog = result.state === 'ready' ? (result.data?.catalog ?? null) : null;
  const roadmap = result.state === 'ready' ? (result.data?.roadmap ?? null) : null;
  const placement = placementFromRoadmap(roadmap);
  const validCatalog =
    catalog && Array.isArray(catalog.items)
      ? { items: catalog.items, trial_used: catalog.trial_used === true }
      : null;
  const offer = validCatalog
    ? resolveTrialOffer(validCatalog, placement.level, placement.goal)
    : null;
  const nextPaidCourse = validCatalog
    ? resolveNextPaidCourse(validCatalog.items, placement.level, placement.goal)
    : null;

  return {
    ready: result.state === 'ready',
    offer,
    roadmap,
    nextPaidCourse,
    catalog,
    placement,
    reload,
  };
}

export function TrialOfferCard({
  offer,
  variant = 'default',
  hasFramework = true,
  catalogPath = '/student/khoa-hoc',
}: {
  offer: TrialOfferResult<CatalogCourse> | null;
  variant?: 'default' | 'bento-highlight' | undefined;
  hasFramework?: boolean | undefined;
  catalogPath?: string | undefined;
}) {
  const durationMinutes = offer?.course.lesson_duration_minutes ?? 60;
  const trialMicroSteps = buildTrialMicroSteps(durationMinutes);
  const href = offer
    ? catalogPath + '?hoc-thu=' + encodeURIComponent(offer.course.id)
    : catalogPath;
  const ctaLabel = offer ? `Nhận ${offer.units} buổi học thử miễn phí` : 'Chọn gói học';

  if (variant === 'bento-highlight') {
    return (
      <section
        data-testid="trial-offer-card"
        aria-label={offer ? 'Ưu đãi học thử 1–1 miễn phí' : 'Chọn gói học'}
        className="flex min-w-0 flex-col bg-card"
      >
        <div className="flex flex-col gap-4 border-b border-[color:var(--pce-hairline)] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-primary uppercase">
              {offer ? 'Học thử 1–1' : 'Tiếp tục lộ trình'}
            </span>
            {offer && (
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                1–1 · {durationMinutes} phút
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[1.75rem] leading-none font-semibold tracking-tight text-foreground tabular-nums">
                {offer ? 'Miễn phí' : 'Gói 1–1'}
              </span>
              <span className="text-xs text-muted-foreground">
                {offer ? `/ ${offer.units} buổi` : '/ chính thức'}
              </span>
            </div>
            <h2 className="m-0 min-h-9 text-xs font-medium leading-snug text-foreground">
              {offer
                ? `${offer.units} buổi học thử 1–1 miễn phí · 0 ₫`
                : 'Sẵn sàng chọn gói học chính thức'}
            </h2>
          </div>

          <Button size="sm" className="w-full justify-between font-medium" asChild>
            <Link to={href}>
              <span>{ctaLabel}</span>
              <IconArrowRight data-icon="inline-end" stroke={1.85} aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="flex flex-1 flex-col gap-3 p-5 sm:p-6">
          <p className="m-0 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {offer ? 'Bao gồm trong buổi thử' : 'Bước tiếp theo'}
          </p>
          {offer ? (
            <ol className="m-0 flex list-none flex-col gap-2.5 p-0 text-xs leading-relaxed text-foreground/85">
              {trialMicroSteps.map((stepText) => (
                <li key={stepText} className="flex items-start gap-2">
                  <IconCheck
                    size={15}
                    stroke={2}
                    className="mt-0.5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span>{stepText}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              {hasFramework
                ? 'Bạn đã dùng quyền lợi học thử 1–1. Chọn gói học phù hợp để tiếp tục lộ trình.'
                : 'Chọn gói học phù hợp để bắt đầu lộ trình 1–1 cùng giáo viên.'}
            </p>
          )}
        </div>
      </section>
    );
  }

  const description = offer
    ? `${offer.units} buổi học thử 1–1 với giáo viên + Tự luyện AI · 0 ₫`
    : 'Chọn gói học để bắt đầu lộ trình chính thức.';

  return (
    <section
      data-testid="trial-offer-card"
      aria-label={offer ? 'Ưu đãi học thử 1–1 miễn phí' : 'Chọn gói học'}
      className="flex flex-col justify-between gap-3 border border-[color:var(--pce-hairline)] bg-card px-5 py-4 sm:flex-row sm:items-center sm:px-6"
    >
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold tracking-wider text-primary uppercase">
          {offer ? `Học thử 1–1 · ${durationMinutes} phút` : 'Tiếp tục lộ trình'}
        </span>
        <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
          {offer ? `${offer.units} buổi học thử 1–1 miễn phí · 0 ₫` : 'Bắt đầu học'}
        </h2>
        <p className="m-0 text-xs text-muted-foreground">{description}</p>
      </div>
      <Button size="sm" className="shrink-0 justify-between font-medium sm:w-auto" asChild>
        <Link to={href}>
          <span>{ctaLabel}</span>
          <IconArrowRight data-icon="inline-end" stroke={1.85} aria-hidden="true" />
        </Link>
      </Button>
    </section>
  );
}

export function RecommendedPaidPackageCard({
  course,
  catalogPath = '/student/khoa-hoc',
}: {
  course: CatalogCourse;
  catalogPath?: string | undefined;
}) {
  const cefrLabel =
    course.cefr_from || course.cefr_to
      ? `CEFR ${course.cefr_from ?? 'A1'} – ${course.cefr_to ?? 'C1'}`
      : null;

  return (
    <section
      data-testid="recommended-paid-package-card"
      aria-label="Gói lộ trình đề xuất"
      className="flex min-w-0 flex-col bg-[color:var(--learner-surface-card)]"
    >
      <div className="flex flex-col gap-4 border-b border-[color:var(--pce-hairline)] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            Gói lộ trình đề xuất
          </span>
          {cefrLabel && (
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {cefrLabel}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[1.75rem] leading-none font-semibold tracking-tight text-foreground tabular-nums">
              {formatVnd(course.price_vnd)}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              / {course.package_units} buổi
            </span>
          </div>
          <h3 className="m-0 min-h-9 line-clamp-2 text-xs font-medium leading-snug text-foreground">
            {course.title}
          </h3>
        </div>

        <Button variant="outline" size="sm" className="w-full justify-between font-medium" asChild>
          <Link to={catalogPath + '?goi=' + encodeURIComponent(course.id)}>
            <span>Xem gói &amp; học phí</span>
            <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5 sm:p-6">
        <p className="m-0 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Chi tiết gói học
        </p>
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-xs leading-relaxed text-foreground/85">
          <li className="flex items-start gap-2">
            <IconCheck
              size={15}
              stroke={2}
              className="mt-0.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="tabular-nums">
              {course.package_units} buổi 1–1 · {course.lesson_duration_minutes} phút/buổi
            </span>
          </li>
          <li className="flex items-start gap-2">
            <IconCheck
              size={15}
              stroke={2}
              className="mt-0.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Giáo viên theo sát lộ trình cá nhân</span>
          </li>
          <li className="flex items-start gap-2">
            <IconCheck
              size={15}
              stroke={2}
              className="mt-0.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span>Chỉ thanh toán khi bạn chọn đăng ký</span>
          </li>
        </ul>
      </div>
    </section>
  );
}

export function PreEnrollmentRoadmapFallback({
  catalogPath = '/student/khoa-hoc',
  onGenerate,
  generating = false,
  generateError = null,
}: {
  catalogPath?: string | undefined;
  onGenerate?: (() => void) | undefined;
  generating?: boolean | undefined;
  generateError?: string | null | undefined;
} = {}) {
  return (
    <section
      data-testid="pre-enrollment-roadmap-fallback"
      aria-label="Khởi tạo lộ trình cá nhân"
      className="flex flex-col justify-between gap-5 bg-card p-6 sm:p-7"
    >
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2 text-primary">
          <IconMap2 size={16} stroke={1.85} aria-hidden="true" />
          <span className="text-[11px] font-semibold tracking-wider uppercase">
            Lộ trình cá nhân
          </span>
        </div>
        <h2 className="m-0 text-lg font-semibold tracking-tight text-foreground">
          Lộ trình cá nhân đang sẵn sàng khởi tạo
        </h2>
        <p className="m-0 max-w-[54ch] text-sm leading-relaxed text-muted-foreground">
          Bạn có thể xem lại kết quả đánh giá đầu vào hoặc nhận ngay 1 buổi học thử 1–1 miễn phí (0
          ₫) để giáo viên đánh giá trực tiếp và mở lộ trình chi tiết theo mục tiêu của bạn.
        </p>
        {generateError && (
          <p className="m-0 text-xs font-medium text-destructive" role="alert">
            {generateError}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {onGenerate && (
          <Button
            type="button"
            size="sm"
            className="font-medium"
            disabled={generating}
            onClick={onGenerate}
          >
            <IconRefresh data-icon="inline-start" stroke={1.85} aria-hidden="true" />
            <span>{generating ? 'Đang tạo lộ trình AI…' : 'Tạo lộ trình AI ngay'}</span>
          </Button>
        )}
        <Button variant="outline" size="sm" className="font-medium" asChild>
          <Link to="/student/bat-dau/danh-gia">Xem đánh giá đầu vào</Link>
        </Button>
        <Button variant="ghost" size="sm" className="font-medium text-primary" asChild>
          <Link to={catalogPath}>
            <span>Khám phá khóa học</span>
            <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </section>
  );
}

export function StudentStartPanel({
  mode,
  showRoadmap,
  userId,
  catalogPath = '/student/khoa-hoc',
}: {
  mode?: 'bento' | 'roadmap' | 'compact' | undefined;
  showRoadmap?: boolean | undefined;
  userId?: string | undefined;
  catalogPath?: string | undefined;
}) {
  const effectiveMode: 'bento' | 'roadmap' | 'compact' =
    mode ?? (showRoadmap ? 'roadmap' : 'compact');
  const { ready, offer, roadmap, nextPaidCourse, reload } = useTrialOffer(
    'student-start:' + (userId ?? 'anon'),
  );
  const [refreshingRoadmap, setRefreshingRoadmap] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const hasFramework = Boolean(roadmap?.framework);
  const headerActions = userId ? (
    <FirstConversationEntry userId={userId} variant="header-actions" />
  ) : undefined;

  async function handleRefreshRoadmap() {
    if (refreshingRoadmap) return;
    setRefreshingRoadmap(true);
    setRefreshError(null);
    try {
      const res = await generateStudentPceRoadmap();
      invalidateFirstConversationCache();
      reload();
      if (res.provenance !== 'ai_live') {
        setRefreshError(
          'AI hiện đang bận, tạm giữ bản tóm tắt cơ bản, bạn có thể thử lại sau ít giây.',
        );
      }
    } catch (error) {
      setRefreshError(errorMessage(error));
    } finally {
      setRefreshingRoadmap(false);
    }
  }

  if (effectiveMode === 'bento') {
    if (!ready) {
      return (
        <div className="pce-hairline-frame" data-testid="student-start-panel">
          <div className="pce-hairline-hero" data-pricing-cols="2">
            <div className="pce-hairline-editorial bg-card p-6 sm:p-7">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-24 w-full" />
            </div>
            <div className="bg-card p-6">
              <Skeleton className="h-60 w-full" />
            </div>
            <div className="bg-card p-6">
              <Skeleton className="h-60 w-full" />
            </div>
          </div>
        </div>
      );
    }

    const pricingStack = (
      <>
        <TrialOfferCard
          offer={offer}
          variant="bento-highlight"
          hasFramework={hasFramework}
          catalogPath={catalogPath}
        />
        {nextPaidCourse && (
          <RecommendedPaidPackageCard course={nextPaidCourse} catalogPath={catalogPath} />
        )}
      </>
    );

    if (roadmap?.framework) {
      return (
        <div className="flex min-w-0 flex-col" data-testid="student-start-panel">
          <StudentRoadmapContent
            roadmap={roadmap}
            aiProfileSummary={roadmap.ai_profile_summary}
            variant="bento"
            detailHref="/student/bat-dau/danh-gia"
            headerActions={headerActions}
            leadSlot={pricingStack}
            pricingColumns={nextPaidCourse ? 2 : 1}
            onRefreshRoadmap={() => void handleRefreshRoadmap()}
            refreshingRoadmap={refreshingRoadmap}
            refreshError={refreshError}
          />
        </div>
      );
    }

    return (
      <div className="flex min-w-0 flex-col gap-4" data-testid="student-start-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Bắt đầu hành trình học
          </h1>
          {headerActions}
        </div>
        <div className="pce-hairline-frame">
          <div className="pce-hairline-hero" data-pricing-cols={nextPaidCourse ? '2' : '1'}>
            <div className="pce-hairline-editorial flex flex-col">
              <PreEnrollmentRoadmapFallback
                catalogPath={catalogPath}
                onGenerate={() => void handleRefreshRoadmap()}
                generating={refreshingRoadmap}
                generateError={refreshError}
              />
            </div>
            {pricingStack}
          </div>
        </div>
      </div>
    );
  }

  if (effectiveMode === 'roadmap') {
    return (
      <div className="flex flex-col gap-4" data-testid="student-start-panel">
        <TrialOfferCard
          offer={offer}
          variant="default"
          hasFramework={hasFramework}
          catalogPath={catalogPath}
        />
        {roadmap?.framework ? (
          <StudentRoadmapContent
            roadmap={roadmap}
            aiProfileSummary={roadmap.ai_profile_summary}
            variant="workspace"
            showAiEvaluation
            onRefreshRoadmap={() => void handleRefreshRoadmap()}
            refreshingRoadmap={refreshingRoadmap}
            refreshError={refreshError}
          />
        ) : ready ? (
          <PreEnrollmentRoadmapFallback
            catalogPath={catalogPath}
            onGenerate={() => void handleRefreshRoadmap()}
            generating={refreshingRoadmap}
            generateError={refreshError}
          />
        ) : (
          <Skeleton className="h-64 w-full rounded-2xl" />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="student-start-panel">
      <TrialOfferCard
        offer={offer}
        variant="default"
        hasFramework={hasFramework}
        catalogPath={catalogPath}
      />
      {nextPaidCourse && (
        <RecommendedPaidPackageCard course={nextPaidCourse} catalogPath={catalogPath} />
      )}
    </div>
  );
}

export function StudentJourneyCards({
  enrollment,
  sharedCredits,
  sharedCreditsLoaded,
  sharedRoadmap,
  sharedRoadmapLoaded,
}: {
  enrollment: Enrollment;
  sharedCredits?: { available: number; reserved: number; consumed: number } | null | undefined;
  sharedCreditsLoaded?: boolean | undefined;
  sharedRoadmap?: PceRoadmapResponse | null | undefined;
  sharedRoadmapLoaded?: boolean | undefined;
}) {
  const usesSharedCredits = sharedCreditsLoaded !== undefined;
  const usesSharedRoadmap = sharedRoadmapLoaded !== undefined;

  const { result } = useLoad(
    'student-journey:' +
      enrollment.id +
      ':' +
      enrollment.version +
      ':' +
      (usesSharedCredits ? 'sc' : 'fc') +
      ':' +
      (usesSharedRoadmap ? 'sr' : 'fr'),
    async (signal) => {
      const [roadmap, catalog, ledger] = await Promise.all([
        usesSharedRoadmap
          ? Promise.resolve(null)
          : loadStudentPceRoadmap(signal, enrollment.id).catch(() => null),
        request<StudentCatalog>('/student/catalog', { signal }).catch(() => null),
        usesSharedCredits
          ? Promise.resolve(null)
          : request<CreditLedger>(
              '/enrollments/' + encodeURIComponent(enrollment.id) + '/credit-ledger?limit=1',
              { signal },
            ).catch(() => null),
      ]);
      return { roadmap, catalog, ledger };
    },
    { retainOnReload: true },
  );

  if (result.state !== 'ready') return null;
  if ((usesSharedRoadmap && !sharedRoadmapLoaded) || (usesSharedCredits && !sharedCreditsLoaded)) {
    return null;
  }

  const roadmap = usesSharedRoadmap ? (sharedRoadmap ?? null) : result.data.roadmap;
  const catalog = result.data.catalog;
  const ledger = result.data.ledger;
  const framework =
    roadmap && typeof roadmap.framework === 'object' && roadmap.framework !== null
      ? roadmap.framework
      : null;
  const modules = Array.isArray(roadmap?.modules) ? roadmap.modules : [];
  const currentModule = modules.find((mod) => mod.status === 'approved') ?? null;

  const catalogItems = Array.isArray(catalog?.items) ? catalog.items : [];
  const trialCourse =
    catalogItems.find(
      (course) => course.is_trial_eligible && course.active_enrollment_id === enrollment.id,
    ) ?? null;
  const trialUnits = trialCourse ? complimentaryTrialUnits(trialCourse) : 0;
  const rawTotals = usesSharedCredits ? sharedCredits : ledger?.totals;
  const totals =
    rawTotals &&
    typeof rawTotals.available === 'number' &&
    typeof rawTotals.reserved === 'number' &&
    typeof rawTotals.consumed === 'number'
      ? {
          available: rawTotals.available,
          reserved: rawTotals.reserved,
          consumed: rawTotals.consumed,
        }
      : undefined;
  const totalCredits = totals ? totals.available + totals.reserved + totals.consumed : 0;
  const isTrialEnrollment = Boolean(trialCourse && totalCredits > 0 && totalCredits <= trialUnits);
  const trialExhausted = resolveTrialExhausted({
    isTrialEnrollment,
    totals,
  });
  const journey = isTrialEnrollment ? resolveTrialJourneyForEnrollment(trialUnits, totals) : null;
  const placement = placementFromRoadmap(roadmap);
  const nextPaidCourse = catalogItems.length
    ? resolveNextPaidCourse(catalogItems, placement.level, placement.goal)
    : null;
  const nextPaidHref = nextPaidCourse
    ? '/student/khoa-hoc?goi=' +
      encodeURIComponent(nextPaidCourse.id) +
      '&giao-vien=' +
      encodeURIComponent(enrollment.mentor_id)
    : '/student/khoa-hoc';

  if (!framework && !trialExhausted && !journey) return null;

  const journeySteps: readonly { id: TrialJourneyStepId; label: string }[] = journey
    ? [
        { id: 'placement', label: 'Test đầu vào' },
        { id: 'claim', label: 'Nhận học thử' },
        { id: 'book', label: 'Đặt buổi 1' },
        { id: 'learn', label: `Học ${journey.units} buổi` },
        { id: 'continue', label: 'Chọn gói tiếp' },
      ]
    : [];
  const currentStepIndex = journey
    ? journeySteps.findIndex((step) => step.id === journey.current)
    : -1;

  const roadmapSubtitle = framework
    ? resolveJourneyRoadmapSubtitle(
        currentModule
          ? { moduleIndex: currentModule.module_index, title: currentModule.title }
          : null,
        totals?.reserved ?? 0,
      )
    : '';
  const mergedJourneyAndRoadmap = Boolean(journey && framework && !trialExhausted);

  return (
    <div className="mb-3 flex flex-col gap-2.5" data-testid="student-journey-cards">
      {mergedJourneyAndRoadmap && journey && framework ? (
        <Card className="divide-y divide-border/70 rounded-2xl border-border bg-[color:var(--learner-surface-card)] shadow-none">
          <div
            data-testid="student-trial-journey"
            className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between md:gap-4"
          >
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <CardTitle>Hành trình học thử</CardTitle>
              <CardDescription>
                Đã học {journey.consumed}/{journey.units} buổi
              </CardDescription>
            </div>
            <ol aria-label="Các bước học thử" className="flex flex-wrap gap-1.5">
              {journeySteps.map((step, idx) => {
                const isDone = idx < currentStepIndex;
                const isCurrent = idx === currentStepIndex;
                return (
                  <li key={step.id} {...(isCurrent ? { 'aria-current': 'step' as const } : {})}>
                    <Badge
                      variant={isDone ? 'success' : isCurrent ? 'info' : 'outline'}
                      {...(isDone
                        ? { icon: <IconCheck size={13} stroke={2} aria-hidden="true" /> }
                        : {})}
                    >
                      {step.label}
                    </Badge>
                  </li>
                );
              })}
            </ol>
          </div>
          <div
            data-testid="student-today-roadmap-card"
            className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>Lộ trình</CardTitle>
                <Badge variant="info">
                  {framework.entry_cefr} → {framework.target_cefr}
                </Badge>
              </div>
              <CardDescription>{roadmapSubtitle}</CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 shrink-0 self-start sm:self-center"
              asChild
            >
              <Link to={'/student/lo-trinh?ho-so=' + encodeURIComponent(enrollment.id)}>
                <span>Xem lộ trình</span>
                <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {journey && (
            <Card
              data-testid="student-trial-journey"
              className="rounded-2xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
            >
              <div className="flex flex-col gap-2.5 px-4 py-3 md:flex-row md:items-center md:justify-between md:gap-4">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <CardTitle>Hành trình học thử</CardTitle>
                  <CardDescription>
                    Đã học {journey.consumed}/{journey.units} buổi
                  </CardDescription>
                </div>
                <ol aria-label="Các bước học thử" className="flex flex-wrap gap-2">
                  {journeySteps.map((step, idx) => {
                    const isDone = idx < currentStepIndex;
                    const isCurrent = idx === currentStepIndex;
                    return (
                      <li key={step.id} {...(isCurrent ? { 'aria-current': 'step' as const } : {})}>
                        <Badge
                          variant={isDone ? 'success' : isCurrent ? 'info' : 'outline'}
                          {...(isDone
                            ? { icon: <IconCheck size={13} stroke={2} aria-hidden="true" /> }
                            : {})}
                        >
                          {step.label}
                        </Badge>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </Card>
          )}
          {trialExhausted && (
            <Card
              data-testid="student-trial-exhausted-card"
              className="rounded-2xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
            >
              <CardHeader className="items-center pb-5">
                <div className="flex flex-col gap-1">
                  <CardTitle>Đã học hết buổi thử</CardTitle>
                  <CardDescription>Tiếp tục lộ trình, giữ nguyên tiến độ.</CardDescription>
                </div>
                <CardAction className="max-sm:col-start-1 max-sm:row-start-3 max-sm:row-span-1 max-sm:justify-self-start">
                  <Button size="sm" className="min-h-11" asChild>
                    <Link to={nextPaidHref}>
                      <span>Chọn gói tiếp theo</span>
                      <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                    </Link>
                  </Button>
                </CardAction>
              </CardHeader>
            </Card>
          )}
          {framework && (
            <Card
              data-testid="student-today-roadmap-card"
              className="rounded-2xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
            >
              <CardHeader className="items-center pb-5">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>Lộ trình</CardTitle>
                    <Badge variant="info">
                      {framework.entry_cefr} → {framework.target_cefr}
                    </Badge>
                  </div>
                  <CardDescription>{roadmapSubtitle}</CardDescription>
                </div>
                <CardAction className="max-sm:col-start-1 max-sm:row-start-3 max-sm:row-span-1 max-sm:justify-self-start">
                  <Button variant="outline" size="sm" className="min-h-11" asChild>
                    <Link to={'/student/lo-trinh?ho-so=' + encodeURIComponent(enrollment.id)}>
                      <span>Xem lộ trình</span>
                      <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                    </Link>
                  </Button>
                </CardAction>
              </CardHeader>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
