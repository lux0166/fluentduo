import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { collectPages, readStudentProfile, request, useLoad } from './api';
import type { Enrollment, Plan, Role } from './api';
import { latestAssessment, loadAssessments } from './assessment-data';
import { LearningLinks } from './learning-links';
import { FALLBACK_RUBRICS, loadRubrics, resolveRubricMetadata } from './rubric-catalog';
import type { CheckpointWithRubric, ProgressWithRubric, RubricMetadata } from './rubric-catalog';
import { loadStageReport } from './stage-progress';
import { Heading, keepFocusedControlVisible, LoadState } from './ui';
import { isFreeTrialBillingEnrollment } from './billing-types';
import { EnrollmentCertificateCard } from './enrollment-certificate-card';
import { loadStudentPceRoadmap, type PceRoadmapResponse } from './pce/pce-data';
import {
  isValidProgressTimeline,
  loadProgressTimeline,
  type ProgressTimelineOutput,
} from './progress-timeline-api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import './learning-progress.css';
import './rubrics.css';

const LearnerProgressView = lazy(() =>
  import('./learner-progress').then((mod) => ({ default: mod.LearnerProgressView })),
);

export function LearningProgress({ enrollment, role }: { enrollment: Enrollment; role: Role }) {
  const focusResults = useRef(false);
  const [selectedRubric, setSelectedRubric] = useState<string | null>(null);
  const { result, reload } = useLoad(
    enrollment.id + ':progress:' + (selectedRubric ?? 'auto'),
    async (signal) => {
      const [profile, rubrics, assessments, publishedPlans, checkpointsPage, pceRoadmap, timeline] =
        await Promise.all([
          readStudentProfile(enrollment.student_id, signal),
          loadRubrics(signal, true).catch(() => []),
          loadAssessments(enrollment.id, signal).catch(() => []),
          collectPages<Plan>(
            '/enrollments/' + encodeURIComponent(enrollment.id) + '/learning-plans',
            { status: 'published' },
            signal,
          ).catch(() => [] as Plan[]),
          request<{ items: CheckpointWithRubric[] }>(
            '/enrollments/' +
              encodeURIComponent(enrollment.id) +
              '/reassessment-checkpoints?limit=10',
            { signal },
          ).catch(() => null),
          loadStudentPceRoadmap(signal, enrollment.id).catch(
            () => null as PceRoadmapResponse | null,
          ),
          loadProgressTimeline(enrollment.id, signal)
            .then((data) => (isValidProgressTimeline(data) ? data : null))
            .catch(() => null as ProgressTimelineOutput | null),
        ]);
      const published = assessments.filter((row) => row.status === 'published');
      const latestPublished = latestAssessment(published);
      const effectiveVersion = selectedRubric ?? latestPublished?.rubric_version ?? 'internal-v1';
      const activePlan = publishedPlans[0];
      const [progress, stageReport] = await Promise.all([
        request<ProgressWithRubric>(
          '/enrollments/' +
            encodeURIComponent(enrollment.id) +
            '/progress?rubric_version=' +
            encodeURIComponent(effectiveVersion),
          { signal },
        ),
        activePlan
          ? loadStageReport(activePlan.id, signal).catch(() => null)
          : Promise.resolve(null),
      ]);
      const publishedVersions = new Set(published.map((row) => row.rubric_version));
      const availableRubrics: RubricMetadata[] = rubrics.length
        ? rubrics.filter((item) => item.active || publishedVersions.has(item.version))
        : Object.values(FALLBACK_RUBRICS).filter(
            (item) => item.version !== 'historical-demo-v0' || publishedVersions.has(item.version),
          );
      const planRubricVersion = latestPublished?.rubric_version ?? 'internal-v1';
      return {
        ...progress,
        studentName: profile.display_name,
        availableRubrics,
        publishedAssessments: published,
        activePlan,
        planRubricVersion,
        stageReport,
        checkpoints: checkpointsPage?.items ?? [],
        pceRoadmap,
        timeline,
      };
    },
  );
  useEffect(() => {
    if (focusResults.current && result.state !== 'loading') {
      const heading = document.getElementById('learning-progress-title');
      heading?.focus();
      if (heading) keepFocusedControlVisible(heading);
      focusResults.current = false;
    }
  }, [result.state]);
  const assessmentPath =
    role === 'student'
      ? '/student/nang-luc'
      : role === 'teacher'
        ? '/teacher/danh-gia'
        : '/admin/danh-gia';
  const rubricMeta =
    result.state === 'ready'
      ? resolveRubricMetadata(
          result.data.rubric_version,
          result.data.availableRubrics,
          result.data.rubric,
        )
      : FALLBACK_RUBRICS['internal-v1'];
  const effectiveRubric = rubricMeta ?? FALLBACK_RUBRICS['internal-v1'];
  return (
    <>
      <div id="learning-progress-title" tabIndex={-1}>
        <Heading
          title="Tiến bộ học tập"
          description={
            (result.state === 'ready' ? result.data.studentName + ' · ' : '') +
            enrollment.course_title_snapshot
          }
          aside={
            role !== 'student' ? (
              <Button variant="outline" size="sm" asChild>
                <Link to={assessmentPath + '?ho-so=' + encodeURIComponent(enrollment.id)}>
                  {role === 'teacher' ? 'Chấm & công bố đánh giá' : 'Xem đánh giá năng lực'}
                </Link>
              </Button>
            ) : undefined
          }
        />
      </div>
      <LearningLinks role={role} enrollment={enrollment} />
      {result.state !== 'ready' || !effectiveRubric ? (
        <LoadState
          {...(result.state === 'error' && {
            message: result.message,
            retry: () => {
              focusResults.current = true;
              reload();
            },
          })}
        />
      ) : (
        <Suspense fallback={<LoadState />}>
          <LearnerProgressView
            role={role}
            enrollment={enrollment}
            progress={result.data}
            rubric={effectiveRubric}
            availableRubrics={result.data.availableRubrics}
            assessments={result.data.publishedAssessments}
            activePlan={result.data.activePlan}
            planRubricVersion={result.data.planRubricVersion}
            stageReport={result.data.stageReport}
            checkpoints={result.data.checkpoints}
            pceRoadmap={result.data.pceRoadmap}
            timeline={result.data.timeline}
            onSelectRubric={(version) => setSelectedRubric(version)}
          />
        </Suspense>
      )}
      {isFreeTrialBillingEnrollment(enrollment) ? (
        <Card className="mt-5" data-testid="trial-certificate-note">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Chứng chỉ hoàn thành khóa học
              </h2>
              <p className="m-0 text-sm text-muted-foreground">
                {role === 'student'
                  ? 'Chứng chỉ CEFR được cấp khi bạn đăng ký khóa học chính thức và hoàn thành các mốc đánh giá cùng giáo viên.'
                  : 'Hồ sơ học thử miễn phí không cấp chứng chỉ hoàn thành khóa học.'}
              </p>
            </div>
            {role === 'student' && (
              <Link
                to="/student/khoa-hoc"
                className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
              >
                Xem khóa học chính thức
              </Link>
            )}
          </CardContent>
        </Card>
      ) : (
        <EnrollmentCertificateCard enrollmentId={enrollment.id} role={role} />
      )}
    </>
  );
}
