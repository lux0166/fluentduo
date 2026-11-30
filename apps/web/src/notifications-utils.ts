export type NotificationFilterTab = 'all' | 'unread' | 'read';
export type NotificationSeverity = 'urgent' | 'reminder' | 'info';

export interface NotificationClassification {
  severity: NotificationSeverity;
  label: string;
  hint: string;
}

function normalizeVietnameseText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

export function classifyNotificationSeverity(row: {
  title: string;
  body: string;
  status: string;
  lesson_id?: string | null | undefined;
}): NotificationClassification {
  const combined = normalizeVietnameseText(`${row.title} ${row.body}`);

  if (/huy|doi gio|doi lich|qua han|canh bao|tre han|khan cap/.test(combined)) {
    return {
      severity: 'urgent',
      label: 'Khẩn cấp',
      hint: 'Gợi ý AI: Kiểm tra ngay lịch học hoặc nộp bù bài tập để giữ đúng tiến độ.',
    };
  }

  if (
    Boolean(row.lesson_id) ||
    /lich hoc|buoi hoc|nhac lich|sap toi|bat dau|gio hoc/.test(combined)
  ) {
    return {
      severity: 'reminder',
      label: 'Nhắc lịch',
      hint: 'Gợi ý AI: Mở chi tiết buổi học 1-1 để kiểm tra link phòng học và mục tiêu trước giờ.',
    };
  }

  return {
    severity: 'info',
    label: 'Thông tin',
    hint:
      row.status === 'delivered'
        ? 'Gợi ý AI: Đọc nhanh cập nhật rồi đánh dấu đã đọc để làm gọn hộp thư.'
        : 'Gợi ý AI: Cập nhật này đã được lưu trong lịch sử học tập.',
  };
}

export function filterNotificationsByTab<T extends { status: string }>(
  items: readonly T[],
  tab: NotificationFilterTab,
): T[] {
  if (tab === 'unread') {
    return items.filter((item) => item.status === 'delivered');
  }
  if (tab === 'read') {
    return items.filter((item) => item.status !== 'delivered');
  }
  return [...items];
}
