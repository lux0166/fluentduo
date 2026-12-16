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

const SIZE_CLASSES = {
  sm: 'h-11 w-11 rounded-lg text-xs',
  md: 'h-14 w-14 rounded-xl text-sm',
  lg: 'h-16 w-16 rounded-xl text-sm',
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
