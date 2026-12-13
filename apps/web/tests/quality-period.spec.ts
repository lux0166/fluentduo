import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Output, User } from '../src/api';
import { ADMIN_PERMISSIONS } from '../src/admin/admin-permissions';

const teacherId = '00000000-0000-4000-8000-000000000002';
const reportPath = '/api/v1/reports/teaching-quality';

for (const role of ['teacher', 'admin'] as const) {
  test(`${role} report labels match the requested timezone and period at every supported width`, async ({
    page,
  }) => {
    const user: User = {
      id: role === 'teacher' ? teacherId : '00000000-0000-4000-8000-000000000001',
      email: 'period@example.invalid',
      display_name: 'Tài khoản kiểm thử',
      roles: [role],
      permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
      admin_roles:
        role === 'admin'
          ? [
              {
                id: '00000000-0000-4000-8000-000000000099',
                slug: 'super_admin',
                name: 'Quản trị tối cao',
              },
            ]
          : [],
      status: 'active',
      must_change_password: false,
      version: 1,
      created_at: '2026-01-01T00:00:00Z',
    };
    const periods: { from: string | null; to: string | null }[] = [];
    const writes: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      if (request.method() !== 'GET') {
        writes.push(request.url());
        await route.abort();
        return;
      }
      const url = new URL(request.url());
      if (url.pathname === '/api/v1/auth/me') await route.fulfill({ json: user });
      else if (url.pathname === '/api/v1/users')
        await route.fulfill({
          json: { items: [{ ...user, id: teacherId, roles: ['teacher'] }], next_cursor: null },
        });
      else if (url.pathname === reportPath) {
        const from = url.searchParams.get('from'),
          to = url.searchParams.get('to');
        periods.push({ from, to });
        const report: Output<typeof reportPath> = {
          teacher_id: teacherId,
          from: from ?? '',
          to: to ?? '',
          as_of: '2026-11-13T00:00:00Z',
          minimum_feedback_count: 3,
          lessons: { completed: 0, no_show: 0, cancelled: 0, pending_overdue: 0 },
          completion_rate: null,
          feedback_count: role === 'admin' ? 0 : null,
          feedback_rate: null,
          average_satisfaction: null,
          average_content_fit: null,
          insufficient_data: true,
        };
        await route.fulfill({ json: report });
      } else await route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(
      `/${role}/chat-luong?giao-vien=${teacherId}&thang=2026-08&tu=2026-08-01&den=2026-08-31`,
    );
    const expectedPeriod =
      role === 'teacher'
        ? 'Tháng 08/2026 · Tháng đã chốt'
        : 'Từ Thứ Bảy, 01/08/2026 đến Thứ Hai, 31/08/2026 · Giờ Việt Nam';
    await expect(page.getByText(expectedPeriod, { exact: true })).toBeVisible();
    expect(periods).toEqual([
      role === 'teacher'
        ? { from: '2026-08-01T00:00:00.000Z', to: '2026-09-01T00:00:00.000Z' }
        : { from: '2026-07-31T17:00:00.000Z', to: '2026-08-31T17:00:00.000Z' },
    ]);
    await expect(
      page.getByText('Số liệu tính đến Thứ Sáu, 13/11/2026 · 07:00 · Giờ Việt Nam.', {
        exact: true,
      }),
    ).toBeVisible();
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByText(expectedPeriod, { exact: true })).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
      const shots = process.env.FLUENTDUO_WEB_SHOTS;
      if (shots && (width === 1440 || width === 390)) {
        await mkdir(shots, { recursive: true });
        await page.screenshot({
          path: resolve(shots, `quality-period-${role}-${width}.png`),
          fullPage: true,
        });
      }
    }
    if (role === 'teacher') {
      const monthSelect = page.getByLabel('Tháng thống kê', { exact: true });
      await expect(monthSelect).toHaveJSProperty('tagName', 'SELECT');
      const optionLabels = await monthSelect
        .locator('option')
        .evaluateAll((els) => els.map((el) => el.textContent?.trim() ?? ''));
      expect(optionLabels.length).toBeGreaterThanOrEqual(2);
      for (const label of optionLabels) {
        expect(label).toMatch(/^Tháng (0[1-9]|1[0-2])\/\d{4}$/);
      }
      await monthSelect.selectOption('2026-07');
      await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
      await expect(page.getByText('Tháng 07/2026 · Tháng đã chốt', { exact: true })).toBeVisible();
      expect(periods.at(-1)).toEqual({
        from: '2026-07-01T00:00:00.000Z',
        to: '2026-08-01T00:00:00.000Z',
      });

      // Century-boundary deep link stays selectable and preserves full 4-digit year.
      await page.goto('/teacher/chat-luong?thang=0099-12');
      await expect(page.getByLabel('Tháng thống kê', { exact: true })).toHaveValue('0099-12');
      await expect(page.getByText('Tháng 12/0099 · Tháng đã chốt', { exact: true })).toBeVisible();
      expect(periods.at(-1)).toEqual({
        from: '0099-12-01T00:00:00.000Z',
        to: '0100-01-01T00:00:00.000Z',
      });
    }
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}
