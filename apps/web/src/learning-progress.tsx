import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { readStudentProfile, request, useLoad } from './api';
import type { Enrollment, Role } from './api';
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
import type { ProgressWithRubric, RubricMetadata } from './rubric-catalog';
import { Empty, Field, Heading, keepFocusedControlVisible, LoadState, Notice } from './ui';
import './learning-progress.css';
import './rubrics.css';

function Measurement({
  value,
  label,
  href,
  journal = false,
}: {
  value: ProgressWithRubric['baseline'];
  label: string;
  href: string;
  journal?: boolean;
}) {
  return (
    <div>
      <h3>{label}</h3>
      {value ? (
        <>
          <p>
            {fullDay(value.assessed_at)} · {timeLabel(value.assessed_at)}
          </p>
          <Link
            className="text-link"
            to={href + (journal ? '&loai=assessment&noi-dung=' : '&danh-gia=') + value.id}
          >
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
      const requested = selectedRubric ?? 'internal-v1';
      const [initialProgress, profile, rubrics, assessments] = await Promise.all([
        request<ProgressWithRubric>(
          '/enrollments/' +
            enrollment.id +
            '/progress?rubric_version=' +
            encodeURIComponent(requested),
          { signal },
        ),
        readStudentProfile(enrollment.student_id, signal),
        loadRubrics(signal, true).catch(() => []),
        loadAssessments(enrollment.id, signal).catch(() => []),
      ]);
      const published = assessments.filter((row) => row.status === 'published');
      const latestPublished = latestAssessment(published);
      const effectiveVersion =
        selectedRubric ?? latestPublished?.rubric_version ?? initialProgress.rubric_version;
      const progress =
        effectiveVersion !== initialProgress.rubric_version
          ? await request<ProgressWithRubric>(
              '/enrollments/' +
                enrollment.id +
                '/progress?rubric_version=' +
                encodeURIComponent(effectiveVersion),
              { signal },
            )
          : initialProgress;
      const publishedVersions = new Set(published.map((row) => row.rubric_version));
      const availableRubrics: RubricMetadata[] = rubrics.length
        ? rubrics.filter((item) => item.active || publishedVersions.has(item.version))
        : Object.values(FALLBACK_RUBRICS).filter(
            (item) => item.version !== 'historical-demo-v0' || publishedVersions.has(item.version),
          );
      return {
        ...progress,
        studentName: profile.display_name,
        availableRubrics,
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
        : '/admin/lich-su';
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
      ) : (
        <>
          <section className="panel learning-comparison" aria-label="So sánh năng lực">
            <div className="rubric-progress-toolbar">
              <div>
                <h2>Điểm theo kỹ năng</h2>
                <p>{rubricMeta ? formatScaleSubtitle(rubricMeta) : 'Thang điểm nội bộ · 0–100'}</p>
              </div>
              <Field id="progress-rubric" label="Bộ tiêu chí so sánh">
                <select
                  id="progress-rubric"
                  value={result.data.rubric_version}
                  onChange={(event) => setSelectedRubric(event.target.value)}
                >
                  {result.data.availableRubrics.map((item) => (
                    <option key={item.version} value={item.version}>
                      {formatScaleSubtitle(item)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {rubricMeta?.review_status === 'pending_specialist_review' && (
              <Notice>
                Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính thức.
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
                    journal={role === 'admin'}
                  />
                  <Measurement
                    label="Gần nhất"
                    value={result.data.latest}
                    href={assessmentPath + '?ho-so=' + enrollment.id}
                    journal={role === 'admin'}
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
                <p className="muted">
                  So sánh các kết quả đã công bố theo cùng bộ tiêu chí. Bản điều chỉnh chỉ thay kết
                  quả cũ sau khi được công bố.
                </p>
              </>
            )}
          </section>
          <section className="panel section-gap" aria-label="Buổi học và bài tập">
            <h2>Buổi học và bài tập</h2>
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
            <p className="muted">Điểm đánh giá năng lực được theo dõi riêng với điểm bài tập.</p>
          </section>
        </>
      )}
    </>
  );
}
