import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import {
  IconArrowLeft,
  IconArrowRight,
  IconAward,
  IconBook,
  IconCalendarEvent,
  IconChevronDown,
  IconCircleCheck,
  IconClock,
  IconPlayerPlay,
  IconShieldCheck,
  IconStar,
  IconStarFilled,
  IconUsers,
  IconVideo,
  IconWorld,
} from '@tabler/icons-react';
import { request, safeHttpsUrl, useLoad } from './api';
import type { Output } from './api';
import { getUserInitials } from './components/shell/user-initials';
import {
  buildSevenDayScheduleColumns,
  computeReviewStarHistogram,
  describeTeacherSpecialty,
  extractTeacherSpecialtyTags,
  resolveTeacherYoutubeEmbedUrl,
  sortTeachersForDiscovery,
  type TeacherDiscoverySort,
} from './components/teacher-avatar';
import {
  getPublicTeacherAvailabilityPreview,
  getPublicTeacherReviews,
  groupPreviewSlotsByDay,
  type GroupedPreviewDay,
  type PublicTeacherReviewItem,
} from './classroom-booking-api';
import { onboardingPolicies } from './copy';
import {
  calendarDate,
  fullDayInTimezone,
  getUserTimezone,
  midnightInTimezone,
  timeLabelInTimezone,
  timeRangeInTimezone,
  timezoneDisplayLabel,
} from './dates';
import { PublicPage } from './public-page';
import { vnd } from './setup-forms';
import {
  normalizeTeacherCertifications,
  type NormalizedTeacherCertification,
} from './teacher-certifications';
import { Empty, Field, LoadState } from './ui';
import './public-catalog.css';

export { groupPreviewSlotsByDay, type GroupedPreviewDay };
export { normalizeTeacherCertifications, type NormalizedTeacherCertification };

function StarRatingRow({ rating, size = 14 }: { rating: number; size?: number }) {
  const rounded = Math.round(Math.max(0, Math.min(5, rating)));
  return (
    <span className="inline-flex items-center gap-0.5 text-[var(--lp-action)]" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((star) =>
        star <= rounded ? (
          <IconStarFilled key={star} size={size} />
        ) : (
          <IconStar key={star} size={size} stroke={1.75} />
        ),
      )}
    </span>
  );
}

type PublicCourse = Output<'/api/v1/public/courses'>['items'][number];
type PublicTeacher = Output<'/api/v1/public/teachers'>['items'][number];

const ONE_ON_ONE_TOKEN_RE = /(\b1[\u2013\u2014-]1\b)/g;

export function renderNoWrapOneOnOne(text: string): ReactNode {
  if (!ONE_ON_ONE_TOKEN_RE.test(text)) {
    ONE_ON_ONE_TOKEN_RE.lastIndex = 0;
    return text;
  }
  ONE_ON_ONE_TOKEN_RE.lastIndex = 0;
  const parts = text.split(ONE_ON_ONE_TOKEN_RE);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={idx} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

export function isFreeTrialCourse(
  course: Pick<PublicCourse, 'code' | 'price_vnd' | 'is_trial_eligible'>,
): boolean {
  return course.is_trial_eligible && course.price_vnd === 0;
}

export function courseTrialBadgeLabel(
  course: Pick<PublicCourse, 'code' | 'price_vnd' | 'is_trial_eligible'>,
): string | null {
  if (!course.is_trial_eligible) return null;
  return isFreeTrialCourse(course) ? 'Học thử miễn phí' : 'Có học thử 1 buổi';
}

export function buildTrialBookingHref(teacherId?: string, slotStartsAt?: string): string {
  const params = new URLSearchParams();
  if (teacherId?.trim()) params.set('teacher', teacherId.trim());
  if (slotStartsAt?.trim()) params.set('slot', slotStartsAt.trim());
  const qs = params.toString();
  return qs ? `/hoc-thu?${qs}` : '/hoc-thu';
}

const CEFR_OPTIONS = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

const LANGUAGE_LABELS: Record<string, string> = {
  vi: 'Tiếng Việt',
  en: 'Tiếng Anh',
  ja: 'Tiếng Nhật',
  ko: 'Tiếng Hàn',
  zh: 'Tiếng Trung',
  fr: 'Tiếng Pháp',
};

function languageLabel(code: string) {
  return LANGUAGE_LABELS[code.toLowerCase()] ?? code.toUpperCase();
}

function initialsOf(name: string) {
  return getUserInitials(name, 'GV');
}

export function PublicCatalogFooter() {
  return (
    <footer className="shell public-catalog-footer">
      <span>© {new Date().getFullYear()} FluentDuo · Tiếng Anh trực tuyến 1 kèm 1</span>
      <nav aria-label="Liên kết danh mục và pháp lý">
        <Link to="/hoc-thu">Học thử</Link>
        <Link to="/khoa-hoc">Khóa học</Link>
        <Link to="/giao-vien">Giáo viên</Link>
        <Link to="/tra-cuu-chung-chi">Tra cứu chứng chỉ</Link>
        <Link to="/dieu-khoan">Điều khoản sử dụng</Link>
        <Link to="/chinh-sach-bao-mat">Chính sách bảo mật</Link>
        <Link to="/chinh-sach-hoan-huy">Chính sách hoàn hủy</Link>
        <a href="/photo-credits.html">Nguồn ảnh và giấy phép</a>
        <Link to="/dang-ky">Đăng ký học</Link>
        <Link to="/tro-thanh-giao-vien">Trở thành giáo viên</Link>
      </nav>
    </footer>
  );
}

export function PublicCoursesPage() {
  const [q, setQ] = useState('');
  const [cefr, setCefr] = useState('');
  const [trialOnly, setTrialOnly] = useState(false);

  useEffect(() => {
    document.title = 'Danh mục khóa học · FluentDuo';
    window.scrollTo(0, 0);
  }, []);

  const params = new URLSearchParams({ limit: '50' });
  if (q.trim()) params.set('q', q.trim());
  if (cefr) params.set('cefr', cefr);
  if (trialOnly) params.set('is_trial_eligible', 'true');

  const loaded = useLoad(`public-courses:${params.toString()}`, (signal) =>
    request<Output<'/api/v1/public/courses'>>(`/public/courses?${params.toString()}`, { signal }),
  );

  const items: PublicCourse[] = loaded.result.state === 'ready' ? loaded.result.data.items : [];

  return (
    <PublicPage
      id="public-courses-main"
      layout="catalog-layout"
      navigation="home"
      footer={<PublicCatalogFooter />}
    >
      <div className="catalog-hero">
        <div className="catalog-hero-copy">
          <Link className="journey-text-link" to="/">
            <IconArrowLeft size={16} aria-hidden="true" />
            Về trang giới thiệu
          </Link>
          <h1 className="public-title">Khóa học tiếng Anh 1 kèm 1</h1>
          <p className="catalog-lead">
            Chọn lộ trình theo trình độ CEFR, thời lượng buổi học và mục tiêu thực tế của bạn. Đăng
            ký tư vấn chưa phát sinh học phí.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link className="journey-button button-primary" to="/dang-ky">
            Đăng ký học
            <IconArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link className="journey-button button-outline" to="/hoc-thu">
            Học thử ngay
            <IconArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <section className="catalog-filters" aria-label="Bộ lọc khóa học">
        <Field id="public-course-search" label="Tìm khóa học">
          <input
            id="public-course-search"
            type="search"
            placeholder="IELTS, giao tiếp, nghề nghiệp…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <Field id="public-course-cefr" label="Trình độ CEFR">
          <select id="public-course-cefr" value={cefr} onChange={(e) => setCefr(e.target.value)}>
            <option value="">Tất cả trình độ</option>
            {CEFR_OPTIONS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </Field>
        <label className="catalog-checkbox" htmlFor="public-course-trial-filter">
          <input
            id="public-course-trial-filter"
            type="checkbox"
            checked={trialOnly}
            onChange={(e) => setTrialOnly(e.target.checked)}
          />
          <span>Chỉ xem gói học thử</span>
        </label>
      </section>

      {loaded.result.state !== 'ready' ? (
        <LoadState
          {...(loaded.result.state === 'error' && {
            message: loaded.result.message,
            retry: loaded.reload,
          })}
        />
      ) : items.length === 0 ? (
        <Empty>Chưa có khóa học phù hợp với bộ lọc hiện tại.</Empty>
      ) : (
        <div className="catalog-grid">
          {items.map((course) => {
            const safeCover = safeHttpsUrl(course.cover_image_url);
            return (
              <article key={course.id} className="catalog-card">
                <div className="flex flex-col gap-3">
                  {safeCover && (
                    <img
                      src={safeCover.href}
                      alt={course.title}
                      className="catalog-cover"
                      loading="lazy"
                    />
                  )}
                  <div className="catalog-badges">
                    <span className="catalog-badge">{course.code}</span>
                    {(course.cefr_from || course.cefr_to) && (
                      <span className="catalog-badge">
                        {course.cefr_from ?? 'Pre-A1'} – {course.cefr_to ?? 'C2'}
                      </span>
                    )}
                    {course.is_trial_eligible && (
                      <span className="catalog-badge catalog-badge-accent">
                        {courseTrialBadgeLabel(course)}
                      </span>
                    )}
                  </div>
                  <h2 className="catalog-card-title">{renderNoWrapOneOnOne(course.title)}</h2>
                  <p className="text-sm text-[var(--lp-text-muted)]">
                    {renderNoWrapOneOnOne(
                      course.description || 'Lộ trình học 1 kèm 1 cùng giáo viên.',
                    )}
                  </p>
                  <div className="catalog-meta">
                    <span className="inline-flex items-center gap-1">
                      <IconBook size={15} aria-hidden="true" />
                      {course.package_units} buổi
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <IconClock size={15} aria-hidden="true" />
                      {course.lesson_duration_minutes} phút / buổi
                    </span>
                    {course.credit_validity_days && (
                      <span>Hạn dùng {course.credit_validity_days} ngày</span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--lp-text-muted)]">
                    Đầu vào: {onboardingPolicies[course.onboarding_policy]}
                  </p>
                  {course.syllabus_json.length > 0 && (
                    <div className="catalog-syllabus">
                      <strong>Nội dung chính</strong>
                      <ul className="catalog-syllabus-list">
                        {course.syllabus_json.slice(0, 4).map((mod, idx) => (
                          <li key={idx}>
                            {renderNoWrapOneOnOne(mod.title)}
                            {mod.lessons_count ? ` (${mod.lessons_count} buổi)` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="flex flex-col gap-3 pt-2">
                  <div className="catalog-price">{vnd.format(course.price_vnd)}</div>
                  <div className="catalog-actions">
                    {isFreeTrialCourse(course) ? (
                      <Link className="journey-button button-primary" to="/hoc-thu">
                        Học thử ngay
                        <IconArrowRight size={18} aria-hidden="true" />
                      </Link>
                    ) : (
                      <>
                        <Link className="journey-button button-primary" to="/dang-ky">
                          Đăng ký học
                          <IconArrowRight size={18} aria-hidden="true" />
                        </Link>
                        {course.is_trial_eligible && (
                          <Link className="journey-button button-outline" to="/hoc-thu">
                            Học thử ngay
                            <IconArrowRight size={18} aria-hidden="true" />
                          </Link>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </PublicPage>
  );
}

export function PublicTeachersPage() {
  const [q, setQ] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [language, setLanguage] = useState('');
  const [minRating, setMinRating] = useState('');
  const [sortBy, setSortBy] = useState<TeacherDiscoverySort>('default');
  const [activeTeacherId, setActiveTeacherId] = useState('');
  const [selectedPreviewDay, setSelectedPreviewDay] = useState('');
  const viewerTimezone = getUserTimezone();

  useEffect(() => {
    document.title = 'Đội ngũ giáo viên · FluentDuo';
    window.scrollTo(0, 0);
  }, []);

  const params = new URLSearchParams({ limit: '50' });
  if (q.trim()) params.set('q', q.trim());
  if (specialty.trim()) params.set('specialty', specialty.trim());
  if (language) params.set('language', language);
  if (minRating) params.set('min_rating', minRating);

  const loaded = useLoad(`public-teachers:${params.toString()}`, (signal) =>
    request<Output<'/api/v1/public/teachers'>>(`/public/teachers?${params.toString()}`, {
      signal,
    }),
  );

  const rawItems: PublicTeacher[] = useMemo(
    () => (loaded.result.state === 'ready' ? loaded.result.data.items : []),
    [loaded.result],
  );
  const items = useMemo(() => sortTeachersForDiscovery(rawItems, sortBy), [rawItems, sortBy]);

  const activeTeacher = items.find((teacher) => teacher.id === activeTeacherId) ?? items[0] ?? null;

  useEffect(() => {
    if (!activeTeacher) return;
    if (activeTeacher.id !== activeTeacherId) {
      setActiveTeacherId(activeTeacher.id);
    }
    setSelectedPreviewDay('');
  }, [activeTeacher, activeTeacherId]);

  const previewLoad = useLoad(
    activeTeacher ? `public-catalog-preview:${activeTeacher.id}` : 'public-catalog-preview:none',
    async (signal) => {
      if (!activeTeacher) return null;
      try {
        return await getPublicTeacherAvailabilityPreview(activeTeacher.id, 7, undefined, signal);
      } catch (caught) {
        if (signal.aborted) throw caught;
        return null;
      }
    },
    { retainOnReload: true },
  );

  const previewData = previewLoad.result.state === 'ready' ? previewLoad.result.data : null;
  const previewDays = useMemo(
    () => (previewData ? groupPreviewSlotsByDay(previewData.slots, viewerTimezone) : []),
    [previewData, viewerTimezone],
  );
  const activePreviewDay =
    previewDays.find((day) => day.dayKey === selectedPreviewDay) ?? previewDays[0] ?? null;
  const activeEmbedUrl = resolveTeacherYoutubeEmbedUrl(activeTeacher?.intro_video_url);
  const activeCertifications = activeTeacher
    ? normalizeTeacherCertifications(activeTeacher.certifications)
    : [];

  return (
    <PublicPage
      id="public-teachers-main"
      layout="catalog-layout"
      navigation="home"
      footer={<PublicCatalogFooter />}
    >
      <div className="catalog-hero">
        <div className="catalog-hero-copy">
          <Link className="journey-text-link" to="/">
            <IconArrowLeft size={16} aria-hidden="true" />
            Về trang giới thiệu
          </Link>
          <h1 className="public-title">Đội ngũ giáo viên FluentDuo</h1>
          <p className="catalog-lead">
            So sánh chuyên môn, chứng chỉ, kinh nghiệm và xem trước khung giờ rảnh của từng giáo
            viên trước khi đặt buổi học thử 1–1 miễn phí.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link className="journey-button button-primary" to="/dang-ky">
            Đăng ký học
            <IconArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link className="journey-button button-outline" to="/hoc-thu">
            Học thử ngay
            <IconArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <section className="catalog-filters" aria-label="Bộ lọc giáo viên">
        <Field id="public-teacher-search" label="Tìm giáo viên">
          <input
            id="public-teacher-search"
            type="search"
            placeholder="Tên hoặc mô tả…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </Field>
        <Field id="public-teacher-specialty" label="Chuyên môn">
          <input
            id="public-teacher-specialty"
            type="text"
            placeholder="IELTS, Business, Phát âm…"
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
          />
        </Field>
        <Field id="public-teacher-language" label="Ngôn ngữ giảng dạy">
          <select
            id="public-teacher-language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            <option value="">Tất cả ngôn ngữ</option>
            <option value="vi">Tiếng Việt</option>
            <option value="en">Tiếng Anh</option>
          </select>
        </Field>
        <Field id="public-teacher-rating" label="Đánh giá tối thiểu">
          <select
            id="public-teacher-rating"
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="4.5">Từ 4.5 ★</option>
            <option value="4">Từ 4.0 ★</option>
          </select>
        </Field>
        <Field id="public-teacher-sort" label="Sắp xếp">
          <select
            id="public-teacher-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as TeacherDiscoverySort)}
          >
            <option value="default">Mặc định</option>
            <option value="experience">Kinh nghiệm cao nhất</option>
            <option value="rating">Đánh giá cao nhất</option>
          </select>
        </Field>
      </section>

      {loaded.result.state !== 'ready' ? (
        <LoadState
          {...(loaded.result.state === 'error' && {
            message: loaded.result.message,
            retry: loaded.reload,
          })}
        />
      ) : items.length === 0 ? (
        <Empty>Chưa có giáo viên nào phù hợp với bộ lọc hiện tại.</Empty>
      ) : (
        <div className="teacher-discovery-layout">
          <div className="teacher-discovery-list">
            {items.map((teacher) => {
              const isActive = teacher.id === activeTeacher?.id;
              const certs = normalizeTeacherCertifications(teacher.certifications).slice(0, 2);
              const specTags = extractTeacherSpecialtyTags(teacher.specialties, 3);
              return (
                <article
                  key={teacher.id}
                  data-testid={`public-teacher-card-${teacher.id}`}
                  className={`teacher-discovery-card${isActive ? ' is-active' : ''}`}
                  onMouseEnter={() => setActiveTeacherId(teacher.id)}
                  onFocus={() => setActiveTeacherId(teacher.id)}
                >
                  <div>
                    {teacher.avatar_url ? (
                      <img
                        src={teacher.avatar_url}
                        alt={teacher.display_name}
                        className="teacher-discovery-photo"
                        loading="lazy"
                      />
                    ) : (
                      <span className="teacher-discovery-photo-fallback" aria-hidden="true">
                        {initialsOf(teacher.display_name)}
                      </span>
                    )}
                  </div>

                  <div className="flex min-w-0 flex-col gap-2">
                    <div className="flex flex-col gap-0.5">
                      <h2 className="catalog-card-title">
                        <Link className="catalog-card-title-link" to={`/giao-vien/${teacher.id}`}>
                          {teacher.display_name}
                        </Link>
                      </h2>
                      {teacher.headline && (
                        <p className="text-sm font-semibold text-[var(--lp-action)]">
                          {teacher.headline}
                        </p>
                      )}
                    </div>

                    <div className="catalog-badges">
                      <span className="catalog-badge">
                        <IconUsers size={13} aria-hidden="true" />
                        {teacher.experience_years} năm kinh nghiệm
                      </span>
                      {teacher.languages.map((lang) => (
                        <span key={lang} className="catalog-badge">
                          {languageLabel(lang)}
                        </span>
                      ))}
                      {certs.map((cert) => (
                        <span key={`${cert.title}-${cert.issuer ?? ''}`} className="catalog-badge">
                          <IconAward size={13} aria-hidden="true" />
                          {cert.title}
                        </span>
                      ))}
                    </div>

                    {specTags.length > 0 && (
                      <p className="text-xs font-medium text-[var(--lp-text)]">
                        Chuyên môn: {specTags.join(' · ')}
                      </p>
                    )}

                    <p className="line-clamp-2 text-sm text-[var(--lp-text-muted)]">
                      {teacher.bio || 'Giáo viên hướng dẫn lộ trình tiếng Anh 1 kèm 1.'}
                    </p>
                  </div>

                  <div className="teacher-discovery-aside">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="catalog-price">0 ₫</span>
                        <span className="block text-xs text-[var(--lp-text-muted)]">
                          Học thử 1–1 · 60 phút
                        </span>
                      </div>
                      {teacher.avg_rating !== null && (
                        <span className="catalog-badge catalog-badge-accent">
                          <IconStarFilled size={13} aria-hidden="true" />
                          {teacher.avg_rating.toFixed(1)} ({teacher.review_count})
                        </span>
                      )}
                    </div>

                    <Link className="journey-button button-primary" to="/dang-ky">
                      Đăng ký học
                      <IconArrowRight size={16} aria-hidden="true" />
                    </Link>
                    <Link className="journey-button button-outline" to={`/giao-vien/${teacher.id}`}>
                      Xem hồ sơ
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          {activeTeacher && (
            <aside
              className="teacher-preview-sticky"
              aria-label="Xem nhanh lịch rảnh giảng viên"
              data-testid="public-teacher-sticky-preview"
            >
              <div className="teacher-preview-stage">
                {activeEmbedUrl ? (
                  <iframe
                    src={activeEmbedUrl}
                    title={`Video giới thiệu giảng viên`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : activeTeacher.avatar_url ? (
                  <img src={activeTeacher.avatar_url} alt="" loading="lazy" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-3xl font-extrabold text-[var(--lp-text)]">
                    {initialsOf(activeTeacher.display_name)}
                  </div>
                )}
                <span className="teacher-preview-pill">Học thử 1–1 miễn phí · 0 ₫</span>
              </div>

              {activeCertifications.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold tracking-wide text-[var(--lp-text-muted)] uppercase">
                    Chứng chỉ xác thực
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {activeCertifications.map((cert) => (
                      <span key={`${cert.title}-${cert.year ?? ''}`} className="catalog-badge">
                        <IconAward size={12} aria-hidden="true" />
                        {cert.title}
                        {cert.year ? ` (${cert.year})` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--lp-text)]">
                    <IconCalendarEvent size={15} aria-hidden="true" />
                    Lịch trống 7 ngày tới
                  </span>
                  <span className="text-[11px] text-[var(--lp-text-muted)] tabular-nums">
                    {timezoneDisplayLabel(viewerTimezone)}
                  </span>
                </div>

                {previewLoad.result.state === 'loading' ? (
                  <p className="text-xs text-[var(--lp-text-muted)]">Đang tải khung giờ trống…</p>
                ) : previewDays.length > 0 ? (
                  <>
                    <div
                      className="teacher-preview-days"
                      role="group"
                      aria-label="Chọn ngày xem trước"
                    >
                      {previewDays.slice(0, 5).map((day) => {
                        const selected = day.dayKey === activePreviewDay?.dayKey;
                        return (
                          <button
                            key={day.dayKey}
                            type="button"
                            className="teacher-preview-day-btn"
                            aria-pressed={selected}
                            onClick={() => setSelectedPreviewDay(day.dayKey)}
                          >
                            {day.dayKey.slice(8, 10)}/{day.dayKey.slice(5, 7)}
                          </button>
                        );
                      })}
                    </div>
                    {activePreviewDay && (
                      <div className="teacher-preview-slots">
                        {activePreviewDay.slots.slice(0, 12).map((slot) => (
                          <Link
                            key={slot.starts_at}
                            to={buildTrialBookingHref(activeTeacher.id, slot.starts_at)}
                            className="teacher-preview-slot-chip no-underline hover:border-[var(--lp-action)] hover:text-[var(--lp-action)]"
                          >
                            {timeRangeInTimezone(slot.starts_at, slot.ends_at, viewerTimezone)}
                          </Link>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-[var(--lp-text-muted)]">
                    Đăng ký tài khoản để chọn khung giờ rảnh trực tiếp với giảng viên.
                  </p>
                )}
              </div>

              <div className="teacher-preview-actions">
                <Link
                  className="journey-button button-primary"
                  to={buildTrialBookingHref(activeTeacher.id)}
                >
                  Đặt buổi học thử 0 ₫
                  <IconArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link
                  className="journey-button button-outline"
                  to={`/giao-vien/${activeTeacher.id}`}
                >
                  Chi tiết &amp; đánh giá
                </Link>
              </div>
            </aside>
          )}
        </div>
      )}
    </PublicPage>
  );
}

function shortWeekdayInTimezone(dayKey: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: tz,
      weekday: 'short',
    }).format(new Date(midnightInTimezone(dayKey, tz)));
  } catch {
    return '';
  }
}

export function PublicTeacherDetailPage() {
  const { id } = useParams();
  const viewerTimezone = getUserTimezone();
  const [extraReviews, setExtraReviews] = useState<PublicTeacherReviewItem[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined);
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);
  const [scheduleExpanded, setScheduleExpanded] = useState(false);

  useEffect(() => {
    document.title = 'Hồ sơ giáo viên · FluentDuo';
    window.scrollTo(0, 0);
    setExtraReviews([]);
    setExtraCursor(undefined);
    setScheduleExpanded(false);
  }, [id]);

  const loaded = useLoad(`public-teacher:${id ?? ''}`, (signal) =>
    id
      ? request<Output<'/api/v1/public/teachers/{id}'>>(`/public/teachers/${id}`, { signal })
      : Promise.reject(new Error('Missing teacher id')),
  );

  const previewLoad = useLoad(id ? `public-teacher-preview:${id}` : '', async (signal) => {
    if (!id) return null;
    try {
      return await getPublicTeacherAvailabilityPreview(id, 7, undefined, signal);
    } catch (caught) {
      if (signal.aborted) throw caught;
      return null;
    }
  });

  const reviewsLoad = useLoad(id ? `public-teacher-reviews:${id}` : '', async (signal) => {
    if (!id) return null;
    try {
      return await getPublicTeacherReviews(id, { limit: 10 }, signal);
    } catch (caught) {
      if (signal.aborted) throw caught;
      return null;
    }
  });

  const teacher = loaded.result.state === 'ready' ? loaded.result.data : undefined;
  const safeVideo = safeHttpsUrl(teacher?.intro_video_url);
  const introEmbedUrl = resolveTeacherYoutubeEmbedUrl(teacher?.intro_video_url);
  const normalizedCertifications = normalizeTeacherCertifications(teacher?.certifications);
  const specialtyTags = extractTeacherSpecialtyTags(teacher?.specialties, 8);
  const previewData = previewLoad.result.state === 'ready' ? previewLoad.result.data : null;
  const reviewsData = reviewsLoad.result.state === 'ready' ? reviewsLoad.result.data : null;
  const groupedPreviewDays = previewData
    ? groupPreviewSlotsByDay(previewData.slots, viewerTimezone)
    : [];
  const sevenDayColumns = buildSevenDayScheduleColumns(groupedPreviewDays);
  const hasCollapsedSlots = sevenDayColumns.some((col) => col.slots.length > 6);
  const allReviews: PublicTeacherReviewItem[] = (() => {
    const initial = reviewsData?.items ?? [];
    const seen = new Set(initial.map((r) => r.id));
    return [...initial, ...extraReviews.filter((r) => !seen.has(r.id))];
  })();
  const reviewHistogram = computeReviewStarHistogram(allReviews);
  const reviewsNextCursor =
    extraCursor !== undefined ? extraCursor : (reviewsData?.next_cursor ?? null);
  const syncedAvgRating = reviewsData?.avg_rating ?? teacher?.avg_rating ?? null;
  const syncedReviewCount = reviewsData?.review_count ?? teacher?.review_count ?? 0;

  async function handleLoadMoreReviews() {
    if (!id || !reviewsNextCursor || loadingMoreReviews) return;
    setLoadingMoreReviews(true);
    try {
      const page = await getPublicTeacherReviews(id, { limit: 10, cursor: reviewsNextCursor });
      setExtraReviews((prev) => [...prev, ...page.items]);
      setExtraCursor(page.next_cursor);
    } finally {
      setLoadingMoreReviews(false);
    }
  }

  return (
    <PublicPage
      id="public-teacher-detail-main"
      layout="catalog-layout"
      navigation="home"
      footer={<PublicCatalogFooter />}
    >
      <Link className="journey-text-link" to="/giao-vien">
        <IconArrowLeft size={16} aria-hidden="true" />
        Quay lại danh sách giáo viên
      </Link>

      {loaded.result.state !== 'ready' || !teacher ? (
        <LoadState
          {...(loaded.result.state === 'error' && {
            message: loaded.result.message,
            retry: loaded.reload,
          })}
        />
      ) : (
        <div className="teacher-detail-layout">
          <article className="teacher-detail-main">
            {/* 1. Hero & Trust Highlights */}
            <section className="teacher-detail-hero">
              <div className="teacher-detail-hero-top">
                {teacher.avatar_url ? (
                  <img
                    src={teacher.avatar_url}
                    alt={teacher.display_name}
                    className="teacher-detail-photo"
                  />
                ) : (
                  <span className="teacher-detail-photo-fallback" aria-hidden="true">
                    {initialsOf(teacher.display_name)}
                  </span>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="public-title m-0">{teacher.display_name}</h1>
                    <IconCircleCheck
                      size={22}
                      className="shrink-0 text-[var(--lp-action)]"
                      aria-hidden="true"
                    />
                  </div>
                  {teacher.headline && (
                    <p className="m-0 text-base font-medium leading-relaxed text-[var(--lp-text-muted)]">
                      {teacher.headline}
                    </p>
                  )}
                </div>
              </div>

              <div className="teacher-detail-highlights">
                <div className="teacher-detail-highlight-row">
                  <IconAward
                    size={20}
                    className="mt-0.5 text-[var(--lp-action)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="m-0 text-sm font-semibold text-[var(--lp-text)]">
                      {teacher.experience_years} năm kinh nghiệm giảng dạy
                    </p>
                    <p className="m-0 text-xs text-[var(--lp-text-muted)]">
                      {normalizedCertifications.length > 0
                        ? `${normalizedCertifications.length} chứng chỉ chuyên môn đã được xác thực trên hệ thống.`
                        : 'Hướng dẫn lộ trình tiếng Anh 1–1 theo khung năng lực CEFR.'}
                    </p>
                  </div>
                </div>
                <div className="teacher-detail-highlight-row">
                  <IconShieldCheck
                    size={20}
                    className="mt-0.5 text-[var(--lp-action)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="m-0 text-sm font-semibold text-[var(--lp-text)]">
                      Học thử 1–1 miễn phí 0 ₫
                    </p>
                    <p className="m-0 text-xs text-[var(--lp-text-muted)]">
                      Trải nghiệm 60 phút kiểm tra phản xạ giao tiếp và chốt lộ trình học cá nhân
                      hóa.
                    </p>
                  </div>
                </div>
                <div className="teacher-detail-highlight-row">
                  <IconBook
                    size={20}
                    className="mt-0.5 text-[var(--lp-action)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="m-0 text-sm font-semibold text-[var(--lp-text)]">
                      Giảng dạy tiếng Anh 1–1 trực tuyến
                    </p>
                    <p className="m-0 text-xs text-[var(--lp-text-muted)]">
                      Phòng học tích hợp video trực tiếp, bảng trắng tương tác và ghi nhận tiến độ
                      sau buổi học.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. About me */}
            <section className="teacher-detail-section">
              <h2>Giới thiệu</h2>
              <p className="m-0 whitespace-pre-wrap text-sm leading-7 text-[var(--lp-text)]">
                {teacher.bio || 'Chưa có mô tả chi tiết.'}
              </p>
            </section>

            {/* 3. I speak */}
            {teacher.languages.length > 0 && (
              <section className="teacher-detail-section">
                <h2>Ngôn ngữ giảng dạy</h2>
                <div className="teacher-lang-list">
                  {teacher.languages.map((lang) => {
                    const lower = lang.toLowerCase();
                    const roleTag =
                      lower === 'en'
                        ? 'Ngôn ngữ giảng dạy'
                        : lower === 'vi'
                          ? 'Hỗ trợ giải thích'
                          : 'Ngôn ngữ giao tiếp';
                    return (
                      <div key={lang} className="teacher-lang-item">
                        <span>{languageLabel(lang)}</span>
                        <span className="teacher-lang-pill">{roleTag}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 4. What my students say */}
            <section className="teacher-detail-section" data-testid="public-teacher-reviews">
              <h2>Đánh giá xác thực từ học viên</h2>
              {reviewsLoad.result.state === 'loading' ? (
                <LoadState />
              ) : allReviews.length === 0 ? (
                <p className="m-0 text-sm text-[var(--lp-text-muted)]">
                  Chưa có nhận xét công khai nào từ học viên cho giáo viên này. Nhận xét chỉ hiển
                  thị từ học viên đã hoàn thành buổi học 1–1.
                </p>
              ) : (
                <div className="flex flex-col gap-5">
                  {syncedAvgRating !== null && (
                    <div className="teacher-review-summary">
                      <div className="flex flex-col gap-1.5">
                        <span className="teacher-review-score-big">
                          {syncedAvgRating.toFixed(1)}
                        </span>
                        <StarRatingRow rating={syncedAvgRating} size={16} />
                        <span className="text-xs text-[var(--lp-text-muted)] tabular-nums">
                          {syncedReviewCount} đánh giá
                        </span>
                      </div>
                      <div className="teacher-histogram" aria-label="Phân bố điểm đánh giá">
                        {reviewHistogram.map((bucket) => (
                          <div key={bucket.star} className="teacher-histogram-row">
                            <span>{bucket.star}</span>
                            <div className="teacher-histogram-track">
                              <div
                                className="teacher-histogram-fill"
                                style={{ width: `${bucket.percentage}%` }}
                              />
                            </div>
                            <span className="text-right">({bucket.count})</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <ol className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2">
                    {allReviews.map((review) => (
                      <li
                        key={review.id}
                        className="flex flex-col gap-2.5 rounded-xl border border-[var(--lp-border-subtle)] bg-[var(--lp-bg)]/50 p-4"
                      >
                        <div className="flex items-center gap-3">
                          <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--lp-navy-mist)] text-xs font-bold text-[var(--lp-text)]"
                          >
                            {initialsOf(review.reviewer_name)}
                          </span>
                          <div className="min-w-0">
                            <p className="m-0 truncate text-sm font-semibold text-[var(--lp-text)]">
                              {review.reviewer_name}
                            </p>
                            <p className="m-0 text-xs text-[var(--lp-text-muted)] tabular-nums">
                              {calendarDate(review.created_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StarRatingRow rating={review.satisfaction} size={13} />
                          <span className="text-xs font-medium text-[var(--lp-text-muted)] tabular-nums">
                            {review.satisfaction}/5 · Phù hợp {review.content_fit}/5
                          </span>
                        </div>
                        {review.comment && (
                          <p className="m-0 whitespace-pre-wrap text-sm leading-relaxed text-[var(--lp-text)]">
                            {review.comment}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>

                  {reviewsNextCursor && (
                    <div>
                      <button
                        type="button"
                        className="journey-button button-outline"
                        disabled={loadingMoreReviews}
                        onClick={() => void handleLoadMoreReviews()}
                      >
                        {loadingMoreReviews ? 'Đang tải thêm…' : 'Xem thêm đánh giá'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 5. Schedule (7-column Mon–Sun style grid) */}
            <section
              className="teacher-detail-section"
              data-testid="public-teacher-availability-preview"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <IconCalendarEvent size={20} stroke={1.75} aria-hidden="true" />
                  <h2>Khung giờ trống 7 ngày tới</h2>
                </div>
                <span className="text-xs text-[var(--lp-text-muted)] tabular-nums">
                  {timezoneDisplayLabel(viewerTimezone)}
                  {previewData ? ` · ${previewData.duration_minutes} phút/buổi` : ''}
                </span>
              </div>

              {previewLoad.result.state === 'loading' ? (
                <LoadState />
              ) : groupedPreviewDays.length === 0 ? (
                <p className="m-0 text-sm text-[var(--lp-text-muted)]">
                  Giáo viên hiện chưa mở khung giờ trống nào trong 7 ngày tới. Bạn vẫn có thể đăng
                  ký học để được sắp xếp lịch phù hợp.
                </p>
              ) : (
                <>
                  <div className="teacher-schedule-grid" data-testid="teacher-detail-schedule-grid">
                    {sevenDayColumns.map((col) => {
                      const visibleSlots = scheduleExpanded ? col.slots : col.slots.slice(0, 6);
                      const dayLabel = fullDayInTimezone(col.dayKey, viewerTimezone);
                      return (
                        <div
                          key={col.dayKey}
                          className={`teacher-schedule-col${col.slots.length > 0 ? ' has-slots' : ''}`}
                        >
                          <div className="teacher-schedule-day-head" title={dayLabel}>
                            <span className="teacher-schedule-weekday">
                              {shortWeekdayInTimezone(col.dayKey, viewerTimezone)}
                            </span>
                            <span className="teacher-schedule-date">
                              {col.dayKey.slice(8, 10)}/{col.dayKey.slice(5, 7)}
                            </span>
                          </div>
                          {visibleSlots.length === 0 ? (
                            <span
                              className="text-xs text-[var(--lp-text-muted)]"
                              aria-label="Không có khung giờ trống"
                            >
                              —
                            </span>
                          ) : (
                            <div
                              className={`teacher-schedule-col-slots${scheduleExpanded ? ' is-expanded' : ''}`}
                            >
                              {visibleSlots.map((slot) => (
                                <Link
                                  key={slot.starts_at}
                                  to={buildTrialBookingHref(teacher.id, slot.starts_at)}
                                  className="teacher-schedule-slot"
                                  title={`${dayLabel} · ${timeRangeInTimezone(slot.starts_at, slot.ends_at, viewerTimezone)}`}
                                >
                                  {timeLabelInTimezone(slot.starts_at, viewerTimezone)}
                                </Link>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {hasCollapsedSlots && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        className="journey-button button-outline"
                        aria-expanded={scheduleExpanded}
                        onClick={() => setScheduleExpanded((prev) => !prev)}
                      >
                        {scheduleExpanded ? 'Thu gọn lịch trống' : 'Xem toàn bộ lịch'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* 6. Resume / Certifications */}
            {normalizedCertifications.length > 0 && (
              <section
                className="legal-section teacher-detail-section"
                data-testid="teacher-detail-certifications"
              >
                <h2>Chứng chỉ &amp; Hồ sơ</h2>
                <div className="teacher-resume-tabbar">
                  <span className="teacher-resume-tab">Chứng chỉ chuyên môn</span>
                </div>
                <ul className="teacher-resume-list">
                  {normalizedCertifications.map((cert, idx) => (
                    <li key={`${cert.title}-${idx}`} className="teacher-resume-row">
                      <span className="teacher-resume-year">{cert.year ?? 'Đã cấp'}</span>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm text-[var(--lp-text)]">
                          <strong className="font-semibold">{cert.title}</strong>
                          {cert.issuer ? ` — ${cert.issuer}` : ''}
                          {cert.year ? ` (${cert.year})` : ''}
                        </span>
                        <span className="teacher-verified-pill">
                          <IconCircleCheck size={15} aria-hidden="true" />
                          Chứng chỉ đã xác thực
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* 7. My specialties */}
            {teacher.specialties && (
              <section className="teacher-detail-section" data-testid="teacher-detail-specialties">
                <h2>Chuyên môn giảng dạy</h2>
                {specialtyTags.length > 0 ? (
                  <div className="teacher-specialty-list">
                    {specialtyTags.map((tag, idx) => (
                      <details key={tag} className="teacher-specialty-item" open={idx === 0}>
                        <summary className="teacher-specialty-summary">
                          <span>{tag}</span>
                          <IconChevronDown
                            size={18}
                            className="teacher-specialty-chevron"
                            aria-hidden="true"
                          />
                        </summary>
                        <p className="teacher-specialty-body">{describeTeacherSpecialty(tag)}</p>
                      </details>
                    ))}
                  </div>
                ) : (
                  <p className="m-0 text-sm text-[var(--lp-text)]">{teacher.specialties}</p>
                )}
              </section>
            )}
          </article>

          {/* Right Sticky Booking Card */}
          <aside
            className="teacher-preview-sticky"
            aria-label="Đặt lịch học với giáo viên"
            data-testid="public-teacher-detail-sticky"
          >
            <div className="teacher-preview-stage">
              {introEmbedUrl ? (
                <iframe
                  src={introEmbedUrl}
                  title={`Video giới thiệu ${teacher.display_name}`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : teacher.avatar_url ? (
                <img src={teacher.avatar_url} alt="" loading="lazy" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-3xl font-extrabold text-[var(--lp-text)]">
                  {initialsOf(teacher.display_name)}
                </div>
              )}
              <span className="teacher-preview-pill">Học thử 1–1 miễn phí · 0 ₫</span>
            </div>

            {safeVideo && !introEmbedUrl && (
              <div>
                <a
                  href={safeVideo.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-describedby="intro-video-new-tab"
                  className="journey-text-link text-xs"
                >
                  <IconPlayerPlay size={15} aria-hidden="true" />
                  Xem video giới thiệu ({safeVideo.host})
                </a>
                <span id="intro-video-new-tab" className="visually-hidden">
                  Mở liên kết video trong thẻ mới
                </span>
              </div>
            )}

            <div className="teacher-detail-sticky-stats">
              {syncedAvgRating !== null ? (
                <>
                  <div className="teacher-detail-stat-cell">
                    <span className="teacher-detail-stat-value">
                      <IconStarFilled
                        size={15}
                        className="text-[var(--lp-action)]"
                        aria-hidden="true"
                      />
                      {syncedAvgRating.toFixed(1)}
                    </span>
                    <span className="teacher-detail-stat-label">{syncedReviewCount} đánh giá</span>
                  </div>
                  <div className="teacher-detail-stat-cell">
                    <span className="teacher-detail-stat-value">
                      {teacher.experience_years} năm
                    </span>
                    <span className="teacher-detail-stat-label">Kinh nghiệm</span>
                  </div>
                  <div className="teacher-detail-stat-cell">
                    <span className="teacher-detail-stat-value">0 ₫</span>
                    <span className="teacher-detail-stat-label">Học thử 60p</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="teacher-detail-stat-cell">
                    <span className="teacher-detail-stat-value">
                      {teacher.experience_years} năm
                    </span>
                    <span className="teacher-detail-stat-label">Kinh nghiệm</span>
                  </div>
                  <div className="teacher-detail-stat-cell">
                    <span className="teacher-detail-stat-value">60 phút</span>
                    <span className="teacher-detail-stat-label">Buổi học 1–1</span>
                  </div>
                  <div className="teacher-detail-stat-cell">
                    <span className="teacher-detail-stat-value">0 ₫</span>
                    <span className="teacher-detail-stat-label">Buổi học thử</span>
                  </div>
                </>
              )}
            </div>

            <div className="teacher-preview-actions">
              <Link className="journey-button button-primary" to="/dang-ky">
                Đăng ký học
                <IconArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link
                className="journey-button button-outline"
                to={buildTrialBookingHref(teacher.id)}
              >
                Đặt buổi học thử 0 ₫
              </Link>
            </div>

            <div className="teacher-detail-facts">
              <div className="teacher-detail-fact-item">
                <IconWorld size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Múi giờ: {timezoneDisplayLabel(teacher.timezone)}</span>
              </div>
              <div className="teacher-detail-fact-item">
                <IconVideo size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Lớp trực tuyến 1–1 tích hợp video &amp; bảng trắng</span>
              </div>
              <div className="teacher-detail-fact-item">
                <IconClock size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Hỗ trợ chọn lịch linh hoạt 7 ngày trong tuần</span>
              </div>
            </div>
          </aside>
        </div>
      )}
    </PublicPage>
  );
}
