export interface LearnerFolderTabItem {
  label: string;
  to: string;
  active: boolean;
}

export type LearnerPracticeSkill = 'listening' | 'speaking' | 'reading' | 'writing';

export type LearnerPracticeSkillSlug = 'nghe' | 'noi' | 'doc' | 'viet';

export const PRACTICE_SKILL_SLUGS: Readonly<
  Record<LearnerPracticeSkill, LearnerPracticeSkillSlug>
> = {
  listening: 'nghe',
  speaking: 'noi',
  reading: 'doc',
  writing: 'viet',
};

const PRACTICE_SLUG_TO_SKILL: Readonly<Record<string, LearnerPracticeSkill>> = {
  nghe: 'listening',
  noi: 'speaking',
  doc: 'reading',
  viet: 'writing',
};

export function parsePracticeSkillSlug(
  slug: string | null | undefined,
): LearnerPracticeSkill | null {
  if (!slug) return null;
  return PRACTICE_SLUG_TO_SKILL[slug.trim().toLowerCase()] ?? null;
}

export function buildPracticeSkillPath(
  skill: LearnerPracticeSkill,
  enrollmentId?: string | null,
  extraParams?: Record<string, string | undefined>,
): string {
  const base = `/student/tu-luyen/${PRACTICE_SKILL_SLUGS[skill]}`;
  const params = new URLSearchParams();
  if (enrollmentId) params.set('ho-so', enrollmentId);
  if (extraParams) {
    for (const [key, value] of Object.entries(extraParams)) {
      if (value) params.set(key, value);
    }
  }
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export type LearnerDesktopNavIconKey =
  'home' | 'calendar' | 'map' | 'clipboard' | 'sparkles' | 'exam' | 'wallet';

export type LearnerFocusIconKey =
  | 'headphones'
  | 'microphone'
  | 'reading'
  | 'writing'
  | 'sentence'
  | 'phrases'
  | 'video'
  | 'speaking-ai'
  | 'review'
  | 'assignment'
  | 'exam'
  | 'sparkles';

export interface LearnerFocusMeta {
  title: string;
  iconKey: LearnerFocusIconKey;
  skill?: LearnerPracticeSkill | undefined;
  returnTo: string;
  returnLabel: string;
}

export interface LearnerDesktopNavItem {
  to: string;
  label: string;
  iconKey: LearnerDesktopNavIconKey;
}

export interface LearnerDesktopNavGroup {
  id: string;
  label: string;
  items: readonly LearnerDesktopNavItem[];
}

export const LEARNER_DESKTOP_NAV_GROUPS: readonly LearnerDesktopNavGroup[] = [
  {
    id: 'hoc-1-1',
    label: 'Học 1–1',
    items: [
      { to: '/student', label: 'Hôm nay', iconKey: 'home' },
      { to: '/student/lich-hoc', label: 'Lịch học 1-1', iconKey: 'calendar' },
      { to: '/student/lo-trinh', label: 'Lộ trình', iconKey: 'map' },
      { to: '/student/bai-tap', label: 'Bài tập', iconKey: 'clipboard' },
    ],
  },
  {
    id: 'tu-luyen',
    label: 'Ôn & Thi',
    items: [
      { to: '/student/tu-luyen', label: 'Chọn ôn tập', iconKey: 'sparkles' },
      { to: '/student/de-thi', label: 'Thi & Luyện đề', iconKey: 'exam' },
    ],
  },
  {
    id: 'ca-nhan',
    label: 'Cá nhân',
    items: [{ to: '/student/hoc-phi', label: 'Học phí', iconKey: 'wallet' }],
  },
] as const;

const SELF_STUDY_SKILL_PREFIXES = [
  '/student/tu-luyen',
  '/student/luyen-cau',
  '/student/cum-tu',
  '/student/video',
  '/student/luyen-noi',
  '/student/on-tap',
  '/student/de-thi',
] as const;

const LEGACY_PRACTICE_MODE_ROUTES: Readonly<Record<string, string>> = {
  'luyen-cau': '/student/luyen-cau',
  'cum-tu': '/student/cum-tu',
  video: '/student/video',
  'tro-chuyen': '/student/luyen-noi',
};

const VALID_SKILL_PARAMS: Readonly<Record<string, LearnerPracticeSkill>> = {
  listening: 'listening',
  speaking: 'speaking',
  reading: 'reading',
  writing: 'writing',
};

function normalizePath(pathname: string): string {
  const clean = (pathname.split(/[?#]/)[0] ?? '').replace(/\/+$/, '');
  return clean || '/';
}

export function isSelfStudySkillPath(pathname: string): boolean {
  return SELF_STUDY_SKILL_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isLearnerFocusPath(pathname: string): boolean {
  const clean = normalizePath(pathname);
  if (/^\/student\/tu-luyen\/.+/.test(clean)) return true;
  if (clean === '/student/luyen-cau' || clean.startsWith('/student/luyen-cau/')) return true;
  if (clean === '/student/cum-tu' || clean.startsWith('/student/cum-tu/')) return true;
  if (clean === '/student/video' || clean.startsWith('/student/video/')) return true;
  if (clean === '/student/luyen-noi' || clean.startsWith('/student/luyen-noi/')) return true;
  if (clean === '/student/on-tap' || clean.startsWith('/student/on-tap/')) return true;
  if (/^\/student\/bai-tap\/[^/]+/.test(clean)) return true;
  if (/^\/student\/de-thi\/lam-bai\/[^/]+/.test(clean)) return true;
  if (clean === '/student/de-thi/tao-de' || clean.startsWith('/student/de-thi/tao-de/')) {
    return true;
  }
  return false;
}

function labelForReturnPath(target: string): string {
  const clean = normalizePath(target);
  if (clean === '/student') return 'Về Hôm nay';
  if (clean.startsWith('/student/bai-tap')) return 'Về bài tập';
  if (clean.startsWith('/student/de-thi')) return 'Về đề thi';
  if (clean.startsWith('/student/tu-luyen')) return 'Về chọn ôn';
  if (clean.startsWith('/student/lo-trinh')) return 'Về lộ trình';
  if (clean.startsWith('/student/nang-luc')) return 'Về năng lực';
  if (/^\/student\/lich-hoc\/[^/]+/.test(clean)) return 'Về buổi học';
  if (clean.startsWith('/student/lich-hoc')) return 'Về lịch học';
  if (clean.startsWith('/student/bang-hoc')) return 'Về bảng học';
  if (clean.startsWith('/student/khoa-hoc')) return 'Về khóa học';
  return 'Quay về';
}

const NON_ENROLLMENT_STUDENT_ROUTES = [
  '/student/ho-so',
  '/student/khoa-hoc',
  '/student/tin-nhan',
  '/student/ho-tro',
  '/student/thong-bao',
] as const;

function hasTraversalSegment(rawPath: string): boolean {
  const pathPart = rawPath.split(/[?#]/)[0] ?? '';
  let decoded = pathPart;
  try {
    decoded = decodeURIComponent(pathPart);
  } catch {
    return true;
  }
  return decoded.split('/').some((seg) => seg === '..' || seg === '.');
}

function syncEnrollmentQuery(target: string, enrollmentId: string | null): string {
  if (!enrollmentId) return target;
  const hashIdx = target.indexOf('#');
  const hash = hashIdx >= 0 ? target.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? target.slice(0, hashIdx) : target;
  const queryIdx = withoutHash.indexOf('?');
  const pathPart = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
  const searchPart = queryIdx >= 0 ? withoutHash.slice(queryIdx + 1) : '';
  const clean = normalizePath(pathPart);
  if (
    NON_ENROLLMENT_STUDENT_ROUTES.some(
      (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
    )
  ) {
    return target;
  }
  const params = new URLSearchParams(searchPart);
  params.set('ho-so', enrollmentId);
  const query = params.toString();
  return `${pathPart}${query ? `?${query}` : ''}${hash}`;
}

function extractSafeReturnTo(locationState: unknown): string | null {
  if (!locationState || typeof locationState !== 'object') return null;
  const candidate = (locationState as { returnTo?: unknown }).returnTo;
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return null;
  }
  if (hasTraversalSegment(trimmed)) return null;
  const clean = normalizePath(trimmed);
  if (clean !== '/student' && !clean.startsWith('/student/')) {
    return null;
  }
  if (isLearnerFocusPath(clean)) return null;
  return trimmed;
}

export function resolveSafeDashboardReturnTo(locationState: unknown): string | null {
  return extractSafeReturnTo(locationState);
}

export function resolveLearnerFocusMeta(
  pathname: string,
  suffixOrSearch: string | URLSearchParams,
  locationState?: unknown,
): LearnerFocusMeta {
  const clean = normalizePath(pathname);
  const enrollmentId =
    typeof suffixOrSearch === 'string'
      ? enrollmentIdFromSuffix(suffixOrSearch)
      : suffixOrSearch.get('ho-so');
  const safeReturnTo = extractSafeReturnTo(locationState);

  let defaultReturnPath = '/student/tu-luyen';
  let defaultReturnLabel = 'Về chọn ôn';
  let title = 'Ôn tập';
  let iconKey: LearnerFocusIconKey = 'sparkles';
  let skill: LearnerPracticeSkill | undefined;

  if (/^\/student\/bai-tap\/[^/]+/.test(clean)) {
    defaultReturnPath = '/student/bai-tap';
    defaultReturnLabel = 'Về bài tập';
    title = 'Bài tập';
    iconKey = 'assignment';
  } else if (/^\/student\/de-thi\/lam-bai\/[^/]+/.test(clean)) {
    defaultReturnPath = '/student/de-thi';
    defaultReturnLabel = 'Về đề thi';
    title = 'Làm bài thi';
    iconKey = 'exam';
  } else if (clean === '/student/de-thi/tao-de' || clean.startsWith('/student/de-thi/tao-de/')) {
    defaultReturnPath = '/student/de-thi';
    defaultReturnLabel = 'Về đề thi';
    title = 'Tạo đề thi';
    iconKey = 'exam';
  } else if (clean === '/student/tu-luyen/nghe' || clean.startsWith('/student/tu-luyen/nghe/')) {
    title = 'Ôn Nghe';
    iconKey = 'headphones';
    skill = 'listening';
  } else if (clean === '/student/tu-luyen/noi' || clean.startsWith('/student/tu-luyen/noi/')) {
    title = 'Ôn Nói';
    iconKey = 'microphone';
    skill = 'speaking';
  } else if (clean === '/student/tu-luyen/doc' || clean.startsWith('/student/tu-luyen/doc/')) {
    title = 'Ôn Đọc';
    iconKey = 'reading';
    skill = 'reading';
  } else if (clean === '/student/tu-luyen/viet' || clean.startsWith('/student/tu-luyen/viet/')) {
    title = 'Ôn Viết';
    iconKey = 'writing';
    skill = 'writing';
  } else if (clean.startsWith('/student/tu-luyen/phien/')) {
    title = 'Phiên ôn tập';
    iconKey = 'sparkles';
  } else if (clean === '/student/luyen-cau' || clean.startsWith('/student/luyen-cau/')) {
    title = 'Chép & dịch câu';
    iconKey = 'sentence';
  } else if (clean === '/student/cum-tu' || clean.startsWith('/student/cum-tu/')) {
    title = 'Cụm từ thực chiến';
    iconKey = 'phrases';
  } else if (clean === '/student/video' || clean.startsWith('/student/video/')) {
    title = 'Video & Shadowing';
    iconKey = 'video';
  } else if (clean === '/student/luyen-noi' || clean.startsWith('/student/luyen-noi/')) {
    title = 'Luyện nói với AI';
    iconKey = 'speaking-ai';
  } else if (clean === '/student/on-tap' || clean.startsWith('/student/on-tap/')) {
    title = 'Ôn tập & Sổ tay';
    iconKey = 'review';
  }

  return {
    title,
    iconKey,
    ...(skill ? { skill } : {}),
    returnTo: safeReturnTo
      ? syncEnrollmentQuery(safeReturnTo, enrollmentId)
      : appendEnrollmentQuery(defaultReturnPath, enrollmentId),
    returnLabel: safeReturnTo ? labelForReturnPath(safeReturnTo) : defaultReturnLabel,
  };
}

export function resolveLegacyPracticeRedirect(
  searchParams: URLSearchParams,
  hash = '',
): string | null {
  const cleanHash = hash && hash !== '#' ? (hash.startsWith('#') ? hash : `#${hash}`) : '';

  const modeParam = searchParams.get('che-do')?.trim().toLowerCase() ?? null;
  const mucParam = searchParams.get('muc')?.trim().toLowerCase() ?? null;
  const modeTarget = modeParam ? LEGACY_PRACTICE_MODE_ROUTES[modeParam] : undefined;
  const mucTarget = !modeTarget && mucParam ? LEGACY_PRACTICE_MODE_ROUTES[mucParam] : undefined;
  const studioTarget = modeTarget ?? mucTarget;
  if (studioTarget) {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('che-do');
    if (mucParam && LEGACY_PRACTICE_MODE_ROUTES[mucParam]) {
      nextParams.delete('muc');
    }
    const query = nextParams.toString();
    return `${studioTarget}${query ? `?${query}` : ''}${cleanHash}`;
  }

  if (mucParam === 'so-tu' || searchParams.get('den-han') === '1') {
    const nextParams = new URLSearchParams(searchParams);
    if (mucParam === 'so-tu') {
      nextParams.delete('muc');
      if (!nextParams.has('xem')) {
        nextParams.set('xem', 'danh-sach');
      }
    }
    const query = nextParams.toString();
    return `/student/on-tap${query ? `?${query}` : ''}${cleanHash}`;
  }

  const rawSkill = searchParams.get('ky-nang')?.trim().toLowerCase() ?? null;
  const resolvedSkill = rawSkill ? VALID_SKILL_PARAMS[rawSkill] : undefined;
  if (resolvedSkill) {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('ky-nang');
    const query = nextParams.toString();
    return `/student/tu-luyen/${PRACTICE_SKILL_SLUGS[resolvedSkill]}${query ? `?${query}` : ''}${cleanHash}`;
  }

  const sessionId = searchParams.get('phien')?.trim() ?? '';
  if (sessionId) {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('phien');
    const query = nextParams.toString();
    return `/student/tu-luyen/phien/${encodeURIComponent(sessionId)}${query ? `?${query}` : ''}${cleanHash}`;
  }

  if (
    searchParams.get('loi') ||
    searchParams.get('loi-buoi-hoc') ||
    searchParams.get('ghi-nho') ||
    searchParams.get('muc-tieu')
  ) {
    const query = searchParams.toString();
    return `/student/tu-luyen/doc${query ? `?${query}` : ''}${cleanHash}`;
  }

  return null;
}

export function appendEnrollmentQuery(target: string, enrollmentId: string | null): string {
  if (!enrollmentId) return target;
  return target + (target.includes('?') ? '&' : '?') + 'ho-so=' + encodeURIComponent(enrollmentId);
}

function enrollmentIdFromSuffix(suffixOrSearch: string): string | null {
  const query = suffixOrSearch.startsWith('?') ? suffixOrSearch.slice(1) : suffixOrSearch;
  if (!query) return null;
  return new URLSearchParams(query).get('ho-so');
}

export function isLearnerNavItemGroupedActive(itemPath: string, pathname: string): boolean {
  if (itemPath === '/student/lo-trinh') {
    return (
      pathname.startsWith('/student/nang-luc') ||
      pathname.startsWith('/student/bang-hoc') ||
      pathname.startsWith('/student/tien-bo') ||
      pathname.startsWith('/student/lich-su-hoc')
    );
  }
  if (itemPath === '/student/lich-hoc') {
    return pathname.startsWith('/student/lop-hoc');
  }
  if (itemPath === '/student/tu-luyen') {
    return (
      pathname.startsWith('/student/tu-luyen/') ||
      pathname.startsWith('/student/luyen-cau') ||
      pathname.startsWith('/student/cum-tu') ||
      pathname.startsWith('/student/video') ||
      pathname.startsWith('/student/luyen-noi') ||
      pathname.startsWith('/student/on-tap')
    );
  }
  return false;
}

export function isLearnerMobileNavItemGroupedActive(itemPath: string, pathname: string): boolean {
  if (isLearnerNavItemGroupedActive(itemPath, pathname)) {
    return true;
  }
  if (itemPath === '/student/tu-luyen') {
    return pathname.startsWith('/student/de-thi');
  }
  return false;
}

export function buildLearnerFolderTabs(
  pathname: string,
  suffixOrSearch: string | URLSearchParams,
): LearnerFolderTabItem[] {
  if (isSelfStudySkillPath(pathname) || isLearnerFocusPath(pathname)) {
    return [];
  }

  const enrollmentId =
    typeof suffixOrSearch === 'string'
      ? enrollmentIdFromSuffix(suffixOrSearch)
      : suffixOrSearch.get('ho-so');
  const link = (path: string) => appendEnrollmentQuery(path, enrollmentId);

  if (
    pathname.startsWith('/student/lich-hoc') ||
    pathname.startsWith('/student/lop-hoc') ||
    pathname.startsWith('/student/hoc-phi') ||
    pathname.startsWith('/student/khoa-hoc')
  ) {
    return [
      {
        label: 'Lịch học',
        to: link('/student/lich-hoc'),
        active: pathname.startsWith('/student/lich-hoc') || pathname.startsWith('/student/lop-hoc'),
      },
      {
        label: 'Học phí',
        to: link('/student/hoc-phi'),
        active: pathname.startsWith('/student/hoc-phi'),
      },
      {
        label: 'Khóa học',
        to: '/student/khoa-hoc',
        active: pathname.startsWith('/student/khoa-hoc'),
      },
      {
        label: 'Bảng học',
        to: link('/student/bang-hoc'),
        active: pathname === '/student/bang-hoc',
      },
    ];
  }

  if (
    pathname.startsWith('/student/ho-so') ||
    pathname.startsWith('/student/thong-bao') ||
    pathname.startsWith('/student/tin-nhan') ||
    pathname.startsWith('/student/ho-tro')
  ) {
    return [
      { label: 'Tổng quan', to: link('/student'), active: pathname === '/student' },
      {
        label: 'Tin nhắn',
        to: '/student/tin-nhan',
        active: pathname.startsWith('/student/tin-nhan'),
      },
      {
        label: 'Hỗ trợ',
        to: '/student/ho-tro',
        active: pathname.startsWith('/student/ho-tro'),
      },
      {
        label: 'Thông báo',
        to: '/student/thong-bao',
        active: pathname.startsWith('/student/thong-bao'),
      },
      { label: 'Hồ sơ', to: '/student/ho-so', active: pathname.startsWith('/student/ho-so') },
    ];
  }

  const isLearningRecordPath =
    pathname === '/student/lo-trinh' ||
    pathname.startsWith('/student/nang-luc') ||
    pathname.startsWith('/student/tien-bo') ||
    pathname.startsWith('/student/lich-su-hoc');

  return [
    { label: 'Tổng quan', to: link('/student'), active: pathname === '/student' },
    { label: 'Lộ trình', to: link('/student/lo-trinh'), active: isLearningRecordPath },
    { label: 'Bảng học', to: link('/student/bang-hoc'), active: pathname === '/student/bang-hoc' },
    {
      label: 'Bài tập',
      to: link('/student/bai-tap'),
      active: pathname.startsWith('/student/bai-tap'),
    },
  ];
}

export function buildMobilePracticeSubNav(
  pathname: string,
  suffixOrSearch: string | URLSearchParams,
): LearnerFolderTabItem[] | null {
  const clean = normalizePath(pathname);
  if (clean !== '/student/tu-luyen' && clean !== '/student/de-thi') {
    return null;
  }
  const enrollmentId =
    typeof suffixOrSearch === 'string'
      ? enrollmentIdFromSuffix(suffixOrSearch)
      : suffixOrSearch.get('ho-so');
  const link = (path: string) => appendEnrollmentQuery(path, enrollmentId);

  return [
    {
      label: 'Chọn ôn',
      to: link('/student/tu-luyen'),
      active: clean === '/student/tu-luyen',
    },
    {
      label: 'Thi & Đề',
      to: link('/student/de-thi'),
      active: clean === '/student/de-thi',
    },
  ];
}
