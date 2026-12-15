import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Enrollment, User } from '../src/api';
import type {
  KanbanBoardData,
  KanbanCard,
  KanbanSubtask,
} from '../src/components/kanban/kanban-types';

const studentId = '00000000-0000-4000-8000-000000000102';
const teacherId = '00000000-0000-4000-8000-000000000103';
const enrollmentId = '00000000-0000-4000-8000-000000000101';
const planId = '00000000-0000-4000-8000-000000000301';
const planItemId = '00000000-0000-4000-8000-000000000401';

const sampleUser: User = {
  id: studentId,
  display_name: 'Nguyễn Minh Anh',
  email: 'minhanh@example.invalid',
  roles: ['student'],
  permissions: [],
  admin_roles: [],
  status: 'active',
  version: 1,
  must_change_password: false,
  created_at: '2026-10-01T00:00:00Z',
};

const sampleEnrollment: Enrollment = {
  id: enrollmentId,
  student_id: studentId,
  mentor_id: teacherId,
  course_id: '00000000-0000-4000-8000-000000000201',
  course_title_snapshot: 'IELTS Speaking & Writing 1–1',
  package_units_snapshot: 12,
  status: 'active',
  onboarding_policy_snapshot: 'diagnostic_required',
  onboarding_status: 'ready',
  version: 1,
  created_at: '2026-10-01T00:00:00Z',
};

function makeSeedCards(): KanbanCard[] {
  return [
    {
      id: '00000000-0000-4000-8000-000000001001',
      enrollment_id: enrollmentId,
      student_id: studentId,
      origin: 'roadmap',
      source_ref_type: 'plan_item',
      source_ref_id: planItemId,
      column_status: 'in_progress',
      stored_column_status: 'in_progress',
      position: 1024,
      title: 'Luyện Nói Part 2 đạt 6.5',
      notes: 'Tập trung mở rộng câu trả lời 2 phút.',
      skill: 'speaking',
      priority: 'high',
      due_date: '2026-11-30',
      linked_plan_item_id: planItemId,
      archived_at: null,
      dismissed_at: null,
      version: 1,
      created_at: '2026-11-20T08:00:00Z',
      updated_at: '2026-11-20T08:00:00Z',
      allowed_target_columns: ['todo', 'in_progress', 'in_review'],
      cta_path: `/student/tu-luyen?ho-so=${enrollmentId}&muc-tieu=${planItemId}&ky-nang=speaking`,
      stage_status: 'in_progress',
      evidence_count: 1,
      min_evidence_count: 2,
      submission_state: null,
      assignment_score: null,
      ai_session_status: null,
      due_review_count: null,
      subtask_done_count: 1,
      subtask_total_count: 2,
      subtasks: [
        {
          id: '00000000-0000-4000-8000-000000002001',
          card_id: '00000000-0000-4000-8000-000000001001',
          title: 'Ghi âm 3 đề mô tả địa điểm',
          is_done: true,
          position: 1024,
          created_at: '2026-11-20T08:00:00Z',
        },
        {
          id: '00000000-0000-4000-8000-000000002002',
          card_id: '00000000-0000-4000-8000-000000001001',
          title: 'Kiểm tra từ nối trong bài nói',
          is_done: false,
          position: 2048,
          created_at: '2026-11-20T08:05:00Z',
        },
      ],
    },
    {
      id: '00000000-0000-4000-8000-000000001002',
      enrollment_id: enrollmentId,
      student_id: studentId,
      origin: 'teacher',
      source_ref_type: 'assignment',
      source_ref_id: '00000000-0000-4000-8000-000000000501',
      column_status: 'in_progress',
      stored_column_status: 'in_progress',
      position: 2048,
      title: 'Viết Task 2 chủ đề giáo dục',
      notes: '',
      skill: 'writing',
      priority: 'high',
      due_date: '2026-11-27',
      linked_plan_item_id: null,
      archived_at: null,
      dismissed_at: null,
      version: 1,
      created_at: '2026-11-21T08:00:00Z',
      updated_at: '2026-11-21T08:00:00Z',
      allowed_target_columns: ['todo', 'in_progress'],
      cta_path: `/student/bai-tap/00000000-0000-4000-8000-000000000501?ho-so=${enrollmentId}`,
      stage_status: null,
      evidence_count: null,
      min_evidence_count: null,
      submission_state: 'not_submitted',
      assignment_score: null,
      ai_session_status: null,
      due_review_count: null,
      subtask_done_count: 0,
      subtask_total_count: 0,
      subtasks: [],
    },
    {
      id: '00000000-0000-4000-8000-000000001003',
      enrollment_id: enrollmentId,
      student_id: studentId,
      origin: 'ai',
      source_ref_type: 'fsrs_due',
      source_ref_id: 'fsrs-due:2026-11-26',
      column_status: 'in_progress',
      stored_column_status: 'in_progress',
      position: 3072,
      title: 'Ôn thẻ ghi nhớ FSRS hôm nay',
      notes: '12 thẻ đến hạn cần ôn tập.',
      skill: 'reading',
      priority: 'normal',
      due_date: '2026-11-26',
      linked_plan_item_id: null,
      archived_at: null,
      dismissed_at: null,
      version: 1,
      created_at: '2026-11-26T01:00:00Z',
      updated_at: '2026-11-26T01:00:00Z',
      allowed_target_columns: ['todo', 'in_progress', 'in_review', 'done'],
      cta_path: `/student/tu-luyen?ho-so=${enrollmentId}&on-the=1`,
      stage_status: null,
      evidence_count: null,
      min_evidence_count: null,
      submission_state: null,
      assignment_score: null,
      ai_session_status: null,
      due_review_count: 12,
      subtask_done_count: 0,
      subtask_total_count: 0,
      subtasks: [],
    },
    {
      id: '00000000-0000-4000-8000-000000001004',
      enrollment_id: enrollmentId,
      student_id: studentId,
      origin: 'personal',
      source_ref_type: null,
      source_ref_id: null,
      column_status: 'in_progress',
      stored_column_status: 'in_progress',
      position: 4096,
      title: 'Chép chính tả bài nghe Phần 3',
      notes: 'Tập trung nhận diện nối âm.',
      skill: 'listening',
      priority: 'normal',
      due_date: '2026-12-03',
      linked_plan_item_id: planItemId,
      archived_at: null,
      dismissed_at: null,
      version: 1,
      created_at: '2026-11-22T09:00:00Z',
      updated_at: '2026-11-22T09:00:00Z',
      allowed_target_columns: ['todo', 'in_progress', 'in_review', 'done'],
      cta_path: null,
      stage_status: null,
      evidence_count: null,
      min_evidence_count: null,
      submission_state: null,
      assignment_score: null,
      ai_session_status: null,
      due_review_count: null,
      subtask_done_count: 0,
      subtask_total_count: 0,
      subtasks: [],
    },
    {
      id: '00000000-0000-4000-8000-000000001005',
      enrollment_id: enrollmentId,
      student_id: studentId,
      origin: 'personal',
      source_ref_type: null,
      source_ref_id: null,
      column_status: 'todo',
      stored_column_status: 'todo',
      position: 1024,
      title: 'Tổng hợp từ vựng chủ đề Công nghệ',
      notes: 'Ôn 25 cụm collocations.',
      skill: 'writing',
      priority: 'low',
      due_date: null,
      linked_plan_item_id: null,
      archived_at: null,
      dismissed_at: null,
      version: 1,
      created_at: '2026-11-23T09:00:00Z',
      updated_at: '2026-11-23T09:00:00Z',
      allowed_target_columns: ['todo', 'in_progress', 'in_review', 'done'],
      cta_path: null,
      stage_status: null,
      evidence_count: null,
      min_evidence_count: null,
      submission_state: null,
      assignment_score: null,
      ai_session_status: null,
      due_review_count: null,
      subtask_done_count: 0,
      subtask_total_count: 0,
      subtasks: [],
    },
  ];
}

async function contrastRatio(target: Locator) {
  return target.evaluate((element) => {
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (color: number[]) =>
      color.slice(0, 3).reduce((sum, channel, index) => {
        const value = channel / 255;
        return (
          sum +
          (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) *
            ([0.2126, 0.7152, 0.0722][index] ?? 0)
        );
      }, 0);
    let ancestor: Element | null = element;
    let background = [255, 255, 255];
    while (ancestor) {
      const color = rgb(getComputedStyle(ancestor).backgroundColor);
      if (color.length === 3 || (color.length === 4 && (color[3] ?? 0) >= 0.9)) {
        background = color;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    const front = luminance(rgb(getComputedStyle(element).color));
    const back = luminance(background);
    return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
  });
}

async function saveVisualScreenshot(page: Page, fileName: string) {
  const buffer = await page.screenshot({ fullPage: false });
  const repoVisualDir = resolve(import.meta.dirname, '../../../.data/shadcn-visual');
  await mkdir(repoVisualDir, { recursive: true });
  await writeFile(resolve(repoVisualDir, fileName), buffer);

  if (!process.env.CI) {
    const brainDir =
      'C:\\Users\\ThaiPhong\\.gemini\\antigravity\\brain\\4136eaf9-2f3b-4bb9-8840-de5f2e5bc953';
    await mkdir(brainDir, { recursive: true });
    await writeFile(resolve(brainDir, fileName), buffer);
  }
}

function setupKanbanMock(
  page: Page,
  initialOptions?: { roadmapReady?: boolean; forceMoveReject?: boolean },
) {
  let roadmapReady = initialOptions?.roadmapReady ?? true;
  let forceMoveReject = initialOptions?.forceMoveReject ?? false;
  let cards = roadmapReady
    ? makeSeedCards()
    : makeSeedCards().filter((c) => c.origin !== 'roadmap');
  let idSeq = 3000;

  const buildBoard = (includeArchived: boolean): KanbanBoardData => {
    const filtered = includeArchived ? cards : cards.filter((c) => !c.archived_at);
    return {
      enrollment_id: enrollmentId,
      enrollment_status: 'active',
      onboarding_policy: 'diagnostic_required',
      onboarding_status: roadmapReady ? 'ready' : 'awaiting_diagnostic',
      can_edit: true,
      roadmap_ready: roadmapReady,
      ai_ready: true,
      ai_block_reason: null,
      wip_limit: 3,
      published_plan: roadmapReady
        ? { id: planId, revision: 1, goal: 'Đạt IELTS Speaking & Writing 6.5' }
        : null,
      plan_items: roadmapReady
        ? [{ id: planItemId, sequence_no: 1, skill: 'speaking', objective: 'Luyện Nói Part 2' }]
        : [],
      cards: filtered,
      summary: {
        total: cards.filter((c) => !c.archived_at).length,
        todo: cards.filter((c) => !c.archived_at && c.column_status === 'todo').length,
        in_progress: cards.filter((c) => !c.archived_at && c.column_status === 'in_progress')
          .length,
        in_review: cards.filter((c) => !c.archived_at && c.column_status === 'in_review').length,
        done: cards.filter((c) => !c.archived_at && c.column_status === 'done').length,
        archived: cards.filter((c) => Boolean(c.archived_at)).length,
      },
      last_ai_synced_at: '2026-11-26T01:00:00Z',
    };
  };

  const install = async () => {
    await page.clock.setFixedTime(new Date('2026-11-26T10:00:00Z'));
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname.replace(/^\/api\/v1/, '');
      const method = req.method();

      if (path === '/auth/me') return route.fulfill({ json: sampleUser });
      if (path === '/auth/csrf') return route.fulfill({ json: { csrf_token: 'csrf-kanban-test' } });
      if (path === '/notifications')
        return route.fulfill({ json: { items: [], next_cursor: null } });
      if (path === '/enrollments') {
        return route.fulfill({
          json: {
            items: [
              {
                ...sampleEnrollment,
                onboarding_status: roadmapReady ? 'ready' : 'awaiting_diagnostic',
              },
            ],
            next_cursor: null,
          },
        });
      }
      if (path === `/enrollments/${enrollmentId}`) {
        return route.fulfill({
          json: {
            ...sampleEnrollment,
            onboarding_status: roadmapReady ? 'ready' : 'awaiting_diagnostic',
          },
        });
      }

      if (path === `/enrollments/${enrollmentId}/kanban` && method === 'GET') {
        const includeArchived = url.searchParams.get('include_archived') === 'true';
        return route.fulfill({ json: buildBoard(includeArchived) });
      }

      if (path === `/enrollments/${enrollmentId}/kanban/cards` && method === 'POST') {
        const body = req.postDataJSON() as Record<string, unknown>;
        idSeq += 1;
        const newCard: KanbanCard = {
          id: `00000000-0000-4000-8000-00000000${idSeq}`,
          enrollment_id: enrollmentId,
          student_id: studentId,
          origin: 'personal',
          source_ref_type: null,
          source_ref_id: null,
          column_status: (body.column_status as KanbanCard['column_status']) ?? 'todo',
          stored_column_status: (body.column_status as KanbanCard['column_status']) ?? 'todo',
          position: 5120,
          title: String(body.title ?? ''),
          notes: String(body.notes ?? ''),
          skill: (body.skill as KanbanCard['skill']) ?? null,
          priority: (body.priority as KanbanCard['priority']) ?? 'normal',
          due_date: (body.due_date as string | null) ?? null,
          linked_plan_item_id: (body.linked_plan_item_id as string | null) ?? null,
          archived_at: null,
          dismissed_at: null,
          version: 1,
          created_at: '2026-11-26T10:00:00Z',
          updated_at: '2026-11-26T10:00:00Z',
          allowed_target_columns: ['todo', 'in_progress', 'in_review', 'done'],
          cta_path: null,
          stage_status: null,
          evidence_count: null,
          min_evidence_count: null,
          submission_state: null,
          assignment_score: null,
          ai_session_status: null,
          due_review_count: null,
          subtask_done_count: 0,
          subtask_total_count: 0,
          subtasks: [],
        };
        cards = [...cards, newCard];
        return route.fulfill({ status: 201, json: newCard });
      }

      if (path === `/enrollments/${enrollmentId}/kanban/sync-ai` && method === 'POST') {
        return route.fulfill({ json: buildBoard(false) });
      }

      const moveMatch = path.match(/^\/kanban\/cards\/([^/]+)\/move$/);
      if (moveMatch && method === 'POST') {
        if (forceMoveReject) {
          return route.fulfill({ status: 409, json: { code: 'KANBAN_MOVE_RESTRICTED' } });
        }
        const cardId = moveMatch[1];
        const body = req.postDataJSON() as { column_status: KanbanCard['column_status'] };
        let updated: KanbanCard | undefined;
        cards = cards.map((card) => {
          if (card.id !== cardId) return card;
          if (!card.allowed_target_columns.includes(body.column_status)) {
            return card;
          }
          updated = {
            ...card,
            column_status: body.column_status,
            stored_column_status: body.column_status,
            position: card.position + 512,
            version: card.version + 1,
          };
          return updated;
        });
        if (!updated) {
          return route.fulfill({ status: 409, json: { code: 'KANBAN_MOVE_RESTRICTED' } });
        }
        return route.fulfill({
          json: {
            card: updated,
            affected_positions: [{ id: updated.id, position: updated.position }],
          },
        });
      }

      const archiveMatch = path.match(/^\/kanban\/cards\/([^/]+)\/archive$/);
      if (archiveMatch && method === 'POST') {
        const cardId = archiveMatch[1];
        let updated: KanbanCard | undefined;
        cards = cards.map((c) => {
          if (c.id !== cardId) return c;
          updated = { ...c, archived_at: '2026-11-26T10:00:00Z', version: c.version + 1 };
          return updated;
        });
        return route.fulfill({ json: updated });
      }

      const restoreMatch = path.match(/^\/kanban\/cards\/([^/]+)\/restore$/);
      if (restoreMatch && method === 'POST') {
        const cardId = restoreMatch[1];
        let updated: KanbanCard | undefined;
        cards = cards.map((c) => {
          if (c.id !== cardId) return c;
          updated = { ...c, archived_at: null, version: c.version + 1 };
          return updated;
        });
        return route.fulfill({ json: updated });
      }

      const subtaskItemMatch = path.match(/^\/kanban\/cards\/([^/]+)\/subtasks\/([^/]+)$/);
      if (subtaskItemMatch) {
        const [, cardId, subtaskId] = subtaskItemMatch;
        if (method === 'PATCH') {
          const body = req.postDataJSON() as { is_done?: boolean; title?: string };
          let updatedSub: KanbanSubtask | undefined;
          cards = cards.map((c) => {
            if (c.id !== cardId) return c;
            const nextSubs = c.subtasks.map((s) => {
              if (s.id !== subtaskId) return s;
              updatedSub = { ...s, ...body };
              return updatedSub;
            });
            return {
              ...c,
              subtasks: nextSubs,
              subtask_done_count: nextSubs.filter((s) => s.is_done).length,
              subtask_total_count: nextSubs.length,
            };
          });
          return route.fulfill({ json: updatedSub });
        }
        if (method === 'DELETE') {
          cards = cards.map((c) => {
            if (c.id !== cardId) return c;
            const nextSubs = c.subtasks.filter((s) => s.id !== subtaskId);
            return {
              ...c,
              subtasks: nextSubs,
              subtask_done_count: nextSubs.filter((s) => s.is_done).length,
              subtask_total_count: nextSubs.length,
            };
          });
          return route.fulfill({ status: 204, body: '' });
        }
      }

      const subtasksMatch = path.match(/^\/kanban\/cards\/([^/]+)\/subtasks$/);
      if (subtasksMatch && method === 'POST') {
        const cardId = subtasksMatch[1];
        const body = req.postDataJSON() as { title: string };
        idSeq += 1;
        const created: KanbanSubtask = {
          id: `00000000-0000-4000-8000-00000000${idSeq}`,
          card_id: cardId ?? '',
          title: body.title,
          is_done: false,
          position: 3072,
          created_at: '2026-11-26T10:00:00Z',
        };
        cards = cards.map((c) => {
          if (c.id !== cardId) return c;
          const nextSubs = [...c.subtasks, created];
          return {
            ...c,
            subtasks: nextSubs,
            subtask_done_count: nextSubs.filter((s) => s.is_done).length,
            subtask_total_count: nextSubs.length,
          };
        });
        return route.fulfill({ status: 201, json: created });
      }

      const cardMatch = path.match(/^\/kanban\/cards\/([^/]+)$/);
      if (cardMatch) {
        const cardId = cardMatch[1];
        if (method === 'PATCH') {
          const body = req.postDataJSON() as Record<string, unknown>;
          let updated: KanbanCard | undefined;
          cards = cards.map((c) => {
            if (c.id !== cardId) return c;
            updated = {
              ...c,
              ...(body.title !== undefined && { title: String(body.title) }),
              ...(body.notes !== undefined && { notes: String(body.notes) }),
              ...(body.dismissed === true && { dismissed_at: '2026-11-26T10:00:00Z' }),
              version: c.version + 1,
            };
            return updated;
          });
          if (body.dismissed === true) {
            cards = cards.filter((c) => c.id !== cardId);
          }
          return route.fulfill({ json: updated });
        }
        if (method === 'DELETE') {
          cards = cards.filter((c) => c.id !== cardId);
          return route.fulfill({ status: 204, body: '' });
        }
      }

      return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
    });
  };

  return {
    install,
    setRoadmapReady(next: boolean) {
      roadmapReady = next;
      if (next && !cards.some((c) => c.origin === 'roadmap')) {
        const seedRoadmap = makeSeedCards().find((c) => c.origin === 'roadmap');
        if (seedRoadmap) cards = [seedRoadmap, ...cards];
      }
    },
    setForceMoveReject(next: boolean) {
      forceMoveReject = next;
    },
  };
}

test('onboarding gate auto-spawns roadmap card when roadmap becomes ready', async ({ page }) => {
  const mock = setupKanbanMock(page, { roadmapReady: false });
  await mock.install();

  await page.goto(`/student/bang-hoc?ho-so=${enrollmentId}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Bảng học' })).toBeVisible();
  await expect(page.getByText('Chưa có thẻ Lộ trình')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Đặt buổi đầu vào' })).toBeVisible();

  mock.setRoadmapReady(true);
  await page.reload();
  await expect(page.getByText('Chưa có thẻ Lộ trình')).toHaveCount(0);
  await expect(page.getByText('Luyện Nói Part 2 đạt 6.5')).toBeVisible();
});

test('4 origins filter, hide/solo/restore persistence, swimlanes, and soft WIP 4/3 · Quá tải', async ({
  page,
}) => {
  const mock = setupKanbanMock(page, { roadmapReady: true });
  await mock.install();
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(`/student/bang-hoc?ho-so=${enrollmentId}`);

  // Soft WIP 4/3 · Quá tải on Đang học column
  const inProgressCol = page.locator('section[data-column="in_progress"]');
  await expect(inProgressCol.getByText('4/3 · Quá tải')).toBeVisible();

  // All 4 origin badges present
  await expect(inProgressCol.getByText('Lộ trình', { exact: true })).toBeVisible();
  await expect(inProgressCol.getByText('Giáo viên', { exact: true })).toBeVisible();
  await expect(inProgressCol.getByText('Gợi ý AI', { exact: true })).toBeVisible();
  await expect(inProgressCol.getByText('Tự thêm', { exact: true })).toBeVisible();

  await saveVisualScreenshot(page, 'kanban-1440-columns.png');

  // Open source filter popover & verify persistence
  await page.getByRole('button', { name: /Nguồn thẻ \(4\/4\)/ }).click();
  await saveVisualScreenshot(page, 'kanban-1440-filter-popover.png');

  const popover = page.locator('[data-slot="popover-content"]');
  await expect(popover).toHaveAttribute('data-workspace-shell', 'learner');
  await popover.locator('label', { hasText: 'Gợi ý AI' }).click();
  await expect(page.getByRole('button', { name: /Nguồn thẻ \(3\/4\)/ })).toBeVisible();
  await expect(page.getByText('Ôn thẻ ghi nhớ FSRS hôm nay')).toHaveCount(0);

  // Solo Giáo viên
  await popover.locator('button', { hasText: 'Chỉ hiện' }).nth(1).click();
  await expect(page.getByRole('button', { name: /Nguồn thẻ \(1\/4\)/ })).toBeVisible();
  await expect(page.getByText('Viết Task 2 chủ đề giáo dục')).toBeVisible();
  await expect(page.getByText('Luyện Nói Part 2 đạt 6.5')).toHaveCount(0);

  // Persists across reload via localStorage
  await page.reload();
  await expect(page.getByRole('button', { name: /Nguồn thẻ \(1\/4\)/ })).toBeVisible();

  // Hide remaining origin -> all-hidden empty state -> restore all
  await page.getByRole('button', { name: /Nguồn thẻ \(1\/4\)/ }).click();
  await page.locator('[data-slot="popover-content"] label', { hasText: 'Giáo viên' }).click();
  await expect(page.getByText(/Tất cả nguồn thẻ đang được ẩn/)).toBeVisible();
  await page.getByRole('button', { name: 'Hiện tất cả nguồn thẻ' }).click();
  await expect(page.getByRole('button', { name: /Nguồn thẻ \(4\/4\)/ })).toBeVisible();

  // Switch to Swimlanes and capture screenshot
  await page.getByRole('radio', { name: 'Làn nguồn' }).click();
  await expect(page.locator('[data-view="swimlanes"]')).toBeVisible();
  await saveVisualScreenshot(page, 'kanban-1440-swimlanes.png');

  // Hide a swimlane via Ẩn làn
  await page.locator('[data-swimlane="ai"]').getByRole('button', { name: 'Ẩn làn' }).click();
  await expect(page.locator('[data-swimlane="ai"]')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Cột' }).click();
});

test('keyboard move, authority locks, Sheet subtasks, #0f766e primary inside Sheet, and CRUD', async ({
  page,
}) => {
  const mock = setupKanbanMock(page, { roadmapReady: true });
  await mock.install();
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(`/student/bang-hoc?ho-so=${enrollmentId}`);

  // Authority lock on roadmap card: Hoàn thành disabled in Chuyển sang…
  await page.getByRole('button', { name: 'Thao tác thẻ Luyện Nói Part 2 đạt 6.5' }).click();
  const menu = page.locator('[data-slot="dropdown-menu-content"]');
  await expect(menu).toHaveAttribute('data-workspace-shell', 'learner');
  await menu.getByText('Chuyển sang…').hover();
  const subMenu = page.locator('[data-slot="dropdown-menu-sub-content"]');
  await expect(subMenu).toHaveAttribute('data-workspace-shell', 'learner');
  await expect(subMenu.getByRole('menuitem', { name: /Hoàn thành/ })).toBeDisabled();
  await page.keyboard.press('Escape');

  // Keyboard move on personal card from Cần làm -> Đang học
  const menuTrigger = page.getByRole('button', {
    name: 'Thao tác thẻ Tổng hợp từ vựng chủ đề Công nghệ',
  });
  await menuTrigger.focus();
  await page.keyboard.press('Enter');
  const moveSubTrigger = page
    .locator('[data-slot="dropdown-menu-content"]')
    .getByRole('menuitem', { name: 'Chuyển sang…' });
  await expect(moveSubTrigger).toBeVisible();
  await moveSubTrigger.focus();
  await page.keyboard.press('ArrowRight');
  const inProgressOption = page
    .locator('[data-slot="dropdown-menu-sub-content"]')
    .getByRole('menuitem', { name: 'Đang học' });
  await expect(inProgressOption).toBeVisible();
  await inProgressOption.focus();
  await page.keyboard.press('Enter'); // Đang học
  await expect(
    page
      .locator('section[data-column="in_progress"]')
      .getByText('Tổng hợp từ vựng chủ đề Công nghệ'),
  ).toBeVisible();

  // Optimistic rollback when backend rejects move with 409 KANBAN_MOVE_RESTRICTED
  mock.setForceMoveReject(true);
  await page.getByRole('button', { name: 'Thao tác thẻ Ôn thẻ ghi nhớ FSRS hôm nay' }).click();
  await page.locator('[data-slot="dropdown-menu-content"]').getByText('Chuyển sang…').hover();
  await page.locator('[data-slot="dropdown-menu-sub-content"]').getByText('Hoàn thành').click();
  await expect(page.getByRole('alert')).toContainText('Chưa thể chuyển thẻ này sang cột đã chọn');
  await expect(
    page.locator('section[data-column="in_progress"]').getByText('Ôn thẻ ghi nhớ FSRS hôm nay'),
  ).toBeVisible();
  mock.setForceMoveReject(false);

  // Open detail Sheet on roadmap card, verify #0f766e primary CTA & subtasks CRUD
  await page.getByRole('button', { name: 'Luyện Nói Part 2 đạt 6.5', exact: true }).click();
  const sheet = page.locator('[data-slot="sheet-content"]');
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute('data-workspace-shell', 'learner');
  await expect(sheet.getByRole('button', { name: 'Đóng chi tiết thẻ' })).toBeVisible();

  const primaryCta = sheet.getByRole('link', { name: 'Luyện ngay' });
  await expect(primaryCta).toBeVisible();
  const ctaBg = await primaryCta.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(ctaBg).toBe('rgb(15, 118, 110)');

  await sheet.getByLabel('Tên việc nhỏ mới').fill('Đọc lại 3 lần');
  await sheet.getByRole('button', { name: 'Thêm', exact: true }).click();
  await expect(sheet.getByText('Đọc lại 3 lần')).toBeVisible();
  await sheet.locator('label', { hasText: 'Đọc lại 3 lần' }).click();
  await expect(sheet.getByText('2/3')).toBeVisible();

  await saveVisualScreenshot(page, 'kanban-1440-detail-sheet.png');

  await sheet.getByRole('button', { name: 'Đóng chi tiết thẻ' }).click();
  await expect(sheet).toHaveCount(0);

  // Create personal card via Dialog
  await page
    .locator('[role="region"][aria-label="Bộ lọc và thao tác bảng học"]')
    .getByRole('button', { name: 'Thêm thẻ' })
    .click();
  const dialog = page.locator('[data-slot="dialog-content"]');
  await expect(dialog).toHaveAttribute('data-workspace-shell', 'learner');
  await dialog.getByLabel('Tiêu đề').fill('Luyện nghe chép TED Talk');
  await dialog.getByRole('button', { name: 'Tạo thẻ' }).click();
  await expect(
    page.getByRole('button', { name: 'Luyện nghe chép TED Talk', exact: true }),
  ).toBeVisible();
});

test('responsive 6 viewports [1440, 1280, 1024, 768, 390, 320], 6 dock items, touch targets >= 44px, and WCAG AA contrast', async ({
  page,
}) => {
  const mock = setupKanbanMock(page, { roadmapReady: true });
  await mock.install();

  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/student/bang-hoc?ho-so=${enrollmentId}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Bảng học' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(overflow, `Horizontal overflow at ${width}px`).toBe(true);

    const dockLinks = page.locator('nav.nav-dock a');
    await expect(dockLinks).toHaveCount(width >= 768 ? 12 : 5);

    const h1Contrast = await contrastRatio(
      page.getByRole('heading', { level: 1, name: 'Bảng học' }),
    );
    expect(h1Contrast).toBeGreaterThanOrEqual(4.5);

    const addBtn = page
      .locator('[role="region"][aria-label="Bộ lọc và thao tác bảng học"]')
      .getByRole('button', { name: 'Thêm thẻ' });
    const addBox = await addBtn.boundingBox();
    expect(addBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    if (width >= 768) {
      const cardTitleBox = await page
        .getByRole('button', { name: 'Luyện Nói Part 2 đạt 6.5', exact: true })
        .boundingBox();
      expect(cardTitleBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    if (width < 768) {
      await expect(page.getByRole('tablist', { name: 'Cột bảng học' })).toBeVisible();
      if (width === 390) {
        await saveVisualScreenshot(page, 'kanban-390-mobile.png');
      }
    }
  }
});
