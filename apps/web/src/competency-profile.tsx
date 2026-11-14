import { Link, useSearchParams } from 'react-router';
import { request, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { assessmentSkills, latestAssessment, loadAssessments, skillNames } from './assessment-data';
import type { Assessment } from './assessment-data';
import { calendarDate, fullDay, timeLabel } from './dates';
import { Empty, Field, Heading, LoadState } from './ui';
import './assessments.css';
import { LearningLinks } from './learning-links';
import { ReassessmentCheckpoints } from './reassessment';

const scoreFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

export function AssessmentResult({
  assessment,
  replaced = false,
}: {
  assessment: Assessment;
  replaced?: boolean;
}) {
  return (
    <section className="panel assessment-result" aria-label="Kết quả đánh giá">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">
            {assessment.supersedes_id ? 'Bản điều chỉnh' : 'Đánh giá năng lực'}
          </p>
          <h2>Ngày đánh giá {fullDay(assessment.assessed_at)}</h2>
        </div>
        <span className={'pill ' + (assessment.status === 'draft' ? 'pending' : 'positive')}>
          {assessment.status === 'draft'
            ? 'Bản nháp'
            : replaced
              ? 'Đã được điều chỉnh'
              : 'Đã công bố'}
        </span>
      </div>
      <p className="muted assessment-scale">
        Thang điểm nội bộ · 0–100
        {assessment.rubric_version !== 'internal-v1'
          ? ' · Bộ tiêu chí ' + assessment.rubric_version
          : ''}
      </p>
      {assessment.published_at && (
        <p className="muted assessment-date">
          Công bố {fullDay(assessment.published_at)} lúc {timeLabel(assessment.published_at)}
        </p>
      )}
      <dl className="assessment-scores">
        {assessmentSkills.map((skill) => {
          const value = assessment.scores.find((score) => score.skill === skill);
          return (
            <div className="assessment-skill" key={skill}>
              <dt>{skillNames[skill]}</dt>
              <dd className="assessment-point">
                {value ? (
                  <>
                    {scoreFormat.format(value.score)}
                    <span>/100</span>
                  </>
                ) : (
                  <span>Chưa đánh giá</span>
                )}
              </dd>
              {value?.rationale && (
                <dd className="prose assessment-rationale">{value.rationale}</dd>
              )}
            </div>
          );
        })}
      </dl>
      <div className="assessment-comment">
        <h3>Nhận xét chung</h3>
        <p className="prose">{assessment.comment || 'Chưa có nhận xét chung.'}</p>
      </div>
      {assessment.correction_reason && (
        <div className="assessment-comment">
          <h3>Lý do điều chỉnh</h3>
          <p className="prose">{assessment.correction_reason}</p>
        </div>
      )}
    </section>
  );
}

export function AssessmentPicker({
  rows,
  selected,
  choose,
}: {
  rows: Assessment[];
  selected: string;
  choose: (id: string) => void;
}) {
  return (
    <Field id="assessment-choice" label="Lần đánh giá">
      <select
        id="assessment-choice"
        value={selected}
        onChange={(event) => choose(event.target.value)}
      >
        {!rows.some((row) => row.id === selected) && (
          <option value="" disabled>
            Chọn lần đánh giá
          </option>
        )}
        {rows.map((row) => (
          <option key={row.id} value={row.id}>
            {calendarDate(row.assessed_at)} {timeLabel(row.assessed_at)} ·{' '}
            {row.status === 'draft' ? 'Bản nháp' : 'Đã công bố'}
            {row.supersedes_id ? ' · Điều chỉnh' : ''}
            {rows.some((item) => item.status === 'published' && item.supersedes_id === row.id)
              ? ' · Đã thay thế'
              : ''}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function CompetencyProfile({ enrollment }: { enrollment: Enrollment }) {
  const [params, setParams] = useSearchParams();
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [rows, profile] = await Promise.all([
      loadAssessments(enrollment.id, signal),
      request<Output<'/api/v1/students/{id}'>>('/students/' + enrollment.student_id, { signal }),
    ]);
    return { rows: rows.filter((row) => row.status === 'published'), profile };
  });
  const selected = params.get('danh-gia');
  const current =
    result.state === 'ready'
      ? selected
        ? result.data.rows.find((row) => row.id === selected)
        : latestAssessment(result.data.rows)
      : undefined;
  return (
    <>
      <Heading
        title="Hồ sơ năng lực"
        description="Xem điểm và nhận xét giáo viên đã công bố."
        aside={
          <Link className="button secondary" to="/student/ho-so">
            Thông tin và mục tiêu học
          </Link>
        }
      />
      <LearningLinks role="student" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !result.data.rows.length ? (
        <Empty>
          <p>Bạn chưa có kết quả đánh giá được công bố.</p>
          <p>Kết quả sẽ xuất hiện tại đây sau khi giáo viên công bố.</p>
        </Empty>
      ) : (
        <>
          <section className="panel assessment-context">
            <div>
              <p className="eyebrow">{result.data.profile.display_name}</p>
              <h2>{enrollment.course_title_snapshot}</h2>
            </div>
            <AssessmentPicker
              rows={result.data.rows}
              selected={current?.id ?? ''}
              choose={(id) => {
                const next = new URLSearchParams(params);
                next.set('ho-so', enrollment.id);
                next.set('danh-gia', id);
                setParams(next);
              }}
            />
          </section>
          {current ? (
            <AssessmentResult
              assessment={current}
              replaced={result.data.rows.some((row) => row.supersedes_id === current.id)}
            />
          ) : (
            <Empty>
              Đánh giá này không có trong các kết quả bạn được xem. Chọn một lần đánh giá ở phía
              trên.
            </Empty>
          )}
        </>
      )}
      {result.state === 'ready' && (
        <ReassessmentCheckpoints enrollmentId={enrollment.id} role="student" />
      )}
    </>
  );
}
