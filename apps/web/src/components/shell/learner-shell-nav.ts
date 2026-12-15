export interface LearnerFolderTabItem {
  label: string;
  to: string;
  active: boolean;
}

export type LearnerDesktopNavIconKey =
  | 'home'
  | 'calendar'
  | 'map'
  | 'clipboard'
  | 'sparkles'
  | 'headphones'
  | 'book'
  | 'video'
  | 'microphone'
  | 'cards'
  | 'exam'
  | 'wallet';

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
    label: 'Tự luyện kỹ năng',
    items: [
      { to: '/student/tu-luyen', label: 'Luyện 4 kỹ năng', iconKey: 'sparkles' },
      { to: '/student/luyen-cau', label: 'Chép & dịch câu', iconKey: 'headphones' },
      { to: '/student/cum-tu', label: 'Cụm từ thực chiến', iconKey: 'book' },
      { to: '/student/video', label: 'Video & Shadowing', iconKey: 'video' },
      { to: '/student/luyen-noi', label: 'Luyện nói với AI', iconKey: 'microphone' },
      { to: '/student/on-tap', label: 'Ôn tập & Sổ tay', iconKey: 'cards' },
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

export function isSelfStudySkillPath(pathname: string): boolean {
  return SELF_STUDY_SKILL_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function resolveLegacyPracticeRedirect(
  searchParams: URLSearchParams,
  hash = '',
): string | null {
  const modeParam = searchParams.get('che-do')?.trim().toLowerCase() ?? null;
  const mucParam = searchParams.get('muc')?.trim().toLowerCase() ?? null;
  const modeTarget = modeParam ? LEGACY_PRACTICE_MODE_ROUTES[modeParam] : undefined;
  const mucTarget = !modeTarget && mucParam ? LEGACY_PRACTICE_MODE_ROUTES[mucParam] : undefined;
  const targetPath = modeTarget ?? mucTarget;
  if (!targetPath) return null;

  const nextParams = new URLSearchParams(searchParams);
  nextParams.delete('che-do');
  if (mucParam && LEGACY_PRACTICE_MODE_ROUTES[mucParam]) {
    nextParams.delete('muc');
  }
  const query = nextParams.toString();
  const cleanHash = hash && hash !== '#' ? (hash.startsWith('#') ? hash : `#${hash}`) : '';
  return `${targetPath}${query ? `?${query}` : ''}${cleanHash}`;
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
  return false;
}

export function isLearnerMobileNavItemGroupedActive(itemPath: string, pathname: string): boolean {
  if (isLearnerNavItemGroupedActive(itemPath, pathname)) {
    return true;
  }
  if (itemPath === '/student/tu-luyen') {
    return (
      pathname.startsWith('/student/luyen-cau') ||
      pathname.startsWith('/student/cum-tu') ||
      pathname.startsWith('/student/video') ||
      pathname.startsWith('/student/luyen-noi') ||
      pathname.startsWith('/student/on-tap') ||
      pathname.startsWith('/student/de-thi')
    );
  }
  return false;
}

export function buildLearnerFolderTabs(
  pathname: string,
  suffixOrSearch: string | URLSearchParams,
): LearnerFolderTabItem[] {
  if (isSelfStudySkillPath(pathname)) {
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

  // Learning & analytics routes (/student, /student/lo-trinh, /student/bang-hoc,
  // /student/bai-tap, /student/nang-luc, /student/tien-bo, /student/lich-su-hoc)
  // share one consistent top folder-tab bar; in-page LearningLinks provides sub-views.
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
  if (!isSelfStudySkillPath(pathname)) {
    return null;
  }
  const enrollmentId =
    typeof suffixOrSearch === 'string'
      ? enrollmentIdFromSuffix(suffixOrSearch)
      : suffixOrSearch.get('ho-so');
  const link = (path: string) => appendEnrollmentQuery(path, enrollmentId);

  return [
    {
      label: '4 kỹ năng',
      to: link('/student/tu-luyen'),
      active: pathname.startsWith('/student/tu-luyen'),
    },
    {
      label: 'Chép & dịch',
      to: link('/student/luyen-cau'),
      active: pathname.startsWith('/student/luyen-cau'),
    },
    {
      label: 'Cụm từ',
      to: link('/student/cum-tu'),
      active: pathname.startsWith('/student/cum-tu'),
    },
    {
      label: 'Video',
      to: link('/student/video'),
      active: pathname.startsWith('/student/video'),
    },
    {
      label: 'Nói với AI',
      to: link('/student/luyen-noi'),
      active: pathname.startsWith('/student/luyen-noi'),
    },
    {
      label: 'Ôn tập',
      to: link('/student/on-tap'),
      active: pathname.startsWith('/student/on-tap'),
    },
    {
      label: 'Đề thi',
      to: link('/student/de-thi'),
      active: pathname.startsWith('/student/de-thi'),
    },
  ];
}
