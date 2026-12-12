import { expect, test } from '@playwright/test';
import type { User } from '../src/api';

const uid = (part: number) => '00000000-0000-4000-8000-' + String(part).padStart(12, '0');

test('F14: teacher connects, syncs, and disconnects Google Calendar in staff profile and availability', async ({
  page,
}) => {
  const teacherId = uid(901);
  const teacherUser: User = {
    id: teacherId,
    display_name: 'Cô Lan Anh',
    email: 'lananh@example.invalid',
    status: 'active',
    roles: ['teacher'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };

  let connected = false;
  let lastSyncedAt: string | null = null;
  let busyCount = 0;

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    if (path === '/auth/me') return route.fulfill({ json: teacherUser });
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-gcal' } });
    if (path === '/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/notifications/preferences') {
      return route.fulfill({
        json: {
          email_lessons: true,
          email_billing: true,
          email_learning: true,
          email_marketing: false,
          quiet_hours_start: null,
          quiet_hours_end: null,
          version: 1,
        },
      });
    }
    if (path === '/auth/sessions') return route.fulfill({ json: { items: [] } });
    if (path === '/teachers/me/profile') {
      return route.fulfill({
        json: {
          user_id: teacherId,
          display_name: teacherUser.display_name,
          bio: 'IELTS tutor',
          headline: null,
          specialties: 'IELTS',
          experience_years: 4,
          languages: ['vi', 'en'],
          intro_video_url: null,
          certifications: [],
          avatar_r2_key: null,
          avatar_url: null,
          is_listed_publicly: false,
          pending_profile_json: null,
          profile_review_status: 'approved',
          profile_review_note: null,
          avg_rating: null,
          review_count: 0,
          timezone: 'Asia/Ho_Chi_Minh',
          buffer_minutes: 0,
          max_lessons_per_day: null,
          default_meeting_url: null,
          version: 1,
        },
      });
    }
    if (path === '/teachers/me/payout-account') {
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
    if (path === '/teacher/integrations/google-calendar' && req.method() === 'GET') {
      return route.fulfill({
        json: {
          connected,
          provider: 'google',
          calendar_email: connected ? 'lananh.gcal@gmail.com' : null,
          calendar_id: 'primary',
          sync_two_way: true,
          last_synced_at: lastSyncedAt,
          sync_error_code: null,
          busy_blocks_count: busyCount,
        },
      });
    }
    if (path === '/teacher/integrations/google-calendar/connect') {
      return route.fulfill({
        json: {
          auth_url: '/api/v1/integrations/google-calendar/callback?code=sandbox_code_1&state=ok',
          state: 'ok',
          mode: 'sandbox',
        },
      });
    }
    if (path === '/integrations/google-calendar/callback') {
      connected = true;
      return route.fulfill({
        json: {
          connected: true,
          provider: 'google',
          calendar_email: 'lananh.gcal@gmail.com',
          calendar_id: 'primary',
          sync_two_way: true,
          last_synced_at: null,
          sync_error_code: null,
          busy_blocks_count: 0,
        },
      });
    }
    if (path === '/teacher/integrations/google-calendar/sync' && req.method() === 'POST') {
      lastSyncedAt = '2026-12-01T10:00:00.000Z';
      busyCount = 2;
      return route.fulfill({
        json: {
          connected: true,
          provider: 'google',
          calendar_email: 'lananh.gcal@gmail.com',
          calendar_id: 'primary',
          sync_two_way: true,
          last_synced_at: lastSyncedAt,
          sync_error_code: null,
          busy_blocks_count: busyCount,
        },
      });
    }
    if (path === '/teacher/integrations/google-calendar' && req.method() === 'DELETE') {
      connected = false;
      lastSyncedAt = null;
      busyCount = 0;
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/teacher-availabilities' || path === '/lessons') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/teacher/thong-tin');
  const card = page.getByTestId('teacher-google-calendar-card');
  await expect(card).toBeVisible();
  await page.getByTestId('gcal-connect-button').click();
  await expect(card.getByText('Hệ thống chưa cấu hình kết nối Google Calendar.')).toBeVisible();

  connected = true;
  await page.reload();
  await expect(card.getByText('lananh.gcal@gmail.com')).toBeVisible();

  await page.getByTestId('gcal-sync-button').click();
  await expect(card.getByText('2 sự kiện')).toBeVisible();

  await page.goto('/teacher/gio-ranh');
  await expect(page.getByTestId('teacher-google-calendar-card')).toBeVisible();
  await page.getByTestId('gcal-disconnect-button').click();
  await expect(page.getByTestId('gcal-connect-button')).toBeVisible();
});

test('F16: public certificate lookup, student display_name edit, PDPD export and account deletion UI', async ({
  page,
}) => {
  await page.route('**/api/v1/public/certificates/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/FD-2026-CERT01')) {
      return route.fulfill({
        json: {
          id: uid(950),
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

  await page.goto('/chung-chi/FD-2026-CERT01');
  await expect(page.getByTestId('public-certificate-card')).toBeVisible();
  await expect(page.getByText('Chứng chỉ hợp lệ')).toBeVisible();
  await expect(page.getByText('Nguyễn Minh Anh')).toBeVisible();
  await expect(page.getByText('Giao tiếp B1 Chuyên sâu')).toBeVisible();

  await page.goto('/chung-chi/INVALID-CODE');
  await expect(page.getByRole('heading', { name: 'Không tìm thấy chứng chỉ' })).toBeVisible();

  // Student profile + PDPD settings
  const studentId = uid(910);
  let studentUser: User | null = {
    id: studentId,
    display_name: 'Minh Anh',
    email: 'minhanh@example.invalid',
    status: 'active',
    roles: ['student'],
    permissions: [],
    admin_roles: [],
    must_change_password: false,
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
  };
  let profile = {
    user_id: studentId,
    display_name: 'Minh Anh',
    contact: '0901234567',
    target_description: 'Đạt B1 trong 3 tháng',
    timezone: 'Asia/Ho_Chi_Minh',
    weekly_study_goal_days: 4,
    cefr_target: 'B1',
    target_deadline: null,
    preferred_skills: ['speaking'],
    version: 1,
  };
  const privacyItems: Array<Record<string, unknown>> = [];

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    if (path === '/auth/me') {
      return studentUser
        ? route.fulfill({ json: studentUser })
        : route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
    }
    if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-pdpd' } });
    if (path === '/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }
    if (path === '/notifications/preferences') {
      return route.fulfill({
        json: {
          email_lessons: true,
          email_billing: true,
          email_learning: true,
          email_marketing: false,
          quiet_hours_start: null,
          quiet_hours_end: null,
          version: 1,
        },
      });
    }
    if (path === '/ai-consents') {
      return route.fulfill({ json: { consented: true, effective_allowed: true } });
    }
    if (path === '/auth/sessions') return route.fulfill({ json: { items: [] } });
    if (path === `/students/${studentId}` && req.method() === 'GET') {
      return route.fulfill({ json: profile });
    }
    if (path === `/students/${studentId}` && req.method() === 'PATCH') {
      const body = req.postDataJSON() as { display_name?: string };
      profile = {
        ...profile,
        display_name: body.display_name ?? profile.display_name,
        version: profile.version + 1,
      };
      return route.fulfill({ json: profile });
    }
    if (path === '/privacy/requests' && req.method() === 'GET') {
      return route.fulfill({ json: { items: privacyItems } });
    }
    if (path === '/privacy/exports' && req.method() === 'POST') {
      const item = {
        id: uid(990),
        user_id: studentId,
        kind: 'export',
        status: 'completed',
        export_r2_key: null,
        expires_at: '2026-12-08T00:00:00.000Z',
        completed_at: '2026-12-01T00:00:00.000Z',
        created_at: '2026-12-01T00:00:00.000Z',
      };
      privacyItems.unshift(item);
      return route.fulfill({ status: 201, json: item });
    }
    if (path === '/privacy/deletion-requests' && req.method() === 'POST') {
      studentUser = null;
      return route.fulfill({
        status: 201,
        json: {
          id: uid(991),
          user_id: studentId,
          kind: 'anonymize_delete',
          status: 'completed',
          export_r2_key: null,
          expires_at: null,
          completed_at: '2026-12-01T00:00:00.000Z',
          created_at: '2026-12-01T00:00:00.000Z',
        },
      });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/student/ho-so');
  await page.getByRole('button', { name: 'Sửa thông tin học viên' }).click();
  await page.getByLabel('Tên hiển thị').fill('Minh Anh Updated');
  await page.getByRole('button', { name: 'Lưu thông tin học viên' }).click();
  await expect(page.getByText('Minh Anh Updated')).toBeVisible();

  await page.getByTestId('privacy-export-button').click();
  await expect(page.getByText('Gói dữ liệu cá nhân')).toBeVisible();

  await page.getByTestId('privacy-delete-open').click();
  await page.getByRole('checkbox').check();
  await page.getByTestId('privacy-delete-confirm').click();
  await expect(page).toHaveURL(/\/dang-nhap/);
});
