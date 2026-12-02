import { expect, test } from '@playwright/test';

test('admin selects a JSON file, reviews it, saves a draft and publishes it', async ({ page }) => {
  const id = 'e1460000-0000-4000-8000-000000000001';
  const questionId = 'e1460001-0000-4000-8000-000000000001';
  const paper = {
    id,
    title: 'Reading a train timetable',
    cefr_level: 'A2',
    exam_track: 'cefr',
    duration_minutes: 15,
    question_count: 1,
    is_timed: true,
    status: 'draft',
    stored_in_r2: true,
  };
  let hasDraft = false;
  let published = false;
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/auth/me'))
      return route.fulfill({
        json: {
          id,
          display_name: 'Quản trị kiểm thử',
          email: 'question-bank@example.invalid',
          roles: ['admin'],
          permissions: ['academics.manage'],
          admin_roles: [],
          must_change_password: false,
        },
      });
    if (path.endsWith('/auth/csrf')) return route.fulfill({ json: { csrf_token: 'a'.repeat(64) } });
    if (path.endsWith('/practice-bank'))
      return route.fulfill({
        json: {
          papers: hasDraft ? [{ ...paper, status: published ? 'published' : 'draft' }] : [],
        },
      });
    if (path.endsWith('/practice-bank/preview')) {
      expect(req.postData()).toContain('filename="reading.json"');
      expect(req.postData()).toContain(paper.title);
      return route.fulfill({
        json: { papers: [{ ...paper, publisher: 'Fixture', source_url: null }], issues: [] },
      });
    }
    if (path.endsWith('/practice-bank/imports')) {
      expect(req.postData()).toContain(paper.title);
      hasDraft = true;
      return route.fulfill({ status: 201, json: { inserted: 1, existing: 0 } });
    }
    if (path.endsWith('/publish')) {
      published = true;
      return route.fulfill({ json: { status: 'published' } });
    }
    if (path.endsWith('/exams/papers/' + id))
      return route.fulfill({
        json: {
          ...paper,
          questions: [
            {
              id: questionId,
              order_index: 1,
              prompt: 'When does the train leave?',
              passage: 'The train leaves at ten.',
              options: [],
              correct_answer: 'ten',
              explanation: 'The timetable shows ten.',
            },
          ],
        },
      });
    return route.fulfill({ json: {} });
  });

  await page.goto('/admin/ngan-hang-cau-hoi');
  await expect(page.getByRole('heading', { name: 'Ngân hàng câu hỏi', exact: true })).toBeVisible();
  await page.getByLabel('Tệp JSON', { exact: true }).setInputFiles({
    name: 'reading.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schema_version: 1, papers: [paper] })),
  });
  await page.getByRole('button', { name: 'Kiểm tra tệp', exact: true }).click();
  await expect(page.getByText(paper.title, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Lưu bản nháp', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: paper.title });
  await expect(row.getByText('Bản nháp', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Xem đề', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('When does the train leave?')).toBeVisible();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await row.getByRole('button', { name: 'Phát hành', exact: true }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Phát hành', exact: true })
    .click();
  await expect(row.getByText('Đã phát hành', { exact: true })).toBeVisible();
});
