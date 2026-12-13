import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import {
  IconArrowLeft,
  IconArrowRight,
  IconAward,
  IconBook,
  IconCalendarEvent,
  IconClock,
  IconPlayerPlay,
  IconStar,
  IconStarFilled,
  IconUsers,
} from '@tabler/icons-react';
import { request, safeHttpsUrl, useLoad } from './api';
import type { Output } from './api';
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
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    parts
      .slice(-2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'GV'
  );
}

export function PublicCatalogFooter() {
  return (
    <footer className="shell public-catalog-footer">
      <span>© {new Date().getFullYear()} FluentDuo · Tiếng Anh trực tuyến 1 kèm 1</span>
      <nav aria-label="Liên kết danh mục và pháp lý">
        <Link to="/hoc-thu">Học thử</Link>
        <Link to="/khoa-hoc">Khóa học</Link>
        <Link to="/giao-vien">Giáo viên</Link>
        <Link to="/dieu-khoan">Điều khoản sử dụng</Link>
        <Link to="/chinh-sach-bao-mat">Chính sách bảo mật</Link>
        <Link to="/chinh-sach-hoan-huy">Chính sách hoàn hủy</Link>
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
                      <span className="catalog-badge catalog-badge-accent">Học thử</span>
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

  const items: PublicTeacher[] = loaded.result.state === 'ready' ? loaded.result.data.items : [];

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
            Xem chuyên môn, kinh nghiệm giảng dạy, chứng chỉ và đánh giá thực tế từ học viên trước
            khi đăng ký lộ trình học.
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
        <div className="catalog-grid">
          {items.map((teacher) => (
            <article key={teacher.id} className="catalog-card">
              <div className="flex flex-col gap-3">
                <div className="teacher-card-head">
                  {teacher.avatar_url ? (
                    <img
                      src={teacher.avatar_url}
                      alt={teacher.display_name}
                      className="teacher-avatar"
                      loading="lazy"
                    />
                  ) : (
                    <span className="teacher-avatar-fallback" aria-hidden="true">
                      {initialsOf(teacher.display_name)}
                    </span>
                  )}
                  <div className="min-w-0">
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
                </div>

                <div className="catalog-badges">
                  <span className="catalog-badge">
                    <IconUsers size={13} aria-hidden="true" />
                    {teacher.experience_years} năm kinh nghiệm
                  </span>
                  {teacher.avg_rating !== null && (
                    <span className="catalog-badge catalog-badge-accent">
                      <IconStarFilled size={13} aria-hidden="true" />
                      {teacher.avg_rating.toFixed(1)} ({teacher.review_count})
                    </span>
                  )}
                  {teacher.languages.map((lang) => (
                    <span key={lang} className="catalog-badge">
                      {languageLabel(lang)}
                    </span>
                  ))}
                </div>

                {teacher.specialties && (
                  <p className="text-sm font-medium text-[var(--lp-text)]">
                    Chuyên môn: {teacher.specialties}
                  </p>
                )}

                <p className="text-sm text-[var(--lp-text-muted)]">
                  {teacher.bio || 'Giáo viên hướng dẫn lộ trình tiếng Anh 1 kèm 1.'}
                </p>
              </div>

              <div className="catalog-actions">
                <Link className="journey-button button-outline" to={`/giao-vien/${teacher.id}`}>
                  Xem hồ sơ
                </Link>
                <Link className="journey-button button-primary" to="/dang-ky">
                  Đăng ký học
                  <IconArrowRight size={18} aria-hidden="true" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </PublicPage>
  );
}

export function PublicTeacherDetailPage() {
  const { id } = useParams();
  const viewerTimezone = getUserTimezone();
  const [extraReviews, setExtraReviews] = useState<PublicTeacherReviewItem[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined);
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);

  useEffect(() => {
    document.title = 'Hồ sơ giáo viên · FluentDuo';
    window.scrollTo(0, 0);
    setExtraReviews([]);
    setExtraCursor(undefined);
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
  const normalizedCertifications = normalizeTeacherCertifications(teacher?.certifications);
  const previewData = previewLoad.result.state === 'ready' ? previewLoad.result.data : null;
  const reviewsData = reviewsLoad.result.state === 'ready' ? reviewsLoad.result.data : null;
  const groupedPreviewDays = previewData
    ? groupPreviewSlotsByDay(previewData.slots, viewerTimezone)
    : [];
  const allReviews: PublicTeacherReviewItem[] = (() => {
    const initial = reviewsData?.items ?? [];
    const seen = new Set(initial.map((r) => r.id));
    return [...initial, ...extraReviews.filter((r) => !seen.has(r.id))];
  })();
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
        <article className="teacher-detail-card">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="teacher-card-head">
              {teacher.avatar_url ? (
                <img
                  src={teacher.avatar_url}
                  alt={teacher.display_name}
                  className="teacher-avatar"
                />
              ) : (
                <span className="teacher-avatar-fallback" aria-hidden="true">
                  {initialsOf(teacher.display_name)}
                </span>
              )}
              <div>
                <h1 className="public-title">{teacher.display_name}</h1>
                {teacher.headline && (
                  <p className="mt-1 text-lg font-semibold text-[var(--lp-action)]">
                    {teacher.headline}
                  </p>
                )}
              </div>
            </div>

            <Link className="journey-button button-primary" to="/dang-ky">
              Đăng ký học
              <IconArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>

          <div className="catalog-badges">
            <span className="catalog-badge">{teacher.experience_years} năm kinh nghiệm</span>
            <span className="catalog-badge">Múi giờ: {timezoneDisplayLabel(teacher.timezone)}</span>
            {syncedAvgRating !== null && (
              <span className="catalog-badge catalog-badge-accent">
                <StarRatingRow rating={syncedAvgRating} size={13} />
                <span className="tabular-nums">
                  {syncedAvgRating.toFixed(1)} · {syncedReviewCount} đánh giá
                </span>
              </span>
            )}
            {teacher.languages.map((lang) => (
              <span key={lang} className="catalog-badge">
                {languageLabel(lang)}
              </span>
            ))}
          </div>

          {teacher.specialties && (
            <section className="legal-section">
              <h2>Chuyên môn giảng dạy</h2>
              <p>{teacher.specialties}</p>
            </section>
          )}

          <section className="legal-section">
            <h2>Giới thiệu</h2>
            <p className="whitespace-pre-wrap">{teacher.bio || 'Chưa có mô tả chi tiết.'}</p>
          </section>

          {normalizedCertifications.length > 0 && (
            <section className="legal-section">
              <h2>Chứng chỉ chuyên môn</h2>
              <ul>
                {normalizedCertifications.map((cert, idx) => (
                  <li key={`${cert.title}-${idx}`} className="flex items-center gap-2">
                    <IconAward size={16} aria-hidden="true" />
                    <span>
                      <strong>{cert.title}</strong>
                      {cert.issuer ? ` — ${cert.issuer}` : ''}
                      {cert.year ? ` (${cert.year})` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {safeVideo && (
            <section className="legal-section">
              <h2>Video giới thiệu</h2>
              <p>
                <a
                  href={safeVideo.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-describedby="intro-video-new-tab"
                  className="journey-text-link"
                >
                  <IconPlayerPlay size={16} aria-hidden="true" />
                  Xem video giới thiệu ({safeVideo.host})
                </a>
                <span id="intro-video-new-tab" className="visually-hidden">
                  Mở liên kết video trong thẻ mới
                </span>
              </p>
            </section>
          )}

          <section className="legal-section" data-testid="public-teacher-availability-preview">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <IconCalendarEvent size={18} stroke={1.75} aria-hidden="true" />
                <h2>Khung giờ trống 7 ngày tới</h2>
              </div>
              <span className="text-xs text-[var(--lp-text-muted)] tabular-nums">
                Hiển thị theo {timezoneDisplayLabel(viewerTimezone)}
                {previewData ? ` · ${previewData.duration_minutes} phút/buổi` : ''}
              </span>
            </div>
            {previewLoad.result.state === 'loading' ? (
              <LoadState />
            ) : groupedPreviewDays.length === 0 ? (
              <p className="text-sm text-[var(--lp-text-muted)]">
                Giáo viên hiện chưa mở khung giờ trống nào trong 7 ngày tới. Bạn vẫn có thể đăng ký
                học để được sắp xếp lịch phù hợp.
              </p>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {groupedPreviewDays.map((group) => (
                  <div
                    key={group.dayKey}
                    className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card/60 p-3.5"
                  >
                    <h3 className="m-0 text-sm font-semibold text-[var(--lp-text)]">
                      {fullDayInTimezone(group.dayKey, viewerTimezone)}
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {group.slots.slice(0, 8).map((slot) => (
                        <span key={slot.starts_at} className="catalog-badge tabular-nums">
                          {timeRangeInTimezone(slot.starts_at, slot.ends_at, viewerTimezone)}
                        </span>
                      ))}
                      {group.slots.length > 8 && (
                        <span className="text-xs text-[var(--lp-text-muted)]">
                          +{group.slots.length - 8} khung giờ khác
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Link className="journey-button button-primary" to="/hoc-thu">
                Đặt buổi học thử với lịch này
                <IconArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>
          </section>

          <section className="legal-section" data-testid="public-teacher-reviews">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>Đánh giá xác thực từ học viên</h2>
              {syncedAvgRating !== null && (
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--lp-text)] tabular-nums">
                  <StarRatingRow rating={syncedAvgRating} size={15} />
                  <span>
                    {syncedAvgRating.toFixed(1)} / 5 ({syncedReviewCount} đánh giá)
                  </span>
                </div>
              )}
            </div>
            {reviewsLoad.result.state === 'loading' ? (
              <LoadState />
            ) : allReviews.length === 0 ? (
              <p className="text-sm text-[var(--lp-text-muted)]">
                Chưa có nhận xét công khai nào từ học viên cho giáo viên này.
              </p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                <ol className="m-0 flex list-none flex-col gap-3 p-0">
                  {allReviews.map((review) => (
                    <li
                      key={review.id}
                      className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card/60 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--lp-text)]">
                            {review.reviewer_name}
                          </span>
                          <StarRatingRow rating={review.satisfaction} size={13} />
                          <span className="text-xs font-medium text-[var(--lp-text-muted)] tabular-nums">
                            {review.satisfaction}/5 · Phù hợp {review.content_fit}/5
                          </span>
                        </div>
                        <span className="text-xs text-[var(--lp-text-muted)] tabular-nums">
                          {calendarDate(review.created_at)}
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
        </article>
      )}
    </PublicPage>
  );
}
