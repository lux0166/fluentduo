import { expect, test } from '@playwright/test';
import { enrollment, ids, lesson, operationsApi, pageOf } from './helpers/operations-api';
import type { ApiCall } from './helpers/operations-api';
import type { Page } from '@playwright/test';

const source = {
  kind: 'assignment',
  id: '80000000-0000-4000-8000-000000000001',
  version: 1,
  label: 'Kể về dự án thực tập',
  is_current: true,
};
const nextSource = {
  ...source,
  id: '80000000-0000-4000-8000-000000000002',
  label: 'Trình bày tiến độ dự án',
  version: 2,
};
const preparation = {
  id: '90000000-0000-4000-8000-000000000001',
  lesson_id: ids.lesson,
  version: 1,
  created_at: '2026-10-30T01:00:00Z',
  needs_help_with: 'Dùng thì quá khứ khi kể dự án.',
  desired_outcome: 'Kể rõ vai trò của mình.',
};
const agenda = {
  id: '90000000-0000-4000-8000-000000000002',
  lesson_id: ids.lesson,
  version: 1,
  created_at: '2026-10-30T02:00:00Z',
  focus: 'Kể dự án theo ba mốc thời gian.',
  preparation_version: 1,
  sources: [source],
};
const journal = (overrides: Record<string, unknown> = {}) => ({
  lesson_id: ids.lesson,
  preparation: null,
  agenda: null,
  preparation_used: null,
  preparation_changed: false,
  follow_up_actions: [],
  can_prepare: false,
  can_set_agenda: false,
  can_create_follow_up: false,
  can_link_learning_sources: false,
  server_time: '2026-10-30T00:00:00Z',
  ...overrides,
});
type Reply = { status?: number; body?: unknown };
async function journalApi(
  page: Page,
  role: 'student' | 'teacher' | 'admin',
  handler: (call: ApiCall) => Reply | undefined,
  status: 'scheduled' | 'completed' = 'scheduled',
) {
  return operationsApi(page, role, (call) => {
    const reply = handler(call);
    if (reply) return reply;
    if (call.path === '/lessons') return { body: pageOf([{ ...lesson, status }]) };
    if (call.path === `/lessons/${ids.lesson}`) return { body: { ...lesson, status } };
    if (call.path.endsWith('/notes') || call.path.endsWith('/feedback'))
      return { status: 404, body: { code: 'NOT_FOUND' } };
    return undefined;
  });
}
async function openJournal(page: Page) {
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  await page.getByRole('button', { name: 'Phiếu buổi học', exact: true }).click();
}

test('HTTP fixture: lesson journal is fetched only after opening its panel', async ({ page }) => {
  const api = await operationsApi(page, 'student', (call) => {
    if (call.path === '/lessons') return { body: pageOf([lesson]) };
    if (call.path === `/lessons/${ids.lesson}`) return { body: lesson };
    if (call.path.endsWith('/notes')) return { status: 404, body: { code: 'NOT_FOUND' } };
    if (call.path.endsWith('/journal'))
      return {
        body: {
          lesson_id: ids.lesson,
          preparation: null,
          agenda: null,
          preparation_used: null,
          preparation_changed: false,
          follow_up_actions: [],
          can_prepare: true,
          can_set_agenda: false,
          can_create_follow_up: false,
          can_link_learning_sources: false,
          server_time: '2026-10-30T00:00:00Z',
        },
      };
    return undefined;
  });
  await page.goto(`/schedule?lesson_id=${ids.lesson}`);
  await expect(page.getByRole('dialog', { name: 'Buổi học 1–1', exact: true })).toContainText(
    enrollment.student_display_name,
  );
  expect(api.calls.filter((call) => call.path.endsWith('/journal'))).toHaveLength(0);
  await page.getByRole('button', { name: 'Phiếu buổi học', exact: true }).click();
  await expect(page.getByLabel('Điều cần hỗ trợ', { exact: true })).toBeVisible();
  expect(api.calls.filter((call) => call.path.endsWith('/journal'))).toHaveLength(1);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: preparation retry preserves fields, version zero, idempotency and close guard', async ({
  page,
}) => {
  let attempts = 0;
  const api = await journalApi(page, 'student', (call) => {
    if (call.path.endsWith('/journal'))
      return {
        body: journal({ can_prepare: true, preparation: attempts > 1 ? preparation : null }),
      };
    if (call.path.endsWith('/preparation')) {
      attempts++;
      expect(call.body).toEqual({
        version: 0,
        needs_help_with: 'Cần luyện thì quá khứ.',
        desired_outcome: 'Kể lại một dự án.',
      });
      return attempts === 1
        ? { status: 503, body: { code: 'TEMPORARILY_UNAVAILABLE' } }
        : { body: preparation };
    }
    return undefined;
  });
  await openJournal(page);
  await page.getByLabel('Điều cần hỗ trợ', { exact: true }).fill('Cần luyện thì quá khứ.');
  await page.getByLabel('Mong muốn sau buổi học', { exact: true }).fill('Kể lại một dự án.');
  await page.getByRole('button', { name: 'Lưu chuẩn bị', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Ở lại', exact: true }).click();
  await expect(page.getByLabel('Điều cần hỗ trợ', { exact: true })).toHaveValue(
    'Cần luyện thì quá khứ.',
  );
  await page.getByRole('button', { name: 'Lưu chuẩn bị', exact: true }).click();
  await expect(page.getByLabel('Điều cần hỗ trợ', { exact: true })).toHaveValue(
    preparation.needs_help_with,
  );
  const writes = api.calls.filter((call) => call.path.endsWith('/preparation'));
  expect(writes).toHaveLength(2);
  expect(writes[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
  expect(writes[0]?.key).toBe(writes[1]?.key);
  expect(writes.every((call) => Boolean(call.csrf))).toBe(true);
  expect(api.calls.filter((call) => call.path === '/lessons')).toHaveLength(1);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: agenda sources load lazily, preserve exact selected versions across search/pages and send references only', async ({
  page,
}) => {
  let saved = false;
  const api = await journalApi(page, 'teacher', (call) => {
    if (call.path.endsWith('/journal'))
      return {
        body: journal({
          preparation,
          can_set_agenda: true,
          can_link_learning_sources: true,
          agenda: saved ? agenda : null,
        }),
      };
    if (call.path.endsWith('/agenda-sources'))
      return {
        body: {
          items: call.query.has('cursor') || call.query.has('q') ? [nextSource] : [source],
          next_cursor: call.query.has('cursor') || call.query.has('q') ? null : 'source+next',
        },
      };
    if (call.path.endsWith('/agenda')) {
      expect(call.body).toEqual({
        version: 0,
        preparation_version: 1,
        focus: 'Luyện kể dự án.',
        sources: [{ kind: 'assignment', id: source.id, version: 1 }],
      });
      saved = true;
      return { body: agenda };
    }
    return undefined;
  });
  await openJournal(page);
  await page.getByLabel('Nội dung cần tập trung', { exact: true }).fill('Luyện kể dự án.');
  expect(api.calls.some((call) => call.path.endsWith('/agenda-sources'))).toBe(false);
  await page.getByRole('button', { name: 'Chọn bài tập', exact: true }).click();
  const field = page.getByRole('group', { name: 'Bài tập', exact: true });
  await field.getByLabel('Nguồn bài tập', { exact: true }).selectOption(`${source.id}:1`);
  await field.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(field.getByLabel('Nguồn bài tập', { exact: true })).toContainText(nextSource.label);
  await expect(field.getByLabel('Nguồn bài tập', { exact: true })).toHaveValue(`${source.id}:1`);
  await field.getByLabel('Tìm bài tập', { exact: true }).fill('  dự án +_%  ');
  await field.getByLabel('Tìm bài tập', { exact: true }).press('Enter');
  await expect
    .poll(() =>
      api.calls
        .filter((call) => call.path.endsWith('/agenda-sources'))
        .at(-1)
        ?.query.get('q'),
    )
    .toBe('dự án +_%');
  const last = api.calls.filter((call) => call.path.endsWith('/agenda-sources')).at(-1);
  expect(last?.query.get('limit')).toBe('20');
  expect(last?.query.has('cursor')).toBe(false);
  expect(api.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
  await page.getByRole('button', { name: 'Lưu nội dung buổi học', exact: true }).click();
  await expect.poll(() => saved).toBe(true);
  expect(api.calls.filter((call) => call.path.endsWith('/agenda'))[0]?.key).toBeTruthy();
  expect(
    api.calls.some((call) => call.path === '/learning-content' || call.path === '/assignments'),
  ).toBe(false);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: substitute teacher can choose only assignments and must explicitly remove old goal sources', async ({
  page,
}) => {
  const api = await journalApi(page, 'teacher', (call) => {
    if (call.path.endsWith('/journal'))
      return {
        body: journal({
          can_set_agenda: true,
          agenda: {
            ...agenda,
            sources: [{ ...source, kind: 'criterion', label: 'Mục tiêu đã dùng' }],
          },
        }),
      };
    if (call.path.endsWith('/agenda-sources')) return { body: pageOf([source]) };
    if (call.path.endsWith('/agenda')) {
      expect(call.body['sources']).toEqual([]);
      return { body: agenda };
    }
    return undefined;
  });
  await openJournal(page);
  await expect(page.getByText('Mục tiêu đã dùng', { exact: false })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Chọn tiêu chí mục tiêu', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Chọn lỗi cần luyện', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Bỏ tiêu chí mục tiêu', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu nội dung buổi học', exact: true }).click();
  await expect.poll(() => api.calls.filter((call) => call.method === 'PUT')).toHaveLength(1);
  expect(api.calls.some((call) => call.path.endsWith('/agenda-sources'))).toBe(false);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: stale source snapshots remain visible and a preparation conflict preserves the draft without automatic retry', async ({
  page,
}) => {
  const api = await journalApi(page, 'teacher', (call) => {
    if (call.path.endsWith('/journal'))
      return {
        body: journal({
          preparation,
          can_set_agenda: true,
          can_link_learning_sources: true,
          agenda: { ...agenda, sources: [{ ...source, is_current: false }] },
        }),
      };
    if (call.path.endsWith('/agenda')) {
      expect(call.body['sources']).toEqual([{ kind: source.kind, id: source.id, version: 1 }]);
      expect(call.body['preparation_version']).toBe(1);
      return { status: 409, body: { code: 'STALE_PREPARATION' } };
    }
    return undefined;
  });
  await openJournal(page);
  await expect(page.getByText('Nguồn không còn hiện hành', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Bài tập', exact: true })).toContainText(
    source.label,
  );
  await page
    .getByLabel('Nội dung cần tập trung', { exact: true })
    .fill('Bản agenda cần giữ khi xung đột.');
  await page.getByRole('button', { name: 'Lưu nội dung buổi học', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Học viên đã cập nhật chuẩn bị.');
  await expect(page.getByLabel('Nội dung cần tập trung', { exact: true })).toHaveValue(
    'Bản agenda cần giữ khi xung đột.',
  );
  expect(api.calls.filter((call) => call.path.endsWith('/agenda'))).toHaveLength(1);
  expect(api.calls.filter((call) => call.path.endsWith('/journal'))).toHaveLength(1);
  expect(api.calls.some((call) => call.path.endsWith('/agenda-sources'))).toBe(false);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: admin sees preparation snapshots and bounded history without journal mutation controls', async ({
  page,
}) => {
  const latest = { ...preparation, version: 2, needs_help_with: 'Vướng mắc mới của học viên.' };
  const api = await journalApi(page, 'admin', (call) => {
    if (call.path.endsWith('/journal'))
      return {
        body: journal({
          preparation: latest,
          agenda,
          preparation_used: preparation,
          preparation_changed: true,
        }),
      };
    if (call.path.endsWith('/journal-revisions'))
      return {
        body: {
          items:
            call.query.get('kind') === 'agenda'
              ? [{ kind: 'agenda', ...agenda }]
              : [{ kind: 'preparation', ...preparation }],
          next_cursor: call.query.has('cursor') ? null : 'history+next',
        },
      };
    return undefined;
  });
  await openJournal(page);
  await expect(page.getByText(latest.needs_help_with, { exact: true })).toBeVisible();
  await expect(page.getByText(preparation.needs_help_with, { exact: true })).toBeVisible();
  await expect(page.getByText('Chuẩn bị đã dùng · Bản 1', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Lưu chuẩn bị|Lưu nội dung buổi học|Thêm việc tiếp theo/ }),
  ).toHaveCount(0);
  expect(api.calls.some((call) => call.path.endsWith('/journal-revisions'))).toBe(false);
  await page.getByRole('button', { name: 'Lịch sử phiếu', exact: true }).click();
  await page.getByRole('button', { name: 'Trang sau', exact: true }).last().click();
  await expect
    .poll(() => api.calls.some((call) => call.query.get('cursor') === 'history+next'))
    .toBe(true);
  await page.getByLabel('Loại lịch sử', { exact: true }).selectOption('agenda');
  await expect
    .poll(() =>
      api.calls
        .filter((call) => call.path.endsWith('/journal-revisions'))
        .at(-1)
        ?.query.get('kind'),
    )
    .toBe('agenda');
  expect(
    api.calls
      .filter((call) => call.path.endsWith('/journal-revisions'))
      .at(-1)
      ?.query.has('cursor'),
  ).toBe(false);
  expect(api.calls.filter((call) => call.method !== 'GET')).toHaveLength(0);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: saving notes asks before replacing an agenda draft; Stay sends no write', async ({
  page,
}) => {
  const api = await journalApi(page, 'teacher', (call) => {
    if (call.path.endsWith('/journal')) return { body: journal({ can_set_agenda: true }) };
    if (call.path.endsWith('/notes') && call.method === 'GET')
      return { body: { summary: 'Tóm tắt đã lưu', strengths: '', improvements: '', version: 1 } };
    return undefined;
  });
  await openJournal(page);
  await page.getByLabel('Nội dung cần tập trung', { exact: true }).fill('Agenda chưa lưu.');
  await page.getByLabel('Tóm tắt', { exact: true }).fill('Ghi chú mới.');
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await page.getByRole('button', { name: 'Ở lại', exact: true }).click();
  expect(api.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
  await expect(page.getByLabel('Nội dung cần tập trung', { exact: true })).toHaveValue(
    'Agenda chưa lưu.',
  );
  await expect(page.getByLabel('Tóm tắt', { exact: true })).toHaveValue('Ghi chú mới.');
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: saving a meeting link preserves both agenda and note drafts without refreshing their resources', async ({
  page,
}) => {
  let meeting: string | null = null;
  const api = await journalApi(page, 'teacher', (call) => {
    if (call.path === `/lessons/${ids.lesson}`)
      return { body: { ...lesson, meeting_url: meeting, version: meeting ? 2 : 1 } };
    if (call.path.endsWith('/journal'))
      return {
        body: journal({
          preparation,
          preparation_used: preparation,
          can_set_agenda: true,
          agenda: meeting
            ? { ...agenda, version: 2, focus: 'Nội dung do phiên khác cập nhật.' }
            : agenda,
        }),
      };
    if (call.path.endsWith('/notes') && call.method === 'GET')
      return {
        body: {
          summary: meeting ? 'Nhận xét do phiên khác cập nhật.' : 'Nhận xét đã lưu.',
          strengths: '',
          improvements: '',
          version: meeting ? 2 : 1,
        },
      };
    if (call.path.endsWith('/meeting-link') && call.method === 'PATCH') {
      meeting = String(call.body['meeting_url']);
      return { body: { ...lesson, meeting_url: meeting, version: 2 } };
    }
    return undefined;
  });
  await openJournal(page);
  await page.getByLabel('Nội dung cần tập trung', { exact: true }).fill('Agenda đang viết.');
  await page.getByLabel('Tóm tắt', { exact: true }).fill('Nhận xét đang viết.');
  await page
    .getByLabel('Liên kết phòng học (HTTPS)', { exact: true })
    .fill('https://meet.google.com/abc-defg-hij');
  const changed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/meeting-link') &&
      response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Lưu liên kết phòng học', exact: true }).click();
  await expect
    .poll(
      () =>
        api.calls.filter((call) => call.method === 'PATCH' && call.path.endsWith('/meeting-link'))
          .length,
    )
    .toBe(1);
  expect((await changed).status()).toBe(200);
  await expect(
    page.getByRole('dialog', { name: 'Bạn có nội dung chưa lưu', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Mở phòng học', exact: true })).toBeVisible();
  await expect(page.getByLabel('Nội dung cần tập trung', { exact: true })).toHaveValue(
    'Agenda đang viết.',
  );
  await expect(page.getByLabel('Tóm tắt', { exact: true })).toHaveValue('Nhận xét đang viết.');
  expect(api.calls.filter((call) => call.path.endsWith('/journal'))).toHaveLength(1);
  expect(api.calls.filter((call) => call.path.endsWith('/notes'))).toHaveLength(1);
  expect(
    api.calls.filter((call) => call.method !== 'GET' && !call.path.endsWith('/meeting-link')),
  ).toHaveLength(0);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: saving notes refreshes source validity without changing the selected agenda reference', async ({
  page,
}) => {
  let saved = false;
  const noteSource = { ...source, kind: 'error', label: 'Lỗi thì quá khứ từ nhận xét buổi học' };
  const api = await journalApi(page, 'teacher', (call) => {
    if (call.path.endsWith('/journal'))
      return {
        body: journal({
          can_set_agenda: true,
          can_link_learning_sources: true,
          agenda: { ...agenda, sources: [{ ...noteSource, is_current: !saved }] },
        }),
      };
    if (call.path.endsWith('/notes') && call.method === 'GET')
      return {
        body: {
          summary: saved ? 'Nhận xét đã sửa.' : 'Nhận xét cũ.',
          strengths: '',
          improvements: '',
          version: saved ? 2 : 1,
        },
      };
    if (call.path.endsWith('/notes') && call.method === 'PUT') {
      saved = true;
      return { body: { summary: 'Nhận xét đã sửa.', strengths: '', improvements: '', version: 2 } };
    }
    return undefined;
  });
  await openJournal(page);
  await expect(page.getByRole('group', { name: 'Lỗi cần luyện', exact: true })).toContainText(
    noteSource.label,
  );
  await page.getByLabel('Tóm tắt', { exact: true }).fill('Nhận xét đã sửa.');
  await page.getByRole('button', { name: 'Lưu nhận xét', exact: true }).click();
  await expect(page.getByText('Nguồn không còn hiện hành', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Lỗi cần luyện', exact: true })).toContainText(
    noteSource.label,
  );
  expect(api.calls.filter((call) => call.path.endsWith('/journal'))).toHaveLength(2);
  expect(
    api.calls.some(
      (call) => call.path.endsWith('/agenda') || call.path.endsWith('/agenda-sources'),
    ),
  ).toBe(false);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: revoked journal read removes private text and malformed lesson scope is rejected on retry', async ({
  page,
}) => {
  let mode = 'ready';
  const api = await journalApi(page, 'teacher', (call) => {
    if (call.path.endsWith('/journal'))
      return mode === 'revoked'
        ? { status: 403, body: { code: 'FORBIDDEN' } }
        : {
            body: journal({
              preparation,
              ...(mode === 'foreign' ? { lesson_id: ids.enrollment } : {}),
            }),
          };
    return undefined;
  });
  await openJournal(page);
  await expect(page.getByText(preparation.needs_help_with, { exact: true })).toBeVisible();
  mode = 'revoked';
  await page.getByRole('button', { name: 'Tải lại phiếu', exact: true }).click();
  await expect(page.getByText(preparation.needs_help_with, { exact: true })).toHaveCount(0);
  mode = 'foreign';
  await page.getByRole('button', { name: 'Tải lại dữ liệu', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Phiếu không thuộc buổi học đang xem.');
  expect(api.unexpected).toEqual([]);
});

const followUp = {
  id: 'a0000000-0000-4000-8000-000000000001',
  lesson_id: ids.lesson,
  sequence_no: 1,
  owner_role: 'student',
  assignee_id: ids.student,
  task: 'Ghi âm phần kể dự án.',
  due_at: '2026-11-02T12:00:00Z',
  status: 'open',
  result_text: null,
  cancellation_reason: null,
  version: 1,
  created_at: '2026-10-30T02:00:00Z',
  closed_at: null,
  overdue: false,
  can_complete: false,
  can_cancel: true,
};

test('HTTP fixture: teacher creates a dated follow-up, cancels with a reason and terminal actions stay read-only', async ({
  page,
}) => {
  let created = false,
    cancelled = false;
  const api = await journalApi(
    page,
    'teacher',
    (call) => {
      if (call.path.endsWith('/journal'))
        return {
          body: journal({
            can_create_follow_up: true,
            follow_up_actions: created
              ? [
                  {
                    ...followUp,
                    ...(cancelled
                      ? {
                          status: 'cancelled',
                          cancellation_reason: 'Đổi việc sau trao đổi.',
                          version: 2,
                          closed_at: '2026-10-30T03:00:00Z',
                          can_cancel: false,
                        }
                      : {}),
                  },
                ]
              : [],
          }),
        };
      if (call.path.endsWith('/follow-up-actions')) {
        expect(call.body).toEqual({
          owner_role: 'student',
          task: followUp.task,
          due_at: '2026-11-02T12:00:00.000Z',
        });
        created = true;
        return { status: 201, body: followUp };
      }
      if (call.path.endsWith('/cancellations')) {
        expect(call.body).toEqual({ version: 1, reason: 'Đổi việc sau trao đổi.' });
        cancelled = true;
        return { body: { ...followUp, status: 'cancelled' } };
      }
      return undefined;
    },
    'completed',
  );
  await openJournal(page);
  await page.getByRole('button', { name: 'Thêm việc tiếp theo', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Thêm việc tiếp theo', exact: true });
  await dialog.getByLabel('Người phụ trách', { exact: true }).selectOption('student');
  await dialog.getByLabel('Việc cần làm', { exact: true }).fill(followUp.task);
  await dialog.getByLabel('Hạn thực hiện (giờ Việt Nam)', { exact: true }).fill('2026-11-02T19:00');
  await dialog.getByRole('button', { name: 'Thêm việc tiếp theo', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Hoàn thành việc 1', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Hủy việc 1', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Hủy việc', exact: true });
  await dialog.getByLabel('Lý do hủy việc', { exact: true }).fill('Đổi việc sau trao đổi.');
  await dialog.getByRole('button', { name: 'Hủy việc', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Lý do hủy: Đổi việc sau trao đổi.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hủy việc 1', exact: true })).toHaveCount(0);
  expect(
    api.calls
      .filter((call) => call.method === 'POST')
      .every((call) => Boolean(call.key && call.csrf)),
  ).toBe(true);
  expect(
    api.calls.some(
      (call) => call.path === '/assignments' || call.path.endsWith('/goal-confirmations'),
    ),
  ).toBe(false);
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: assigned student completes an overdue follow-up with an explicit result', async ({
  page,
}) => {
  let completed = false;
  const api = await journalApi(
    page,
    'student',
    (call) => {
      if (call.path.endsWith('/journal'))
        return {
          body: journal({
            follow_up_actions: [
              {
                ...followUp,
                can_complete: !completed,
                can_cancel: false,
                overdue: !completed,
                ...(completed
                  ? {
                      status: 'completed',
                      result_text: 'Đã ghi âm và tự nghe lại.',
                      version: 2,
                      closed_at: '2026-11-03T00:00:00Z',
                    }
                  : {}),
              },
            ],
          }),
        };
      if (call.path.endsWith('/completions')) {
        expect(call.body).toEqual({ version: 1, result_text: 'Đã ghi âm và tự nghe lại.' });
        completed = true;
        return { body: { ...followUp, status: 'completed' } };
      }
      return undefined;
    },
    'completed',
  );
  await openJournal(page);
  await expect(page.getByText('Quá hạn', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Thêm việc tiếp theo|Hủy việc 1/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Hoàn thành việc 1', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Hoàn thành việc', exact: true });
  await dialog.getByLabel('Kết quả thực hiện', { exact: true }).fill('Đã ghi âm và tự nghe lại.');
  await dialog.getByRole('button', { name: 'Hoàn thành việc', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Kết quả: Đã ghi âm và tự nghe lại.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hoàn thành việc 1', exact: true })).toHaveCount(0);
  expect(api.calls.filter((call) => call.path.endsWith('/completions'))[0]?.key).toBeTruthy();
  expect(api.unexpected).toEqual([]);
});

test('HTTP fixture: server-time cutoff disables the preparation form without deleting a typed draft', async ({
  page,
}) => {
  await page.clock.install();
  await journalApi(page, 'student', (call) =>
    call.path.endsWith('/journal')
      ? { body: journal({ can_prepare: true, server_time: '2026-11-01T11:59:58Z' }) }
      : undefined,
  );
  await openJournal(page);
  await expect(page.getByLabel('Điều cần hỗ trợ', { exact: true })).toBeEnabled();
  await page.getByLabel('Điều cần hỗ trợ', { exact: true }).fill('Bản đang nhập trước giờ học.');
  await page.clock.fastForward(3000);
  await expect(page.getByRole('button', { name: 'Lưu chuẩn bị', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Điều cần hỗ trợ', { exact: true })).toHaveValue(
    'Bản đang nhập trước giờ học.',
  );
  await expect(page.getByText('Đã hết thời gian sửa chuẩn bị.', { exact: true })).toBeVisible();
});

test('HTTP fixture: pending preparation locks inputs and closing until the response arrives', async ({
  page,
}) => {
  await journalApi(page, 'student', (call) =>
    call.path.endsWith('/journal') ? { body: journal({ can_prepare: true }) } : undefined,
  );
  let release: () => void = () => {
    throw new Error('Response gate is not initialized');
  };
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let writes = 0;
  await page.route('**/api/v1/lessons/*/preparation', async (route) => {
    writes++;
    await gate;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(preparation) });
  });
  await openJournal(page);
  await page.getByLabel('Điều cần hỗ trợ', { exact: true }).fill('Cần luyện kể dự án.');
  await page.getByLabel('Mong muốn sau buổi học', { exact: true }).fill('Kể rõ ba mốc.');
  await page.getByRole('button', { name: 'Lưu chuẩn bị', exact: true }).click();
  await expect.poll(() => writes).toBe(1);
  await expect(page.getByLabel('Điều cần hỗ trợ', { exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Đang lưu thay đổi', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Rời trang|Bỏ thay đổi/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ở lại', exact: true }).click();
  release();
  await expect(page.getByRole('button', { name: 'Lưu chuẩn bị', exact: true })).toBeEnabled();
  expect(writes).toBe(1);
});

test('HTTP fixture: ledger lesson entry shares the same lazy student journal on mobile', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await journalApi(
    page,
    'student',
    (call) => {
      if (call.path.endsWith('/credit-ledger'))
        return {
          body: {
            totals: { available: 2, reserved: 0, consumed: 1 },
            ...pageOf([
              {
                id: ids.availability,
                kind: 'consume',
                lesson_id: ids.lesson,
                payment_id: null,
                available_delta: 0,
                reserved_delta: -1,
                consumed_delta: 1,
                created_at: '2026-10-30T00:00:00Z',
              },
            ]),
          },
        };
      if (call.path.endsWith('/journal'))
        return { body: journal({ preparation, agenda, preparation_used: preparation }) };
      return undefined;
    },
    'completed',
  );
  await page.goto('/credits');
  await page
    .getByRole('combobox', { name: 'Đăng ký học', exact: true })
    .selectOption(ids.enrollment);
  await page.getByRole('button', { name: 'Sử dụng buổi · Xem buổi học', exact: true }).click();
  expect(api.calls.some((call) => call.path.endsWith('/journal'))).toBe(false);
  await page.getByRole('button', { name: 'Phiếu buổi học', exact: true }).click();
  await expect(page.getByText(agenda.focus, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: info.outputPath('lesson-journal-mobile.png'), fullPage: true });
  expect(api.unexpected).toEqual([]);
});
