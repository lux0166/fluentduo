import { Badge } from '../components/ui/badge';
import {
  buildPceSkillBars,
  buildPceSpiderModel,
  buildSpiderPolygon,
  CEFR_SCALE_ORDER,
  compactChipLabel,
  formatPceSkill,
  resolveEstimatedSkills,
  type PceCefrBand,
  type PceCoreSkill,
  type PceLearnerProfile,
  type PceStage6SkillDelta,
} from './pce-data';

const SVG_WIDTH = 380;
const SVG_HEIGHT = 284;
const CX = 190;
const CY = 142;
const RADIUS = 88;
const LABEL_RADIUS = 110;
const RINGS = [25, 50, 75, 100] as const;

function labelLayout(angle: number): {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
} {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const rawX = CX + cos * LABEL_RADIUS;
  const rawY = CY + sin * LABEL_RADIUS;

  let anchor: 'start' | 'middle' | 'end' = 'middle';
  let dx = 0;
  let dy = 0;

  if (cos > 0.22) {
    anchor = 'start';
    dx = 4;
  } else if (cos < -0.22) {
    anchor = 'end';
    dx = -4;
  }

  if (sin < -0.75) {
    dy = -8;
  } else if (sin > 0.72) {
    dy = 6;
  } else {
    dy = -2;
  }

  return {
    x: Math.round((rawX + dx) * 10) / 10,
    y: Math.round((rawY + dy) * 10) / 10,
    anchor,
  };
}

export function PceCompetencyVisualizer({
  profile,
  entryCefr,
  targetCefr,
  hideFootnote = false,
  compact = false,
  assessment = false,
  writingPending = false,
}: {
  profile: PceLearnerProfile | null;
  entryCefr: PceCefrBand;
  targetCefr: PceCefrBand;
  hideFootnote?: boolean | undefined;
  compact?: boolean | undefined;
  assessment?: boolean;
  writingPending?: boolean;
}) {
  const spider = buildPceSpiderModel(profile, entryCefr, targetCefr);
  const skillBars = buildPceSkillBars(profile, entryCefr, targetCefr);
  const estimatedSet = resolveEstimatedSkills(profile);
  const axisCount = spider.axes.length;
  const measuredCount =
    spider.mode === 'deep_7part'
      ? axisCount
      : spider.axes.filter((axis) => !estimatedSet.has(axis.id as PceCoreSkill)).length;
  const isPartialSkillsRadar = spider.mode === 'skills_4' && measuredCount < 3;

  const ringPolygons = RINGS.map((pct) => ({
    pct,
    poly: buildSpiderPolygon(
      Array.from({ length: axisCount }, () => pct),
      CX,
      CY,
      RADIUS,
    ),
  }));

  const outerPoints = ringPolygons[ringPolygons.length - 1]?.poly.points ?? [];
  const targetPoly = buildSpiderPolygon(
    spider.axes.map((a) => a.target),
    CX,
    CY,
    RADIUS,
  );
  const actualPoly = buildSpiderPolygon(
    spider.axes.map((a) => a.score),
    CX,
    CY,
    RADIUS,
  );

  const entryRank = Math.max(0, CEFR_SCALE_ORDER.indexOf(entryCefr));
  const targetRank = Math.max(entryRank, CEFR_SCALE_ORDER.indexOf(targetCefr));

  const formatScore = (id: string, score: number) =>
    assessment && (id === 'writing' || id === 'reading') ? score + '/100' : score + '%';
  const waiting = (id: string) => id === 'writing' && writingPending;
  const ariaLabel = `${spider.title}: ${spider.axes
    .map((a) =>
      spider.mode === 'skills_4' && estimatedSet.has(a.id as PceCoreSkill)
        ? `${a.shortLabel} ${waiting(a.id) ? 'chờ chấm' : 'chưa đo'}`
        : `${a.shortLabel} ${formatScore(a.id, a.score)}`,
    )
    .join(', ')}. Mục tiêu ${targetCefr} (${spider.targetScore}%).`;

  // Derive concise strength & priority micro-tags directly from real data
  const strongTags =
    spider.mode === 'deep_7part'
      ? spider.axes
          .filter((a) => a.state === 'mastered')
          .sort((a, b) => b.score - a.score)
          .slice(0, 3)
          .map((a) => `${a.shortLabel} ${a.score}%`)
      : (profile?.strengths ?? []).map(compactChipLabel).filter(Boolean).slice(0, 2);

  const priorityTags =
    spider.mode === 'deep_7part'
      ? spider.axes
          .filter((a) => a.state !== 'mastered')
          .sort((a, b) => a.score - b.score)
          .slice(0, 3)
          .map((a) => `${a.shortLabel} ${a.score}%`)
      : (profile?.priority_gaps ?? [])
          .map((g) => compactChipLabel(g.label))
          .filter(Boolean)
          .slice(0, 3);

  return (
    <div
      className="pce-viz-stage"
      data-compact={compact ? 'true' : undefined}
      data-testid="pce-competency-radar"
    >
      <div className="pce-radar-panel">
        <div className="pce-viz-head">
          <span className="pce-viz-title">{spider.title}</span>
          <div className="pce-viz-key" aria-hidden="true">
            <span className="pce-key-item">
              <span className="pce-key-line" data-kind="actual" />
              <span>Hiện tại</span>
            </span>
            <span className="pce-key-item">
              <span className="pce-key-line" data-kind="target" />
              <span>Mục tiêu {targetCefr}</span>
            </span>
          </div>
        </div>

        <svg
          className="pce-radar-svg"
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          role="img"
          aria-label={ariaLabel}
        >
          {ringPolygons.map(({ pct, poly }) => (
            <polygon
              key={pct}
              points={poly.polygonPoints}
              className="pce-radar-ring"
              data-outer={pct === 100 ? 'true' : 'false'}
            />
          ))}

          {outerPoints.map((pt, idx) => (
            <line
              key={spider.axes[idx]?.id ?? idx}
              x1={CX}
              y1={CY}
              x2={pt.x}
              y2={pt.y}
              className="pce-radar-spoke"
            />
          ))}

          <text x={CX + 4} y={CY - RADIUS * 0.5 + 3} className="pce-radar-tick">
            50
          </text>
          <text x={CX + 4} y={CY - RADIUS + 10} className="pce-radar-tick">
            100
          </text>

          <polygon points={targetPoly.polygonPoints} className="pce-radar-target" />
          {isPartialSkillsRadar ? (
            actualPoly.points.map((pt, idx) => {
              const axis = spider.axes[idx];
              if (!axis || estimatedSet.has(axis.id as PceCoreSkill)) return null;
              return (
                <line
                  key={`measured-${axis.id}`}
                  x1={CX}
                  y1={CY}
                  x2={pt.x}
                  y2={pt.y}
                  data-state={axis.state}
                  className="pce-radar-measured-spoke"
                />
              );
            })
          ) : (
            <polygon points={actualPoly.polygonPoints} className="pce-radar-actual" />
          )}

          {actualPoly.points.map((pt, idx) => {
            const axis = spider.axes[idx];
            if (!axis) return null;
            const unmeasuredAxis =
              spider.mode === 'skills_4' && estimatedSet.has(axis.id as PceCoreSkill);
            if (isPartialSkillsRadar && unmeasuredAxis) return null;
            return (
              <circle
                key={axis.id}
                cx={pt.x}
                cy={pt.y}
                r={isPartialSkillsRadar ? 5.25 : 4.25}
                data-state={unmeasuredAxis ? 'unmeasured' : axis.state}
                className="pce-radar-node"
              >
                <title>
                  {unmeasuredAxis
                    ? `${axis.fullLabel}: Chưa đo · GV xác nhận buổi 1`
                    : `${axis.fullLabel}: ${formatScore(axis.id, axis.score)}`}
                </title>
              </circle>
            );
          })}

          {outerPoints.map((pt, idx) => {
            const axis = spider.axes[idx];
            if (!axis) return null;
            const pos = labelLayout(pt.angle);
            const unmeasuredAxis =
              spider.mode === 'skills_4' && estimatedSet.has(axis.id as PceCoreSkill);
            const scoreLine = unmeasuredAxis
              ? waiting(axis.id)
                ? 'Chờ chấm'
                : 'Chưa đo'
              : axis.cefr
                ? `${formatScore(axis.id, axis.score)} · ${axis.cefr}`
                : `${formatScore(axis.id, axis.score)}`;
            return (
              <text
                key={`lbl-${axis.id}`}
                x={pos.x}
                y={pos.y}
                textAnchor={pos.anchor}
                className="pce-radar-label"
              >
                <tspan x={pos.x} dy="0">
                  {axis.shortLabel}
                </tspan>
                <tspan
                  x={pos.x}
                  dy="13"
                  className="pce-radar-score"
                  data-state={unmeasuredAxis ? 'unmeasured' : axis.state}
                >
                  {scoreLine}
                </tspan>
              </text>
            );
          })}
        </svg>
      </div>

      <div className="pce-telemetry-panel">
        <div
          className="pce-cefr-track"
          aria-label={`Lộ trình CEFR từ ${entryCefr} đến ${targetCefr}`}
        >
          <div className="pce-viz-head">
            <span className="pce-viz-title">Thang chuẩn CEFR</span>
            <span className="pce-cefr-delta">
              Ngưỡng {targetCefr} · {spider.targetScore}%
            </span>
          </div>
          <ol className="pce-cefr-steps">
            {CEFR_SCALE_ORDER.map((band, idx) => {
              const role =
                idx === entryRank
                  ? 'entry'
                  : idx === targetRank
                    ? 'target'
                    : idx > entryRank && idx < targetRank
                      ? 'bridge'
                      : idx < entryRank
                        ? 'passed'
                        : 'future';
              return (
                <li key={band} className="pce-cefr-step" data-role={role}>
                  <span className="pce-cefr-node">{band}</span>
                </li>
              );
            })}
          </ol>
        </div>

        <div
          className="pce-skill-bars"
          data-points={assessment || undefined}
          aria-label="Chỉ số 4 kỹ năng"
        >
          {skillBars.map((bar) =>
            bar.estimated ? (
              <div key={bar.skill} className="pce-bar-row" data-estimated="true">
                <div className="pce-bar-label">
                  <span className="pce-bar-name">{bar.label}</span>
                </div>
                <div className="pce-bar-track pce-bar-track-unmeasured" aria-hidden="true" />
                <span className="pce-bar-unmeasured">
                  {waiting(bar.skill) ? 'Chờ chấm' : 'Chưa đo · GV xác nhận buổi 1'}
                </span>
              </div>
            ) : (
              <div key={bar.skill} className="pce-bar-row">
                <div className="pce-bar-label">
                  <span className="pce-bar-name">{bar.label}</span>
                  {bar.cefr && <span className="pce-bar-cefr">{bar.cefr}</span>}
                </div>
                <div className="pce-bar-track">
                  <div
                    className="pce-bar-fill"
                    data-state={bar.state}
                    style={{ inlineSize: `${Math.max(4, bar.score)}%` }}
                  />
                  <span
                    className="pce-bar-target"
                    style={{ insetInlineStart: `${bar.target}%` }}
                    aria-hidden="true"
                  />
                </div>
                <span className="pce-bar-value" data-state={bar.state}>
                  {formatScore(bar.skill, bar.score)}
                </span>
              </div>
            ),
          )}
        </div>
        {!hideFootnote && skillBars.some((bar) => bar.estimated) && (
          <p className="pce-bar-footnote">
            Kỹ năng chưa đo trực tiếp trong bài đánh giá đầu vào sẽ được giáo viên xác nhận ở buổi
            học thử 1–1.
          </p>
        )}

        {(strongTags.length > 0 || priorityTags.length > 0) && (
          <dl className="pce-signal-strip">
            {strongTags.length > 0 && (
              <div className="pce-signal-row">
                <dt className="pce-signal-key">
                  <span className="pce-signal-dot" data-chip="strength" aria-hidden="true" />
                  <span>Điểm mạnh</span>
                </dt>
                <dd className="pce-signal-val">{strongTags.join(' · ')}</dd>
              </div>
            )}
            {priorityTags.length > 0 && (
              <div className="pce-signal-row">
                <dt className="pce-signal-key">
                  <span className="pce-signal-dot" data-chip="priority" aria-hidden="true" />
                  <span>Ưu tiên</span>
                </dt>
                <dd className="pce-signal-val">{priorityTags.join(' · ')}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </div>
  );
}

const ENTRY_EXIT_SKILL_ORDER: readonly PceCoreSkill[] = [
  'listening',
  'reading',
  'speaking',
  'writing',
];

export function PceEntryExitSpider({
  entryCefr,
  exitCefr,
  cefrGainSteps,
  entrySkillScores,
  exitSkillScores,
  skillDeltas,
  compact = false,
}: {
  entryCefr: PceCefrBand;
  exitCefr: PceCefrBand;
  cefrGainSteps?: number | undefined;
  entrySkillScores: Record<PceCoreSkill, number>;
  exitSkillScores: Record<PceCoreSkill, number>;
  skillDeltas?: Record<PceCoreSkill, PceStage6SkillDelta> | undefined;
  compact?: boolean | undefined;
}) {
  const axes = ENTRY_EXIT_SKILL_ORDER.map((skill) => {
    const entry = Math.max(
      0,
      Math.min(100, Math.round(skillDeltas?.[skill]?.entry ?? entrySkillScores[skill])),
    );
    const exit = Math.max(
      0,
      Math.min(100, Math.round(skillDeltas?.[skill]?.exit ?? exitSkillScores[skill])),
    );
    const delta = Math.round(skillDeltas?.[skill]?.delta ?? exit - entry);
    return {
      skill,
      label: formatPceSkill(skill),
      entry,
      exit,
      delta,
      improved: delta > 0,
    };
  });

  const ringPolygons = RINGS.map((pct) => ({
    pct,
    poly: buildSpiderPolygon(
      Array.from({ length: axes.length }, () => pct),
      CX,
      CY,
      RADIUS,
    ),
  }));
  const outerPoints = ringPolygons[ringPolygons.length - 1]?.poly.points ?? [];
  const entryPoly = buildSpiderPolygon(
    axes.map((a) => a.entry),
    CX,
    CY,
    RADIUS,
  );
  const exitPoly = buildSpiderPolygon(
    axes.map((a) => a.exit),
    CX,
    CY,
    RADIUS,
  );

  const entryRank = Math.max(0, CEFR_SCALE_ORDER.indexOf(entryCefr));
  const exitRank = Math.max(0, CEFR_SCALE_ORDER.indexOf(exitCefr));
  const computedGain = cefrGainSteps ?? exitRank - entryRank;

  const ariaLabel = `So sánh năng lực đầu vào ${entryCefr} và đầu ra ${exitCefr}: ${axes
    .map((a) => `${a.label} ${a.entry}% đến ${a.exit}%`)
    .join(', ')}.`;

  return (
    <div
      className="pce-viz-stage"
      data-compact={compact ? 'true' : undefined}
      data-testid="pce-entry-exit-spider"
    >
      <div className="pce-radar-panel">
        <div className="pce-viz-head">
          <span className="pce-viz-title">Đầu vào vs Đầu ra</span>
          <div className="pce-viz-key" aria-hidden="true">
            <span className="pce-key-item">
              <span className="pce-key-line" data-kind="entry" />
              <span>Đầu vào {entryCefr}</span>
            </span>
            <span className="pce-key-item">
              <span className="pce-key-line" data-kind="exit" />
              <span>Đầu ra {exitCefr}</span>
            </span>
          </div>
        </div>

        <svg
          className="pce-radar-svg"
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          role="img"
          aria-label={ariaLabel}
        >
          {ringPolygons.map(({ pct, poly }) => (
            <polygon
              key={pct}
              points={poly.polygonPoints}
              className="pce-radar-ring"
              data-outer={pct === 100 ? 'true' : 'false'}
            />
          ))}

          {outerPoints.map((pt, idx) => (
            <line
              key={axes[idx]?.skill ?? idx}
              x1={CX}
              y1={CY}
              x2={pt.x}
              y2={pt.y}
              className="pce-radar-spoke"
            />
          ))}

          <text x={CX + 4} y={CY - RADIUS * 0.5 + 3} className="pce-radar-tick">
            50
          </text>
          <text x={CX + 4} y={CY - RADIUS + 10} className="pce-radar-tick">
            100
          </text>

          <polygon points={entryPoly.polygonPoints} className="pce-radar-entry" />
          <polygon points={exitPoly.polygonPoints} className="pce-radar-exit" />

          {exitPoly.points.map((pt, idx) => {
            const axis = axes[idx];
            if (!axis) return null;
            return (
              <circle
                key={axis.skill}
                cx={pt.x}
                cy={pt.y}
                r={4.25}
                data-state={axis.improved ? 'mastered' : 'weak'}
                className="pce-radar-node"
              >
                <title>{`${axis.label}: ${axis.entry}% → ${axis.exit}%`}</title>
              </circle>
            );
          })}

          {outerPoints.map((pt, idx) => {
            const axis = axes[idx];
            if (!axis) return null;
            const pos = labelLayout(pt.angle);
            const deltaText = axis.delta >= 0 ? `+${axis.delta}%` : `${axis.delta}%`;
            return (
              <text
                key={`ee-lbl-${axis.skill}`}
                x={pos.x}
                y={pos.y}
                textAnchor={pos.anchor}
                className="pce-radar-label"
              >
                <tspan x={pos.x} dy="0">
                  {axis.label}
                </tspan>
                <tspan
                  x={pos.x}
                  dy="13"
                  className="pce-radar-score"
                  data-state={axis.improved ? 'mastered' : 'weak'}
                >
                  {`${axis.exit}% (${deltaText})`}
                </tspan>
              </text>
            );
          })}
        </svg>
      </div>

      <div className="pce-telemetry-panel">
        <div className="pce-cefr-track" aria-label={`Tiến bộ CEFR từ ${entryCefr} lên ${exitCefr}`}>
          <div className="pce-viz-head">
            <span className="pce-viz-title">Tiến bộ CEFR</span>
            <div className="pce-badge-row">
              <Badge variant="outline">
                {entryCefr} → {exitCefr}
              </Badge>
              {computedGain > 0 && <Badge variant="success">+{computedGain} bậc</Badge>}
            </div>
          </div>
          <ol className="pce-cefr-steps">
            {CEFR_SCALE_ORDER.map((band, idx) => {
              const role =
                idx === entryRank && idx === exitRank
                  ? 'target'
                  : idx === entryRank
                    ? 'entry'
                    : idx === exitRank
                      ? 'target'
                      : idx > entryRank && idx < exitRank
                        ? 'bridge'
                        : idx < entryRank
                          ? 'passed'
                          : 'future';
              return (
                <li key={band} className="pce-cefr-step" data-role={role}>
                  <span className="pce-cefr-node">{band}</span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="pce-skill-bars" aria-label="Biến thiên 4 kỹ năng">
          {axes.map((axis) => {
            const deltaText = axis.delta >= 0 ? `+${axis.delta}%` : `${axis.delta}%`;
            return (
              <div key={axis.skill} className="pce-delta-row">
                <span className="pce-bar-label">{axis.label}</span>
                <div className="pce-bar-track">
                  <div
                    className="pce-bar-fill"
                    data-state={axis.improved ? 'mastered' : 'in_progress'}
                    style={{ inlineSize: `${Math.max(4, axis.exit)}%` }}
                  />
                  <span
                    className="pce-bar-baseline"
                    style={{ insetInlineStart: `${axis.entry}%` }}
                    aria-hidden="true"
                  />
                </div>
                <span className="pce-delta-nums">
                  {axis.entry}% → {axis.exit}%
                </span>
                <Badge variant={axis.improved ? 'success' : 'secondary'}>{deltaText}</Badge>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
