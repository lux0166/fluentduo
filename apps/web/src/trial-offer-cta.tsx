import { Link } from 'react-router';
import { IconArrowRight, IconBook2, IconCheck, IconGift, IconMap2 } from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { formatVnd } from './billing-types';
import { FirstConversationEntry } from './first-conversation-entry';
import { loadStudentPceRoadmap, stripModulePrefix } from './pce/pce-data';
import { StudentRoadmapContent } from './pce/student-roadmap-view';
import {
  complimentaryTrialUnits,
  placementFromRoadmap,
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

const TRIAL_MICRO_STEPS = [
  'Chọn giáo viên & khung giờ rảnh phù hợp',
  'Học 1–1 trực tiếp 60 phút · xác nhận Nói & Viết',
  'Chốt lộ trình cá nhân · chỉ trả phí khi chọn gói',
] as const;

export function useTrialOffer(scopeKey: string, enabled = true) {
  const { result } = useLoad(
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
  };
}

export function TrialOfferCard({
  offer,
  variant = 'default',
  hasFramework = true,
}: {
  offer: TrialOfferResult<CatalogCourse> | null;
  variant?: 'default' | 'bento-highlight' | undefined;
  hasFramework?: boolean | undefined;
}) {
  const href = offer
    ? '/student/khoa-hoc?hoc-thu=' + encodeURIComponent(offer.course.id)
    : '/student/khoa-hoc';
  const ctaLabel = offer ? `Nhận ${offer.units} buổi học thử miễn phí` : 'Chọn gói học';

  if (variant === 'bento-highlight') {
    return (
      <section
        data-testid="trial-offer-card"
        aria-label={offer ? 'Ưu đãi học thử 1–1 miễn phí' : 'Chọn gói học'}
        className="flex flex-1 flex-col justify-between gap-2.5 rounded-2xl border border-learner-highlight-border bg-learner-highlight p-3.5 text-learner-highlight-foreground shadow-[0_6px_16px_-4px_rgb(180_83_9_/_0.18),0_2px_4px_-1px_rgb(28_25_23_/_0.05)]"
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[color:var(--brand-paper)] px-2.5 py-0.5 text-[0.6875rem] font-semibold text-learner-highlight-accent shadow-xs">
              <IconGift size={13} stroke={2} aria-hidden="true" />
              <span>{offer ? 'Học thử 1–1 miễn phí' : 'Tiếp tục lộ trình'}</span>
            </span>
            {offer && (
              <span className="text-xs font-semibold text-learner-highlight-muted tabular-nums">
                1–1 · 60 phút
              </span>
            )}
          </div>

          <div className="flex flex-col gap-0.5">
            <h2 className="text-[1.0625rem] font-bold leading-snug tracking-tight text-learner-highlight-foreground">
              {offer ? '1 buổi học thử 1–1 miễn phí · 0 ₫' : 'Sẵn sàng chọn gói học chính thức'}
            </h2>
            <p className="text-xs leading-relaxed text-learner-highlight-muted">
              {offer
                ? hasFramework
                  ? 'Trải nghiệm ngay cùng giáo viên 1–1 để xác nhận năng lực và chốt lộ trình.'
                  : 'Đặt 1 buổi học thử 1–1 để giáo viên đánh giá trực tiếp và mở lộ trình chi tiết.'
                : 'Bạn đã dùng quyền lợi học thử 1–1. Chọn gói học phù hợp để tiếp tục lộ trình.'}
            </p>
          </div>

          {offer && (
            <ol className="m-0 flex list-none flex-col gap-1 p-0 text-xs font-medium text-learner-highlight-muted">
              {TRIAL_MICRO_STEPS.map((stepText, idx) => (
                <li key={stepText} className="flex items-start gap-2 leading-snug">
                  <span
                    className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-learner-highlight-foreground text-[0.625rem] font-bold text-learner-highlight tabular-nums"
                    aria-hidden="true"
                  >
                    {idx + 1}
                  </span>
                  <span>{stepText}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <Button
          size="xs"
          className="h-9 w-full justify-between rounded-xl bg-learner-highlight-foreground px-3.5 text-xs font-semibold text-learner-highlight hover:bg-learner-highlight-foreground/90 focus-visible:ring-offset-learner-highlight"
          asChild
        >
          <Link to={href}>
            <span>{ctaLabel}</span>
            <IconArrowRight data-icon="inline-end" stroke={2} aria-hidden="true" />
          </Link>
        </Button>
      </section>
    );
  }

  const description = offer
    ? `${offer.units} buổi học thử 1–1 với giáo viên + Tự luyện AI · 0 ₫`
    : 'Chọn gói học để bắt đầu lộ trình chính thức.';

  return (
    <Card
      data-testid="trial-offer-card"
      className="rounded-2xl border-learner-highlight-border bg-learner-highlight text-learner-highlight-foreground shadow-none"
    >
      <CardHeader className="items-center py-3.5">
        <div className="flex flex-col gap-0.5">
          <CardTitle className="text-base text-learner-highlight-foreground">
            {offer ? '1 buổi học thử 1–1 miễn phí · 0 ₫' : 'Bắt đầu học'}
          </CardTitle>
          <CardDescription className="text-xs text-learner-highlight-muted">
            {description}
          </CardDescription>
        </div>
        <CardAction className="max-sm:col-start-1 max-sm:row-start-3 max-sm:row-span-1 max-sm:justify-self-start">
          <Button
            size="xs"
            className="h-9 rounded-xl bg-learner-highlight-foreground px-3.5 text-xs font-semibold text-learner-highlight hover:bg-learner-highlight-foreground/90 focus-visible:ring-offset-learner-highlight"
            asChild
          >
            <Link to={href}>
              <span>{ctaLabel}</span>
              <IconArrowRight data-icon="inline-end" stroke={2} aria-hidden="true" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
    </Card>
  );
}

export function RecommendedPaidPackageCard({ course }: { course: CatalogCourse }) {
  const cefrLabel =
    course.cefr_from || course.cefr_to
      ? `CEFR ${course.cefr_from ?? 'A1'} – ${course.cefr_to ?? 'C1'}`
      : null;

  return (
    <section
      data-testid="recommended-paid-package-card"
      aria-label="Gói lộ trình đề xuất"
      className="flex flex-col justify-between gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3.5"
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[0.6875rem] font-semibold text-muted-foreground">
            <IconBook2 size={14} stroke={1.85} className="text-primary" aria-hidden="true" />
            <span>Gói lộ trình đề xuất</span>
          </span>
          {cefrLabel && (
            <Badge variant="outline" className="px-2 py-0 text-[0.6875rem]">
              {cefrLabel}
            </Badge>
          )}
        </div>

        <h3 className="line-clamp-1 text-sm font-semibold leading-snug text-foreground">
          {course.title}
        </h3>

        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-muted-foreground tabular-nums">
            {course.package_units} buổi 1–1 · {course.lesson_duration_minutes} phút
          </span>
          <span className="text-sm font-bold text-foreground tabular-nums">
            {formatVnd(course.price_vnd)}
          </span>
        </div>
      </div>

      <Button
        variant="outline"
        size="xs"
        className="w-full justify-between rounded-xl font-medium"
        asChild
      >
        <Link to={'/student/khoa-hoc?goi=' + encodeURIComponent(course.id)}>
          <span>Xem gói &amp; học phí</span>
          <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
        </Link>
      </Button>
    </section>
  );
}

export function PreEnrollmentRoadmapFallback() {
  return (
    <section
      data-testid="pre-enrollment-roadmap-fallback"
      aria-label="Khởi tạo lộ trình cá nhân"
      className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-5"
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-teal-soft text-primary">
            <IconMap2 size={17} stroke={1.85} aria-hidden="true" />
          </span>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Lộ trình cá nhân đang sẵn sàng khởi tạo
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Bạn có thể xem lại kết quả đánh giá đầu vào hoặc nhận ngay 1 buổi học thử 1–1 miễn phí (0
          ₫) để giáo viên đánh giá trực tiếp và mở lộ trình chi tiết theo mục tiêu của bạn.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="xs" className="rounded-xl font-medium" asChild>
          <Link to="/student/bat-dau/danh-gia">Xem đánh giá đầu vào</Link>
        </Button>
        <Button variant="ghost" size="xs" className="rounded-xl font-medium text-primary" asChild>
          <Link to="/student/khoa-hoc">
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
}: {
  mode?: 'bento' | 'roadmap' | 'compact' | undefined;
  showRoadmap?: boolean | undefined;
  userId?: string | undefined;
}) {
  const effectiveMode: 'bento' | 'roadmap' | 'compact' =
    mode ?? (showRoadmap ? 'roadmap' : 'compact');
  const { ready, offer, roadmap, nextPaidCourse } = useTrialOffer(
    'student-start:' + (userId ?? 'anon'),
  );
  const hasFramework = Boolean(roadmap?.framework);
  const headerActions = userId ? (
    <FirstConversationEntry userId={userId} variant="header-actions" />
  ) : undefined;

  if (effectiveMode === 'bento') {
    if (!ready) {
      return (
        <div className="flex flex-col gap-3" data-testid="student-start-panel">
          <Skeleton className="h-8 w-72 rounded-xl" />
          <div className="pce-bento-top">
            <div className="pce-bento-lead">
              <Skeleton className="h-52 w-full rounded-2xl" />
              <Skeleton className="h-32 w-full rounded-2xl" />
            </div>
            <Skeleton className="h-[22rem] w-full rounded-2xl" />
          </div>
          <Skeleton className="h-36 w-full rounded-2xl" />
        </div>
      );
    }

    const pricingStack = (
      <>
        <TrialOfferCard offer={offer} variant="bento-highlight" hasFramework={hasFramework} />
        {nextPaidCourse && <RecommendedPaidPackageCard course={nextPaidCourse} />}
      </>
    );

    if (roadmap?.framework) {
      return (
        <div className="flex min-w-0 flex-col" data-testid="student-start-panel">
          <StudentRoadmapContent
            roadmap={roadmap}
            variant="bento"
            detailHref="/student/lo-trinh"
            headerActions={headerActions}
            leadSlot={pricingStack}
          />
        </div>
      );
    }

    return (
      <div className="flex min-w-0 flex-col gap-3" data-testid="student-start-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-[1.375rem]">
            Bắt đầu hành trình học
          </h1>
          {headerActions}
        </div>
        <div className="pce-bento-top">
          <div className="pce-bento-lead">{pricingStack}</div>
          <PreEnrollmentRoadmapFallback />
        </div>
      </div>
    );
  }

  if (effectiveMode === 'roadmap') {
    return (
      <div className="flex flex-col gap-4" data-testid="student-start-panel">
        <TrialOfferCard offer={offer} variant="default" hasFramework={hasFramework} />
        {roadmap?.framework ? (
          <StudentRoadmapContent roadmap={roadmap} variant="workspace" />
        ) : ready ? (
          <PreEnrollmentRoadmapFallback />
        ) : (
          <Skeleton className="h-64 w-full rounded-2xl" />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="student-start-panel">
      <TrialOfferCard offer={offer} variant="default" hasFramework={hasFramework} />
      {nextPaidCourse && <RecommendedPaidPackageCard course={nextPaidCourse} />}
    </div>
  );
}

export function StudentJourneyCards({ enrollment }: { enrollment: Enrollment }) {
  const { result } = useLoad(
    'student-journey:' + enrollment.id + ':' + enrollment.version,
    async (signal) => {
      const [roadmap, catalog, ledger] = await Promise.all([
        loadStudentPceRoadmap(signal, enrollment.id).catch(() => null),
        request<StudentCatalog>('/student/catalog', { signal }).catch(() => null),
        request<CreditLedger>(
          '/enrollments/' + encodeURIComponent(enrollment.id) + '/credit-ledger?limit=1',
          { signal },
        ).catch(() => null),
      ]);
      return { roadmap, catalog, ledger };
    },
    { retainOnReload: true },
  );

  if (result.state !== 'ready') return null;

  const { roadmap, catalog, ledger } = result.data;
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
  const rawTotals = ledger?.totals;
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

  return (
    <div className="mb-3 flex flex-col gap-3" data-testid="student-journey-cards">
      {journey && (
        <Card data-testid="student-trial-journey">
          <div className="flex flex-col gap-2.5 px-5 py-3 md:flex-row md:items-center md:justify-between md:gap-4">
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
        <Card data-testid="student-trial-exhausted-card">
          <CardHeader className="items-center pb-5">
            <div className="flex flex-col gap-1">
              <CardTitle>Đã học hết buổi thử</CardTitle>
              <CardDescription>Tiếp tục lộ trình, giữ nguyên tiến độ.</CardDescription>
            </div>
            <CardAction className="max-sm:col-start-1 max-sm:row-start-3 max-sm:row-span-1 max-sm:justify-self-start">
              <Button size="sm" asChild>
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
        <Card data-testid="student-today-roadmap-card">
          <CardHeader className="items-center pb-5">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>Lộ trình</CardTitle>
                <Badge variant="info">
                  {framework.entry_cefr} → {framework.target_cefr}
                </Badge>
              </div>
              <CardDescription>
                {currentModule
                  ? `Chặng ${currentModule.module_index} · ${stripModulePrefix(currentModule.title)}`
                  : 'Giáo viên đang chuẩn bị bài chặng 1. Bạn vẫn đặt lịch được.'}
              </CardDescription>
            </div>
            <CardAction className="max-sm:col-start-1 max-sm:row-start-3 max-sm:row-span-1 max-sm:justify-self-start">
              <Button variant="outline" size="sm" asChild>
                <Link to={'/student/lo-trinh?ho-so=' + encodeURIComponent(enrollment.id)}>
                  <span>Xem lộ trình</span>
                  <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
        </Card>
      )}
    </div>
  );
}
