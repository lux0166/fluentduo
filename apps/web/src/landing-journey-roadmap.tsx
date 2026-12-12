import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { request, useLoad } from './api';
import type { Output } from './api';
import { formatVnd } from './billing-types';

type PublicCourse = Output<'/api/v1/public/courses'>['items'][number];

const storageKey = 'fluentduo:journey-course-id';

function readStoredCourseId(): string {
  try {
    return sessionStorage.getItem(storageKey) ?? '';
  } catch {
    return '';
  }
}

function useRoadmapThread(activeId: string, hasComparison: boolean) {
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
    if (!thread || !origin || !active || !activePath) return;

    function positionThread() {
      if (!thread || !origin || !active || !activePath) return;
      const { clientWidth: width, clientHeight: height } = thread;
      if (!width || !height || !(origin.offsetParent instanceof HTMLElement)) return;

      const startX = origin.offsetWidth / 2;
      const startY = origin.offsetParent.offsetTop + origin.offsetTop + origin.offsetHeight / 2;
      const stem = width * 0.3;
      thread.setAttribute('viewBox', `0 0 ${width} ${height}`);

      const pairs: Array<readonly [HTMLOListElement, SVGPathElement]> = [[active, activePath]];
      if (reference && referencePath) {
        pairs.push([reference, referencePath]);
      }

      for (const [list, path] of pairs) {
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
    if (reference) observer.observe(reference);
    return () => observer.disconnect();
  }, [activeId, hasComparison]);

  return ref;
}

export function JourneyRoadmap() {
  const [selectedId, setSelectedId] = useState(readStoredCourseId);
  const [announcement, setAnnouncement] = useState('');

  const coursesLoad = useLoad('landing:public-courses', (signal) =>
    request<Output<'/api/v1/public/courses'>>('/public/courses?limit=8', { signal }),
  );

  const courses: readonly PublicCourse[] = useMemo(
    () =>
      coursesLoad.result.state === 'ready' && Array.isArray(coursesLoad.result.data?.items)
        ? coursesLoad.result.data.items
        : [],
    [coursesLoad.result],
  );

  const active = useMemo(() => {
    if (!courses.length) return undefined;
    return courses.find((course) => course.id === selectedId) ?? courses[0];
  }, [courses, selectedId]);

  const reference = useMemo(() => {
    if (!active || courses.length < 2) return undefined;
    return courses.find((course) => course.id !== active.id);
  }, [active, courses]);

  const ref = useRoadmapThread(active?.id ?? '', Boolean(reference));

  function chooseCourse(course: PublicCourse, reset = false) {
    setSelectedId(course.id);
    setAnnouncement(
      `${course.title}. ${course.package_units} buổi, ${course.price_vnd === 0 ? 'miễn phí' : formatVnd(course.price_vnd)}.`,
    );
    try {
      if (reset) sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, course.id);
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
          <p>Chọn một khóa học để xem cấu trúc các chặng, phạm vi CEFR và số buổi.</p>
        </div>

        {coursesLoad.result.state === 'loading' ? (
          <div className="roadmap-workbench" role="status" aria-live="polite">
            <div className="roadmap-result">
              <p className="microcopy">Đang tải danh sách khóa học…</p>
            </div>
          </div>
        ) : coursesLoad.result.state === 'error' ? (
          <div className="roadmap-workbench" role="alert">
            <div className="roadmap-result">
              <p className="microcopy">
                Chưa tải được danh sách khóa học công khai. Bạn có thể thử tải lại hoặc đăng ký đánh
                giá đầu vào ngay.
              </p>
              <div className="roadmap-practice">
                <button
                  type="button"
                  className="journey-button button-outline"
                  onClick={coursesLoad.reload}
                >
                  Thử tải lại danh sách khóa học
                </button>
                <Link className="journey-link" to="/dang-ky">
                  Đăng ký đánh giá đầu vào <span aria-hidden="true">→</span>
                </Link>
              </div>
            </div>
          </div>
        ) : !active ? (
          <div className="roadmap-workbench">
            <div className="roadmap-result">
              <p className="microcopy">
                Danh sách khóa học công khai đang được cập nhật. Bạn có thể đăng ký đánh giá đầu vào
                để giáo viên thiết kế lộ trình 1–1 theo mục tiêu của mình.
              </p>
              <div className="roadmap-practice">
                <div>
                  <h3>Bắt đầu từ đánh giá năng lực</h3>
                  <p>Kết quả đánh giá đầu vào là căn cứ để giáo viên công bố lộ trình học.</p>
                </div>
                <Link className="journey-link" to="/dang-ky">
                  Đăng ký đánh giá đầu vào <span aria-hidden="true">→</span>
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="roadmap-workbench">
            <div className="roadmap-controls">
              <fieldset>
                <legend>Khóa học đang mở</legend>
                <div className="choices">
                  {courses.map((course) => (
                    <label className="choice" key={course.id}>
                      <input
                        type="radio"
                        name="course"
                        value={course.id}
                        checked={active.id === course.id}
                        onChange={() => chooseCourse(course)}
                      />
                      <span>{course.title}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {courses[0] && active.id !== courses[0].id && (
                <button
                  className="link-button reset-button"
                  type="button"
                  onClick={() => {
                    if (courses[0]) chooseCourse(courses[0], true);
                  }}
                >
                  Đặt lại <span aria-hidden="true">↺</span>
                </button>
              )}
            </div>
            <div className="roadmap-result">
              <p className="microcopy roadmap-disclosure" id="roadmap-note">
                Kế hoạch học chính thức của riêng bạn sẽ được xác nhận sau đánh giá đầu vào.
              </p>
              <span className="visually-hidden" role="status">
                {announcement}
              </span>
              <div
                className="roadmap-map"
                ref={ref}
                role="group"
                aria-label="So sánh cấu trúc khóa học"
                aria-describedby="roadmap-note"
              >
                <svg
                  className="map-thread"
                  viewBox="0 0 160 240"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {reference && (
                    <path
                      className="map-thread-reference"
                      d="M10 124 H48 C100 124 92 180 160 180"
                    />
                  )}
                  <path className="map-thread-active" d="M10 124 H48 C100 124 92 49 160 49" />
                </svg>
                <div className="map-origin">
                  <span className="map-origin-dot" aria-hidden="true" />
                  <span>
                    {active.cefr_from || active.cefr_to
                      ? `${active.cefr_from ?? 'Pre-A1'} → ${active.cefr_to ?? 'C2'}`
                      : 'Đánh giá đầu vào'}
                  </span>
                </div>
                {(() => {
                  const activeStages =
                    active.syllabus_json && active.syllabus_json.length > 0
                      ? active.syllabus_json.slice(0, 4)
                      : [
                          {
                            title: active.title,
                            description:
                              active.description ??
                              `${active.package_units} buổi học trực tuyến 1–1 cùng giáo viên.`,
                          },
                        ];
                  const activeCols = Math.max(1, Math.min(activeStages.length, 4));
                  const referenceStages = reference
                    ? reference.syllabus_json && reference.syllabus_json.length > 0
                      ? reference.syllabus_json.slice(0, 4)
                      : [{ title: reference.title }]
                    : [];
                  const referenceCols = Math.max(1, Math.min(referenceStages.length, 4));
                  return (
                    <>
                      <div className="map-route map-route-active">
                        <h3 id="active-route-label">
                          {active.title} <span>· Đang xem</span>
                        </h3>
                        <ol
                          aria-labelledby="active-route-label"
                          id="roadmap-stages"
                          style={{ '--stage-cols': String(activeCols) } as CSSProperties}
                        >
                          {activeStages.map((stage, idx) => (
                            <li key={`${active.id}:stage:${idx}`}>
                              <strong>{stage.title}</strong>
                              <span>
                                {stage.description ??
                                  (typeof stage.lessons_count === 'number' &&
                                  stage.lessons_count > 0
                                    ? `${stage.lessons_count} buổi học 1–1`
                                    : `${active.package_units} buổi học 1–1`)}
                              </span>
                            </li>
                          ))}
                        </ol>
                      </div>
                      {reference && (
                        <div className="map-route map-route-reference">
                          <h3 id="reference-route-label">
                            {reference.title} <span>· Để so sánh</span>
                          </h3>
                          <ol
                            aria-labelledby="reference-route-label"
                            id="reference-stages"
                            style={{ '--stage-cols': String(referenceCols) } as CSSProperties}
                          >
                            {referenceStages.map((stage, idx) => (
                              <li key={`${reference.id}:ref:${idx}`}>{stage.title}</li>
                            ))}
                          </ol>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="roadmap-practice">
                <div>
                  <h3>
                    {active.package_units} buổi
                    {active.lesson_duration_minutes
                      ? ` · ${active.lesson_duration_minutes} phút/buổi`
                      : ''}{' '}
                    · {active.price_vnd === 0 ? 'Miễn phí (0 ₫)' : formatVnd(active.price_vnd)}
                  </h3>
                  <p data-testid="journey-practice">
                    {active.description ??
                      'Khóa học trực tuyến 1 kèm 1 có lộ trình, nhận xét sau buổi và hệ thống bài tập theo từng mục tiêu.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <Link className="journey-link" to="/khoa-hoc">
                    Xem danh mục khóa học <span aria-hidden="true">→</span>
                  </Link>
                  <Link className="journey-link" to="/dang-ky">
                    Đăng ký đánh giá đầu vào <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
