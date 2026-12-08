import { IconTrendingUp } from '@tabler/icons-react';
import type { Output } from './api';
import { skillNames } from './assessment-data';
import { Empty } from './ui';

type StudySummary = Output<'/api/v1/ai-practice/study-summary'>;
export type SkillProgressItem = StudySummary['skill_progress'][number];

function formatDeltaLabel(
  delta: number | null,
  unitLabel: string | null,
): { text: string; tone: 'positive' | 'neutral' | 'negative' } | null {
  if (delta === null) return null;
  const suffix = unitLabel ? ` ${unitLabel}` : '';
  if (delta > 0) return { text: `+${delta}${suffix}`, tone: 'positive' };
  if (delta < 0) return { text: `${delta}${suffix}`, tone: 'negative' };
  return { text: `Giữ nguyên (0${suffix})`, tone: 'neutral' };
}

export function PracticeProgressChart({ skills }: { skills: readonly SkillProgressItem[] }) {
  return (
    <section
      className="panel practice-jump-target"
      id="practice-progress"
      tabIndex={-1}
      aria-label="Tiến bộ tự luyện 4 kỹ năng"
      data-testid="practice-progress-chart"
    >
      <div className="panel-heading">
        <div>
          <p className="text-[13px] leading-[16px] font-medium text-muted-foreground">
            Theo dõi theo thời gian
          </p>
          <h2>Tiến bộ 4 kỹ năng</h2>
        </div>
        <span className="pill">
          <IconTrendingUp size={16} aria-hidden="true" />
          <span>Điểm tự luyện AI</span>
        </span>
      </div>

      {skills.length === 0 ? (
        <Empty>Chưa có dữ liệu tiến bộ cho hồ sơ học này.</Empty>
      ) : (
        <div className="skill-progress-grid">
          {skills.map((item) => {
            const deltaInfo = formatDeltaLabel(item.delta, item.unit_label);
            const width = 220;
            const height = 72;
            const padX = 12;
            const padY = 12;
            const innerW = width - padX * 2;
            const innerH = height - padY * 2;

            const coords = item.points.map((pt, idx) => {
              const x =
                item.points.length <= 1
                  ? width / 2
                  : padX + (idx / (item.points.length - 1)) * innerW;
              const y = padY + (1 - Math.max(0, Math.min(100, pt.normalized_score)) / 100) * innerH;
              return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, pt };
            });

            const baselineY =
              item.baseline_normalized !== null
                ? Math.round(
                    (padY +
                      (1 - Math.max(0, Math.min(100, item.baseline_normalized)) / 100) * innerH) *
                      10,
                  ) / 10
                : null;

            const baselineMatchesScale =
              item.scale_max !== null &&
              item.scale_max > 0 &&
              (item.latest_practice_score === null ||
                (item.baseline_score !== null &&
                  item.baseline_score <= item.scale_max &&
                  (item.baseline_normalized === null ||
                    Math.abs(
                      (item.baseline_score / item.scale_max) * 100 - item.baseline_normalized,
                    ) <= 2)));

            const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');

            return (
              <article key={item.skill} className="skill-progress-card">
                <div className="practice-weakness-top">
                  <strong>{skillNames[item.skill]}</strong>
                  {deltaInfo ? (
                    <span className={`practice-delta-badge ${deltaInfo.tone}`}>
                      {deltaInfo.text}
                    </span>
                  ) : (
                    <span className="pill">{item.completed_attempts_count} lượt</span>
                  )}
                </div>

                <div className="skill-score-meta">
                  <span>
                    Đầu vào:{' '}
                    {item.baseline_score !== null
                      ? `${item.baseline_score}${baselineMatchesScale ? '/' + item.scale_max : ''}`
                      : 'Chờ GV xác nhận buổi 1'}
                  </span>
                  <span>
                    Gần nhất:{' '}
                    {item.latest_practice_score !== null
                      ? `${item.latest_practice_score}${item.scale_max ? '/' + item.scale_max : ''} ${item.unit_label ?? ''}`
                      : 'Chưa luyện'}
                  </span>
                </div>

                {coords.length === 0 ? (
                  <p className="muted" style={{ margin: 0, fontSize: 'var(--fd-text-sm)' }}>
                    Chưa có lượt chấm AI cho kỹ năng {skillNames[item.skill]}.
                  </p>
                ) : (
                  <figure style={{ margin: 0 }}>
                    <svg
                      role="img"
                      aria-label={`Biểu đồ xu hướng điểm tự luyện kỹ năng ${skillNames[item.skill]} qua ${coords.length} lượt`}
                      viewBox={`0 0 ${width} ${height}`}
                      className="skill-sparkline"
                    >
                      <line
                        x1={padX}
                        y1={height - padY}
                        x2={width - padX}
                        y2={height - padY}
                        className="sparkline-axis"
                      />
                      {baselineY !== null && (
                        <line
                          x1={padX}
                          y1={baselineY}
                          x2={width - padX}
                          y2={baselineY}
                          className="sparkline-baseline"
                        />
                      )}
                      {coords.length > 1 && (
                        <polyline points={polylinePoints} className="sparkline-line" />
                      )}
                      {coords.map((c, idx) => (
                        <circle
                          key={`${c.pt.date}-${idx}`}
                          cx={c.x}
                          cy={c.y}
                          r={4}
                          className="sparkline-dot"
                        >
                          <title>{`${c.pt.date}: ${c.pt.score} ${c.pt.unit_label}`}</title>
                        </circle>
                      ))}
                    </svg>
                    <figcaption className="muted" style={{ fontSize: 'var(--fd-text-xs)' }}>
                      {coords.length} lượt gần nhất ({coords[0]?.pt.date} →{' '}
                      {coords[coords.length - 1]?.pt.date})
                    </figcaption>
                  </figure>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
