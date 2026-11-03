import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ids, operationsApi, pageOf } from './helpers/operations-api';
import type { ApiCall } from './helpers/operations-api';

const assessmentId = '80000000-0000-4000-8000-000000000001';
const correctionId = '80000000-0000-4000-8000-000000000002';
const contentId = '90000000-0000-4000-8000-000000000001';
const assessment = {
  id: assessmentId,
  enrollment_id: ids.enrollment,
  lesson_id: null,
  assessor_id: ids.teacher,
  rubric_version: 'internal-v1',
  status: 'draft',
  assessed_at: '2026-10-31T12:00:00Z',
  published_at: null,
  supersedes_id: null,
  correction_reason: null,
  comment: '',
  version: 1,
  scores: [] as unknown[],
};
const content = {
  id: contentId,
  author_id: ids.teacher,
  competency_code: 'past_project',
  title: 'Kể lại dự án',
  prompt: 'Choose the past form.',
  options: ['I built it', 'I builded it'],
  correct_index: 0,
  explanation: 'Built is the past form.',
  support_level: 'guided',
  estimated_minutes: 5,
  status: 'draft',
  version: 1,
  created_at: '2026-10-31T12:00:00Z',
};
async function teacherApi(
  page: Page,
  handler: (call: ApiCall) => { status?: number; body?: unknown } | undefined,
) {
  return operationsApi(page, 'teacher', (call) => {
    const response = handler(call);
    if (response) return response;
    if (call.path.endsWith('/learning-workspace'))
      return {
        body: {
          enrollment_id: ids.enrollment,
          plan: null,
          observation_history_limit: 20,
          criteria: [],
          recommendations: [],
        },
      };
    if (call.path.endsWith('/today-study-plan'))
      return {
        body: {
          items: [],
          assignments: [],
          used_minutes: 0,
          deferred_count: 0,
          reason_code: 'not_configured',
        },
      };
    if (call.path.endsWith('/learning-plans')) return { body: [] };
    if (
      call.path === '/assessments' ||
      call.path === '/assignments' ||
      call.path === '/learning-content' ||
      call.path.endsWith('/learning-errors')
    )
      return { body: pageOf([]) };
    if (call.path === `/students/${ids.student}`)
      return {
        body: {
          user_id: ids.student,
          display_name: 'Minh Anh',
          contact: null,
          target_description: '',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      };
    return undefined;
  });
}

test('HTTP fixture: assessment draft preserves missing and zero scores, then correction keeps published history', async ({
  page,
}) => {
  let stored: Record<string, unknown>[] = [];
  const api = await teacherApi(page, (call) => {
    if (call.path === '/assessments') {
      if (call.method === 'POST') {
        expect(call.body['scores']).toEqual([
          { skill: 'speaking', score: 0, rationale: 'Chưa hoàn thành lượt nói.' },
        ]);
        stored = [{ ...assessment, ...call.body }];
        return { status: 201, body: stored[0] };
      }
      return { body: pageOf(stored) };
    }
    if (call.path === `/assessments/${assessmentId}` && call.method === 'PATCH') {
      expect(call.body['version']).toBe(1);
      expect(call.body['scores']).toEqual([
        { skill: 'listening', score: 62.5, rationale: '' },
        { skill: 'speaking', score: 0, rationale: 'Chưa hoàn thành lượt nói.' },
        { skill: 'reading', score: 70, rationale: '' },
        { skill: 'writing', score: 65, rationale: '' },
      ]);
      stored = [{ ...stored[0], ...call.body, version: 2 }];
      return { body: stored[0] };
    }
    if (call.path.endsWith('/publications')) {
      expect(call.body).toEqual({ version: 2 });
      expect(call.key).toBeTruthy();
      stored = [{ ...stored[0], status: 'published', version: 3 }];
      return { body: stored[0] };
    }
    if (call.path.endsWith('/corrections')) {
      expect(call.body['reason']).toBe('Đối chiếu lại phần nói đã ghi nhận.');
      expect(call.body).not.toHaveProperty('version');
      stored = [
        ...stored,
        {
          ...stored[0],
          ...call.body,
          id: correctionId,
          version: 1,
          status: 'draft',
          supersedes_id: assessmentId,
          correction_reason: call.body['reason'],
        },
      ];
      return { status: 201, body: stored[1] };
    }
    return undefined;
  });
  await page.goto(`/teach/${ids.enrollment}`);
  await page.getByRole('button', { name: 'Tạo đánh giá nháp', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Tạo đánh giá nháp', exact: true });
  await dialog.getByLabel('Điểm Nói (0–100)', { exact: true }).fill('0');
  await dialog.getByLabel('Nhận xét Nói', { exact: true }).fill('Chưa hoàn thành lượt nói.');
  await dialog.getByRole('button', { name: 'Tạo đánh giá nháp', exact: true }).click();
  const row = page.locator(`[data-assessment-id="${assessmentId}"]`);
  await expect(row.getByText('0/100', { exact: true })).toBeVisible();
  await expect(row.getByText('Chưa đánh giá', { exact: true })).toHaveCount(3);
  await expect(row.getByRole('button', { name: 'Công bố đánh giá', exact: true })).toBeDisabled();
  await row.getByRole('button', { name: 'Sửa đánh giá nháp', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Lưu đánh giá nháp', exact: true });
  await dialog.getByLabel('Điểm Nghe (0–100)', { exact: true }).fill('62.5');
  await dialog.getByLabel('Điểm Đọc (0–100)', { exact: true }).fill('70');
  await dialog.getByLabel('Điểm Viết (0–100)', { exact: true }).fill('65');
  await dialog.getByRole('button', { name: 'Lưu đánh giá nháp', exact: true }).click();
  await expect(row.getByText('62,5/100', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Công bố đánh giá', exact: true }).click();
  await expect(row.getByText('Đã công bố', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Tạo bản đính chính', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Tạo bản đính chính', exact: true });
  await dialog
    .getByLabel('Lý do đính chính', { exact: true })
    .fill('Đối chiếu lại phần nói đã ghi nhận.');
  await dialog.getByLabel('Điểm Nói (0–100)', { exact: true }).fill('55');
  await dialog.getByRole('button', { name: 'Tạo bản đính chính', exact: true }).click();
  await expect(
    page.locator(`[data-assessment-id="${correctionId}"]`).getByText('55/100', { exact: true }),
  ).toBeVisible();
  await expect(row.getByText('0/100', { exact: true })).toBeVisible();
  await expect(row.getByText('Đã có bản đính chính.', { exact: true })).toBeVisible();
  expect(api.calls.filter((call) => call.path.endsWith('/corrections'))).toHaveLength(1);
});

test('HTTP fixture: manual assignment sends the Vietnam deadline and retains its draft after a failed save', async ({
  page,
}) => {
  let attempts = 0;
  await teacherApi(page, (call) => {
    if (call.path === '/assignments' && call.method === 'POST') {
      expect(call.body).toEqual({
        enrollment_id: ids.enrollment,
        title: 'Giới thiệu dự án',
        instructions: 'Kể lại vai trò trong dự án.',
        due_at: '2030-01-01T12:00:00.000Z',
      });
      attempts++;
      if (attempts === 1) return { status: 409, body: { code: 'VERSION_CONFLICT' } };
      return { status: 201, body: { id: assessmentId, ...call.body } };
    }
    return undefined;
  });
  await page.goto(`/teach/${ids.enrollment}`);
  await page.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Giao bài tập', exact: true });
  await dialog.getByLabel('Tên bài tập', { exact: true }).fill('Giới thiệu dự án');
  await dialog.getByLabel('Yêu cầu bài tập', { exact: true }).fill('Kể lại vai trò trong dự án.');
  await dialog.getByLabel('Hạn nộp (giờ Việt Nam)', { exact: true }).fill('2030-01-01T19:00');
  await dialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByLabel('Yêu cầu bài tập', { exact: true })).toHaveValue(
    'Kể lại vai trò trong dự án.',
  );
  await dialog.getByRole('button', { name: 'Giao bài tập', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(attempts).toBe(2);
});

test('HTTP fixture: own content draft is edited by version and retired after publication', async ({
  page,
}) => {
  let stored = { ...content };
  const api = await teacherApi(page, (call) => {
    if (call.path === '/learning-content') return { body: pageOf([stored]) };
    if (call.path === `/learning-content/${contentId}` && call.method === 'PATCH') {
      expect(call.body).toMatchObject({
        version: 1,
        correct_index: 0,
        options: ['I built it', 'I builded it'],
        estimated_minutes: 7,
        competency_code: 'past_project',
      });
      stored = { ...stored, title: String(call.body['title']), estimated_minutes: 7, version: 2 };
      return { body: stored };
    }
    if (call.path.endsWith('/publications')) {
      expect(call.body).toEqual({ version: 2 });
      stored = { ...stored, status: 'published', version: 3 };
      return { body: stored };
    }
    if (call.path.endsWith('/retirements')) {
      expect(call.body).toEqual({ version: 3 });
      expect(call.key).toBeTruthy();
      stored = { ...stored, status: 'retired', version: 4 };
      return { body: stored };
    }
    return undefined;
  });
  await page.goto(`/teach/${ids.enrollment}`);
  await page.getByRole('button', { name: 'Mở kho bài luyện', exact: true }).click();
  await page.getByRole('button', { name: 'Sửa bài luyện nháp', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Lưu bài luyện nháp', exact: true });
  await edit.getByLabel('Tên bài luyện', { exact: true }).fill('Kể lại công việc đã hoàn thành');
  await edit.getByLabel('Thời lượng ước tính (phút)', { exact: true }).fill('7');
  await edit.getByRole('button', { name: 'Lưu bài luyện nháp', exact: true }).click();
  await expect(page.getByText('Kể lại công việc đã hoàn thành', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Công bố bài luyện', exact: true }).click();
  await page.getByRole('button', { name: 'Ngừng sử dụng bài luyện', exact: true }).click();
  const retire = page.getByRole('dialog', { name: 'Ngừng sử dụng bài luyện', exact: true });
  await expect(retire).toContainText('Bài đã giao và kết quả được giữ lại.');
  await retire.getByRole('button', { name: 'Ngừng sử dụng bài luyện', exact: true }).click();
  await expect(retire).toBeHidden();
  await expect(page.getByText('Đã ngừng sử dụng', { exact: true })).toBeVisible();
  expect(api.calls.filter((call) => call.path.endsWith('/retirements'))).toHaveLength(1);
});

test('HTTP fixture: another author content stays read-only without exposing its answer key', async ({
  page,
}) => {
  const api = await teacherApi(page, (call) =>
    call.path === '/learning-content'
      ? {
          body: pageOf([
            {
              ...content,
              author_id: ids.admin,
              status: 'published',
              correct_index: null,
              explanation: null,
            },
          ]),
        }
      : undefined,
  );
  await page.goto(`/teach/${ids.enrollment}`);
  await page.getByRole('button', { name: 'Mở kho bài luyện', exact: true }).click();
  await expect(page.getByRole('paragraph').filter({ hasText: /^Kể lại dự án$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sửa bài luyện nháp', exact: true })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: 'Ngừng sử dụng bài luyện', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText('Built is the past form.', { exact: true })).toHaveCount(0);
  expect(
    api.calls.filter((call) => call.path.startsWith('/learning-content/') && call.method !== 'GET'),
  ).toHaveLength(0);
});

test('HTTP fixture: a delayed content refresh blocks publication until the edited version has arrived', async ({
  page,
}) => {
  let stored = { ...content };
  let holdRefresh = false;
  let releaseRefresh: () => void = () => undefined;
  const delayed = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  const api = await teacherApi(page, (call) => {
    if (call.path === '/learning-content') return { body: pageOf([stored]) };
    if (call.path === `/learning-content/${contentId}` && call.method === 'PATCH') {
      stored = { ...stored, title: 'Bài đã sửa', version: 2 };
      holdRefresh = true;
      return { body: stored };
    }
    if (call.path.endsWith('/publications')) {
      expect(call.body).toEqual({ version: 2 });
      stored = { ...stored, status: 'published', version: 3 };
      return { body: stored };
    }
    return undefined;
  });
  await page.route('**/api/v1/learning-content?**', async (route) => {
    if (holdRefresh) await delayed;
    await route.fallback();
  });
  await page.goto(`/teach/${ids.enrollment}`);
  await page.getByRole('button', { name: 'Mở kho bài luyện', exact: true }).click();
  await page.getByRole('button', { name: 'Sửa bài luyện nháp', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Lưu bài luyện nháp', exact: true });
  await edit.getByLabel('Tên bài luyện', { exact: true }).fill('Bài đã sửa');
  await edit.getByRole('button', { name: 'Lưu bài luyện nháp', exact: true }).click();
  await expect(edit).toBeHidden();
  const publish = page.getByRole('button', { name: 'Công bố bài luyện', exact: true });
  try {
    await expect(publish).toBeDisabled();
  } finally {
    holdRefresh = false;
    releaseRefresh();
  }
  await expect(publish).toBeEnabled();
  await expect(page.locator(`[data-content-id="${contentId}"]`)).toContainText('Bài đã sửa');
  await publish.click();
  await expect(
    page.locator('[data-content-id]').getByText('Đã công bố', { exact: true }),
  ).toBeVisible();
  expect(api.calls.filter((call) => call.path.endsWith('/publications'))).toHaveLength(1);
});

test('HTTP fixture: catalogue opens on demand, reads one page at a time and searches without submitting the content draft', async ({
  page,
}) => {
  const otherId = '90000000-0000-4000-8000-000000000002';
  const api = await teacherApi(page, (call) => {
    if (call.path === '/learning-content') {
      expect(call.query.get('limit')).toBe('20');
      if (call.query.get('q')) return { body: pageOf([]) };
      return {
        body: call.query.has('cursor')
          ? pageOf([{ ...content, id: otherId, title: 'Bài trang sau' }])
          : { items: [content], next_cursor: 'second' },
      };
    }
    return undefined;
  });
  await page.goto(`/teach/${ids.enrollment}`);
  await expect(
    page.getByRole('heading', { name: 'Nội dung luyện tập', exact: true }),
  ).toBeVisible();
  expect(api.calls.filter((c) => c.path === '/learning-content')).toHaveLength(0);
  await page.getByRole('button', { name: 'Mở kho bài luyện', exact: true }).click();
  await expect(page.locator(`[data-content-id="${contentId}"]`)).toBeVisible();
  expect(api.calls.filter((c) => c.path === '/learning-content')).toHaveLength(1);
  const section = page
    .getByRole('heading', { name: 'Nội dung luyện tập', exact: true })
    .locator('..')
    .locator('..')
    .locator('..');
  await section.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(page.locator(`[data-content-id="${otherId}"]`)).toBeVisible();
  expect(api.calls.filter((c) => c.path === '/learning-content')).toHaveLength(2);
  await section.getByLabel('Tìm tên bài luyện', { exact: true }).fill('  %_ literal  ');
  await section.getByLabel('Tìm tên bài luyện', { exact: true }).press('Enter');
  await expect(section.getByText('Không có bài luyện phù hợp.', { exact: true })).toBeVisible();
  const reads = api.calls.filter((c) => c.path === '/learning-content');
  expect(reads).toHaveLength(3);
  expect(reads.at(-1)?.query.get('q')).toBe('%_ literal');
  expect(reads.at(-1)?.query.has('cursor')).toBe(false);
  expect(api.calls.some((c) => c.method !== 'GET' && c.path.startsWith('/learning-content'))).toBe(
    false,
  );
});

test('HTTP fixture: a chosen published exercise and error draft survive paging, search, and a failed submission', async ({
  page,
}) => {
  const sourceId = '91000000-0000-4000-8000-000000000001';
  const submissionId = '92000000-0000-4000-8000-000000000001';
  let attempts = 0;
  const keys: (string | undefined)[] = [];
  const api = await teacherApi(page, (call) => {
    if (call.path === '/assignments')
      return { body: pageOf([{ id: sourceId, title: 'Nguồn đã chấm' }]) };
    if (call.path === `/assignments/${sourceId}/submission`)
      return { body: { id: submissionId, version: 3, reviewed_at: '2026-11-02T12:00:00Z' } };
    if (call.path === '/learning-content') {
      expect(call.query.get('status')).toBe('published');
      if (call.query.has('q') || call.query.has('cursor')) return { body: pageOf([]) };
      return { body: { items: [{ ...content, status: 'published' }], next_cursor: 'second' } };
    }
    if (call.path.endsWith('/learning-errors') && call.method === 'POST') {
      attempts++;
      keys.push(call.key);
      expect(call.body).toMatchObject({
        content_id: contentId,
        source_id: submissionId,
        source_version: 3,
        competency_code: 'past_project',
        excerpt: 'I builded',
        correction: 'Use built',
      });
      return attempts === 1
        ? { status: 503, body: { code: 'REQUEST_FAILED' } }
        : { status: 201, body: { id: sourceId } };
    }
    return undefined;
  });
  await page.goto(`/teach/${ids.enrollment}`);
  await page.getByLabel('Bài tập nguồn', { exact: true }).selectOption(sourceId);
  await page.getByLabel('Lỗi được ghi nhận', { exact: true }).fill('I builded');
  await page.getByLabel('Cách sửa và điều cần luyện', { exact: true }).fill('Use built');
  await page.getByRole('button', { name: 'Chọn bài luyện đã công bố', exact: true }).click();
  await page.getByLabel('Bài luyện đã công bố', { exact: true }).selectOption(contentId);
  const picker = page.getByRole('group', { name: 'Bài luyện đã công bố', exact: true });
  await picker.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(page.getByLabel('Bài luyện đã công bố', { exact: true })).toHaveValue(contentId);
  await picker.getByLabel('Tìm tên bài luyện', { exact: true }).fill('Không tìm thấy');
  await picker.getByRole('button', { name: 'Tìm bài luyện', exact: true }).click();
  await expect(picker.getByText('Không có bài luyện phù hợp.', { exact: true })).toBeVisible();
  expect(attempts).toBe(0);
  await page.getByRole('button', { name: 'Lưu lỗi và giao bài ôn', exact: true }).click();
  await expect(page.getByLabel('Lỗi được ghi nhận', { exact: true })).toHaveValue('I builded');
  await expect(page.getByLabel('Bài luyện đã công bố', { exact: true })).toHaveValue(contentId);
  await page.getByRole('button', { name: 'Lưu lỗi và giao bài ôn', exact: true }).click();
  await expect.poll(() => attempts).toBe(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(api.unexpected.filter((path) => path.includes('learning-content'))).toEqual([]);
});
