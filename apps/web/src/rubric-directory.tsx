import { useState } from 'react';
import { assessmentSkills, skillNames } from './assessment-data';
import { formatScaleSubtitle, taskDisplayLabel, useRubrics } from './rubric-catalog';
import type { RubricDefinition } from './rubric-catalog';
import { Empty, Field, Heading, LoadState, TextLink } from './ui';

const aggregationName: Record<RubricDefinition['aggregation_rule'], string> = {
  direct_skill: 'Chấm trực tiếp theo kỹ năng',
  mean_integer: 'Điểm trung bình làm tròn đến số nguyên',
  mean_half_band: 'Điểm trung bình làm tròn đến nửa band',
};
const reviewName: Record<RubricDefinition['review_status'], string> = {
  legacy: 'Phiên bản cũ',
  pending_specialist_review: 'Chờ chuyên gia rà soát',
  approved: 'Đã duyệt',
};

export function RubricDirectory({ role }: { role: 'admin' | 'teacher' }) {
  const [version, setVersion] = useState('');
  const { result, reload } = useRubrics(true);
  const rows = result.state === 'ready' ? result.data : [];
  const current =
    rows.find((row) => row.version === version) ?? rows.find((row) => row.active) ?? rows[0];

  return (
    <>
      <Heading
        title="Thang đánh giá"
        description="Tra cứu cách tính điểm và tiêu chí từng kỹ năng."
        aside={<TextLink to={'/' + role + '/danh-gia'}>Về đánh giá</TextLink>}
      />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !current ? (
        <Empty>Chưa có thang đánh giá.</Empty>
      ) : (
        <section className="panel" aria-label="Chi tiết thang đánh giá">
          <Field id="rubric-directory-version" label="Thang đánh giá">
            <select
              id="rubric-directory-version"
              value={current.version}
              onChange={(event) => setVersion(event.target.value)}
            >
              {rows.map((rubric) => (
                <option key={rubric.version} value={rubric.version}>
                  {rubric.title}
                  {rubric.active ? '' : ' · Đã ngừng dùng'}
                </option>
              ))}
            </select>
          </Field>
          <h2>{current.title}</h2>
          <p>
            {formatScaleSubtitle(current)} · {aggregationName[current.aggregation_rule]} ·{' '}
            {reviewName[current.review_status]}
          </p>
          {current.source_reference && (
            <p className="muted">Nguồn tham chiếu {current.source_reference}</p>
          )}
          {current.criteria.length ? (
            assessmentSkills.map((skill) => {
              const criteria = current.criteria
                .filter((item) => item.skill === skill)
                .sort((a, b) => a.display_order - b.display_order);
              if (!criteria.length) return null;
              return (
                <section className="section-gap" key={skill}>
                  <h3>{skillNames[skill]}</h3>
                  <ul className="history-events">
                    {criteria.map((criterion) => (
                      <li key={criterion.id}>
                        <strong>{criterion.title}</strong>
                        <p className="muted">
                          {taskDisplayLabel(criterion.task_code) || criterion.task_code} · Trọng số{' '}
                          {criterion.weight}
                        </p>
                        <p className="prose">{criterion.description}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          ) : (
            <p className="muted">Thang này chấm trực tiếp và chưa có tiêu chí chi tiết.</p>
          )}
        </section>
      )}
    </>
  );
}
