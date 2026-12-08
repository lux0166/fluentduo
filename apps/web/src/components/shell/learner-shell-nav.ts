export interface LearnerFolderTabItem {
  label: string;
  to: string;
  active: boolean;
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
  if (itemPath === '/student/tu-luyen') {
    return pathname.startsWith('/student/on-tap') || pathname.startsWith('/student/de-thi');
  }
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

export function buildLearnerFolderTabs(
  pathname: string,
  suffixOrSearch: string | URLSearchParams,
): LearnerFolderTabItem[] {
  const enrollmentId =
    typeof suffixOrSearch === 'string'
      ? enrollmentIdFromSuffix(suffixOrSearch)
      : suffixOrSearch.get('ho-so');
  const link = (path: string) => appendEnrollmentQuery(path, enrollmentId);

  if (
    pathname.startsWith('/student/tu-luyen') ||
    pathname.startsWith('/student/de-thi') ||
    pathname.startsWith('/student/on-tap')
  ) {
    return [
      {
        label: 'Tự luyện AI',
        to: link('/student/tu-luyen'),
        active: pathname.startsWith('/student/tu-luyen'),
      },
      {
        label: 'Ôn tập',
        to: link('/student/on-tap'),
        active: pathname.startsWith('/student/on-tap'),
      },
      {
        label: 'Thi & Luyện đề',
        to: link('/student/de-thi'),
        active: pathname.startsWith('/student/de-thi'),
      },
    ];
  }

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
  if (
    !pathname.startsWith('/student/tu-luyen') &&
    !pathname.startsWith('/student/on-tap') &&
    !pathname.startsWith('/student/de-thi')
  ) {
    return null;
  }
  const enrollmentId =
    typeof suffixOrSearch === 'string'
      ? enrollmentIdFromSuffix(suffixOrSearch)
      : suffixOrSearch.get('ho-so');
  const link = (path: string) => appendEnrollmentQuery(path, enrollmentId);

  return [
    {
      label: 'Tự luyện AI',
      to: link('/student/tu-luyen'),
      active: pathname.startsWith('/student/tu-luyen'),
    },
    {
      label: 'Ôn tập',
      to: link('/student/on-tap'),
      active: pathname.startsWith('/student/on-tap'),
    },
    {
      label: 'Thi & Luyện đề',
      to: link('/student/de-thi'),
      active: pathname.startsWith('/student/de-thi'),
    },
  ];
}
