import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ids, operationsApi, pageOf } from './helpers/operations-api';
import type { ApiCall } from './helpers/operations-api';

const assessmentIds = [
  '80000000-0000-4000-8000-000000000001',
  '80000000-0000-4000-8000-000000000002',
];
const skillNames = ['listening', 'speaking', 'reading', 'writing'];
function progressPayload(comparison: boolean, empty = false) {
  const skills = skillNames.map((skill, index) => ({
    skill,
    baseline: empty || skill === 'speaking' ? null : index === 0 ? 0 : 50,
    latest:
      empty || skill === 'speaking'
        ? null
        : comparison
          ? index === 0
            ? 25
            : 60
          : index === 0
            ? 0
            : 50,
    delta: empty || !comparison || skill === 'speaking' ? null : index === 0 ? 25 : 10,
  }));
  return {
    enrollment_id: ids.enrollment,
    rubric_version: 'internal-v1',
    baseline: empty
      ? null
      : { id: assessmentIds[0], assessed_at: '2026-10-01T12:00:00Z', scores: [] },
    latest: empty
      ? null
      : {
          id: comparison ? assessmentIds[1] : assessmentIds[0],
          assessed_at: comparison ? '2026-10-30T12:00:00Z' : '2026-10-01T12:00:00Z',
          scores: [],
        },
    comparison_available: comparison && !empty,
    skills,
    lessons: { completed: 2, no_show: 0, cancelled: 0, scheduled: 1 },
    assignments: { assigned: 3, submitted: 2, reviewed: 1 },
  };
}
async function evidenceApi(
  page: Page,
  role: 'student' | 'teacher',
  handle: (call: ApiCall) => { body?: unknown; status?: number } | undefined,
) {
  return operationsApi(page, role, (call) => {
    const response = handle(call);
    if (response) return response;
    if (call.path.endsWith('/learning-workspace'))
      return {
        body: {
          enrollment_id: ids.enrollment,
          observation_history_limit: 20,
          plan: null,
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
    if (
      call.path.endsWith('/learning-errors') ||
      call.path === '/assignments' ||
      call.path === '/assessments' ||
      call.path === '/learning-content'
    )
      return { body: pageOf([]) };
    if (call.path.endsWith('/learning-plans')) return { body: [] };
    if (call.path.endsWith('/progress')) return { body: progressPayload(false, true) };
    if (call.path.endsWith('/learning-history')) return { body: pageOf([]) };
    if (call.path === `/students/${ids.student}`)
      return {
        body: {
          user_id: ids.student,
          display_name: 'Minh Anh',
          contact: null,
          target_description: 'Thuyết trình dự án',
          timezone: 'Asia/Ho_Chi_Minh',
          version: 1,
        },
      };
    return undefined;
  });
}

test('HTTP fixture: progress retains a real zero, shows missing scores and does not compare one assessment', async ({
  page,
}) => {
  const api = await evidenceApi(page, 'student', (call) =>
    call.path.endsWith('/progress') ? { body: progressPayload(false) } : undefined,
  );
  await page.goto(`/learn?enrollment_id=${ids.enrollment}`);
  const panel = page.getByRole('region', { name: 'Tiến bộ bốn kỹ năng', exact: true });
  await expect(panel.getByRole('row', { name: 'Nghe 0 0 —', exact: true })).toBeVisible();
  await expect(
    panel.getByRole('row', { name: 'Nói Chưa đo Chưa đo —', exact: true }),
  ).toBeVisible();
  await expect(panel).toContainText('Cần ít nhất hai lần đánh giá cùng rubric để so sánh.');
  expect(
    api.calls
      .filter((call) => call.path.endsWith('/progress'))
      .every((call) => call.query.get('rubric_version') === 'internal-v1'),
  ).toBe(true);
  expect(api.calls.some((call) => call.path.endsWith('/learning-history'))).toBe(false);
});

test('HTTP fixture: published measurement comparison shows dates and server delta, then empty data after reload', async ({
  page,
}) => {
  let empty = false;
  await evidenceApi(page, 'student', (call) =>
    call.path.endsWith('/progress') ? { body: progressPayload(true, empty) } : undefined,
  );
  await page.goto(`/learn?enrollment_id=${ids.enrollment}`);
  const panel = page.getByRole('region', { name: 'Tiến bộ bốn kỹ năng', exact: true });
  await expect(panel.getByRole('row', { name: 'Nghe 0 25 +25 điểm', exact: true })).toBeVisible();
  await expect(panel.locator('time').first()).toHaveAttribute('datetime', '2026-10-01T12:00:00Z');
  await expect(panel.locator('time').last()).toHaveAttribute('datetime', '2026-10-30T12:00:00Z');
  await expect(
    panel.getByRole('row', { name: 'Nói Chưa đo Chưa đo —', exact: true }),
  ).toBeVisible();
  empty = true;
  await panel.getByRole('button', { name: 'Cập nhật tiến bộ', exact: true }).click();
  await expect(panel.getByText('Chưa có đánh giá đã công bố.', { exact: true })).toBeVisible();
  await expect(
    panel.getByRole('row', { name: 'Nghe Chưa đo Chưa đo —', exact: true }),
  ).toBeVisible();
});

test('HTTP fixture: mentor history uses enrollment-scoped cursors and resets them when filtering', async ({
  page,
}) => {
  const firstEvent = {
    id: assessmentIds[0],
    actor_id: ids.teacher,
    actor_display_name: 'Ngọc Anh',
    action: 'submission.reviewed',
    entity_type: 'submission',
    entity_id: assessmentIds[0],
    safe_metadata: { previous_score: 0, new_score: 15, reason: 'Đã kiểm tra lại câu trả lời.' },
    created_at: '2026-10-30T12:00:00Z',
  };
  const api = await evidenceApi(page, 'teacher', (call) => {
    if (!call.path.endsWith('/learning-history')) return undefined;
    if (call.query.get('entity_type') === 'assignment')
      return {
        body: pageOf([
          {
            ...firstEvent,
            id: assessmentIds[1],
            action: 'assignment.created',
            entity_type: 'assignment',
            safe_metadata: {},
          },
        ]),
      };
    if (call.query.has('cursor'))
      return {
        body: pageOf([
          {
            ...firstEvent,
            id: assessmentIds[1],
            action: 'lesson.completed',
            entity_type: 'lesson',
            entity_id: ids.lesson,
            safe_metadata: { attendance: 'attended' },
          },
        ]),
      };
    return { body: { items: [firstEvent], next_cursor: 'scoped-history-cursor' } };
  });
  await page.goto(`/teach/${ids.enrollment}`);
  const panel = page.getByRole('region', { name: 'Lịch sử học tập', exact: true });
  await expect(panel.getByText('Điểm: 0 → 15', { exact: true })).toBeVisible();
  await expect(panel).toContainText('Ngọc Anh');
  await panel.getByRole('button', { name: 'Trang sau', exact: true }).click();
  await expect(
    panel.getByRole('heading', { name: 'Hoàn thành buổi học', exact: true }),
  ).toBeVisible();
  const requests = () => api.calls.filter((call) => call.path.endsWith('/learning-history'));
  expect(requests().at(-1)?.path).toBe(`/enrollments/${ids.enrollment}/learning-history`);
  expect(requests().at(-1)?.query.get('cursor')).toBe('scoped-history-cursor');
  const originalWindow = requests()[0]?.query.get('from');
  expect(requests().at(-1)?.query.get('from')).toBe(originalWindow);
  await panel
    .getByRole('combobox', { name: 'Nhóm dữ liệu', exact: true })
    .selectOption('assignment');
  await panel.getByLabel('Mã đối tượng', { exact: true }).fill(assessmentIds[1] ?? '');
  await panel.getByRole('button', { name: 'Lọc lịch sử', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Giao bài tập', exact: true })).toBeVisible();
  expect(requests().at(-1)?.query.has('cursor')).toBe(false);
  expect(requests().at(-1)?.query.get('entity_id')).toBe(assessmentIds[1]);
  expect(api.calls.some((call) => call.path === '/audit-events')).toBe(false);
  await panel.getByLabel('Từ ngày', { exact: true }).fill('2026-01-01');
  await panel.getByLabel('Đến ngày', { exact: true }).fill('2026-04-01');
  const requestCount = requests().length;
  await panel.getByRole('button', { name: 'Lọc lịch sử', exact: true }).click();
  await expect(panel.getByRole('alert')).toHaveText('Chọn khoảng thời gian từ 1 đến 90 ngày.');
  expect(requests()).toHaveLength(requestCount);
});

test('HTTP fixture: lesson journal history renders safe event labels without private journal text or inferred access links', async ({
  page,
}) => {
  const actions = [
    'lesson_preparation.created',
    'lesson_agenda.created',
    'lesson_follow_up.created',
    'lesson_follow_up.completed',
    'lesson_follow_up.cancelled',
  ];
  const api = await evidenceApi(page, 'teacher', (call) =>
    call.path.endsWith('/learning-history')
      ? {
          body: pageOf(
            actions.map((action, index) => ({
              id: `d0000000-0000-4000-8000-00000000000${index + 1}`,
              actor_id: ids.teacher,
              actor_display_name: 'Ngọc Anh',
              action,
              entity_type: 'lesson',
              entity_id: ids.lesson,
              created_at: '2026-10-30T12:00:00Z',
              safe_metadata: {
                version: 2,
                previous_version: 1,
                preparation_version: index === 1 ? 1 : null,
                owner_role: index > 1 ? 'student' : undefined,
                follow_up_status:
                  index === 2
                    ? 'open'
                    : index === 3
                      ? 'completed'
                      : index === 4
                        ? 'cancelled'
                        : undefined,
                action_id: index > 1 ? ids.availability : undefined,
                needs_help_with: 'PRIVATE PREPARATION',
                focus: 'PRIVATE AGENDA',
                task: 'PRIVATE TASK',
                result_text: 'PRIVATE RESULT',
              },
            })),
          ),
        }
      : undefined,
  );
  await page.goto(`/teach/${ids.enrollment}`);
  const panel = page.getByRole('region', { name: 'Lịch sử học tập', exact: true });
  for (const label of [
    'Lưu chuẩn bị buổi học',
    'Chốt nội dung buổi học',
    'Giao việc tiếp theo',
    'Hoàn thành việc tiếp theo',
    'Hủy việc tiếp theo',
  ])
    await expect(panel.getByRole('heading', { name: label, exact: true })).toBeVisible();
  await expect(panel).toContainText('Dựa trên chuẩn bị bản 1');
  await expect(panel).toContainText('Người phụ trách: Học viên');
  await expect(panel).not.toContainText('PRIVATE');
  await expect(panel.getByRole('link', { name: 'Xem buổi học', exact: true })).toHaveCount(0);
  expect(api.calls.some((call) => call.path.endsWith('/journal'))).toBe(false);
  expect(api.unexpected).toEqual([]);
});
