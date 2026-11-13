import { useLayoutEffect, useRef, useState } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconClipboardCheck,
  IconMap,
  IconNotebook,
  IconRefresh,
  IconRepeat,
  IconTarget,
  IconVideo,
} from '@tabler/icons-react';
import './learning-roadmap.css';
import { isMotionReduced, subscribeMotion } from './motion';

const stages = [
  {
    name: 'Đánh giá đầu vào',
    icon: IconClipboardCheck,
    title: 'Đánh giá trình độ trước khi học',
    points: [
      'Giáo viên ghi nhận kết quả nghe, nói, đọc và viết.',
      'Bạn xem những kỹ năng đã vững và phần cần luyện trong hồ sơ năng lực.',
    ],
  },
  {
    name: 'Mục tiêu học',
    icon: IconTarget,
    title: 'Nói rõ mục tiêu và thời gian học',
    points: [
      'Cho biết bạn cần tiếng Anh cho công việc, giao tiếp hay kỳ thi.',
      'Trao đổi với giáo viên về thời gian có thể dành cho buổi học và bài tập.',
    ],
  },
  {
    name: 'Lên lộ trình',
    icon: IconMap,
    title: 'Nhận lộ trình từ giáo viên',
    points: [
      'Giáo viên chọn kỹ năng, nội dung và bài tập dựa trên kết quả đầu vào và mục tiêu của bạn.',
      'Bạn xem mục tiêu cần đạt và thứ tự các nội dung sẽ học.',
    ],
  },
  {
    name: 'Học 1–1',
    icon: IconVideo,
    title: 'Đặt lịch và học 1–1',
    points: [
      'Chọn giáo viên đang nhận lịch và giờ học còn trống.',
      'Học trực tuyến trong 60 phút, luyện nội dung đã đề ra trong lộ trình.',
    ],
  },
  {
    name: 'Bài tập và nhận xét',
    icon: IconNotebook,
    title: 'Làm bài và nhận góp ý',
    points: [
      'Nộp bài tập được giao giữa các buổi học.',
      'Xem điểm và nhận xét để biết lỗi cần sửa.',
    ],
  },
  {
    name: 'Đánh giá lại',
    icon: IconRefresh,
    title: 'Điều chỉnh sau khi đánh giá',
    points: ['Giáo viên xem bài làm và kết quả học để quyết định nội dung tiếp theo.'],
  },
] as const;

type Decision = 'unreviewed' | 'continue' | 'practice';
type RoadmapController = {
  goToStage: (index: number, animate: boolean) => void;
  setProgress: (progress: number) => void;
};

function StageContent({
  selected,
  decision,
  onDecision,
}: {
  selected: number;
  decision: Decision;
  onDecision: (decision: Decision) => void;
}) {
  const stage = stages[selected] ?? stages[0];
  return (
    <>
      <ul className="fd-method-points">
        {stage.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      {selected === 5 && (
        <>
          <div className="fd-decision" role="group" aria-label="Các hướng học sau đánh giá">
            <button
              type="button"
              aria-pressed={decision === 'continue'}
              onClick={() => onDecision('continue')}
            >
              Khi đã đạt mục tiêu
            </button>
            <button
              type="button"
              aria-pressed={decision === 'practice'}
              onClick={() => onDecision('practice')}
            >
              Khi cần luyện thêm
            </button>
          </div>
          <p className="fd-branch-message" role="status">
            {decision === 'practice'
              ? 'Bạn luyện lại phần chưa vững với bài tập và nội dung được điều chỉnh.'
              : decision === 'continue'
                ? 'Bạn học nội dung tiếp theo. Kết quả đã đạt được giữ lại để theo dõi tiến bộ.'
                : ''}
          </p>
        </>
      )}
    </>
  );
}

export function LearningRoadmap() {
  const mapRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const contextFrame = useRef(0);
  const contextTarget = useRef<number | null>(null);
  const controller = useRef<RoadmapController>({ goToStage: () => {}, setProgress: () => {} });
  const [selected, setSelected] = useState(0);
  const [decision, setDecision] = useState<Decision>('unreviewed');
  const stage = stages[selected] ?? stages[0];
  const extraPractice = decision === 'practice';

  function showContext() {
    cancelAnimationFrame(contextFrame.current);
    contextFrame.current = requestAnimationFrame(() => {
      if (!matchMedia('(max-width: 660px)').matches) return;
      const detail = detailRef.current;
      const node = mapRef.current?.querySelector<HTMLElement>('[data-node][aria-pressed="true"]');
      if (!detail || !node) return;
      if (contextTarget.current !== null && Number(node.dataset.node) !== contextTarget.current)
        return;
      contextTarget.current = null;
      const needed = detail.getBoundingClientRect().bottom - innerHeight + 16;
      const available = node.getBoundingClientRect().top - 108;
      if (needed > 0 && available > 0)
        scrollBy({ top: Math.min(needed, available), behavior: 'instant' });
    });
  }

  function chooseStage(index: number, animate: boolean) {
    contextTarget.current = index;
    controller.current.goToStage(index, animate);
    showContext();
  }

  useLayoutEffect(() => {
    if (contextTarget.current === selected) showContext();
  }, [selected]);

  useLayoutEffect(() => {
    const map = mapRef.current;
    const range = rangeRef.current;
    if (!map || !range) return;
    const track = map.querySelector<SVGPathElement>('.fd-track');
    const travel = map.querySelector<SVGPathElement>('.fd-travel');
    const loop = map.querySelector<SVGPathElement>('.fd-loop');
    const dot = map.querySelector<SVGCircleElement>('.fd-traveller');
    const branch = map.querySelector<HTMLButtonElement>('.fd-branch');
    const nodes = [...map.querySelectorAll<HTMLButtonElement>('[data-node]')];
    if (!track || !travel || !loop || !dot || !branch) return;
    let progress = 0;
    let stops = [0, 0.18, 0.4, 0.6, 0.8, 1];
    let length = 0;
    let animation = 0;
    let target = 0;
    let focusedTarget: number | null = null;
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    const nearest = (value: number) =>
      stops.reduce(
        (best, stop, index) =>
          Math.abs(stop - value) < Math.abs((stops[best] ?? 0) - value) ? index : best,
        0,
      );

    function paint() {
      if (!length || !track || !travel || !dot || !range) return;
      travel.style.strokeDasharray = String(length);
      travel.style.strokeDashoffset = String(length * (1 - progress));
      const point = track.getPointAtLength(length * progress);
      dot.setAttribute('cx', String(point.x));
      dot.setAttribute('cy', String(point.y));
      const index = focusedTarget ?? nearest(progress);
      setSelected(index);
      range.value = String(Math.round(progress * 1000));
      range.setAttribute(
        'aria-valuetext',
        `${index + 1} / 6 · ${stages[index]?.name ?? stages[0].name}`,
      );
    }

    function go(value: number, animate: boolean, index: number | null = null) {
      cancelAnimationFrame(animation);
      target = clamp(value);
      focusedTarget = index;
      if (!animate || isMotionReduced()) {
        progress = target;
        paint();
        focusedTarget = null;
        return;
      }
      focusedTarget = index ?? nearest(target);
      setSelected(focusedTarget);
      const from = progress;
      const started = performance.now();
      const tick = (now: number) => {
        const fraction = Math.min(1, (now - started) / 260);
        progress = from + (target - from) * (1 - Math.pow(1 - fraction, 3));
        paint();
        if (fraction < 1) animation = requestAnimationFrame(tick);
        else focusedTarget = null;
      };
      animation = requestAnimationFrame(tick);
    }

    function layout() {
      if (!map || !track || !travel || !loop || !branch) return;
      const requestedStage = focusedTarget;
      cancelAnimationFrame(animation);
      focusedTarget = null;
      // Keep the same position between milestones when the map changes shape.
      const leg = Math.min(4, stops.findIndex((stop) => stop > progress) - 1);
      const oldLeg = leg < 0 ? 4 : leg;
      const legStart = stops[oldLeg] ?? 0;
      const fraction = (progress - legStart) / ((stops[oldLeg + 1] ?? 1) - legStart);
      const width = map.clientWidth;
      const height = map.clientHeight;
      if (!width || !height) return;
      const narrow = width < 450;
      const coordinates = narrow
        ? ([
            [0.16, 0.13],
            [0.5, 0.13],
            [0.84, 0.13],
            [0.84, 0.5],
            [0.5, 0.5],
            [0.16, 0.5],
          ] as const)
        : ([
            [0.13, 0.19],
            [0.49, 0.12],
            [0.83, 0.34],
            [0.7, 0.64],
            [0.28, 0.56],
            [0.43, 0.88],
          ] as const);
      const points = coordinates.map(([x, y]) => ({ x: x * width, y: y * height }));
      const segments: string[] = [];
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        if (!a || !b) continue;
        let c1, c2;
        if (narrow) {
          c1 = { x: a.x + (b.x - a.x) * 0.5, y: a.y };
          c2 = { x: b.x, y: b.y - (b.y - a.y) * 0.5 };
        } else if (i === 0) {
          c1 = { x: a.x + width * 0.15, y: a.y };
          c2 = { x: b.x - width * 0.12, y: b.y };
        } else if (i === 1) {
          c1 = { x: width * 0.76, y: a.y - height * 0.08 };
          c2 = { x: width * 0.96, y: b.y - height * 0.17 };
        } else if (i === 2) {
          c1 = { x: width * 0.97, y: a.y + height * 0.1 };
          c2 = { x: b.x + width * 0.2, y: b.y };
        } else if (i === 3) {
          c1 = { x: a.x - width * 0.13, y: a.y + height * 0.11 };
          c2 = { x: b.x + width * 0.18, y: b.y };
        } else {
          c1 = { x: a.x - width * 0.22, y: a.y + height * 0.05 };
          c2 = { x: b.x - width * 0.34, y: b.y };
        }
        segments.push(`M ${a.x} ${a.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`);
      }
      const path =
        segments[0] +
        segments
          .slice(1)
          .map((d) => d.replace(/^M [^C]+C/, ' C'))
          .join('');
      track.setAttribute('d', path);
      travel.setAttribute('d', path);
      length = track.getTotalLength();
      const meter = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      let running = 0;
      stops = [0];
      segments.forEach((segment) => {
        meter.setAttribute('d', segment);
        running += meter.getTotalLength();
        stops.push(Math.min(1, running / length));
      });
      const newLegStart = stops[oldLeg] ?? 0;
      progress =
        requestedStage === null
          ? clamp(newLegStart + fraction * ((stops[oldLeg + 1] ?? 1) - newLegStart))
          : (stops[requestedStage] ?? 0);
      target = progress;
      nodes.forEach((node, i) => {
        const point = points[i];
        if (!point) return;
        node.style.left = point.x + 'px';
        node.style.top = point.y + 'px';
      });
      const final = points[5];
      const b = { x: width * (narrow ? 0.5 : 0.85), y: height * (narrow ? 0.84 : 0.87) };
      const back = points[2];
      if (!final || !back) return;
      branch.style.left = b.x + 'px';
      branch.style.top = b.y + 'px';
      loop.setAttribute(
        'd',
        `M ${final.x} ${final.y} Q ${(final.x + b.x) / 2} ${height * 0.98} ${b.x} ${b.y} C ${width * 0.98} ${b.y} ${width * 0.98} ${back.y} ${back.x} ${back.y}`,
      );
      paint();
    }

    controller.current = {
      goToStage: (index, animate) => go(stops[index] ?? 0, animate, index),
      setProgress: (value) => go(value, false),
    };
    function wheel(event: WheelEvent) {
      if (
        event.ctrlKey ||
        Math.abs(event.deltaY) < 2 ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
      )
        return;
      const pixels =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (map?.clientHeight ?? 1) : 1);
      go(progress + pixels * 0.001, false);
    }
    function motionChange() {
      if (isMotionReduced()) go(target, false);
    }
    const observer = new ResizeObserver(layout);
    observer.observe(map);
    map.addEventListener('wheel', wheel, { passive: true });
    const unsubscribe = subscribeMotion(motionChange);
    layout();
    return () => {
      cancelAnimationFrame(contextFrame.current);
      cancelAnimationFrame(animation);
      observer.disconnect();
      map.removeEventListener('wheel', wheel);
      unsubscribe();
      controller.current = { goToStage: () => {}, setProgress: () => {} };
    };
  }, []);

  return (
    <section
      id="lo-trinh"
      className="lp-section lp-roadmap"
      aria-labelledby="plan-title"
      tabIndex={-1}
    >
      <div className="lp-wrap wrap">
        <div className="fd-intro" data-reveal>
          <div>
            <p className="fd-eyebrow">Học tiếng Anh 1–1</p>
            <h2 id="plan-title">Cách học tại FluentDuo</h2>
          </div>
          <p className="fd-count">
            Bước <strong>{selected + 1} / 6</strong>
          </p>
        </div>
        <div className="fd-stage">
          <div className="fd-map-column">
            <div
              ref={mapRef}
              className="fd-map"
              role="group"
              aria-label="Sáu bước học và nhánh luyện thêm"
            >
              <svg aria-hidden="true">
                <path className="fd-track" />
                <path className="fd-travel" />
                <path className={'fd-loop' + (extraPractice ? ' is-on' : '')} />
                <circle className="fd-traveller" r="6" />
              </svg>
              {stages.map(({ name, icon: Icon }, index) => (
                <button
                  type="button"
                  key={name}
                  className={'fd-node' + (index < selected ? ' is-past' : '')}
                  data-node={index}
                  aria-pressed={selected === index}
                  aria-controls="fd-roadmap-detail"
                  onClick={(event) => chooseStage(index, event.detail !== 0)}
                >
                  <span className="fd-node-number" aria-hidden="true">
                    0{index + 1}
                  </span>
                  <span className="fd-node-disc">
                    <Icon aria-hidden="true" />
                  </span>
                  <span className="fd-node-label">{name}</span>
                </button>
              ))}
              <button
                type="button"
                className="fd-node fd-branch"
                aria-pressed={extraPractice}
                aria-controls="fd-roadmap-detail"
                onClick={() => {
                  setDecision(extraPractice ? 'unreviewed' : 'practice');
                  chooseStage(5, false);
                }}
              >
                <span className="fd-node-disc">
                  <IconRepeat aria-hidden="true" />
                </span>
                <span className="fd-node-label">Luyện thêm</span>
              </button>
            </div>
            <div className="fd-map-controls">
              <button
                type="button"
                className="fd-arrow"
                aria-label="Mốc trước"
                disabled={selected === 0}
                onClick={(event) => chooseStage(Math.max(0, selected - 1), event.detail !== 0)}
              >
                <IconArrowLeft aria-hidden="true" />
              </button>
              <div className="fd-range-wrap">
                <label htmlFor="fd-roadmap-position">
                  <span>Các bước học</span>
                  <span>
                    {String(selected + 1).padStart(2, '0')} · {stage.name}
                  </span>
                </label>
                <input
                  ref={rangeRef}
                  id="fd-roadmap-position"
                  className="fd-range"
                  type="range"
                  min="0"
                  max="1000"
                  defaultValue="0"
                  aria-label="Vị trí trong các bước học"
                  onInput={(event) => {
                    controller.current.setProgress(Number(event.currentTarget.value) / 1000);
                    showContext();
                  }}
                />
              </div>
              <button
                type="button"
                className="fd-arrow"
                aria-label="Mốc tiếp"
                disabled={selected === 5}
                onClick={(event) => chooseStage(Math.min(5, selected + 1), event.detail !== 0)}
              >
                <IconArrowRight aria-hidden="true" />
              </button>
            </div>
          </div>
          <div
            ref={detailRef}
            id="fd-roadmap-detail"
            className="fd-detail"
            role="region"
            aria-labelledby="fd-detail-title"
          >
            <div aria-live="polite" aria-atomic="true">
              <p className="fd-detail-kicker">
                Bước {selected + 1} · {stage.name}
              </p>
              <h3 id="fd-detail-title">{stage.title}</h3>
            </div>
            <div className="fd-detail-content">
              <StageContent selected={selected} decision={decision} onDecision={setDecision} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
