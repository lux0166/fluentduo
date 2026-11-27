import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COLUMN_META,
  ORIGIN_META,
  computeWipStatus,
  filterAndSortKanbanCards,
  formatCardDueChip,
  groupCardsByColumn,
  groupCardsByOrigin,
  matchesKanbanSearch,
  normalizeVietnameseSearch,
  parseKanbanPrefs,
  serializeKanbanPrefsToStorage,
  soloOriginVisibility,
  toggleOriginVisibility,
  type KanbanFilterCard,
  type KanbanSortMode,
  type KanbanViewMode,
} from '../src/components/kanban/kanban-utils';

function makeCard(overrides: Partial<KanbanFilterCard> = {}): KanbanFilterCard {
  return {
    id: 'card-1',
    origin: 'personal',
    column_status: 'todo',
    position: 1024,
    title: 'Luyện đọc IELTS',
    notes: '',
    skill: 'reading',
    priority: 'normal',
    due_date: null,
    archived_at: null,
    created_at: '2026-11-26T00:00:00Z',
    ...overrides,
  };
}

test('ORIGIN_META and COLUMN_META expose all expected labels and keys', () => {
  assert.deepEqual(Object.keys(ORIGIN_META), ['roadmap', 'teacher', 'ai', 'personal']);
  assert.deepEqual(Object.keys(COLUMN_META), ['todo', 'in_progress', 'in_review', 'done']);
  assert.equal(ORIGIN_META.roadmap.label, 'Lộ trình');
  assert.equal(ORIGIN_META.teacher.label, 'Giáo viên');
  assert.equal(ORIGIN_META.ai.label, 'Gợi ý AI');
  assert.equal(ORIGIN_META.personal.label, 'Tự thêm');
  assert.equal(COLUMN_META.todo.label, 'Cần làm');
  assert.equal(COLUMN_META.in_progress.label, 'Đang học');
  assert.equal(COLUMN_META.in_review.label, 'Chờ duyệt');
  assert.equal(COLUMN_META.done.label, 'Hoàn thành');
});

test('toggleOriginVisibility and soloOriginVisibility manage hidden origin sets', () => {
  assert.deepEqual(toggleOriginVisibility([], 'ai'), ['ai']);
  assert.deepEqual(toggleOriginVisibility(['ai', 'teacher'], 'ai'), ['teacher']);
  assert.deepEqual(soloOriginVisibility('teacher'), ['roadmap', 'ai', 'personal']);
  assert.deepEqual(soloOriginVisibility('roadmap'), ['teacher', 'ai', 'personal']);
});

test('Vietnamese accent-insensitive search matches title and notes with đ/Đ', () => {
  assert.equal(normalizeVietnameseSearch('Đọc hiểu & Từ vựng'), 'doc hieu & tu vung');
  const card = makeCard({
    title: 'Đọc hiểu bài mẫu học thuật',
    notes: 'Ôn cụm từ nối và đối chiếu đáp án',
  });
  assert.equal(matchesKanbanSearch(card, 'doc hieu'), true);
  assert.equal(matchesKanbanSearch(card, 'doi chieu dap an'), true);
  assert.equal(matchesKanbanSearch(card, 'nghe chep'), false);
  assert.equal(matchesKanbanSearch(card, '   '), true);
});

test('filterAndSortKanbanCards filters by origin, skill, archive, query and sorts cleanly', () => {
  const cards: KanbanFilterCard[] = [
    makeCard({
      id: 'c1',
      origin: 'roadmap',
      skill: 'listening',
      priority: 'low',
      due_date: '2026-12-05',
      position: 1024,
      title: 'Nghe phần 1',
    }),
    makeCard({
      id: 'c2',
      origin: 'teacher',
      skill: 'writing',
      priority: 'high',
      due_date: '2026-11-28',
      position: 2048,
      title: 'Viết bài luận',
    }),
    makeCard({
      id: 'c3',
      origin: 'ai',
      skill: 'writing',
      priority: 'normal',
      due_date: null,
      position: 512,
      title: 'Sửa lỗi ngữ pháp',
    }),
    makeCard({
      id: 'c4',
      origin: 'personal',
      skill: 'speaking',
      priority: 'high',
      due_date: '2026-11-27',
      position: 3072,
      archived_at: '2026-11-25T10:00:00Z',
      title: 'Thẻ đã lưu trữ',
    }),
  ];

  const active = filterAndSortKanbanCards(cards, {
    hiddenOrigins: ['roadmap'],
    skill: 'writing',
    sort: 'priority' satisfies KanbanSortMode,
  });
  assert.deepEqual(
    active.map((c) => c.id),
    ['c2', 'c3'],
  );

  const byDueDate = filterAndSortKanbanCards(cards, {
    includeArchived: true,
    sort: 'due_date',
  });
  assert.deepEqual(
    byDueDate.map((c) => c.id),
    ['c4', 'c2', 'c1', 'c3'],
  );

  const searched = filterAndSortKanbanCards(cards, { query: 'bai luan' });
  assert.deepEqual(
    searched.map((c) => c.id),
    ['c2'],
  );
});

test('groupCardsByColumn and groupCardsByOrigin bucket cards accurately', () => {
  const cards: KanbanFilterCard[] = [
    makeCard({ id: 'a', column_status: 'todo', origin: 'roadmap' }),
    makeCard({ id: 'b', column_status: 'in_progress', origin: 'teacher' }),
    makeCard({ id: 'c', column_status: 'done', origin: 'ai' }),
    makeCard({ id: 'd', column_status: 'in_progress', origin: 'personal' }),
  ];

  const byCol = groupCardsByColumn(cards);
  assert.deepEqual(
    byCol.todo.map((c) => c.id),
    ['a'],
  );
  assert.deepEqual(
    byCol.in_progress.map((c) => c.id),
    ['b', 'd'],
  );
  assert.deepEqual(byCol.in_review, []);
  assert.deepEqual(
    byCol.done.map((c) => c.id),
    ['c'],
  );

  const byOrigin = groupCardsByOrigin(cards);
  assert.deepEqual(
    byOrigin.roadmap.map((c) => c.id),
    ['a'],
  );
  assert.deepEqual(
    byOrigin.teacher.map((c) => c.id),
    ['b'],
  );
  assert.deepEqual(
    byOrigin.ai.map((c) => c.id),
    ['c'],
  );
  assert.deepEqual(
    byOrigin.personal.map((c) => c.id),
    ['d'],
  );
});

test('computeWipStatus formats normal and overloaded WIP pills', () => {
  assert.deepEqual(computeWipStatus(2, 3), {
    count: 2,
    limit: 3,
    overloaded: false,
    label: '2/3',
  });
  assert.deepEqual(computeWipStatus(3, 3), {
    count: 3,
    limit: 3,
    overloaded: false,
    label: '3/3',
  });
  assert.deepEqual(computeWipStatus(4, 3), {
    count: 4,
    limit: 3,
    overloaded: true,
    label: '4/3 · Quá tải',
  });
});

test('formatCardDueChip formats overdue, today, soon and future dates', () => {
  assert.equal(formatCardDueChip(null, '2026-11-26'), null);
  assert.deepEqual(formatCardDueChip('2026-11-25', '2026-11-26'), {
    label: 'Quá hạn · 25/11',
    tone: 'overdue',
  });
  assert.deepEqual(formatCardDueChip('2026-11-26', '2026-11-26'), {
    label: 'Hôm nay · 26/11',
    tone: 'soon',
  });
  assert.deepEqual(formatCardDueChip('2026-11-28', '2026-11-26'), {
    label: 'Sắp hạn · 28/11',
    tone: 'soon',
  });
  assert.deepEqual(formatCardDueChip('2026-12-05', '2026-11-26'), {
    label: 'Hạn 05/12',
    tone: 'normal',
  });
});

test('parseKanbanPrefs and serializeKanbanPrefsToStorage round-trip and sanitize invalid payloads', () => {
  const view: KanbanViewMode = 'swimlanes';
  const raw = serializeKanbanPrefsToStorage({ view, hiddenOrigins: ['ai', 'roadmap', 'ai'] });
  assert.deepEqual(parseKanbanPrefs(raw), {
    view: 'swimlanes',
    hiddenOrigins: ['ai', 'roadmap'],
  });

  assert.deepEqual(parseKanbanPrefs('not-json'), { view: 'columns', hiddenOrigins: [] });
  assert.deepEqual(parseKanbanPrefs(JSON.stringify({ view: 'bad', hiddenOrigins: ['x', 'ai'] })), {
    view: 'columns',
    hiddenOrigins: ['ai'],
  });
});
