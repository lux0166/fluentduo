import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { resolveAdminBreadcrumb } from '../src/admin/admin-nav';
import { errorMessage } from '../src/copy';
import {
  dateKeyInTimezone,
  SERIES_MAX_WEEKS,
  SERIES_WEEK_OPTIONS,
  VIETNAM_TIMEZONE,
} from '../src/dates';
import { resolveNotificationDeepLink } from '../src/notifications-utils';

function readWebSrc(relPath: string): string {
  return readFileSync(resolve(import.meta.dirname, '../src', relPath), 'utf8');
}

test('resolveNotificationDeepLink normalizes /thong-bao by role and labels ticket/khieu-nai/de-thi/day-thay cleanly', () => {
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/thong-bao', entity_type: 'broadcast' }, 'student'),
    { to: '/student/thong-bao', label: 'Xem thông báo' },
  );
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/thong-bao', entity_type: 'broadcast' }, 'teacher'),
    { to: '/teacher/thong-bao', label: 'Xem thông báo' },
  );
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/thong-bao', entity_type: 'broadcast' }, 'admin'),
    { to: '/admin/thong-bao', label: 'Xem thông báo' },
  );

  assert.deepEqual(
    resolveNotificationDeepLink(
      { action_url: '/student/ho-tro', entity_type: 'ticket' },
      'student',
    ),
    { to: '/student/ho-tro', label: 'Xem yêu cầu hỗ trợ' },
  );
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/admin/lich-hoc/khieu-nai' }, 'admin'),
    { to: '/admin/lich-hoc/khieu-nai', label: 'Xem khiếu nại' },
  );
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/admin/lich-hoc/day-thay' }, 'admin'),
    { to: '/admin/lich-hoc/day-thay', label: 'Xem dạy thay' },
  );
  assert.deepEqual(
    resolveNotificationDeepLink(
      { action_url: '/teacher/de-thi', entity_type: 'exam_attempt' },
      'teacher',
    ),
    { to: '/teacher/de-thi', label: 'Xem đề thi' },
  );
  assert.deepEqual(
    resolveNotificationDeepLink(
      { action_url: '/admin/yeu-cau-ghi-danh?tab=changes', entity_type: 'enrollment' },
      'admin',
    ),
    { to: '/admin/yeu-cau-ghi-danh?tab=changes', label: 'Xem yêu cầu học vụ' },
  );
  assert.deepEqual(resolveNotificationDeepLink({ action_url: '/admin/dang-ky' }, 'admin'), {
    to: '/admin/dang-ky',
    label: 'Xem hồ sơ đăng ký',
  });
});

function apiErr(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code });
}

test('SERIES_MAX_WEEKS and copy.ts align with backend 12-week cadence and localize user-facing error codes', () => {
  assert.equal(SERIES_MAX_WEEKS, 12);
  assert.equal(SERIES_WEEK_OPTIONS[SERIES_WEEK_OPTIONS.length - 1], 12);
  assert.match(errorMessage(apiErr('INVALID_SERIES_CADENCE')), /2 đến 12 tuần/);

  const requiredCodes = [
    'TOO_EARLY',
    'INVALID_ATTACHMENT',
    'TOO_MANY_SSE_CONNECTIONS',
    'CLASSROOM_NOT_CONFIGURED',
    'SELF_MENTORING_NOT_ALLOWED',
    'ACTIVE_LESSONS',
    'FEEDBACK_ALREADY_SUBMITTED',
    'FEEDBACK_WINDOW_CLOSED',
    'LESSON_NOT_COMPLETED',
    'VOUCHER_CODE_EXISTS',
    'VOUCHER_NOT_FOUND',
    'REFERRAL_CODE_NOT_FOUND',
    'REFERRAL_ALREADY_APPLIED',
    'REFERRAL_FIRST_PAYMENT_ALREADY_COMPLETED',
    'SELF_REFERRAL_NOT_ALLOWED',
    'CONVERSATION_TURN_LIMIT',
    'ADAPTIVE_MIN_ANSWERS_REQUIRED',
    'ADAPTIVE_ITEM_UNAVAILABLE',
    'EMPTY_EXAM_PAPER',
    'NO_WRONG_QUESTIONS',
    'AI_AUDIO_UNAVAILABLE',
    'CREDIT_TRANSFER_STUDENT_MISMATCH',
    'ASSESSMENT_REQUIRED',
    'ALL_STAGES_COMPLETED',
    'GOOGLE_OAUTH_NOT_CONFIGURED',
    'GOOGLE_OAUTH_EXCHANGE_FAILED',
    'GOOGLE_REFRESH_TOKEN_MISSING',
  ];
  for (const code of requiredCodes) {
    const msg = errorMessage(apiErr(code));
    assert.notEqual(msg, 'Chưa thể hoàn tất yêu cầu. Hãy thử lại.', `Missing message for ${code}`);
    assert.ok(msg.length > 10, `Too short message for ${code}: ${msg}`);
  }
});

test('resolveAdminBreadcrumb resolves /admin/thang-danh-gia under /admin/khoa-hoc and supports /admin/yeu-cau-ghi-danh', () => {
  assert.deepEqual(resolveAdminBreadcrumb('/admin/thang-danh-gia'), {
    groupLabel: 'Học vụ',
    pageLabel: 'Thang đánh giá',
    groupHref: '/admin/khoa-hoc',
  });
  assert.deepEqual(resolveAdminBreadcrumb('/admin/yeu-cau-ghi-danh'), {
    groupLabel: 'Học vụ',
    pageLabel: 'Ghi danh & Thay đổi',
    groupHref: '/admin/ho-so',
  });
});

test('DashboardWorkQueue maps teacher_no_show status and clarifies admissions/today scope (R7-OBS-04)', () => {
  const utilsSrc = readWebSrc('admin/dashboard-utils.ts');
  const queueSrc = readWebSrc('admin/dashboard-work-queue.tsx');
  assert.match(utilsSrc, /'teacher_no_show'/);
  assert.match(queueSrc, /teacher_no_show:\s*'Giáo viên vắng'/);
  assert.match(queueSrc, /to="\/admin\/dang-ky"/);
  assert.match(queueSrc, /buổi quá hạn và/);
});

test('EnrollmentChangeModal computes pause min date in Vietnam timezone (never raw UTC ISO slice)', () => {
  const modalSrc = readWebSrc('enrollment-change-modal.tsx');
  assert.equal(modalSrc.includes('new Date().toISOString().slice(0, 10)'), false);
  assert.match(modalSrc, /dateKeyInTimezone\(new Date\(\), VIETNAM_TIMEZONE\)/);

  // Between 00:00 and 06:59 GMT+7, UTC is still the previous calendar day.
  const vnEarlyMorningUtc = new Date('2026-12-11T18:30:00.000Z'); // 2026-12-12 01:30 GMT+7
  assert.equal(dateKeyInTimezone(vnEarlyMorningUtc, VIETNAM_TIMEZONE), '2026-12-12');
});

test('StudentCatalog inline trial modal forwards startsAt/teacherName, reloads on error, displays timezone, and uses 44px touch targets', () => {
  const catalogSrc = readWebSrc('student-catalog.tsx');
  assert.match(catalogSrc, /startsAt:\s*selectedSlot\.starts_at/);
  assert.match(catalogSrc, /teacherName:\s*selectedTeacher\.display_name/);
  assert.match(catalogSrc, /slotsLoad\.reload\(\)/);
  assert.match(catalogSrc, /teachersLoad\.reload\(\)/);
  assert.match(catalogSrc, /Giờ Việt Nam \(GMT\+7\)/);
  assert.equal(catalogSrc.includes('min-h-10'), false);
});

test('EnrollmentRequestsAdmin honors ?tab=changes deep link query parameter', () => {
  const src = readWebSrc('admin/enrollment-requests.tsx');
  assert.match(src, /useSearchParams/);
  assert.match(src, /searchParams\.get\('tab'\)\s*===\s*'changes'/);
});

test('StudentJourneyCards keeps 0 VND free trial recognized even if bonus credit increases totalCredits', () => {
  const src = readWebSrc('trial-offer-cta.tsx');
  assert.match(src, /trialCourse\.price_vnd\s*===\s*0\s*\|\|\s*totalCredits\s*<=\s*trialUnits/);
});

test('Review fixes: resolveNotificationDeepLink labels billing/payroll/roadmap/progress/vocab/certificate/profile routes, AdminArea allows quality.view on buoi-hoc/:id, and catalog reloads retain state', () => {
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/student/hoc-phi?ho-so=e1' }, 'student'),
    { to: '/student/hoc-phi?ho-so=e1', label: 'Xem học phí' },
  );
  assert.deepEqual(resolveNotificationDeepLink({ action_url: '/teacher/thu-nhap' }, 'teacher'), {
    to: '/teacher/thu-nhap',
    label: 'Xem thu nhập',
  });
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/student/lo-trinh?ho-so=e1' }, 'student'),
    { to: '/student/lo-trinh?ho-so=e1', label: 'Xem lộ trình học' },
  );
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/student/tien-bo?ho-so=e1' }, 'student'),
    { to: '/student/tien-bo?ho-so=e1', label: 'Xem tiến bộ học tập' },
  );
  assert.deepEqual(
    resolveNotificationDeepLink({ action_url: '/student/on-tap?ho-so=e1' }, 'student'),
    { to: '/student/on-tap?ho-so=e1', label: 'Mở sổ từ vựng' },
  );
  assert.deepEqual(resolveNotificationDeepLink({ action_url: '/chung-chi/FD-001' }, 'student'), {
    to: '/chung-chi/FD-001',
    label: 'Xem chứng chỉ',
  });
  assert.deepEqual(resolveNotificationDeepLink({ action_url: '/teacher/hom-nay' }, 'teacher'), {
    to: '/teacher/hom-nay',
    label: 'Xem lịch hôm nay',
  });
  assert.deepEqual(
    resolveNotificationDeepLink(
      { action_url: '/admin/tai-khoan?vai-tro=teacher&tai-khoan=t1' },
      'admin',
    ),
    { to: '/admin/tai-khoan?vai-tro=teacher&tai-khoan=t1', label: 'Xem tài khoản' },
  );

  const adminSrc = readWebSrc('admin.tsx');
  assert.match(
    adminSrc,
    /path="buoi-hoc\/:id"[\s\S]*?'quality\.view'/,
    'Admin buoi-hoc/:id route must permit quality.view matching backend & low-quality alerts',
  );

  const catalogSrc = readWebSrc('student-catalog.tsx');
  const retainMatches = catalogSrc.match(/retainOnReload:\s*true/g) ?? [];
  assert.ok(
    retainMatches.length >= 2,
    'EnrollCourseModal must set retainOnReload: true on both teachersLoad and slotsLoad',
  );

  const reqSrc = readWebSrc('admin/enrollment-requests.tsx');
  assert.match(
    reqSrc,
    /setActiveTab\(searchParams\.get\('tab'\)\s*===\s*'changes'\s*\?\s*'changes'\s*:\s*'enrollments'\)/,
    'EnrollmentRequestsAdmin must reset tab to enrollments when ?tab is cleared',
  );
});
