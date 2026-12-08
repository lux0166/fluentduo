import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { collectPages, readStudentProfile, request, useLoad } from './api';
import type { Enrollment, Plan, Role } from './api';
import { assessmentSkills, latestAssessment, loadAssessments, skillNames } from './assessment-data';
import { fullDay, timeLabel } from './dates';
import { LearningLinks } from './learning-links';
import {
  FALLBACK_RUBRICS,
  formatDeltaWithUnit,
  formatScaleSubtitle,
  formatScoreWithUnit,
  loadRubrics,
  resolveRubricMetadata,
} from './rubric-catalog';
import type { CheckpointWithRubric, ProgressWithRubric, RubricMetadata } from './rubric-catalog';
import { loadStageReport } from './stage-progress';
import { Empty, Field, Heading, keepFocusedControlVisible, LoadState, Notice } from './ui';
import { isFreeTrialBillingEnrollment } from './billing-types';
import { EnrollmentCertificateCard } from './enrollment-certificate-card';
import { loadStudentPceRoadmap, type PceRoadmapResponse } from './pce/pce-data';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import './learning-progress.css';
import './rubrics.css';

const LearnerProgressView = lazy(() =>
  import('./learner-progress').then((mod) => ({ default: mod.LearnerProgressView })),
);

function Measurement({
  value,
  label,
  href,
}: {
  value: ProgressWithRubric['baseline'];
  label: string;
  href: string;
}) {
  return (
    <div>
      <h3>{label}</h3>
      {value ? (
        <>
          <p>
            {fullDay(value.assessed_at)} · {timeLabel(value.assessed_at)}
          </p>
          <Link className="text-link" to={href + '&danh-gia=' + value.id}>
            Xem kết quả đánh giá
          </Link>
        </>
      ) : (
        <p>Chưa có kết quả</p>
      )}
    </div>
  );
}

export function LearningProgress({ enrollment, role }: { enrollment: Enrollment; role: Role }) {
  const focusResults = useRef(false);
  const [selectedRubric, setSelectedRubric] = useState<string | null>(null);
  const { result, reload } = useLoad(
    enrollment.id + ':progress:' + (selectedRubric ?? 'auto'),
    async (signal) => {
      const [profile, rubrics, assessments, publishedPlans, checkpointsPage, pceRoadmap] =
        await Promise.all([
          readStudentProfile(enrollment.student_id, signal),
          loadRubrics(signal, true).catch(() => []),
          loadAssessments(enrollment.id, signal).catch(() => []),
          role === 'student'
            ? collectPages<Plan>(
                '/enrollments/' + encodeURIComponent(enrollment.id) + '/learning-plans',
                { status: 'published' },
                signal,
              ).catch(() => [])
            : Promise.resolve([] as Plan[]),
          role === 'student'
            ? request<{ items: CheckpointWithRubric[] }>(
                '/enrollments/' +
                  encodeURIComponent(enrollment.id) +
                  '/reassessment-checkpoints?limit=10',
                { signal },
              ).catch(() => null)
            : Promise.resolve(null),
          role === 'student'
            ? loadStudentPceRoadmap(signal, enrollment.id).catch(() => null)
            : Promise.resolve<PceRoadmapResponse | null>(null),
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
        role === 'student' && activePlan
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
  return (
    <>
      <div id="learning-progress-title" tabIndex={-1}>
        <Heading
          title="Tiến bộ học tập"
          description={
            (result.state === 'ready' ? result.data.studentName + ' · ' : '') +
            enrollment.course_title_snapshot
          }
        />
      </div>
      <LearningLinks role={role} enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState
          {...(result.state === 'error' && {
            message: result.message,
            retry: () => {
              focusResults.current = true;
              reload();
            },
          })}
        />
      ) : role === 'student' && rubricMeta ? (
        <Suspense fallback={<LoadState />}>
          <LearnerProgressView
            enrollment={enrollment}
            progress={result.data}
            rubric={rubricMeta}
            availableRubrics={result.data.availableRubrics}
            assessments={result.data.publishedAssessments}
            activePlan={result.data.activePlan}
            planRubricVersion={result.data.planRubricVersion}
            stageReport={result.data.stageReport}
            checkpoints={result.data.checkpoints}
            pceRoadmap={result.data.pceRoadmap}
            onSelectRubric={(version) => setSelectedRubric(version)}
          />
        </Suspense>
      ) : (
        <div className="flex flex-col gap-5">
          <Card aria-label="So sánh năng lực">
            <CardContent className="flex flex-col gap-4 learning-comparison p-5 sm:p-6">
              <div className="rubric-progress-toolbar">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Điểm theo kỹ năng
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {rubricMeta ? formatScaleSubtitle(rubricMeta) : 'Thang điểm nội bộ · 0–100'}
                  </p>
                </div>
                <Field id="progress-rubric" label="Bộ tiêu chí so sánh">
                  <NativeSelect
                    id="progress-rubric"
                    value={result.data.rubric_version}
                    onChange={(event) => setSelectedRubric(event.target.value)}
                  >
                    {result.data.availableRubrics.map((item) => (
                      <option key={item.version} value={item.version}>
                        {formatScaleSubtitle(item)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              </div>
              {rubricMeta?.review_status === 'pending_specialist_review' && (
                <Notice>
                  Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính
                  thức.
                </Notice>
              )}
              {!result.data.baseline ? (
                <Empty>Chưa có kết quả đánh giá được công bố.</Empty>
              ) : (
                <>
                  {!result.data.comparison_available && (
                    <p className="learning-explanation">
                      Mới có một lần đánh giá. Cần thêm một lần đánh giá được công bố để so sánh.
                    </p>
                  )}
                  <div className="learning-measurements">
                    <Measurement
                      label="Lần đầu"
                      value={result.data.baseline}
                      href={assessmentPath + '?ho-so=' + enrollment.id}
                    />
                    <Measurement
                      label="Gần nhất"
                      value={result.data.latest}
                      href={assessmentPath + '?ho-so=' + enrollment.id}
                    />
                  </div>
                  <div className="learning-skills">
                    {assessmentSkills.map((skill) => {
                      const row = result.data.skills.find((item) => item.skill === skill);
                      const scale = rubricMeta ?? FALLBACK_RUBRICS['internal-v1'];
                      return (
                        <section
                          className="learning-skill"
                          key={skill}
                          aria-label={'Kỹ năng ' + skillNames[skill]}
                        >
                          <h3>{skillNames[skill]}</h3>
                          <dl>
                            <div>
                              <dt>Lần đầu</dt>
                              <dd>
                                {row?.baseline == null || !scale
                                  ? 'Chưa có điểm'
                                  : formatScoreWithUnit(row.baseline, scale)}
                              </dd>
                            </div>
                            <div>
                              <dt>Gần nhất</dt>
                              <dd>
                                {row?.latest == null || !scale
                                  ? 'Chưa có điểm'
                                  : formatScoreWithUnit(row.latest, scale)}
                              </dd>
                            </div>
                          </dl>
                          <p className="learning-delta">
                            {scale
                              ? formatDeltaWithUnit(
                                  result.data.comparison_available ? row?.delta : null,
                                  scale,
                                )
                              : 'Chưa có so sánh'}
                          </p>
                        </section>
                      );
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    So sánh các kết quả đã công bố theo cùng bộ tiêu chí. Bản điều chỉnh chỉ thay
                    kết quả cũ sau khi được công bố.
                  </p>
                </>
              )}
            </CardContent>
          </Card>
          <Card aria-label="Buổi học và bài tập">
            <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Buổi học và bài tập
              </h2>
              <dl className="learning-totals">
                {(
                  [
                    ['Buổi đã học', result.data.lessons.completed],
                    ['Buổi vắng', result.data.lessons.no_show],
                    ['Buổi đã hủy', result.data.lessons.cancelled],
                    ['Buổi đã đổi lịch', result.data.lessons.rescheduled ?? 0],
                    ['Buổi đã đặt', result.data.lessons.scheduled],
                    ['Bài tập đã giao', result.data.assignments.assigned],
                    ['Bài tập đã nộp', result.data.assignments.submitted],
                    ['Bài tập đã chấm', result.data.assignments.reviewed],
                  ] as const
                ).map(([label, count]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{count}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted-foreground">
                Điểm đánh giá năng lực được theo dõi riêng với điểm bài tập.
              </p>
            </CardContent>
          </Card>
        </div>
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
