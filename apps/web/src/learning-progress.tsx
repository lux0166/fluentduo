import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { request, useLoad } from './api';
import type { Enrollment, Output, Role } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import { fullDay, timeLabel } from './dates';
import { LearningLinks } from './learning-links';
import { Empty, Heading, keepFocusedControlVisible, LoadState } from './ui';
import './learning-progress.css';

type Progress = Output<'/api/v1/enrollments/{id}/progress'>;
const points = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
function score(value: number | null | undefined) {
  return value == null ? 'Chưa có điểm' : points.format(value) + '/100';
}
function change(value: number | null | undefined) {
  return value == null
    ? 'Chưa có so sánh'
    : value === 0
      ? 'Không đổi'
      : (value > 0 ? 'Tăng ' : 'Giảm ') + points.format(Math.abs(value)) + ' điểm';
}
function Measurement({
  value,
  label,
  href,
  journal = false,
}: {
  value: Progress['baseline'];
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
  const { result, reload } = useLoad(enrollment.id + ':progress', async (signal) => {
    const [progress, profile] = await Promise.all([
      request<Progress>('/enrollments/' + enrollment.id + '/progress?rubric_version=internal-v1', {
        signal,
      }),
      request<Output<'/api/v1/students/{id}'>>('/students/' + enrollment.student_id, { signal }),
    ]);
    return { ...progress, studentName: profile.display_name };
  });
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
            <div className="panel-heading">
              <div>
                <h2>Điểm theo kỹ năng</h2>
                <p>Thang điểm nội bộ · 0–100</p>
              </div>
            </div>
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
                            <dd>{score(row?.baseline)}</dd>
                          </div>
                          <div>
                            <dt>Gần nhất</dt>
                            <dd>{score(row?.latest)}</dd>
                          </div>
                        </dl>
                        <p className="learning-delta">
                          {change(result.data.comparison_available ? row?.delta : null)}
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
