import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyNotificationSeverity, filterNotificationsByTab } from '../src/notifications-utils';

test('classifyNotificationSeverity categorizes urgent, reminder, and info alerts reliably', () => {
  const urgent = classifyNotificationSeverity({
    title: 'Buổi học tối nay đã bị hủy',
    body: 'Giáo viên vừa hủy hoặc đổi giờ buổi học 1-1 lúc 19:00.',
    status: 'delivered',
    lesson_id: 'les-1',
  });
  assert.equal(urgent.severity, 'urgent');
  assert.equal(urgent.label, 'Khẩn cấp');
  assert.ok(urgent.hint.length > 0);

  const overdueUrgent = classifyNotificationSeverity({
    title: 'Nhắc nộp bài tập',
    body: 'Bài tập viết email đã quá hạn nộp hôm nay.',
    status: 'delivered',
    lesson_id: null,
  });
  assert.equal(overdueUrgent.severity, 'urgent');

  const reminder = classifyNotificationSeverity({
    title: 'Sắp đến giờ học',
    body: 'Buổi học 1-1 cùng cô Thu Lan bắt đầu sau 30 phút.',
    status: 'delivered',
    lesson_id: 'les-2',
  });
  assert.equal(reminder.severity, 'reminder');
  assert.equal(reminder.label, 'Nhắc lịch');

  const info = classifyNotificationSeverity({
    title: 'Cập nhật lộ trình',
    body: 'Chặng 2 của lộ trình đã được xuất bản cho hồ sơ của bạn.',
    status: 'read',
    lesson_id: null,
  });
  assert.equal(info.severity, 'info');
  assert.equal(info.label, 'Thông tin');
});

test('filterNotificationsByTab filters delivered vs read items without mutating input', () => {
  const rows = [
    { id: 'n1', status: 'delivered' },
    { id: 'n2', status: 'read' },
    { id: 'n3', status: 'delivered' },
  ];
  assert.equal(filterNotificationsByTab(rows, 'all').length, 3);
  assert.deepEqual(
    filterNotificationsByTab(rows, 'unread').map((r) => r.id),
    ['n1', 'n3'],
  );
  assert.deepEqual(
    filterNotificationsByTab(rows, 'read').map((r) => r.id),
    ['n2'],
  );
});
