import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

export const durations = [10, 20, 45] as const;

const goals = {
  communication: {
    label: 'Giao tiếp',
    stages: [
      ['Chào hỏi và làm quen', 'Bắt đầu bằng một lời chào và câu hỏi.'],
      ['Hỏi và đáp hằng ngày', 'Tập hỏi đường hoặc gọi món.'],
      ['Duy trì hội thoại', 'Đặt một câu hỏi tiếp nối.'],
    ],
    practice: {
      10: 'Tập một lời chào và hỏi người đối diện một câu.',
      20: 'Đóng vai gọi món, hỏi lại một chi tiết rồi đổi vai.',
      45: 'Luyện hai tình huống hằng ngày. Nghe lại câu trả lời của mình và thử hỏi theo cách khác.',
    },
  },
  career: {
    label: 'Nghề nghiệp',
    stages: [
      ['Tự giới thiệu', 'Soạn lời giới thiệu về vai trò của bạn.'],
      ['Tình huống công việc', 'Trình bày một việc bạn đã làm.'],
      ['Phỏng vấn', 'Trả lời câu hỏi về một dự án.'],
    ],
    practice: {
      10: 'Viết hai câu về vai trò của bạn rồi đọc thành tiếng.',
      20: 'Viết lời giới thiệu, nói thành tiếng và thử lại một câu bạn bị vấp.',
      45: 'Luyện phần giới thiệu và một câu hỏi phỏng vấn. Nghe lại câu trả lời rồi sửa đoạn còn thiếu rõ ràng.',
    },
  },
  exam: {
    label: 'Luyện thi',
    stages: [
      ['Làm quen dạng bài', 'Đọc đề và xác định yêu cầu chính.'],
      ['Luyện một kỹ năng', 'Tập tìm ý và dẫn chứng trong đoạn văn.'],
      ['Thử một bài ngắn', 'Làm câu hỏi mẫu rồi xem lại lỗi.'],
    ],
    practice: {
      10: 'Đọc đề mẫu, gạch chân yêu cầu và tìm câu chứa ý chính.',
      20: 'Đọc một đoạn ngắn, trả lời ba câu và tìm bằng chứng cho từng đáp án.',
      45: 'Làm một nhóm câu hỏi đọc có bấm giờ. Xem lại cách tìm bằng chứng và làm lại câu sai.',
    },
  },
  undecided: {
    label: 'Tôi chưa chắc',
    stages: [
      ['Chọn một tình huống', 'Nghĩ về lần gần nhất bạn cần tiếng Anh.'],
      ['Thử hai hoạt động', 'So sánh cảm giác khi đọc và khi nói.'],
      ['Chọn điều muốn luyện', 'Ghi lại tình huống bạn muốn làm tốt hơn.'],
    ],
    practice: {
      10: 'Viết một lý do muốn học và đọc thành tiếng một câu bạn hay cần dùng.',
      20: 'Thử giới thiệu bản thân rồi đọc một đoạn văn ngắn. Ghi lại phần bạn muốn luyện thêm.',
      45: 'Thử một việc giao tiếp và một việc liên quan đến công việc. So sánh phần bạn thấy khó và chọn điều cần luyện trước.',
    },
  },
} as const;

type Goal = keyof typeof goals;
type Duration = (typeof durations)[number];
type Draft = { goal: Goal; minutes: Duration };

const storageKey = 'fluentduo:journey-preview';
const defaultDraft: Draft = { goal: 'career', minutes: 20 };

function readDraft(): Draft {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    if (
      value &&
      typeof value === 'object' &&
      'goal' in value &&
      typeof value.goal === 'string' &&
      Object.hasOwn(goals, value.goal) &&
      'minutes' in value
    ) {
      const minutes = durations.find((duration) => duration === value.minutes);
      if (minutes !== undefined) return { goal: value.goal as Goal, minutes };
    }
  } catch {
    // Preview remains usable when session storage is blocked or malformed.
  }
  return defaultDraft;
}

function useRoadmapThread(goal: Goal) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const map = ref.current;
    if (!map) return;
    const thread = map.querySelector<SVGSVGElement>('.map-thread');
    const origin = map.querySelector<HTMLElement>('.map-origin-dot');
    const active = map.querySelector<HTMLOListElement>('#roadmap-stages');
    const reference = map.querySelector<HTMLOListElement>('#reference-stages');
    const activePath = thread?.querySelector<SVGPathElement>('.map-thread-active');
    const referencePath = thread?.querySelector<SVGPathElement>('.map-thread-reference');
    if (!thread || !origin || !active || !reference || !activePath || !referencePath) return;

    function positionThread() {
      if (!thread || !origin || !active || !reference || !activePath || !referencePath) return;
      const { clientWidth: width, clientHeight: height } = thread;
      if (!width || !height || !(origin.offsetParent instanceof HTMLElement)) return;

      const startX = origin.offsetWidth / 2;
      const startY = origin.offsetParent.offsetTop + origin.offsetTop + origin.offsetHeight / 2;
      const stem = width * 0.3;
      thread.setAttribute('viewBox', `0 0 ${width} ${height}`);

      for (const [list, path] of [
        [active, activePath],
        [reference, referencePath],
      ] as const) {
        if (!(list.offsetParent instanceof HTMLElement)) continue;
        const endY = list.offsetParent.offsetTop + list.offsetTop + 2;
        path.setAttribute(
          'd',
          `M${startX},${startY} H${stem} C${width * 0.67},${startY} ${width * 0.55},${endY} ${width},${endY}`,
        );
      }
    }

    positionThread();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', positionThread);
      return () => window.removeEventListener('resize', positionThread);
    }
    const observer = new ResizeObserver(positionThread);
    observer.observe(map);
    observer.observe(active);
    observer.observe(reference);
    return () => observer.disconnect();
  }, [goal]);

  return ref;
}

export function JourneyRoadmap() {
  const [draft, setDraft] = useState(readDraft);
  const [announcement, setAnnouncement] = useState('');
  const { goal, minutes } = draft;
  const active = goals[goal];
  const reference = goal === 'communication' ? goals.career : goals.communication;
  const ref = useRoadmapThread(goal);

  function update(next: Draft, reset = false) {
    setDraft(next);
    setAnnouncement(
      `${goals[next.goal].label}, ${next.minutes} phút. ${goals[next.goal].practice[next.minutes]}`,
    );
    try {
      if (reset) sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // React state still records the current selection.
    }
  }

  return (
    <section className="roadmap" id="lo-trinh" aria-labelledby="roadmap-title">
      <div className="shell">
        <div className="section-intro">
          <h2 className="section-title" id="roadmap-title">
            Cùng điểm xuất phát.
            <br /> Khác hành trình.
          </h2>
          <p>Đổi mục tiêu hoặc số phút tự học để xem bài luyện phù hợp với từng lựa chọn.</p>
        </div>
        <div className="roadmap-workbench">
          <div className="roadmap-controls">
            <fieldset>
              <legend>Mục tiêu học</legend>
              <div className="choices">
                {(Object.keys(goals) as Goal[]).map((option) => (
                  <label className="choice" key={option}>
                    <input
                      type="radio"
                      name="goal"
                      value={option}
                      checked={goal === option}
                      onChange={() => update({ goal: option, minutes })}
                    />
                    <span>{goals[option].label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Thời gian tự học mỗi ngày</legend>
              <div className="choices">
                {durations.map((option) => (
                  <label className="choice" key={option}>
                    <input
                      type="radio"
                      name="minutes"
                      value={option}
                      checked={minutes === option}
                      onChange={() => update({ goal, minutes: option })}
                    />
                    <span>{option} phút</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <button
              className="link-button reset-button"
              type="button"
              onClick={() => update(defaultDraft, true)}
            >
              Đặt lại <span aria-hidden="true">↺</span>
            </button>
          </div>
          <div className="roadmap-result">
            <p className="microcopy roadmap-disclosure" id="roadmap-note">
              Lộ trình minh họa. Kế hoạch chính thức cần đánh giá đầu vào và xác nhận của giáo viên.
            </p>
            <span className="visually-hidden" role="status">
              {announcement}
            </span>
            <div
              className="roadmap-map"
              ref={ref}
              role="group"
              aria-label="So sánh lộ trình minh họa"
              aria-describedby="roadmap-note"
            >
              <svg
                className="map-thread"
                viewBox="0 0 160 240"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path className="map-thread-reference" d="M10 124 H48 C100 124 92 180 160 180" />
                <path className="map-thread-active" d="M10 124 H48 C100 124 92 49 160 49" />
              </svg>
              <div className="map-origin">
                <span className="map-origin-dot" aria-hidden="true" />
                <span>Điểm xuất phát chung</span>
              </div>
              <div className="map-route map-route-active">
                <h3 id="active-route-label">
                  {active.label} <span>· Đang xem</span>
                </h3>
                <ol aria-labelledby="active-route-label" id="roadmap-stages">
                  {active.stages.map(([title, detail]) => (
                    <li key={title}>
                      <strong>{title}</strong>
                      <span>{detail}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="map-route map-route-reference">
                <h3 id="reference-route-label">
                  {reference.label} <span>· Để so sánh</span>
                </h3>
                <ol aria-labelledby="reference-route-label" id="reference-stages">
                  {reference.stages.map(([title]) => (
                    <li key={title}>{title}</li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="roadmap-practice">
              <div>
                <h3>Bài luyện trong {minutes} phút</h3>
                <p data-testid="journey-practice">{active.practice[minutes]}</p>
              </div>
              <Link className="journey-link" to="/dang-ky">
                Đăng ký đánh giá đầu vào <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
