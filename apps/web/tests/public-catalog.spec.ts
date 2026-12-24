import { expect, test } from '@playwright/test';
import type { User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const courseId = '00000000-0000-4000-8000-000000000801';
const trialCourseId = '00000000-0000-4000-8000-000000000802';
const teacherId = '00000000-0000-4000-8000-000000000803';
const adminId = '00000000-0000-4000-8000-000000000899';

const publicCourses = [
  {
    id: courseId,
    code: 'IELTS-80',
    title: 'IELTS Speaking Intensive 1-1',
    description: 'Luyện phản xạ Speaking Part 1-3 cùng giáo viên 8.5.',
    syllabus_json: [
      {
        title: 'Chặng 1: Fluency & Pronunciation',
        description: 'Chuẩn hóa ngữ điệu',
        lessons_count: 6,
      },
      { title: 'Chặng 2: Part 2 & Part 3 Mock', lessons_count: 6 },
    ],
    cefr_from: 'B1',
    cefr_to: 'C1',
    package_units: 12,
    lesson_duration_minutes: 50,
    credit_validity_days: 90,
    price_vnd: 4800000,
    onboarding_policy: 'diagnostic_required',
    is_trial_eligible: false,
    cover_image_url: null,
    created_at: '2026-11-01T00:00:00Z',
  },
  {
    id: trialCourseId,
    code: 'TRIAL-30',
    title: 'Buổi học thử 1-1 (30 phút)',
    description: 'Trải nghiệm đánh giá năng lực và làm quen phương pháp.',
    syllabus_json: [],
    cefr_from: 'A1',
    cefr_to: 'B2',
    package_units: 1,
    lesson_duration_minutes: 30,
    credit_validity_days: 30,
    price_vnd: 99000,
    onboarding_policy: 'flexible',
    is_trial_eligible: true,
    cover_image_url: null,
    created_at: '2026-11-02T00:00:00Z',
  },
];

const publicTeacher = {
  id: teacherId,
  display_name: 'Cô Lan Anh',
  headline: 'IELTS 8.5 & Business English Coach',
  bio: 'Hơn 7 năm giảng dạy tiếng Anh giao tiếp và luyện thi IELTS 1-1.',
  specialties: 'IELTS Speaking, Business English',
  experience_years: 7,
  languages: ['vi', 'en'],
  certifications: [{ title: 'CELTA', issuer: 'Cambridge', year: 2021 }],
  intro_video_url: 'https://www.youtube.com/watch?v=demo123',
  avatar_url: null,
  timezone: 'Asia/Ho_Chi_Minh',
  avg_rating: 4.9,
  review_count: 24,
  created_at: '2026-10-15T00:00:00Z',
};

function makeUser(role: 'teacher' | 'admin'): User {
  return {
    id: role === 'teacher' ? teacherId : adminId,
    email: `${role}@example.invalid`,
    display_name: role === 'teacher' ? 'Cô Lan Anh' : 'Admin F07',
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    admin_roles:
      role === 'admin'
        ? [{ id: '00000000-0000-4000-8000-000000000099', slug: 'super_admin', name: 'Super Admin' }]
        : [],
  };
}

test('/khoa-hoc, /giao-vien, /giao-vien/:id, and legal pages render publicly with CTA to /dang-ky', async ({
  page,
}) => {
  const authMeRequests: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') {
      authMeRequests.push(path);
      return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    }
    if (path === '/api/v1/public/courses') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const trial = url.searchParams.get('is_trial_eligible');
      const items = publicCourses.filter(
        (c) =>
          (!q || c.title.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)) &&
          (!trial || String(c.is_trial_eligible) === trial),
      );
      return route.fulfill({ json: { items, next_cursor: null } });
    }
    if (path === `/api/v1/public/courses/${courseId}`) {
      return route.fulfill({ json: publicCourses[0] });
    }
    if (path === '/api/v1/public/teachers') {
      return route.fulfill({ json: { items: [publicTeacher], next_cursor: null } });
    }
    if (path === `/api/v1/public/teachers/${teacherId}`) {
      return route.fulfill({ json: publicTeacher });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  // 1. /khoa-hoc
  await page.goto('/khoa-hoc');
  await expect(page.getByRole('heading', { level: 1, name: /Khóa học/ })).toBeVisible();
  await expect(page.getByText('IELTS Speaking Intensive 1-1')).toBeVisible();
  await expect(page.getByText('50 phút / buổi')).toBeVisible();
  await expect(page.getByText('B1 – C1')).toBeVisible();
  await expect(page.getByText('Chặng 1: Fluency & Pronunciation')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Đăng ký học' }).first()).toHaveAttribute(
    'href',
    '/dang-ky',
  );

  // Filter trial courses
  await page.getByLabel('Chỉ xem gói học thử').check();
  await expect(page.getByText('Buổi học thử 1-1 (30 phút)')).toBeVisible();
  await expect(page.getByText('IELTS Speaking Intensive 1-1')).toHaveCount(0);

  // 2. /giao-vien & /giao-vien/:id
  await page.goto('/giao-vien');
  await expect(page.getByRole('heading', { level: 1, name: /Đội ngũ giáo viên/ })).toBeVisible();
  await expect(page.getByText('Cô Lan Anh')).toBeVisible();
  await expect(page.getByText('IELTS 8.5 & Business English Coach')).toBeVisible();
  await expect(page.getByText('4.9')).toBeVisible();
  await page.getByRole('link', { name: /Xem hồ sơ/ }).click();

  await expect(page).toHaveURL(new RegExp(`/giao-vien/${teacherId}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Cô Lan Anh' })).toBeVisible();
  await expect(page.getByText('CELTA')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Đăng ký học' }).first()).toHaveAttribute(
    'href',
    '/dang-ky',
  );

  // 3. Legal pages
  await page.goto('/dieu-khoan');
  await expect(page.getByRole('heading', { level: 1, name: /Điều khoản sử dụng/ })).toBeVisible();

  await page.goto('/chinh-sach-bao-mat');
  await expect(page.getByRole('heading', { level: 1, name: /Chính sách bảo mật/ })).toBeVisible();

  await page.goto('/chinh-sach-hoan-huy');
  await expect(
    page.getByRole('heading', { level: 1, name: /Chính sách hoàn tiền và hủy buổi/ }),
  ).toBeVisible();

  expect(authMeRequests).toEqual([]);
});

test('teacher submits public profile draft with pending badge and admin approves it', async ({
  page,
}) => {
  let role: 'teacher' | 'admin' = 'teacher';
  let profileVersion = 1;
  let reviewStatus: 'approved' | 'pending_review' | 'rejected' = 'approved';
  let pendingProfile: Record<string, unknown> | null = null;
  let bio = '';
  let headline: string | null = null;
  let specialties = '';
  let experienceYears = 0;
  let isListedPublicly = false;
  let approvedCalls = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === '/api/v1/auth/me') {
      return route.fulfill({ json: makeUser(role) });
    }
    if (path === '/api/v1/auth/csrf') {
      return route.fulfill({ json: { csrf_token: 'f'.repeat(64) } });
    }
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/api/v1/notifications/preferences') {
      return route.fulfill({
        json: {
          user_id: teacherId,
          email_booking_enabled: true,
          email_billing_enabled: true,
          email_learning_enabled: true,
          email_marketing_enabled: false,
          version: 1,
          updated_at: null,
        },
      });
    }
    if (path === '/api/v1/auth/sessions') {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === '/api/v1/teachers/me/payout-account') {
      return route.fulfill({
        json: {
          user_id: teacherId,
          bank_bin: null,
          bank_name: null,
          bank_account_number: null,
          bank_account_holder: null,
          version: 1,
        },
      });
    }
    if (path === '/api/v1/teachers/me/profile' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          user_id: teacherId,
          display_name: 'Cô Lan Anh',
          bio,
          headline,
          specialties,
          experience_years: experienceYears,
          languages: ['vi', 'en'],
          intro_video_url: null,
          certifications: [],
          avatar_r2_key: null,
          avatar_url: null,
          is_listed_publicly: isListedPublicly,
          pending_profile_json: pendingProfile,
          profile_review_status: reviewStatus,
          profile_review_note: null,
          avg_rating: null,
          review_count: 0,
          timezone: 'Asia/Ho_Chi_Minh',
          default_meeting_url: null,
          version: profileVersion,
        },
      });
    }
    if (path === '/api/v1/teachers/me/profile' && req.method() === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>;
      profileVersion += 1;
      reviewStatus = 'pending_review';
      pendingProfile = {
        headline: body.headline,
        bio: body.bio,
        specialties: body.specialties,
        experience_years: body.experience_years,
        languages: body.languages,
        intro_video_url: body.intro_video_url,
        certifications: body.certifications,
        is_listed_publicly: body.is_listed_publicly,
      };
      return route.fulfill({
        json: {
          user_id: teacherId,
          display_name: 'Cô Lan Anh',
          bio,
          headline,
          specialties,
          experience_years: experienceYears,
          languages: ['vi', 'en'],
          intro_video_url: null,
          certifications: [],
          avatar_r2_key: null,
          avatar_url: null,
          is_listed_publicly: isListedPublicly,
          pending_profile_json: pendingProfile,
          profile_review_status: reviewStatus,
          profile_review_note: null,
          avg_rating: null,
          review_count: 0,
          timezone: 'Asia/Ho_Chi_Minh',
          default_meeting_url: null,
          version: profileVersion,
        },
      });
    }
    if (path === '/api/v1/users' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          items: [makeUser('teacher')],
          next_cursor: null,
        },
      });
    }
    if (path === '/api/v1/admin/roles') {
      return route.fulfill({ json: { items: [] } });
    }
    if (path === `/api/v1/users/${teacherId}`) {
      return route.fulfill({ json: makeUser('teacher') });
    }
    if (path === `/api/v1/admin/teachers/${teacherId}/profile` && req.method() === 'GET') {
      return route.fulfill({
        json: {
          user_id: teacherId,
          display_name: 'Cô Lan Anh',
          bio,
          headline,
          specialties,
          experience_years: experienceYears,
          profile_url: null,
          hourly_rate_vnd: null,
          languages: ['vi', 'en'],
          intro_video_url: null,
          certifications: [],
          avatar_r2_key: null,
          avatar_url: null,
          is_listed_publicly: isListedPublicly,
          pending_profile_json: pendingProfile,
          profile_review_status: reviewStatus,
          profile_review_note: null,
          avg_rating: null,
          review_count: 0,
          timezone: 'Asia/Ho_Chi_Minh',
          default_meeting_url: null,
          version: profileVersion,
        },
      });
    }
    if (
      path === `/api/v1/admin/teachers/${teacherId}/profile-approval` &&
      req.method() === 'POST'
    ) {
      approvedCalls += 1;
      profileVersion += 1;
      reviewStatus = 'approved';
      bio = String(pendingProfile?.bio ?? bio);
      headline = (pendingProfile?.headline as string | null) ?? headline;
      specialties = String(pendingProfile?.specialties ?? specialties);
      experienceYears = Number(pendingProfile?.experience_years ?? experienceYears);
      isListedPublicly = Boolean(pendingProfile?.is_listed_publicly);
      pendingProfile = null;
      return route.fulfill({
        json: {
          user_id: teacherId,
          display_name: 'Cô Lan Anh',
          bio,
          headline,
          specialties,
          experience_years: experienceYears,
          profile_url: null,
          hourly_rate_vnd: null,
          languages: ['vi', 'en'],
          intro_video_url: null,
          certifications: [],
          avatar_r2_key: null,
          avatar_url: null,
          is_listed_publicly: isListedPublicly,
          pending_profile_json: null,
          profile_review_status: 'approved',
          profile_review_note: null,
          avg_rating: null,
          review_count: 0,
          timezone: 'Asia/Ho_Chi_Minh',
          default_meeting_url: null,
          version: profileVersion,
        },
      });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  // Teacher edits public profile
  await page.goto('/teacher/thong-tin');
  await page.getByLabel('Tiêu đề nổi bật').fill('IELTS 8.5 Coach');
  await page.getByLabel('Chuyên môn giảng dạy').fill('IELTS Speaking');
  await page.getByLabel('Số năm kinh nghiệm').fill('7');
  await page.getByLabel('Giới thiệu bản thân').fill('Giảng viên 7 năm kinh nghiệm.');
  await page.getByLabel('Hiển thị trên danh mục giáo viên công khai').check();
  await page.getByRole('button', { name: 'Gửi duyệt hồ sơ công khai' }).click();

  await expect(page.getByText('Đang chờ duyệt')).toBeVisible();

  // Admin approves pending profile
  role = 'admin';
  await page.goto('/admin/tai-khoan');
  await page.getByRole('button', { name: 'Xem tài khoản' }).first().click();
  await expect(page.getByText('IELTS 8.5 Coach')).toBeVisible();
  await page.getByRole('button', { name: 'Phê duyệt hồ sơ' }).click();
  await expect.poll(() => approvedCalls).toBe(1);
});

test('public catalog distinguishes paid vs free trial badges, exposes footer links, and preserves teacher slot context to /hoc-thu', async ({
  page,
}) => {
  const slotStart = '2026-12-26T02:00:00.000Z';
  const slotEnd = '2026-12-26T03:00:00.000Z';
  const [paidCourse, trialCourse] = publicCourses;
  if (!paidCourse || !trialCourse) {
    throw new Error('Missing course fixtures');
  }
  const coursesWithFreeAndPaidTrial = [
    {
      ...paidCourse,
      is_trial_eligible: true,
    },
    {
      ...trialCourse,
      price_vnd: 0,
      is_trial_eligible: true,
    },
  ];

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;
    if (pathname === '/api/v1/public/courses') {
      return route.fulfill({ json: { items: coursesWithFreeAndPaidTrial, next_cursor: null } });
    }
    if (pathname === '/api/v1/public/teachers') {
      return route.fulfill({ json: { items: [publicTeacher], next_cursor: null } });
    }
    if (pathname === `/api/v1/public/teachers/${teacherId}`) {
      return route.fulfill({ json: publicTeacher });
    }
    if (pathname === `/api/v1/public/teachers/${teacherId}/availability-preview`) {
      return route.fulfill({
        json: {
          teacher_id: teacherId,
          timezone: 'Asia/Ho_Chi_Minh',
          duration_minutes: 60,
          slots: [{ starts_at: slotStart, ends_at: slotEnd }],
        },
      });
    }
    if (pathname === `/api/v1/public/teachers/${teacherId}/reviews`) {
      return route.fulfill({
        json: { items: [], next_cursor: null, avg_rating: 4.9, review_count: 24 },
      });
    }
    if (pathname === '/api/v1/public/certificates/FD-2026-CERT01') {
      return route.fulfill({
        json: {
          certificate_code: 'FD-2026-CERT01',
          student_name_snapshot: 'Nguyễn Minh Anh',
          course_title_snapshot: 'Giao tiếp B1 Chuyên sâu',
          cefr_achieved: 'B1',
          issued_at: '2026-12-01T00:00:00.000Z',
          revoked_at: null,
          valid: true,
        },
      });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/khoa-hoc');
  await expect(page.getByText('Có học thử 1 buổi', { exact: true })).toBeVisible();
  await expect(page.getByText('Học thử miễn phí', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Tra cứu chứng chỉ' })).toHaveAttribute(
    'href',
    '/tra-cuu-chung-chi',
  );
  await expect(page.getByRole('link', { name: 'Nguồn ảnh và giấy phép' })).toHaveAttribute(
    'href',
    '/photo-credits.html',
  );

  await page.goto(`/giao-vien/${teacherId}`);
  const slotLink = page.locator('.teacher-schedule-slot').first();
  await expect(slotLink).toBeVisible();
  await slotLink.click();

  await expect(page).toHaveURL(
    new RegExp(`/hoc-thu\\?teacher=${teacherId}&slot=${encodeURIComponent(slotStart)}`),
  );
  const contextBanner = page.getByTestId('trial-selected-context');
  await expect(contextBanner).toBeVisible();
  await expect(contextBanner).toContainText('Cô Lan Anh');
  await expect(page.getByRole('link', { name: /Đăng ký nhận buổi học thử/ })).toHaveAttribute(
    'href',
    `/dang-ky?teacher=${teacherId}&slot=${encodeURIComponent(slotStart)}`,
  );

  // Public certificate lookup route reachable from footer, validates empty input, verifies valid & invalid codes
  await page.getByRole('link', { name: 'Tra cứu chứng chỉ' }).click();
  await expect(page).toHaveURL(/\/tra-cuu-chung-chi$/);
  await expect(page.getByTestId('public-certificate-lookup-card')).toBeVisible();
  await page.getByRole('button', { name: 'Xác thực' }).click();
  await expect(page.getByRole('alert')).toContainText('Hãy nhập mã chứng chỉ');

  await page.getByLabel('Mã chứng chỉ').fill('FD-2026-CERT01');
  await page.getByRole('button', { name: 'Xác thực' }).click();
  await expect(page).toHaveURL(/\/chung-chi\/FD-2026-CERT01$/);
  await expect(page.getByTestId('public-certificate-card')).toBeVisible();
  await expect(page.getByText('Chứng chỉ hợp lệ')).toBeVisible();
  await expect(page.getByText('Nguyễn Minh Anh')).toBeVisible();

  await page.getByRole('link', { name: /Tra cứu mã chứng chỉ khác/ }).click();
  await expect(page).toHaveURL(/\/tra-cuu-chung-chi$/);
  await page.getByLabel('Mã chứng chỉ').fill('INVALID-DEMO-01');
  await page.getByRole('button', { name: 'Xác thực' }).click();
  await expect(page).toHaveURL(/\/chung-chi\/INVALID-DEMO-01$/);
  await expect(page.getByRole('heading', { name: 'Không tìm thấy chứng chỉ' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Tra cứu mã khác' })).toHaveAttribute(
    'href',
    '/tra-cuu-chung-chi',
  );
});
