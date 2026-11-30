import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyNotificationSeverity, filterNotificationsByTab } from '../src/notifications-utils';

test('classifyNotificationSeverity categorizes by backend category and omits misleading AI labels', () => {
  const backendAlert = classifyNotificationSeverity({
    title: 'Thông báo từ trung tâm',
    body: 'Nội dung cần lưu ý.',
    status: 'delivered',
    lesson_id: null,
    category: 'alert',
  });
  assert.equal(backendAlert.severity, 'urgent');
  assert.equal(backendAlert.label, 'Khẩn cấp');
  assert.ok(backendAlert.hint && !backendAlert.hint.includes('Gợi ý AI'));

  const spaced = classifyNotificationSeverity({
    title: 'Ôn tập sau buổi học',
    body: 'Đã 24 giờ sau buổi học.',
    status: 'delivered',
    lesson_id: 'les-1',
    category: 'spaced_review',
  });
  assert.equal(spaced.severity, 'reminder');
  assert.equal(spaced.label, 'Ôn tập');
  assert.ok(spaced.hint && !spaced.hint.includes('Gợi ý AI'));

  const urgent = classifyNotificationSeverity({
    title: 'Buổi học tối nay đã bị hủy',
    body: 'Giáo viên vừa hủy hoặc đổi giờ buổi học 1-1 lúc 19:00.',
    status: 'delivered',
    lesson_id: 'les-1',
  });
  assert.equal(urgent.severity, 'urgent');
  assert.equal(urgent.label, 'Khẩn cấp');
  assert.ok(urgent.hint && !urgent.hint.includes('Gợi ý AI'));

  const reminder = classifyNotificationSeverity({
    title: 'Sắp đến giờ học',
    body: 'Buổi học 1-1 cùng cô Thu Lan bắt đầu sau 30 phút.',
    status: 'delivered',
    lesson_id: 'les-2',
    category: 'lesson_reminder',
  });
  assert.equal(reminder.severity, 'reminder');
  assert.equal(reminder.label, 'Nhắc lịch');
  assert.ok(reminder.hint && !reminder.hint.includes('Gợi ý AI'));

  const info = classifyNotificationSeverity({
    title: 'Cập nhật lộ trình',
    body: 'Chặng 2 của lộ trình đã được xuất bản cho hồ sơ của bạn.',
    status: 'read',
    lesson_id: null,
    category: 'general',
  });
  assert.equal(info.severity, 'info');
  assert.equal(info.label, 'Thông tin');
  assert.equal(info.hint, null);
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
