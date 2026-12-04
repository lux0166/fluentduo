import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Enrollment, Lesson, User } from '../src/api';
import { ADMIN_PERMISSION_GROUPS, ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';
import { dateKey, midnight } from '../src/dates';

const adminId = '00000000-0000-4000-8000-000000000901';
const teacherId = '00000000-0000-4000-8000-000000000902';
const studentId = '00000000-0000-4000-8000-000000000903';
const enrollmentId = '00000000-0000-4000-8000-000000000910';
const courseId = '00000000-0000-4000-8000-000000000920';
const assessmentId = '00000000-0000-4000-8000-000000000930';
const lessonId1 = '00000000-0000-4000-8000-000000000941';
const lessonId2 = '00000000-0000-4000-8000-000000000942';
const superAdminRoleId = '00000000-0000-4000-8000-000000000999';
const customRoleId = '00000000-0000-4000-8000-000000000998';

const VIEWPORTS = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '864x716', width: 864, height: 716 },
] as const;

const adminUser: User = {
  id: adminId,
  display_name: 'Lê Hoàng Nam',
  email: 'admin-qa@example.invalid',
  roles: ['admin'],
  permissions: [...ADMIN_PERMISSIONS],
  admin_roles: [{ id: superAdminRoleId, slug: 'super_admin', name: 'Quản trị tối cao' }],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

const teacherUser: User = {
  id: teacherId,
  display_name: 'Trần Thu Lan',
  email: 'teacher-qa@example.invalid',
  roles: ['teacher'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

const studentUser: User = {
  id: studentId,
  display_name: 'Nguyễn Minh Anh',
  email: 'student-qa@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  must_change_password: false,
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

const sampleEnrollment: Enrollment = {
  id: enrollmentId,
  student_id: studentId,
  student_display_name: 'Nguyễn Minh Anh',
  mentor_id: teacherId,
  course_id: courseId,
  course_title_snapshot: 'Giao tiếp 1-1',
  package_units_snapshot: 12,
  agreed_price_vnd: 6_000_000,
  onboarding_policy_snapshot: 'flexible',
  onboarding_status: 'ready',
  status: 'active',
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

async function installAdminMocks(page: Page) {
  const permissionItems = ADMIN_PERMISSION_GROUPS.flatMap((group) => group.permissions);

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: adminUser });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'test-csrf' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }

    if (path === '/api/v1/admin/dashboard') {
      return route.fulfill({
        json: {
          as_of: '2026-12-01T10:00:00Z',
          today: '2026-12-01',
          from: '2026-11-02',
          to: '2026-12-01',
          from_instant: '2026-11-01T17:00:00Z',
          to_exclusive: '2026-12-01T17:00:00Z',
          counts: {
            active_students: 48,
            active_teachers: 8,
            active_enrollments: 52,
            active_courses: 5,
          },
          receipts: { amount_vnd: 12_000_000, count: 4 },
          refunds: { amount_vnd: 600_000, count: 1 },
          bank_exceptions: 2,
          pending_refunds: {
            count: 1,
            items: [
              {
                id: '00000000-0000-4000-8000-000000000951',
                enrollment_id: enrollmentId,
                student_name: 'Nguyễn Minh Anh',
                amount_vnd: 600_000,
                status: 'pending',
                created_at: '2026-12-01T08:00:00Z',
              },
            ],
          },
          lessons_today: {
            count: 1,
            items: [
              {
                id: lessonId1,
                enrollment_id: enrollmentId,
                student_name: 'Nguyễn Minh Anh',
                teacher_name: 'Trần Thu Lan',
                starts_at: '2026-12-01T12:00:00Z',
                ends_at: '2026-12-01T13:00:00Z',
                status: 'scheduled',
              },
            ],
          },
          pending_payments: {
            count: 1,
            items: [
              {
                id: '00000000-0000-4000-8000-000000000952',
                enrollment_id: enrollmentId,
                student_name: 'Nguyễn Minh Anh',
                amount_vnd: 1_800_000,
                created_at: '2026-11-30T08:00:00Z',
              },
            ],
          },
          admissions: { pending: 3, needs_information: 1 },
          overdue_lessons: {
            count: 2,
            items: [
              {
                id: lessonId1,
                enrollment_id: enrollmentId,
                student_name: 'Nguyễn Minh Anh',
                teacher_name: 'Trần Thu Lan',
                starts_at: '2026-11-30T08:00:00Z',
                ends_at: '2026-11-30T09:00:00Z',
                status: 'scheduled',
              },
              {
                id: lessonId2,
                enrollment_id: enrollmentId,
                student_name: 'Phạm Quốc Bảo',
                teacher_name: 'Trần Thu Lan',
                starts_at: '2026-11-29T08:00:00Z',
                ends_at: '2026-11-29T09:00:00Z',
                status: 'scheduled',
              },
            ],
          },
          low_credits: {
            count: 1,
            items: [
              {
                enrollment_id: enrollmentId,
                student_name: 'Nguyễn Minh Anh',
                course_title: 'Giao tiếp 1-1',
                available: 1,
                reserved: 1,
              },
            ],
          },
        },
      });
    }

    if (path === '/api/v1/admin/permissions') {
      return route.fulfill({ json: { items: permissionItems } });
    }

    if (path === '/api/v1/admin/roles') {
      return route.fulfill({
        json: {
          items: [
            {
              id: superAdminRoleId,
              slug: 'super_admin',
              name: 'Quản trị tối cao',
              description: 'Toàn quyền quản trị hệ thống.',
              is_system: true,
              permissions: [...ADMIN_PERMISSIONS],
              assigned_user_count: 1,
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
              updated_at: '2026-10-01T00:00:00Z',
            },
            {
              id: customRoleId,
              slug: 'academic_ops',
              name: 'Điều phối học vụ',
              description: 'Theo dõi lịch học và học liệu.',
              is_system: false,
              permissions: ['dashboard.view', 'academics.view', 'scheduling.view'],
              assigned_user_count: 2,
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
              updated_at: '2026-10-01T00:00:00Z',
            },
          ],
        },
      });
    }

    if (path === '/api/v1/admin/payroll/teaching-summary') {
      return route.fulfill({
        json: {
          month: '2026-12',
          items: [],
          totals: {
            completed_lessons: 0,
            student_noshow_lessons: 0,
            late_cancel_lessons: 0,
            total_hours: 0,
            total_payout_vnd: 0,
          },
        },
      });
    }

    if (path === '/api/v1/admin/payroll/runs') {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }

    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    }

    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: sampleEnrollment });
    }

    if (
      path === '/api/v1/assessments' ||
      path === `/api/v1/enrollments/${enrollmentId}/assessments`
    ) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }

    if (path === `/api/v1/enrollments/${enrollmentId}/reassessment-checkpoints`) {
      return route.fulfill({ json: { items: [] } });
    }

    if (path === `/api/v1/students/${studentId}`) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'Nguyễn Minh Anh',
          contact: '0900000000',
          target_description: 'Giao tiếp công việc',
          cefr_target: 'B2',
          target_deadline: '2027-06-30',
          preferred_skills: ['speaking', 'listening'],
          timezone: 'Asia/Ho_Chi_Minh',
          weekly_study_goal_days: 3,
          version: 1,
        },
      });
    }

    if (path === '/api/v1/users') {
      return route.fulfill({ json: { items: [teacherUser], next_cursor: null } });
    }

    if (path === '/api/v1/scheduling/limits') {
      return route.fulfill({
        json: { min_availability_ms: 1_800_000, max_range_ms: 30 * 86_400_000 },
      });
    }

    if (path === '/api/v1/audit-events') {
      return route.fulfill({
        json: {
          items: [
            {
              id: '00000000-0000-4000-8000-000000000971',
              actor_id: adminId,
              action: 'auth.session_created',
              entity_type: 'session',
              entity_id: '00000000-0000-4000-8000-000000000981',
              trace_id: 'trace-login-1',
              safe_metadata: { reason: null },
              created_at: '2026-12-01T08:00:00Z',
            },
            {
              id: '00000000-0000-4000-8000-000000000972',
              actor_id: adminId,
              action: 'auth.session_revoked',
              entity_type: 'session',
              entity_id: '00000000-0000-4000-8000-000000000982',
              trace_id: 'trace-logout-2',
              safe_metadata: { reason: 'user_logout' },
              created_at: '2026-12-01T09:00:00Z',
            },
            {
              id: '00000000-0000-4000-8000-000000000973',
              actor_id: teacherId,
              action: 'availability.created',
              entity_type: 'availability',
              entity_id: '00000000-0000-4000-8000-000000000983',
              trace_id: 'trace-avail-3',
              safe_metadata: { reason: null },
              created_at: '2026-12-01T10:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
}

async function installTeacherMocks(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (path === '/api/v1/auth/me') return route.fulfill({ json: teacherUser });
    if (path === '/api/v1/auth/csrf') return route.fulfill({ json: { csrf_token: 'test-csrf' } });
    if (path === '/api/v1/notifications') {
      return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
    }

    if (path === '/api/v1/teacher/roster') {
      return route.fulfill({
        json: {
          as_of: '2026-12-01T10:00:00Z',
          counts: {
            total: 1,
            active: 1,
            at_risk: 0,
            low_credits: 0,
            unbooked_over_7d: 0,
            overdue_assignments: 0,
            due_reassessments: 0,
            awaiting_onboarding: 0,
            closed: 0,
          },
          items: [
            {
              enrollment_id: enrollmentId,
              student_id: studentId,
              student_name: 'Nguyễn Minh Anh',
              mentor_id: teacherId,
              course_id: courseId,
              course_title: 'Giao tiếp 1-1',
              package_units: 12,
              onboarding_policy: 'flexible',
              onboarding_status: 'ready',
              status: 'active',
              version: 1,
              available_lesson_units: 9,
              booked_lesson_units: 1,
              completed_lessons_count: 2,
              last_completed_lesson_at: '2026-11-28T10:00:00Z',
              next_scheduled_lesson_at: '2026-12-03T10:00:00Z',
              days_since_last_lesson: 3,
              overdue_assignments_count: 0,
              pending_grading_count: 0,
              reassessment_due: false,
              risk_flags: [],
              created_at: '2026-10-01T00:00:00Z',
            },
          ],
        },
      });
    }

    if (path === '/api/v1/enrollments') {
      return route.fulfill({ json: { items: [sampleEnrollment], next_cursor: null } });
    }

    if (path === `/api/v1/enrollments/${enrollmentId}`) {
      return route.fulfill({ json: sampleEnrollment });
    }

    if (path === `/api/v1/students/${studentId}`) {
      return route.fulfill({
        json: {
          user_id: studentId,
          display_name: 'Nguyễn Minh Anh',
          contact: '0900000000',
          target_description: 'Giao tiếp công việc',
          cefr_target: 'B2',
          target_deadline: '2027-06-30',
          preferred_skills: ['speaking', 'listening'],
          timezone: 'Asia/Ho_Chi_Minh',
          weekly_study_goal_days: 3,
          version: 1,
        },
      });
    }

    if (path === `/api/v1/enrollments/${enrollmentId}/learning-plans`) {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }

    if (path === `/api/v1/enrollments/${enrollmentId}/teaching-context`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          recent_lessons: [],
          practice_summary: {
            total_attempts: 0,
            last_practiced_at: null,
            weak_tags: [],
            due_review_cards: 0,
          },
        },
      });
    }

    if (path === `/api/v1/enrollments/${enrollmentId}/ai-consent`) {
      return route.fulfill({
        json: {
          enrollment_id: enrollmentId,
          granted: false,
          granted_at: null,
          granted_by: null,
          revoked_at: null,
          version: 1,
        },
      });
    }

    if (
      path === '/api/v1/assessments' ||
      path === `/api/v1/enrollments/${enrollmentId}/assessments`
    ) {
      return route.fulfill({
        json: {
          items: [
            {
              id: assessmentId,
              enrollment_id: enrollmentId,
              assessor_id: teacherId,
              rubric_version: 'general-comm-v1',
              status: 'published',
              assessed_at: '2026-12-01T09:00:00Z',
              published_at: '2026-12-01T09:30:00Z',
              supersedes_id: null,
              comment: 'Giao tiếp tự tin, cần luyện thêm phản xạ.',
              overall_score: 72,
              cefr_level: 'B2',
              scores: [
                { skill: 'listening', score: 70, note: 'Nghe tốt' },
                { skill: 'speaking', score: 68, note: 'Phản xạ ổn' },
                { skill: 'reading', score: 76, note: 'Đọc hiểu nhanh' },
                { skill: 'writing', score: 74, note: 'Viết mạch lạc' },
              ],
              version: 1,
              created_at: '2026-12-01T09:00:00Z',
            },
          ],
          next_cursor: null,
        },
      });
    }

    if (path === `/api/v1/enrollments/${enrollmentId}/reassessment-checkpoints`) {
      return route.fulfill({ json: { items: [] } });
    }

    if (path === '/api/v1/rubrics') {
      return route.fulfill({
        json: {
          items: [
            {
              version: 'general-comm-v1',
              program: 'general_communication',
              title: 'General Communication v1',
              scale_min: 0,
              scale_max: 100,
              step: 1,
              unit_label: 'điểm',
              aggregation_rule: 'mean_integer',
              review_status: 'pending_specialist_review',
              source_reference: 'internal',
              active: true,
              criteria: [],
            },
          ],
        },
      });
    }

    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
}

for (const viewport of VIEWPORTS) {
  test.describe(`QA Teacher & Admin fixes @ ${viewport.name}`, () => {
    test('Admin /admin KPI overdue queue & wrapping TabsList (BUG-01, BUG-08)', async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installAdminMocks(page);

      await page.goto('/admin');

      const queueTitle = page.locator('[data-slot="card-title"]', { hasText: 'Hàng đợi xử lý' });
      await expect(queueTitle).toBeVisible();
      const queueCard = page.locator('[data-slot="card"]', { has: queueTitle });
      await expect(queueCard.getByText('11', { exact: true })).toBeVisible();
      await expect(queueCard).toContainText('2 buổi quá hạn');

      const queueSection = page.locator('[data-slot="card"]', {
        has: page.getByText('Việc cần xử lý & lịch hôm nay', { exact: true }),
      });
      const tabsList = queueSection.locator('[data-slot="tabs-list"]');
      await expect(tabsList).toBeVisible();

      const listBox = await tabsList.boundingBox();
      expect(listBox).not.toBeNull();
      if (!listBox) throw new Error('Expected TabsList boundingBox');

      const tabCount = await tabsList.getByRole('tab').count();
      expect(tabCount).toBeGreaterThanOrEqual(4);
      for (let i = 0; i < tabCount; i += 1) {
        const tabBox = await tabsList.getByRole('tab').nth(i).boundingBox();
        expect(tabBox).not.toBeNull();
        if (!tabBox) throw new Error(`Expected tab ${i} boundingBox`);
        expect(tabBox.y + tabBox.height).toBeLessThanOrEqual(listBox.y + listBox.height + 2);
        expect(tabBox.x + tabBox.width).toBeLessThanOrEqual(listBox.x + listBox.width + 2);
      }
    });

    test('Admin /admin/tai-khoan/vai-tro shows 23/23 and side-by-side matrix (BUG-07, BUG-20)', async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installAdminMocks(page);

      await page.goto('/admin/tai-khoan/vai-tro');

      await expect(page.getByRole('heading', { name: 'Ma trận quyền hạn (23/23)' })).toBeVisible();
      await expect(page.getByText('/18)')).toHaveCount(0);

      const listCard = page.locator('[data-slot="card"]', {
        has: page.getByText('Danh sách vai trò', { exact: true }),
      });
      const matrixCard = page.locator('[data-slot="card"]', {
        has: page.getByRole('heading', { name: 'Ma trận quyền hạn (23/23)' }),
      });
      const listBox = await listCard.boundingBox();
      const matrixBox = await matrixCard.boundingBox();
      expect(listBox).not.toBeNull();
      expect(matrixBox).not.toBeNull();
      if (!listBox || !matrixBox) throw new Error('Expected role list and matrix boundingBoxes');
      expect(listBox.x + listBox.width).toBeLessThanOrEqual(matrixBox.x + 2);
      expect(Math.abs(listBox.y - matrixBox.y)).toBeLessThan(40);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    });

    test('Admin /admin/thanh-toan/cong-giang-vien keeps draft button inside card (BUG-03)', async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installAdminMocks(page);

      await page.goto('/admin/thanh-toan/cong-giang-vien');

      const draftCard = page.locator('[aria-label="Tạo hoặc tính lại kỳ lương"]');
      await expect(draftCard).toBeVisible();
      const submitBtn = draftCard.getByRole('button', { name: /Tạo \/ Tính lại nháp/ });
      await expect(submitBtn).toBeVisible();

      const cardBox = await draftCard.boundingBox();
      const btnBox = await submitBtn.boundingBox();
      expect(cardBox).not.toBeNull();
      expect(btnBox).not.toBeNull();
      if (!cardBox || !btnBox) throw new Error('Expected payroll card and button boundingBoxes');
      expect(btnBox.x).toBeGreaterThanOrEqual(cardBox.x);
      expect(btnBox.x + btnBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    });

    test('Admin /admin/danh-gia single subnav & /admin/gio-ranh single h1 (BUG-09, BUG-17)', async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installAdminMocks(page);

      await page.goto('/admin/danh-gia');
      await expect(page.getByRole('navigation', { name: 'Điều hướng học vụ' })).toHaveCount(1);
      await expect(page.getByRole('navigation', { name: 'Nội dung hồ sơ học' })).toHaveCount(0);

      await page.goto('/admin/gio-ranh');
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText('Giờ rảnh giáo viên');
    });

    test('Admin /admin/kiem-toan renders auth sessions and availability in Vietnamese (BUG-13a)', async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installAdminMocks(page);

      await page.goto('/admin/kiem-toan');

      const table = page.getByRole('table');
      await expect(table).toBeVisible();
      await expect(table.getByText('Đăng nhập', { exact: true })).toBeVisible();
      await expect(table.getByText('Thu hồi phiên đăng nhập', { exact: true })).toBeVisible();
      await expect(table.getByText('Khung giờ rảnh', { exact: true })).toBeVisible();

      await expect(table.getByText('auth.session_created')).toHaveCount(0);
      await expect(table.getByText('auth.session_revoked')).toHaveCount(0);
      await expect(table.getByText('availability', { exact: true })).toHaveCount(0);
    });

    test('Teacher roster credits, breadcrumb, sidebar overflow, NativeSelect, and warning notice (BUG-04, BUG-05, BUG-19a, BUG-11a, BUG-15)', async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await installTeacherMocks(page);

      await page.goto('/teacher/hoc-vien');
      await expect(page.getByText('Còn 9 buổi · 1 đã đặt', { exact: true })).toBeVisible();

      const sidebarMetricsRoster = await page
        .locator('.teacher-sidebar')
        .evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
      expect(sidebarMetricsRoster.scrollWidth).toBeLessThanOrEqual(
        sidebarMetricsRoster.clientWidth,
      );

      await page.goto(`/teacher/hoc-vien?ho-so=${enrollmentId}`);
      const breadcrumbNav = page.getByRole('navigation', { name: 'Vị trí trang' });
      await expect(breadcrumbNav).toBeVisible();
      await expect(
        breadcrumbNav.getByRole('link', { name: 'Học viên', exact: true }),
      ).toHaveAttribute('href', '/teacher/hoc-vien');

      const sidebarMetricsDetail = await page
        .locator('.teacher-sidebar')
        .evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
      expect(sidebarMetricsDetail.scrollWidth).toBeLessThanOrEqual(
        sidebarMetricsDetail.clientWidth,
      );

      await page.goto(`/teacher/danh-gia?ho-so=${enrollmentId}`);
      const nativeSelect = page.locator('[data-slot="native-select"]').first();
      await expect(nativeSelect).toBeVisible();
      const appearance = await nativeSelect.evaluate((el) => getComputedStyle(el).appearance);
      expect(appearance).toBe('none');

      const warningNotice = page.locator('[data-slot="alert"].notice-warning', {
        hasText:
          'Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính thức.',
      });
      await expect(warningNotice).toBeVisible();
      const warningStyles = await warningNotice.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          backgroundColor: cs.backgroundColor,
          borderColor: cs.borderColor,
          color: cs.color,
        };
      });
      expect(warningStyles.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      expect(warningStyles.backgroundColor).not.toBe('rgb(255, 255, 255)');
    });

    test('Teacher /teacher refreshes schedule live via SSE notification.created without page reload', async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.emulateMedia({ reducedMotion: 'reduce' });

      const today = dateKey();
      const bookedStart = new Date(Date.parse(midnight(today)) + 14 * 3_600_000).toISOString();
      const bookedEnd = new Date(Date.parse(midnight(today)) + 15 * 3_600_000).toISOString();

      let currentLessons: Lesson[] = [];
      let pushBookingEvent = false;
      let bookingEventSent = false;
      let lessonsFetchCount = 0;
      let navigationCount = 0;

      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) navigationCount += 1;
      });

      await installTeacherMocks(page);

      await page.route('**/api/v1/lessons*', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/v1/lessons') {
          lessonsFetchCount += 1;
          return route.fulfill({ json: { items: currentLessons, next_cursor: null } });
        }
        return route.fallback();
      });

      await page.route('**/api/v1/teacher/teaching-summary*', async (route) => {
        const url = new URL(route.request().url());
        return route.fulfill({
          json: {
            month: url.searchParams.get('month') ?? today.slice(0, 7),
            timezone: 'Asia/Ho_Chi_Minh',
            completed_lessons: 0,
            taught_hours: 0,
            upcoming_scheduled_lessons: currentLessons.length,
            upcoming_booked_hours: currentLessons.length,
            overdue_unconfirmed_lessons: 0,
            no_show_lessons: 0,
            cancelled_lessons: 0,
            completed_missing_notes: 0,
          },
        });
      });

      await page.route('**/api/v1/realtime/stream', async (route) => {
        if (pushBookingEvent && !bookingEventSent) {
          bookingEventSent = true;
          return route.fulfill({
            status: 200,
            headers: {
              'Content-Type': 'text/event-stream',
              'Cache-Control': 'no-cache',
            },
            body: `event: notification.created\ndata: ${JSON.stringify({
              lesson_id: lessonId1,
              kind: 'lesson.booked',
            })}\n\n`,
          });
        }
        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
          },
          body: ': connected\n\n',
        });
      });

      await page.goto('/teacher');
      await expect(page.getByRole('heading', { name: 'Lịch dạy' })).toBeVisible();
      await expect(page.getByText(/Hiện có 0 khung giờ rảnh trong tuần/)).toBeVisible();
      await expect(page.getByRole('button', { name: /Nguyễn Minh Anh/ })).toHaveCount(0);

      const navsBefore = navigationCount;
      await page.evaluate(() => {
        (window as unknown as { __stayAlive?: boolean }).__stayAlive = true;
      });

      currentLessons = [
        {
          id: lessonId1,
          enrollment_id: enrollmentId,
          student_id: studentId,
          teacher_id: teacherId,
          availability_id: '00000000-0000-4000-8000-000000000961',
          starts_at: bookedStart,
          ends_at: bookedEnd,
          duration_minutes: 60,
          status: 'scheduled',
          lesson_kind: 'regular',
          meeting_url: 'https://meet.google.com/abc-defg-hij',
          cancellation_policy: null,
          cancellation_reason: null,
          cancelled_at: null,
          ended_at: null,
          rescheduled_from_id: null,
          reschedule_count: 0,
          series_id: null,
          has_notes: false,
          course_title_snapshot: 'Giao tiếp 1-1',
          version: 1,
          created_at: '2026-12-01T08:00:00Z',
        },
      ];
      pushBookingEvent = true;

      await expect(page.getByRole('button', { name: /Nguyễn Minh Anh/ })).toBeVisible({
        timeout: 10_000,
      });
      expect(navigationCount).toBe(navsBefore);
      expect(
        await page.evaluate(() => (window as unknown as { __stayAlive?: boolean }).__stayAlive),
      ).toBe(true);
      expect(bookingEventSent).toBe(true);
      expect(lessonsFetchCount).toBeGreaterThanOrEqual(2);
    });

    test('Student without enrollment sees /student/khoa-hoc CTA and desktop rail link and can open catalog', async ({
      page,
    }) => {
      await page.route('**/api/v1/**', async (route) => {
        const path = new URL(route.request().url()).pathname;

        if (path === '/api/v1/auth/me') return route.fulfill({ json: studentUser });
        if (path === '/api/v1/auth/csrf')
          return route.fulfill({ json: { csrf_token: 'test-csrf' } });
        if (path === '/api/v1/notifications') {
          return route.fulfill({ json: { items: [], next_cursor: null, unread_count: 0 } });
        }
        if (path === '/api/v1/enrollments') {
          return route.fulfill({ json: { items: [], next_cursor: null } });
        }
        if (path === '/api/v1/student/first-conversation') {
          return route.fulfill({ json: { available: false } });
        }
        if (path === '/api/v1/student/enrollment-request') {
          return route.fulfill({ json: { course_id: null, request: null } });
        }
        if (path === '/api/v1/student/catalog') {
          return route.fulfill({
            json: {
              trial_used: false,
              items: [
                {
                  id: courseId,
                  code: 'FD-TRIAL-01',
                  title: 'Tiếng Anh giao tiếp 1-1',
                  package_units: 1,
                  price_vnd: 0,
                  onboarding_policy: 'flexible',
                  active: true,
                  version: 1,
                  created_at: '2026-12-01T00:00:00Z',
                  is_trial_eligible: true,
                  already_enrolled: false,
                  active_enrollment_id: null,
                },
              ],
            },
          });
        }
        return route.fulfill({ json: { items: [], next_cursor: null } });
      });

      await page.route('**/api/v1/realtime/stream', async (route) => {
        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
          },
          body: ': connected\n\n',
        });
      });

      await page.goto('/student');
      await expect(
        page.getByText(
          'Bạn chưa có hồ sơ học. Liên hệ quản trị để xác nhận gói học và giáo viên phụ trách.',
          { exact: true },
        ),
      ).toBeVisible();

      const ctaLink = page.getByRole('link', { name: 'Khám phá & đăng ký khóa học', exact: true });
      await expect(ctaLink).toBeVisible();
      await expect(ctaLink).toHaveAttribute('href', '/student/khoa-hoc');

      const railLink = page
        .locator('nav[aria-label="Điều hướng chính"]')
        .getByRole('link', { name: 'Khóa học', exact: true });
      await expect(railLink).toBeVisible();
      await expect(railLink).toHaveAttribute('href', '/student/khoa-hoc');

      await ctaLink.click();
      await expect(page).toHaveURL(/\/student\/khoa-hoc$/);
      await expect(
        page.getByRole('heading', { name: 'Khóa học & Học thử 1-1', exact: true }),
      ).toBeVisible();
    });
  });
}
