import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import { IconArrowRight, IconCheck } from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { loadStudentPceRoadmap, stripModulePrefix } from './pce/pce-data';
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
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './components/ui/card';

type StudentCatalog = Output<'/api/v1/student/catalog'>;
type CatalogCourse = StudentCatalog['items'][number];
type CreditLedger = Output<'/api/v1/enrollments/{id}/credit-ledger'>;

const StudentRoadmapView = lazy(() =>
  import('./pce/student-roadmap-view').then((m) => ({ default: m.StudentRoadmapView })),
);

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

export function TrialOfferCard({ offer }: { offer: TrialOfferResult<CatalogCourse> | null }) {
  const href = offer
    ? '/student/khoa-hoc?hoc-thu=' + encodeURIComponent(offer.course.id)
    : '/student/khoa-hoc';
  const description = offer
    ? `${offer.units} buổi 1-1 với giáo viên + Tự luyện AI · 0 ₫`
    : 'Chọn gói học để bắt đầu lộ trình.';
  const ctaLabel = offer ? `Nhận ${offer.units} buổi học thử miễn phí` : 'Chọn gói học';

  return (
    <Card data-testid="trial-offer-card">
      <CardHeader className="items-center pb-5">
        <div className="flex flex-col gap-1">
          <CardTitle>Bắt đầu học</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <CardAction>
          <Button asChild>
            <Link to={href}>
              <span>{ctaLabel}</span>
              <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
    </Card>
  );
}

export function StudentStartPanel({ showRoadmap }: { showRoadmap: boolean }) {
  const { offer } = useTrialOffer('student-start');

  return (
    <div className="flex flex-col gap-4" data-testid="student-start-panel">
      <TrialOfferCard offer={offer} />
      {showRoadmap && (
        <Suspense fallback={null}>
          <StudentRoadmapView scopeKey="pre-enrollment" variant="workspace" />
        </Suspense>
      )}
    </div>
  );
}

export function StudentJourneyCards({ enrollment }: { enrollment: Enrollment }) {
  const { result } = useLoad(
    'student-journey:' + enrollment.id + ':' + enrollment.version,
    async (signal) => {
      const [roadmap, catalog, ledger] = await Promise.all([
        loadStudentPceRoadmap(signal).catch(() => null),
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
  const isTrialEnrollment = Boolean(trialCourse);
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
  const trialExhausted = resolveTrialExhausted({
    isTrialEnrollment,
    totals,
  });
  const journey = resolveTrialJourneyForEnrollment(trialUnits, totals);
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
    <div className="mb-4 flex flex-col gap-4" data-testid="student-journey-cards">
      {journey && (
        <Card data-testid="student-trial-journey">
          <CardHeader className="items-center pb-3">
            <div className="flex flex-col gap-1">
              <CardTitle>Hành trình học thử</CardTitle>
              <CardDescription>
                Đã học {journey.consumed}/{journey.units} buổi
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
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
          </CardContent>
        </Card>
      )}
      {trialExhausted && (
        <Card data-testid="student-trial-exhausted-card">
          <CardHeader className="items-center pb-5">
            <div className="flex flex-col gap-1">
              <CardTitle>Đã học hết buổi thử</CardTitle>
              <CardDescription>Tiếp tục lộ trình, giữ nguyên tiến độ.</CardDescription>
            </div>
            <CardAction>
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
            <CardAction>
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
