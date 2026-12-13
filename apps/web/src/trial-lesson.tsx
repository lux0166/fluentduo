import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBook,
  IconBrandGoogle,
  IconCalendarEvent,
  IconClock,
  IconStarFilled,
  IconUsers,
} from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Output } from './api';
import {
  filterAndRankTrialCourses,
  isPlacementCefrLevel,
  type PlacementCefrLevel,
} from './curriculum-recommendation';
import { usePlatformPolicy } from './platform-policy';
import { PublicCatalogFooter, renderNoWrapOneOnOne } from './public-catalog';
import { PublicPage } from './public-page';
import { formatVnd } from './billing-types';
import {
  isTrialTrackId,
  TRIAL_TRACK_LABELS,
  TRIAL_TRACK_ORDER,
  type TrialTrackId,
} from './trial-lesson-data';
import { Empty, Field, LoadState } from './ui';
import './trial-lesson.css';

type PublicCourse = Output<'/api/v1/public/courses'>['items'][number];
type PublicTeacher = Output<'/api/v1/public/teachers'>['items'][number];

const CEFR_FILTER_OPTIONS: readonly { value: '' | PlacementCefrLevel; label: string }[] = [
  { value: '', label: 'Tất cả trình độ' },
  { value: 'A1', label: 'A1 · Cơ bản' },
  { value: 'A2', label: 'A2 · Sơ trung cấp' },
  { value: 'B1', label: 'B1 · Trung cấp' },
  { value: 'B2', label: 'B2 · Trung cao cấp' },
];

export function TrialLessonPage() {
  const [goalFilter, setGoalFilter] = useState<'' | TrialTrackId>('');
  const [cefrFilter, setCefrFilter] = useState<'' | PlacementCefrLevel>('');

  useEffect(() => {
    document.title = 'Học thử 1–1 miễn phí · FluentDuo';
    window.scrollTo(0, 0);
  }, []);

  const policyLoad = usePlatformPolicy();
  const policy = policyLoad.result.state === 'ready' ? policyLoad.result.data : undefined;

  const coursesLoad = useLoad('public-trial:courses', (signal) =>
    request<Output<'/api/v1/public/courses'>>('/public/courses?is_trial_eligible=true&limit=50', {
      signal,
    }),
  );

  const teachersLoad = useLoad('public-trial:teachers', (signal) =>
    request<Output<'/api/v1/public/teachers'>>('/public/teachers?limit=6', { signal }),
  );

  const courses: readonly PublicCourse[] = useMemo(
    () =>
      coursesLoad.result.state === 'ready' && Array.isArray(coursesLoad.result.data?.items)
        ? coursesLoad.result.data.items
        : [],
    [coursesLoad.result],
  );
  const teachers: readonly PublicTeacher[] = useMemo(
    () =>
      teachersLoad.result.state === 'ready' && Array.isArray(teachersLoad.result.data?.items)
        ? teachersLoad.result.data.items
        : [],
    [teachersLoad.result],
  );

  const displayedCourses = useMemo(
    () => filterAndRankTrialCourses(courses, { goalFilter, cefrFilter }),
    [courses, cefrFilter, goalFilter],
  );

  const registerHref = goalFilter ? `/dang-ky?goal=${goalFilter}` : '/dang-ky';

  return (
    <PublicPage
      id="trial-lesson-main"
      layout="trial-lesson"
      navigation="home"
      footer={<PublicCatalogFooter />}
    >
      <div className="trial-hero">
        <div className="trial-topbar">
          <Link className="journey-text-link" to="/">
            <IconArrowLeft size={16} aria-hidden="true" />
            Về trang giới thiệu
          </Link>
          <Link className="journey-text-link" to="/khoa-hoc">
            Xem toàn bộ khóa học
            <IconArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <h1 className="public-title">
          {renderNoWrapOneOnOne('Bắt đầu với 1 buổi học thử 1–1 cùng giáo viên')}
        </h1>
        <p className="trial-lead">
          {renderNoWrapOneOnOne(
            'Đăng ký tài khoản, hoàn thành bài đánh giá năng lực đầu vào trực tuyến và đặt 1 buổi học thử 1–1 miễn phí (0 ₫) cùng giáo viên.',
          )}
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link className="journey-button button-primary" to={registerHref}>
            Đăng ký nhận buổi học thử
            <IconArrowRight size={18} aria-hidden="true" />
          </Link>
          <a
            className="journey-button button-outline"
            href="/api/v1/auth/oauth/google/start?intent=signup&redirect_to=%2Fstudent%2Fbat-dau"
          >
            <IconBrandGoogle size={18} aria-hidden="true" />
            Đăng ký nhanh với Google
          </a>
        </div>
      </div>

      <section aria-labelledby="trial-steps-heading" className="trial-stage">
        <div className="trial-section-heading">
          <h2 id="trial-steps-heading">
            {renderNoWrapOneOnOne('Quy trình nhận buổi học thử 1–1')}
          </h2>
        </div>
        <ol className="trial-track-grid" aria-label="Các bước nhận buổi học thử">
          <li className="trial-track-card">
            <div className="grid gap-2">
              <div className="trial-track-meta">
                <span>Bước 1</span>
                <span>0 ₫</span>
              </div>
              <h3>Tạo tài khoản &amp; xác minh email</h3>
              <p>
                Đăng ký bằng email hoặc tài khoản Google. Chưa phát sinh học phí ở bước đăng ký.
              </p>
            </div>
          </li>
          <li className="trial-track-card">
            <div className="grid gap-2">
              <div className="trial-track-meta">
                <span>Bước 2</span>
                <span>Đánh giá đầu vào</span>
              </div>
              <h3>Làm bài kiểm tra năng lực trực tuyến</h3>
              <p>
                Chọn bài Kiểm tra năng lực đầu vào (30 câu + 2 bài Viết), Nghe – Đọc 7 phần (40 câu)
                hoặc bài kiểm tra nhanh để xác định trình độ CEFR ban đầu.
              </p>
            </div>
          </li>
          <li className="trial-track-card">
            <div className="grid gap-2">
              <div className="trial-track-meta">
                <span>Bước 3</span>
                <span>{renderNoWrapOneOnOne('1 buổi 1–1')}</span>
              </div>
              <h3>Đặt lịch buổi học thử với giáo viên</h3>
              <p>
                {policy
                  ? `Chọn giáo viên còn giờ trống (đặt trước tối thiểu ${policy.min_advance_booking_hours} giờ, tối đa ${policy.max_booking_days} ngày; hủy miễn phí trước ${policy.refund_notice_hours} giờ).`
                  : 'Chọn giáo viên đang mở lịch trống phù hợp với mục tiêu và thời gian học của bạn.'}
              </p>
            </div>
          </li>
        </ol>
      </section>

      <section aria-labelledby="trial-courses-heading" className="trial-stage">
        <div className="trial-section-heading">
          <h2 id="trial-courses-heading">
            {renderNoWrapOneOnOne('Các khóa học đang mở học thử 1–1')}
          </h2>
          <p>Lọc theo mục tiêu hoặc trình độ hiện tại để xem các chặng học phù hợp.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="trial-goal-filter" label="Mục tiêu học">
            <select
              id="trial-goal-filter"
              value={goalFilter}
              onChange={(event) => {
                const value = event.target.value;
                setGoalFilter(isTrialTrackId(value) ? value : '');
              }}
            >
              <option value="">Tất cả mục tiêu</option>
              {TRIAL_TRACK_ORDER.map((trackId) => (
                <option key={trackId} value={trackId}>
                  {TRIAL_TRACK_LABELS[trackId]}
                </option>
              ))}
            </select>
          </Field>
          <Field id="trial-cefr-filter" label="Trình độ hiện tại (tùy chọn)">
            <select
              id="trial-cefr-filter"
              value={cefrFilter}
              onChange={(event) => {
                const value = event.target.value;
                setCefrFilter(isPlacementCefrLevel(value) ? value : '');
              }}
            >
              {CEFR_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {coursesLoad.result.state === 'loading' ? (
          <LoadState />
        ) : coursesLoad.result.state === 'error' ? (
          <LoadState message={coursesLoad.result.message} retry={coursesLoad.reload} />
        ) : displayedCourses.length === 0 ? (
          <Empty>
            {courses.length === 0
              ? 'Hiện chưa có khóa học nào mở học thử công khai. Bạn vẫn có thể đăng ký tài khoản để được tư vấn và đánh giá đầu vào.'
              : 'Không có khóa học nào khớp bộ lọc hiện tại. Hãy đổi mục tiêu hoặc trình độ để xem các khóa học khác.'}
          </Empty>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {displayedCourses.map(({ course, matchReason }) => {
              const syllabus = course.syllabus_json ?? [];
              const durationMinutes =
                course.lesson_duration_minutes ?? policy?.standard_lesson_duration_minutes;
              return (
                <article key={course.id} className="trial-card">
                  <div className="grid gap-2">
                    <div className="trial-track-meta">
                      <span>
                        {course.cefr_from || course.cefr_to
                          ? `CEFR ${course.cefr_from ?? 'Pre-A1'} → ${course.cefr_to ?? 'C2'}`
                          : 'Theo đánh giá đầu vào'}
                      </span>
                      <span>
                        {course.price_vnd === 0 ? 'Miễn phí · 0 ₫' : formatVnd(course.price_vnd)}
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold text-foreground">
                      {renderNoWrapOneOnOne(course.title)}
                    </h3>
                    {course.description && (
                      <p className="text-sm text-muted-foreground">
                        {renderNoWrapOneOnOne(course.description)}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <IconBook size={14} aria-hidden="true" />
                        {course.package_units} buổi
                      </span>
                      {durationMinutes != null && (
                        <span className="inline-flex items-center gap-1">
                          <IconClock size={14} aria-hidden="true" />
                          {durationMinutes} phút/buổi
                        </span>
                      )}
                      {syllabus.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <IconCalendarEvent size={14} aria-hidden="true" />
                          {syllabus.length} chặng trong giáo trình
                        </span>
                      )}
                    </div>
                    {matchReason && (
                      <p className="text-xs font-medium text-foreground">{matchReason}</p>
                    )}
                    {syllabus.length > 0 && (
                      <ol className="m-0 grid list-none gap-1 border-t border-border pt-2 pl-0 text-xs text-muted-foreground">
                        {syllabus.slice(0, 3).map((mod, idx) => (
                          <li key={`${course.id}:mod:${idx}`}>
                            <strong className="font-medium text-foreground">
                              {renderNoWrapOneOnOne(mod.title)}
                            </strong>
                            {typeof mod.lessons_count === 'number' && mod.lessons_count > 0
                              ? ` (${mod.lessons_count} buổi)`
                              : ''}
                          </li>
                        ))}
                        {syllabus.length > 3 && (
                          <li>và {syllabus.length - 3} chặng tiếp theo trong chi tiết khóa học</li>
                        )}
                      </ol>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <Link className="journey-button button-primary" to={registerHref}>
                      Đăng ký học thử
                      <IconArrowRight size={16} aria-hidden="true" />
                    </Link>
                    <Link className="journey-text-link" to="/khoa-hoc">
                      Xem chi tiết
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="trial-teachers-heading" className="trial-stage">
        <div className="trial-section-heading">
          <h2 id="trial-teachers-heading">Đội ngũ giáo viên đang mở lịch</h2>
          <p>Chọn giáo viên để xem hồ sơ chi tiết và lịch trống sắp tới.</p>
        </div>

        {teachersLoad.result.state === 'loading' ? (
          <LoadState />
        ) : teachersLoad.result.state === 'error' ? (
          <LoadState message={teachersLoad.result.message} retry={teachersLoad.reload} />
        ) : teachers.length === 0 ? (
          <Empty>Hiện chưa có hồ sơ giáo viên công khai.</Empty>
        ) : (
          <div className={teachers.length <= 2 ? 'grid gap-4 md:grid-cols-2' : 'trial-track-grid'}>
            {teachers.map((teacher) => (
              <article key={teacher.id} className="trial-track-card">
                <div className="grid gap-2">
                  <div className="trial-track-meta">
                    <span className="inline-flex items-center gap-1">
                      <IconUsers size={14} aria-hidden="true" />
                      {teacher.experience_years} năm kinh nghiệm
                    </span>
                    {teacher.avg_rating != null && teacher.review_count > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <IconStarFilled size={13} aria-hidden="true" />
                        {teacher.avg_rating.toFixed(1)} ({teacher.review_count})
                      </span>
                    )}
                  </div>
                  <h3>{teacher.display_name}</h3>
                  {(teacher.headline || teacher.specialties) && (
                    <p>{teacher.headline ?? teacher.specialties}</p>
                  )}
                </div>
                <Link className="journey-text-link" to={`/giao-vien/${teacher.id}`}>
                  Xem hồ sơ &amp; giờ trống <span aria-hidden="true">→</span>
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>
    </PublicPage>
  );
}
