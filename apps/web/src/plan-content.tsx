import { Link } from 'react-router';
import type { Plan } from './api';
import { skillNames } from './assessment-data';
import { stageDate, stageNames, adaptationModeNames } from './stage-data';
import type { StageItem, StageReport } from './stage-data';
import { calendarDate, fullDay, timeLabel } from './dates';
import { attainmentRequirementLabel } from './rubric-catalog';
import type { PlanWithRequirement, StageItemWithRequirement } from './rubric-catalog';
import './rubrics.css';

const targetScoreFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

export function PlanContent({
  plan,
  progress,
  updateStage,
  viewEvidence,
  practiceHref,
  vocabHref,
}: {
  viewEvidence?: ((itemId: string) => void) | undefined;
  plan: Plan;
  progress?: StageReport | undefined;
  updateStage?: ((item: StageItem) => void) | undefined;
  practiceHref?: ((item: Plan['items'][number]) => string | undefined) | undefined;
  vocabHref?: ((item: Plan['items'][number]) => string | undefined) | undefined;
}) {
  const typedPlan = plan as PlanWithRequirement;
  return (
    <section className="panel" aria-label="Nội dung lộ trình">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Mục tiêu học tập</p>
          <h2>{typedPlan.goal}</h2>
          <p>Phiên bản {typedPlan.revision}</p>
        </div>
        <span className={'pill ' + (typedPlan.status === 'published' ? 'positive' : 'pending')}>
          {typedPlan.status === 'published'
            ? 'Đã công bố'
            : typedPlan.status === 'draft'
              ? 'Bản nháp'
              : 'Phiên bản trước'}
        </span>
      </div>
      {progress && (
        <section className="stage-overview" aria-label="Tiến độ lộ trình">
          <div className="stage-overview-heading">
            <h3>
              Đã hoàn thành {progress.summary.completed}/{progress.summary.total} mục tiêu
            </h3>
            <strong>{targetScoreFormat.format(progress.summary.completion_percent)}%</strong>
          </div>
          <progress
            value={progress.summary.completion_percent}
            max={100}
            aria-label="Tỷ lệ hoàn thành mục tiêu"
          />
          <dl className="stage-counts">
            <div>
              <dt>Đang học</dt>
              <dd>{progress.summary.in_progress}</dd>
            </div>
            <div>
              <dt>Chưa bắt đầu</dt>
              <dd>{progress.summary.not_started}</dd>
            </div>
            <div>
              <dt>Quá ngày dự kiến</dt>
              <dd>{progress.summary.overdue}</dd>
            </div>
          </dl>
          <p className="muted">Theo cập nhật đến {stageDate(progress.as_of_date)}, giờ Việt Nam.</p>
          {progress.prior_completed_count > 0 && (
            <p className="stage-meta-note">
              Đã hoàn thành trước đó: {progress.prior_completed_count} mục tiêu ở các phiên bản
              trước.
            </p>
          )}
          {progress.suggested_mode && (
            <p className="stage-meta-note">
              Gợi ý điều chỉnh: <strong>{adaptationModeNames[progress.suggested_mode]}</strong>
            </p>
          )}
        </section>
      )}
      <ol className={'plan-list' + (progress ? ' plan-progress-list' : '')}>
        {typedPlan.items.map((item) => {
          const state = progress?.items.find((row) => row.item_id === item.id) as
            StageItemWithRequirement | undefined;
          const requirement = state?.goal_requirement ?? item.goal_requirement ?? null;
          const qualifyingCount = state?.qualifying_evidence_count ?? 0;
          const ready = requirement !== null && qualifyingCount >= requirement.min_evidence_count;
          return (
            <li className="list-row" key={item.id} aria-label={'Mục tiêu ' + item.sequence_no}>
              <span className="tile-icon">{item.sequence_no}</span>
              <div className="row-copy">
                <strong>{item.objective}</strong>
                <span>{skillNames[item.skill]}</span>
                {requirement && (
                  <div className="goal-readiness">
                    <span className={'pill ' + (ready ? 'positive' : 'pending')}>
                      {state
                        ? 'Bằng chứng: ' +
                          qualifyingCount +
                          '/' +
                          requirement.min_evidence_count +
                          ' (' +
                          attainmentRequirementLabel(requirement.required_attainment) +
                          ')'
                        : 'Yêu cầu: tối thiểu ' +
                          requirement.min_evidence_count +
                          ' bằng chứng (' +
                          attainmentRequirementLabel(requirement.required_attainment) +
                          ')'}
                    </span>
                    {state && (
                      <span className="muted">
                        {ready
                          ? 'Đủ điều kiện hoàn thành'
                          : 'Cần thêm ' +
                            (requirement.min_evidence_count - qualifyingCount) +
                            ' bằng chứng'}
                      </span>
                    )}
                  </div>
                )}
                {state && (
                  <div className="stage-state">
                    <span className={'pill ' + (state.status === 'completed' ? 'positive' : '')}>
                      {stageNames[state.status]}
                    </span>
                    {state.overdue && <span className="stage-overdue">Quá ngày dự kiến</span>}
                    {state.reason && <p className="stage-reason">{state.reason}</p>}
                    {state.updated_at && (
                      <small className="muted">
                        Cập nhật {fullDay(state.updated_at)} · {timeLabel(state.updated_at)}
                      </small>
                    )}
                  </div>
                )}
              </div>
              <div className="row-copy plan-target">
                {item.target_score !== null && (
                  <span>Điểm mục tiêu {targetScoreFormat.format(item.target_score)}/100</span>
                )}
                {item.target_date && <span>Ngày dự kiến {calendarDate(item.target_date)}</span>}
                {!item.target_date && <span>Chưa đặt ngày dự kiến</span>}
              </div>
              <div className="plan-goal-actions">
                {viewEvidence && (
                  <button
                    className="button secondary"
                    aria-label={'Xem bằng chứng · ' + item.objective}
                    onClick={() => viewEvidence(item.id)}
                  >
                    Xem bằng chứng
                  </button>
                )}
                {practiceHref?.(item) && (
                  <Link
                    className="button secondary"
                    aria-label={'Tự luyện AI · ' + item.objective}
                    to={practiceHref(item) ?? '/student/tu-luyen'}
                  >
                    Tự luyện AI
                  </Link>
                )}
                {vocabHref?.(item) && (
                  <Link
                    className="button secondary"
                    aria-label={'Sổ từ mục tiêu · ' + item.objective}
                    to={vocabHref(item) ?? '/student/tu-luyen?muc=so-tu'}
                  >
                    Sổ từ mục tiêu
                  </Link>
                )}
                {state && updateStage && (
                  <button
                    id={'stage-edit-' + state.item_id}
                    className="button secondary stage-edit"
                    onClick={() => updateStage(state)}
                  >
                    Cập nhật trạng thái
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
