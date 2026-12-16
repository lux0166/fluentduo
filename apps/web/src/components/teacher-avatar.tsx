import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  vi: 'Tiếng Việt',
  en: 'Tiếng Anh',
  ja: 'Tiếng Nhật',
  ko: 'Tiếng Hàn',
  zh: 'Tiếng Trung',
  fr: 'Tiếng Pháp',
};

export type TeacherDiscoverySort = 'default' | 'experience' | 'rating';

export function teacherNameInitials(name: string): string {
  const parts = name
    .replace(/^(Cô|Thầy)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0];
  if (!first) return 'GV';
  if (parts.length === 1) return first.slice(0, 2).toUpperCase();
  const last = parts[parts.length - 1] ?? first;
  return `${first[0] ?? ''}${last[0] ?? ''}`.toUpperCase();
}

export function formatTeacherLanguages(languages?: readonly string[] | null): string {
  if (!languages || languages.length === 0) return '';
  return languages
    .map((code) => LANGUAGE_LABELS[code.trim().toLowerCase()] ?? code.trim())
    .filter(Boolean)
    .join(', ');
}

export function extractTeacherSpecialtyTags(specialties?: string | null, maxTags = 3): string[] {
  if (!specialties) return [];
  return specialties
    .split(/[,;·|]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, maxTags);
}

export function resolveTeacherYoutubeEmbedUrl(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    let videoId: string | null = null;
    if (host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname === '/watch') {
        videoId = parsed.searchParams.get('v');
      } else if (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/shorts/')) {
        videoId = parsed.pathname.split('/').filter(Boolean)[1] ?? null;
      }
    }
    if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
    return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
  } catch {
    return null;
  }
}

export function sortTeachersForDiscovery<
  T extends {
    experience_years?: number | undefined;
    avg_rating?: number | null | undefined;
    review_count?: number | undefined;
  },
>(items: readonly T[], sortBy: TeacherDiscoverySort): T[] {
  if (sortBy === 'default') return [...items];
  return [...items].sort((a, b) => {
    if (sortBy === 'experience') {
      return (b.experience_years ?? 0) - (a.experience_years ?? 0);
    }
    const ratingDiff = (b.avg_rating ?? -1) - (a.avg_rating ?? -1);
    if (ratingDiff !== 0) return ratingDiff;
    return (b.review_count ?? 0) - (a.review_count ?? 0);
  });
}

export interface ReviewStarBucket {
  star: 5 | 4 | 3 | 2 | 1;
  count: number;
  percentage: number;
}

export function computeReviewStarHistogram(
  reviews: ReadonlyArray<{ satisfaction: number }>,
): ReviewStarBucket[] {
  const counts: Record<1 | 2 | 3 | 4 | 5, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const review of reviews) {
    const bucket = Math.max(1, Math.min(5, Math.round(review.satisfaction))) as 1 | 2 | 3 | 4 | 5;
    counts[bucket] += 1;
  }
  const total = reviews.length;
  return ([5, 4, 3, 2, 1] as const).map((star) => ({
    star,
    count: counts[star],
    percentage: total > 0 ? Math.round((counts[star] / total) * 100) : 0,
  }));
}

export function buildSevenDayScheduleColumns<T>(
  groupedDays: ReadonlyArray<{ dayKey: string; slots: readonly T[] }>,
): Array<{ dayKey: string; slots: readonly T[] }> {
  const first = groupedDays[0];
  if (!first || !/^\d{4}-\d{2}-\d{2}$/.test(first.dayKey)) {
    return groupedDays.slice(0, 7).map((d) => ({ dayKey: d.dayKey, slots: d.slots }));
  }
  const byDay = new Map(groupedDays.map((day) => [day.dayKey, day.slots]));
  const startMs = Date.parse(`${first.dayKey}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, index) => {
    const dayKey = new Date(startMs + index * 86_400_000).toISOString().slice(0, 10);
    return { dayKey, slots: byDay.get(dayKey) ?? [] };
  });
}

export function describeTeacherSpecialty(tag: string): string {
  const lower = tag.toLowerCase();
  if (/ielts/.test(lower)) {
    return 'Luyện bám sát tiêu chí chấm điểm IELTS (Fluency, Lexical Resource, Coherence & Pronunciation) kèm chấm chữa chi tiết từng buổi.';
  }
  if (/toeic/.test(lower)) {
    return 'Ôn chiến lược nghe đọc và phản xạ làm bài theo định dạng TOEIC thực tế, tập trung vào dạng câu dễ mất điểm.';
  }
  if (/business|công việc|văn phòng|thuyết trình|email|corporate|it\b/.test(lower)) {
    return 'Thực hành tình huống họp nhóm, viết email, báo cáo và thuyết trình công việc 1–1 trực tiếp với giảng viên.';
  }
  if (/phỏng vấn|interview/.test(lower)) {
    return 'Mô phỏng phỏng vấn thực tế, chuẩn hóa câu trả lời theo cấu trúc STAR và phản hồi trực tiếp sau từng lượt nói.';
  }
  if (/phát âm|pronunciation|accent|ngữ điệu/.test(lower)) {
    return 'Chỉnh khẩu hình, trọng âm từ, nối âm và ngữ điệu câu tự nhiên thông qua bài tập đọc theo và ghi âm phản hồi.';
  }
  if (/giao tiếp|conversation|phản xạ|speaking|nền tảng|mất gốc|cơ bản/.test(lower)) {
    return 'Tăng thời lượng nói thực tế 1–1 theo ngữ cảnh đời sống, sửa lỗi ngay khi diễn đạt và mở rộng từ vựng ứng dụng.';
  }
  if (/viết|writing|academic|học thuật/.test(lower)) {
    return 'Rèn cấu trúc đoạn văn, diễn đạt mạch lạc và sửa bài viết từng câu theo chuẩn học thuật hoặc mục tiêu thi cử.';
  }
  return 'Nội dung buổi học 1–1 được điều chỉnh theo trình độ CEFR đầu vào và mục tiêu cụ thể của từng học viên.';
}

const SIZE_CLASSES = {
  sm: 'h-11 w-11 rounded-lg text-xs',
  md: 'h-14 w-14 rounded-xl text-sm',
  lg: 'h-16 w-16 rounded-xl text-sm',
  xl: 'h-24 w-24 sm:h-28 sm:w-28 rounded-xl text-xl',
} as const;

export function TeacherAvatar({
  name,
  avatarUrl,
  size = 'md',
  className,
}: {
  name: string;
  avatarUrl?: string | null | undefined;
  size?: keyof typeof SIZE_CLASSES | undefined;
  className?: string | undefined;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatarUrl]);

  const showImage = Boolean(avatarUrl && !failed);
  const sizeClass = SIZE_CLASSES[size];

  if (showImage && avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={cn(
          sizeClass,
          'shrink-0 border border-border/70 bg-muted object-cover object-top shadow-xs',
          className,
        )}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        sizeClass,
        'inline-flex shrink-0 items-center justify-center border border-primary/20 bg-learner-accent-soft font-semibold tracking-tight text-[color:var(--learner-accent-ink)]',
        className,
      )}
    >
      {teacherNameInitials(name)}
    </span>
  );
}
