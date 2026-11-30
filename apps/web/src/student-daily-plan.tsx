import { Link } from 'react-router';
import {
  IconCheck,
  IconChevronRight,
  IconCircleCheck,
  IconFlame,
  IconRefresh,
  IconTargetArrow,
} from '@tabler/icons-react';
import { ApiError, request, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { skillNames } from './assessment-data';
import './ai-practice.css';

type StudySummary = Output<'/api/v1/ai-practice/study-summary'>;

const DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

const PHASE_LABELS: Record<StudySummary['roadmap']['phase'], string> = {
  awaiting_diagnostic: 'Bước 1: Đánh giá đầu vào',
  awaiting_plan: 'Bước 2: Chờ lộ trình',
  active_plan: 'Đang theo lộ trình',
  reassessment_due: 'Đến mốc tái đánh giá',
  plan_completed: 'Đã hoàn thành lộ trình',
  paused: 'Hồ sơ tạm dừng',
  closed: 'Hồ sơ đã kết thúc',
};

export function StudentDailyPlan({
  enrollment,
  summaryLoad,
}: {
  enrollment: Enrollment;
  summaryLoad?: ReturnType<typeof useLoad<StudySummary | null>> | undefined;
}) {
  if (summaryLoad) {
    return <StudentDailyPlanContent result={summaryLoad.result} reload={summaryLoad.reload} />;
  }
  return <StudentDailyPlanFetcher enrollment={enrollment} />;
}

function StudentDailyPlanFetcher({ enrollment }: { enrollment: Enrollment }) {
  const { result, reload } = useLoad(
    `daily-plan:${enrollment.id}:${enrollment.status}:${enrollment.onboarding_status}`,
    async (signal) => {
      try {
        return await request<StudySummary>(
          `/ai-practice/study-summary?enrollment_id=${encodeURIComponent(enrollment.id)}`,
          { signal },
        );
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
          return null;
        }
        throw error;
      }
    },
  );

  return <StudentDailyPlanContent result={result} reload={reload} />;
}

function StudentDailyPlanContent({
  result,
  reload,
}: {
  result: ReturnType<typeof useLoad<StudySummary | null>>['result'];
  reload: () => void;
}) {
  if (result.state === 'loading') {
    return (
      <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
        Đang tổng hợp kế hoạch học hôm nay…
      </p>
    );
  }

  if (result.state === 'error') {
    return (
      <div className="daily-plan-fallback">
        <span className="muted">Chưa tải được kế hoạch tự học hàng ngày.</span>
        <button type="button" className="button secondary" onClick={reload}>
          <IconRefresh size={16} aria-hidden="true" />
          <span>Tải lại kế hoạch học</span>
        </button>
      </div>
    );
  }

  const summary = result.data;
  if (
    !summary ||
    !summary.streak ||
    !summary.weekly_goal ||
    !summary.roadmap ||
    !summary.daily_plan ||
    !summary.vocab_deck
  ) {
    return null;
  }

  const { streak, weekly_goal: weekly, roadmap, daily_plan: daily, vocab_deck: vocab } = summary;

  return (
    <div className="study-loop-wrap" data-testid="student-daily-plan">
      <div className="study-loop-strip">
        <div className="study-loop-metric">
          <span className="study-loop-metric-label">
            <IconFlame size={16} aria-hidden="true" />
            <span>Chuỗi học tập</span>
          </span>
          <strong>
            {streak.current_streak_days} ngày liên tiếp
            {streak.studied_today
              ? ' · Hôm nay đã học'
              : streak.current_streak_days > 0
                ? ' · Ôn hôm nay để giữ chuỗi'
                : ''}
          </strong>
        </div>

        <div className="study-loop-metric">
          <span className="study-loop-metric-label">
            <IconTargetArrow size={16} aria-hidden="true" />
            <span>
              Mục tiêu tuần: {weekly.active_days}/{weekly.target_days} ngày
              {weekly.goal_met ? ' (Đã đạt)' : ''}
            </span>
          </span>
          <div className="weekly-dots" aria-label="Tiến độ học từ Thứ Hai đến Chủ Nhật">
            {weekly.days.map((day, idx) => (
              <span
                key={day.date}
                className={
                  'weekly-dot' +
                  (day.active ? ' active' : '') +
                  (day.is_today ? ' today' : '') +
                  (day.is_future ? ' future' : '')
                }
                title={`${DAY_LABELS[idx] ?? ''} (${day.date}): ${day.activity_count} hoạt động`}
              >
                {DAY_LABELS[idx]}
              </span>
            ))}
          </div>
        </div>
      </div>

      {roadmap.total_goals > 0 && (
        <div className="study-roadmap-focus">
          <div className="study-roadmap-head">
            <span className="pill">{PHASE_LABELS[roadmap.phase]}</span>
            <span className="muted">
              Lộ trình đạt {roadmap.completed_goals}/{roadmap.total_goals} mục tiêu (
              {roadmap.completion_percent}%)
            </span>
          </div>
          {roadmap.focus_goal && (
            <p className="muted" style={{ margin: '6px 0 0' }}>
              Trọng tâm hiện tại ({skillNames[roadmap.focus_goal.skill]}):{' '}
              <strong>{roadmap.focus_goal.objective}</strong>
            </p>
          )}
        </div>
      )}

      {daily.steps.length > 0 ? (
        <div className="daily-step-section">
          <div className="daily-step-header">
            <strong>
              Kế hoạch hôm nay ({daily.completed_steps}/{daily.total_steps} bước · khoảng{' '}
              {daily.estimated_total_minutes} phút)
            </strong>
            {vocab.due_count > 0 && (
              <span className="pill pending">{vocab.due_count} thẻ từ đến hạn</span>
            )}
          </div>
          <div className="daily-step-list">
            {daily.steps.map((step) => {
              const done = step.status === 'completed';
              return (
                <Link key={step.step_id} className="list-row daily-step-row" to={step.action_href}>
                  <span className="tile-icon">
                    {done ? (
                      <IconCircleCheck size={21} aria-hidden="true" />
                    ) : (
                      <IconCheck size={21} aria-hidden="true" />
                    )}
                  </span>
                  <span className="row-copy">
                    <strong>{step.title}</strong>
                    <span>
                      {step.detail} · ~{step.estimated_minutes} phút
                    </span>
                  </span>
                  <span className={'pill ' + (done ? 'positive' : 'pending')}>
                    {done ? 'Đã xong' : 'Làm ngay'}
                  </span>
                  <IconChevronRight size={18} aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </div>
      ) : (
        <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
          {roadmap.phase === 'closed' || roadmap.phase === 'paused'
            ? PHASE_LABELS[roadmap.phase] + '. Bạn vẫn có thể xem lại ghi chép và tiến độ đã lưu.'
            : vocab.due_count > 0
              ? `Bạn có ${vocab.due_count} thẻ từ đến hạn trong Sổ từ.`
              : 'Hôm nay chưa có nhiệm vụ tồn đọng. Bạn có thể ôn Sổ từ hoặc xem trước lộ trình.'}
        </p>
      )}
    </div>
  );
}
