import { expect, test } from '@playwright/test';
import {
  enrollment,
  ids,
  course,
  payment,
  paymentRead,
  operationsApi,
  pageOf,
} from './helpers/operations-api';

const studentId = '10000000-0000-4000-8000-000000000004';
const mentorId = '10000000-0000-4000-8000-000000000005';
const nextEnrollmentId = '20000000-0000-4000-8000-000000000002';
const user = (id: string, name: string, role: 'student' | 'teacher') => ({
  id,
  display_name: name,
  email: `${id}@example.invalid`,
  roles: [role],
  status: 'active',
  version: 1,
  must_change_password: false,
});
const firstStudent = user(ids.student, 'Minh Anh', 'student'),
  nextStudent = user(studentId, 'Học viên ở trang sau', 'student'),
  teacher = user(ids.teacher, 'Ngọc Anh', 'teacher'),
  nextTeacher = user(mentorId, 'Giáo viên mới', 'teacher');

for (const list of [
  { path: '/users', route: '/admin/users', label: 'Tìm họ tên hoặc email', item: firstStudent },
  { path: '/courses', route: '/admin/courses', label: 'Tìm mã hoặc tên khóa học', item: course },
]) {
  test(`HTTP fixture: ${list.path} searches explicitly, resets pagination and preserves filter scope`, async ({
    page,
  }) => {
    const api = await operationsApi(page, 'admin', (call) =>
      call.path === list.path
        ? {
            body: {
              items: [list.item],
              next_cursor: call.query.has('cursor') ? null : 'next+page',
            },
          }
        : undefined,
    );
    await page.goto(list.route);
    await expect(page.getByRole('table')).toContainText(
      list.path === '/users' ? 'Minh Anh' : course.title,
    );
    await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
    await expect
      .poll(() => api.calls.some((call) => call.query.get('cursor') === 'next+page'))
      .toBe(true);
    const before = api.calls.length;
    await page.getByRole('searchbox', { name: list.label, exact: true }).fill('  a+_%  ');
    expect(api.calls.length).toBe(before);
    await page.getByRole('searchbox', { name: list.label, exact: true }).press('Enter');
    await expect
      .poll(() =>
        api.calls
          .filter((call) => call.path === list.path)
          .at(-1)
          ?.query.get('q'),
      )
      .toBe('a+_%');
    const search = api.calls.filter((call) => call.path === list.path).at(-1);
    expect(search?.query.has('cursor')).toBe(false);
    expect(search?.query.get('limit')).toBe('20');
    if (list.path === '/users') {
      await page.getByRole('combobox', { name: 'Vai trò', exact: true }).selectOption('teacher');
      await expect
        .poll(() =>
          api.calls
            .filter((call) => call.path === '/users')
            .at(-1)
            ?.query.get('role'),
        )
        .toBe('teacher');
      const filtered = api.calls.filter((call) => call.path === '/users').at(-1);
      expect(filtered?.query.get('q')).toBe('a+_%');
      expect(filtered?.query.has('cursor')).toBe(false);
    }
    expect(api.unexpected).toEqual([]);
  });
}

test('HTTP fixture: pending enrollment save locks searches, selections and pagination until the response arrives', async ({
  page,
}) => {
  const api = await operationsApi(page, 'admin', (call) =>
    call.path === '/users' && call.query.get('role') === 'student'
      ? { body: { items: [firstStudent], next_cursor: 'students-next' } }
      : undefined,
  );
  let release: () => void = () => {
    throw new Error('Response gate is not initialized');
  };
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  await page.route('**/api/v1/enrollments', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    writes++;
    await gate;
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(enrollment),
    });
  });
  await page.goto('/admin/enrollments');
  await page.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tạo đăng ký học', exact: true });
  await dialog.getByLabel('Học viên', { exact: true }).selectOption(ids.student);
  await dialog.getByLabel('Giáo viên', { exact: true }).selectOption(ids.teacher);
  await dialog.getByLabel('Khóa học', { exact: true }).selectOption(ids.course);
  await dialog.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
  await expect.poll(() => writes).toBe(1);
  await expect(dialog.getByRole('button', { name: 'Đang lưu…', exact: true })).toBeDisabled();
  await expect(dialog.getByLabel('Tìm học viên', { exact: true })).toBeDisabled();
  await expect(dialog.getByLabel('Học viên', { exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Trang sau', exact: true })).toBeDisabled();
  for (const button of await dialog.getByRole('button', { name: 'Tìm', exact: true }).all())
    await expect(button).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog).toBeHidden();
  expect(writes).toBe(1);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: a delayed old lookup cannot replace the latest results; mobile search supports keyboard', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await operationsApi(page, 'admin', () => undefined);
  let release: () => void = () => {
    throw new Error('Response gate is not initialized');
  };
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let oldStarted = false;
  await page.route('**/api/v1/users?**', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (!query.has('q')) return route.fallback();
    if (query.get('q') === 'old') {
      oldStarted = true;
      await gate;
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(pageOf([query.get('q') === 'old' ? firstStudent : nextStudent])),
    });
  });
  await page.goto('/admin/enrollments');
  await page.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
  const dialog = page.getByRole('dialog'),
    search = dialog.getByLabel('Tìm học viên', { exact: true });
  await dialog.getByLabel('Học viên', { exact: true }).selectOption(ids.student);
  await search.fill('old');
  await search.press('Enter');
  await expect.poll(() => oldStarted).toBe(true);
  await search.fill('new');
  await search.press('Enter');
  await expect(dialog.getByLabel('Học viên', { exact: true })).toContainText(
    nextStudent.display_name,
  );
  const oldResponse = page.waitForResponse(
    (response) => new URL(response.url()).searchParams.get('q') === 'old',
  );
  release();
  await oldResponse;
  await expect(dialog.getByLabel('Học viên', { exact: true })).toContainText(
    nextStudent.display_name,
  );
  await expect(dialog.getByLabel('Học viên', { exact: true })).toHaveValue(ids.student);
  await search.focus();
  await page.keyboard.press('Tab');
  await expect(
    dialog
      .getByRole('group', { name: 'Chọn học viên', exact: true })
      .getByRole('button', { name: 'Tìm', exact: true }),
  ).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: info.outputPath('admin-search-mobile.png'), fullPage: true });
});

test('HTTP fixture: enrollment list renders server labels without reading user or course catalogues before a dialog opens', async ({
  page,
}) => {
  const api = await operationsApi(page, 'admin', (call) => {
    if (call.path === '/enrollments') return { body: pageOf([enrollment]) };
    return undefined;
  });
  await page.goto('/admin/enrollments');
  await expect(page.getByRole('table', { name: 'Danh sách đăng ký học' })).toContainText(
    enrollment.course_title_snapshot,
  );
  expect(
    api.calls.filter((call) => call.path === '/users' || call.path === '/courses'),
  ).toHaveLength(0);
  await expect(page.getByRole('table')).toContainText(enrollment.student_display_name);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: bounded selectors search only on apply and preserve chosen IDs across pages without submitting the parent form', async ({
  page,
}) => {
  let created = false;
  const api = await operationsApi(page, 'admin', (call) => {
    if (call.path === '/users') {
      if (call.query.get('role') === 'teacher') return { body: pageOf([teacher]) };
      return {
        body: {
          items: call.query.has('q') || call.query.has('cursor') ? [nextStudent] : [firstStudent],
          next_cursor:
            call.query.has('q') || call.query.has('cursor') ? null : 'students+scope/next',
        },
      };
    }
    if (call.path === '/enrollments' && call.method === 'POST') {
      expect(call.body).toEqual({
        student_id: studentId,
        mentor_id: ids.teacher,
        course_id: ids.course,
      });
      created = true;
      return { status: 201, body: enrollment };
    }
    return undefined;
  });
  await page.goto('/admin/enrollments');
  await page.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tạo đăng ký học', exact: true }),
    students = dialog.getByRole('group', { name: 'Chọn học viên', exact: true });
  await students.getByLabel('Học viên', { exact: true }).selectOption(ids.student);
  await dialog.getByLabel('Giáo viên', { exact: true }).selectOption(ids.teacher);
  await dialog.getByLabel('Khóa học', { exact: true }).selectOption(ids.course);
  expect(api.calls.filter((call) => call.path === '/users')).toHaveLength(2);
  expect(api.calls.filter((call) => call.path === '/courses')).toHaveLength(1);
  await students.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(students.getByLabel('Học viên', { exact: true })).toContainText(
    nextStudent.display_name,
  );
  await expect(students.getByLabel('Học viên', { exact: true })).toHaveValue(ids.student);
  expect(
    api.calls.filter((call) => call.method === 'POST' && call.path === '/enrollments'),
  ).toHaveLength(0);
  const beforeTyping = api.calls.length;
  await students.getByLabel('Tìm học viên', { exact: true }).fill('  Minh +_%  ');
  expect(api.calls.length).toBe(beforeTyping);
  await students.getByLabel('Tìm học viên', { exact: true }).press('Enter');
  await expect.poll(() => api.calls.some((call) => call.query.get('q') === 'Minh +_%')).toBe(true);
  const searched = api.calls.find((call) => call.query.has('q'));
  expect(searched?.query.has('cursor')).toBe(false);
  expect(searched?.query.get('limit')).toBe('20');
  expect(searched?.query.get('status')).toBe('active');
  await expect(students.getByLabel('Học viên', { exact: true })).toHaveValue(ids.student);
  expect(created).toBe(false);
  await students.getByLabel('Học viên', { exact: true }).selectOption(studentId);
  await dialog.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(created).toBe(true);
  expect(api.calls.filter((call) => call.path === '/users')).toHaveLength(4);
  expect(api.calls.filter((call) => call.path === '/courses')).toHaveLength(1);
  expect(
    api.calls
      .filter((call) => call.method === 'GET' && ['/users', '/courses'].includes(call.path))
      .every((call) => call.query.get('limit') === '20'),
  ).toBe(true);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: editing preserves the current mentor outside the active result page and omits an unchanged mentor', async ({
  page,
}) => {
  let patched = false;
  const api = await operationsApi(page, 'admin', (call) => {
    if (call.path === '/users') return { body: pageOf([nextTeacher]) };
    if (call.path === `/enrollments/${ids.enrollment}`) {
      expect(call.body).toEqual({
        status: 'paused',
        version: 1,
        reason: 'Tạm dừng theo đề nghị học viên',
      });
      patched = true;
      return { body: { ...enrollment, version: 2, status: 'paused' } };
    }
    return undefined;
  });
  await page.goto('/admin/enrollments');
  await page.getByRole('button', { name: 'Sửa đăng ký của Minh Anh', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Lưu đăng ký học', exact: true });
  await expect(dialog.getByLabel('Giáo viên phụ trách', { exact: true })).toHaveValue(ids.teacher);
  await expect(dialog.getByLabel('Giáo viên phụ trách', { exact: true })).toContainText('Ngọc Anh');
  await dialog.getByLabel('Lý do thay đổi', { exact: true }).fill('Tạm dừng theo đề nghị học viên');
  await dialog.getByLabel('Tìm giáo viên phụ trách', { exact: true }).fill('Giáo viên mới');
  await dialog.getByLabel('Tìm giáo viên phụ trách', { exact: true }).press('Enter');
  await expect.poll(() => api.calls.filter((call) => call.path === '/users')).toHaveLength(2);
  await expect(dialog.getByLabel('Giáo viên phụ trách', { exact: true })).toHaveValue(ids.teacher);
  await expect(dialog.getByLabel('Lý do thay đổi', { exact: true })).toHaveValue(
    'Tạm dừng theo đề nghị học viên',
  );
  await dialog.getByLabel('Trạng thái', { exact: true }).selectOption('paused');
  await dialog.getByRole('button', { name: 'Lưu đăng ký học', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(patched).toBe(true);
  expect(api.calls.filter((call) => call.path === '/users')).toHaveLength(2);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: payment list reads its own labels and server q/status filters reset the cursor', async ({
  page,
}) => {
  const api = await operationsApi(page, 'admin', (call) => {
    if (call.path === '/payment-records')
      return {
        body: {
          items: [
            {
              ...paymentRead,
              reference: call.query.has('q') ? 'REF_% tìm thấy' : 'Khoản thu từ server',
              status: call.query.get('status') ?? 'pending',
            },
          ],
          next_cursor: call.query.has('cursor') ? null : 'payments+next',
        },
      };
    return undefined;
  });
  await page.goto('/admin/payments');
  await expect(page.getByRole('table')).toContainText(enrollment.student_display_name);
  expect(api.calls.some((call) => call.path === '/enrollments' || call.path === '/users')).toBe(
    false,
  );
  await page.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect
    .poll(() => api.calls.some((call) => call.query.get('cursor') === 'payments+next'))
    .toBe(true);
  await page
    .getByRole('combobox', { name: 'Trạng thái khoản thu', exact: true })
    .selectOption('confirmed');
  await expect(page.getByRole('table')).toContainText('Đã xác nhận');
  let latest = api.calls.filter((call) => call.path === '/payment-records').at(-1);
  expect(latest?.query.get('status')).toBe('confirmed');
  expect(latest?.query.has('cursor')).toBe(false);
  await page.getByLabel('Tìm khoản thu, học viên hoặc khóa học', { exact: true }).fill(' REF_% ');
  await page.getByLabel('Tìm khoản thu, học viên hoặc khóa học', { exact: true }).press('Enter');
  await expect(page.getByRole('table')).toContainText('REF_% tìm thấy');
  latest = api.calls.filter((call) => call.path === '/payment-records').at(-1);
  expect(latest?.query.get('q')).toBe('REF_%');
  expect(latest?.query.get('limit')).toBe('20');
  expect(latest?.query.has('cursor')).toBe(false);
  expect(api.calls.some((call) => call.path === '/users' || call.path === '/enrollments')).toBe(
    false,
  );
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: closed-only enrollment pages do not auto-page; payment selection and form survive search, failed save and close guard', async ({
  page,
}) => {
  let attempts = 0;
  const selected = {
    ...enrollment,
    id: nextEnrollmentId,
    status: 'paused',
    course_title_snapshot: 'Khóa học được chọn',
  };
  const api = await operationsApi(page, 'admin', (call) => {
    if (call.path === '/payment-records' && call.method === 'GET') return { body: pageOf([]) };
    if (call.path === '/enrollments')
      return {
        body: call.query.has('q')
          ? pageOf([])
          : call.query.has('cursor')
            ? pageOf([selected])
            : { items: [{ ...enrollment, status: 'closed' }], next_cursor: 'closed-page+next' },
      };
    if (call.path === '/payment-records' && call.method === 'POST') {
      attempts++;
      expect(call.body).toEqual({
        enrollment_id: nextEnrollmentId,
        amount_vnd: 200000,
        credit_units: 2,
        method: 'bank_transfer',
        reference: 'PAY-SEARCH',
      });
      return attempts === 1
        ? { status: 503, body: { code: 'TEMPORARY_UNAVAILABLE' } }
        : { status: 201, body: payment };
    }
    return undefined;
  });
  await page.goto('/admin/payments');
  expect(api.calls.filter((call) => call.path === '/enrollments')).toHaveLength(0);
  await page.getByRole('button', { name: 'Tạo khoản thu', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tạo khoản thu', exact: true });
  await expect(
    dialog.getByLabel('Đăng ký học', { exact: true }).locator(`option[value="${ids.enrollment}"]`),
  ).toBeDisabled();
  expect(api.calls.filter((call) => call.path === '/enrollments')).toHaveLength(1);
  await dialog.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await dialog.getByLabel('Đăng ký học', { exact: true }).selectOption(nextEnrollmentId);
  await dialog.getByLabel('Số tiền (VND)', { exact: true }).fill('200000');
  await dialog.getByLabel('Số buổi cấp', { exact: true }).fill('2');
  await dialog.getByLabel('Mã tham chiếu', { exact: true }).fill('PAY-SEARCH');
  await dialog.getByLabel('Tìm đăng ký học', { exact: true }).fill('Không có kết quả mới');
  await dialog.getByLabel('Tìm đăng ký học', { exact: true }).press('Enter');
  await expect(dialog.getByText('Không có kết quả phù hợp.', { exact: true })).toBeVisible();
  await expect(dialog.getByLabel('Đăng ký học', { exact: true })).toHaveValue(nextEnrollmentId);
  expect(attempts).toBe(0);
  await dialog.getByRole('button', { name: 'Tạo khoản thu', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByLabel('Số tiền (VND)', { exact: true })).toHaveValue('200000');
  await page.keyboard.press('Escape');
  await page
    .getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true })
    .getByRole('button', { name: 'Ở lại', exact: true })
    .click();
  await expect(dialog.getByLabel('Mã tham chiếu', { exact: true })).toHaveValue('PAY-SEARCH');
  await dialog.getByRole('button', { name: 'Tạo khoản thu', exact: true }).click();
  await expect(dialog).toBeHidden();
  const writes = api.calls.filter(
    (call) => call.path === '/payment-records' && call.method === 'POST',
  );
  expect(writes).toHaveLength(2);
  expect(writes[0]?.key).toMatch(/^[a-f0-9-]{36}$/);
  expect(writes[1]?.key).toBe(writes[0]?.key);
  expect(api.calls.filter((call) => call.path === '/enrollments')).toHaveLength(3);
  expect(api.calls.some((call) => call.path === '/users')).toBe(false);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: a lookup failure retries only that lookup and leaves the other selections intact', async ({
  page,
}) => {
  let unavailable = true;
  const api = await operationsApi(page, 'admin', (call) =>
    call.path === '/courses'
      ? unavailable
        ? { status: 503, body: { code: 'TEMPORARILY_UNAVAILABLE' } }
        : { body: pageOf([course]) }
      : undefined,
  );
  await page.goto('/admin/enrollments');
  await page.getByRole('button', { name: 'Tạo đăng ký học', exact: true }).click();
  const dialog = page.getByRole('dialog'),
    courses = dialog.getByRole('group', { name: 'Chọn khóa học', exact: true });
  await dialog.getByLabel('Học viên', { exact: true }).selectOption(ids.student);
  await dialog.getByLabel('Giáo viên', { exact: true }).selectOption(ids.teacher);
  await expect(courses.getByRole('alert')).toBeVisible();
  unavailable = false;
  await courses.getByRole('button', { name: 'Tải lại dữ liệu', exact: true }).click();
  await dialog.getByLabel('Khóa học', { exact: true }).selectOption(ids.course);
  await expect(dialog.getByLabel('Học viên', { exact: true })).toHaveValue(ids.student);
  await expect(dialog.getByLabel('Giáo viên', { exact: true })).toHaveValue(ids.teacher);
  expect(api.calls.filter((call) => call.path === '/courses')).toHaveLength(2);
  expect(api.calls.filter((call) => call.path === '/users')).toHaveLength(2);
  expect(api.unexpected).toEqual([]);
});
