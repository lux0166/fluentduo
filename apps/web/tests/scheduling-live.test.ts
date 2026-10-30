import { expect, test } from '@playwright/test';
import { ids, lesson, operationsApi, pageOf } from './helpers/operations-api';

test('HTTP fixture: booking uses a server slot and does not mutate credits locally', async ({
  page,
}) => {
  let booked = false;
  const api = await operationsApi(page, 'student', (call) => {
    if (call.path === '/lessons' && call.method === 'GET')
      return { body: pageOf(booked ? [lesson] : []) };
    if (call.path === '/lesson-slots')
      return {
        body: [
          {
            availability_id: ids.availability,
            teacher_id: ids.teacher,
            starts_at: lesson.starts_at,
            ends_at: lesson.ends_at,
          },
        ],
      };
    if (call.path === '/lessons' && call.method === 'POST') {
      expect(call.body).toEqual({
        enrollment_id: ids.enrollment,
        availability_id: ids.availability,
        starts_at: lesson.starts_at,
      });
      expect(call.key).toBeTruthy();
      expect(call.csrf).toHaveLength(64);
      booked = true;
      return {
        status: 201,
        body: { ...lesson, credits: { available: 11, reserved: 1, consumed: 0 } },
      };
    }
    return undefined;
  });
  await page.goto('/schedule');
  await page.getByRole('button', { name: 'Chọn lịch học', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Chọn lịch học', exact: true });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('combobox', { name: 'Khóa học', exact: true })
    .selectOption(ids.enrollment);
  await expect(dialog.getByRole('radio', { name: '19:00–20:00', exact: true })).toBeVisible();
  await dialog.getByRole('radio', { name: '19:00–20:00', exact: true }).check();
  await dialog.getByRole('button', { name: 'Xác nhận lịch', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => booked).toBe(true);
  expect(api.calls.filter((c) => c.method === 'POST' && c.path === '/lessons')).toHaveLength(1);
  expect(api.unexpected).toEqual([]);
});
test('HTTP fixture: late cancellation requires explicit acceptance and a different intent key', async ({
  page,
}) => {
  let cancelled = false;
  const api = await operationsApi(page, 'student', (call) => {
    if (call.path === '/lessons') return { body: pageOf([lesson]) };
    if (call.path === `/lessons/${ids.lesson}`)
      return {
        body: {
          ...lesson,
          status: cancelled ? 'cancelled' : 'scheduled',
          cancellation_reason: cancelled ? 'Không thể tham gia' : null,
          version: cancelled ? 2 : 1,
        },
      };
    if (call.path.endsWith('/notes')) return { status: 404, body: { code: 'NOT_FOUND' } };
    if (call.path.endsWith('/cancellations')) {
      if (!call.body['accept_late_charge'])
        return { status: 409, body: { code: 'POLICY_CONFIRMATION_REQUIRED' } };
      cancelled = true;
      return {
        body: {
          ...lesson,
          status: 'cancelled',
          credits: { available: 11, reserved: 0, consumed: 1 },
        },
      };
    }
    return undefined;
  });
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  await page.getByRole('button', { name: 'Hủy buổi học', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Hủy buổi học', exact: true });
  await expect(dialog).toContainText('trừ 1 buổi');
  await dialog.getByLabel('Lý do hủy', { exact: true }).fill('Không thể tham gia');
  await dialog.getByRole('button', { name: 'Hủy buổi học', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Hủy muộn');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Hủy buổi học', exact: true }).click();
  await expect.poll(() => cancelled).toBe(true);
  const writes = api.calls.filter((c) => c.path.endsWith('/cancellations'));
  expect(writes).toHaveLength(2);
  expect(writes[0]?.key).not.toBe(writes[1]?.key);
  expect(api.unexpected).toEqual([]);
});
test('HTTP fixture: completed lesson feedback is private to student and read back after submit', async ({
  page,
}) => {
  let feedback: Record<string, unknown> | null = null;
  const api = await operationsApi(page, 'student', (call) => {
    if (call.path === '/lessons') return { body: pageOf([]) };
    if (call.path === `/lessons/${ids.lesson}`)
      return { body: { ...lesson, status: 'completed', ended_at: lesson.ends_at } };
    if (call.path.endsWith('/notes')) return { status: 404, body: { code: 'NOT_FOUND' } };
    if (call.path.endsWith('/feedback')) {
      if (call.method === 'GET')
        return feedback ? { body: feedback } : { status: 404, body: { code: 'NOT_FOUND' } };
      feedback = call.body;
      return { status: 201, body: feedback };
    }
    return undefined;
  });
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  const dialog = page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true });
  await dialog.getByLabel('Mức hài lòng', { exact: true }).selectOption('5');
  await dialog.getByLabel('Nội dung phù hợp', { exact: true }).selectOption('4');
  await dialog.getByLabel('Góp ý', { exact: true }).fill('Bài học phù hợp với công việc.');
  await dialog.getByRole('button', { name: 'Gửi đánh giá', exact: true }).click();
  await expect(dialog.getByText('Mức hài lòng: 5/5', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Gửi đánh giá', exact: true })).toHaveCount(0);
  expect(api.unexpected).toEqual([]);
});
test('HTTP fixture: teacher availability uses existing versions and reads actual entries', async ({
  page,
}) => {
  let present = true,
    version = 1;
  const api = await operationsApi(page, 'teacher', (call) => {
    if (call.path === '/teacher-availabilities')
      return {
        body: pageOf(
          present
            ? [
                {
                  id: ids.availability,
                  teacher_id: ids.teacher,
                  starts_at: lesson.starts_at,
                  ends_at: lesson.ends_at,
                  version,
                },
              ]
            : [],
        ),
      };
    if (call.path === `/teacher-availabilities/${ids.availability}`) {
      expect(call.body['version']).toBe(version);
      if (call.method === 'DELETE') {
        present = false;
        return { status: 204 };
      }
      version++;
      return {
        body: {
          id: ids.availability,
          teacher_id: ids.teacher,
          starts_at: call.body['starts_at'],
          ends_at: call.body['ends_at'],
          version,
        },
      };
    }
    return undefined;
  });
  await page.goto('/availability');
  await page.getByRole('button', { name: /Sửa khung giờ/ }).click();
  const edit = page.getByRole('dialog', { name: 'Lưu khung giờ', exact: true });
  await edit.getByLabel('Kết thúc (giờ Việt Nam)', { exact: true }).fill('2026-11-01T21:00');
  await edit.getByRole('button', { name: 'Lưu khung giờ', exact: true }).click();
  await expect.poll(() => version).toBe(2);
  await page.getByRole('button', { name: /Xóa khung giờ/ }).click();
  await page
    .getByRole('dialog', { name: 'Xóa khung giờ', exact: true })
    .getByRole('button', { name: 'Xóa khung giờ', exact: true })
    .click();
  await expect(
    page.getByText('Chưa có khung giờ rảnh trong tuần này.', { exact: true }),
  ).toBeVisible();
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: saving a meeting link preserves an unfinished note draft', async ({ page }) => {
  let meeting: string | null = null;
  const api = await operationsApi(page, 'teacher', (call) => {
    if (call.path === '/lessons') return { body: pageOf([lesson]) };
    if (call.path === `/lessons/${ids.lesson}`)
      return { body: { ...lesson, meeting_url: meeting, version: meeting ? 2 : 1 } };
    if (call.path.endsWith('/notes'))
      return { body: { summary: 'Nhận xét đã lưu', strengths: '', improvements: '', version: 1 } };
    if (call.path.endsWith('/meeting-link')) {
      meeting = String(call.body['meeting_url']);
      return { body: { ...lesson, meeting_url: meeting, version: 2 } };
    }
    return undefined;
  });
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  const detail = page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true });
  await expect(detail.getByLabel('Tóm tắt', { exact: true })).toHaveValue('Nhận xét đã lưu');
  await detail.getByLabel('Tóm tắt', { exact: true }).fill('Bản nhận xét đang viết');
  await detail
    .getByLabel('Liên kết phòng học (HTTPS)', { exact: true })
    .fill('https://meet.google.com/abc-defg-hij');
  await detail.getByRole('button', { name: 'Lưu liên kết phòng học', exact: true }).click();
  await expect(detail.getByRole('link', { name: 'Mở phòng học', exact: true })).toBeVisible();
  await expect(detail.getByLabel('Tóm tắt', { exact: true })).toHaveValue('Bản nhận xét đang viết');
  expect(
    api.calls.filter((call) => call.path.endsWith('/notes') && call.method === 'PUT'),
  ).toHaveLength(0);
  expect(api.unexpected).toEqual([]);
});
