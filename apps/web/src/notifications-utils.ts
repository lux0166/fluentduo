export type NotificationFilterTab = 'all' | 'unread' | 'read';
export type NotificationSeverity = 'urgent' | 'reminder' | 'info';
export type NotificationBackendCategory = 'lesson_reminder' | 'spaced_review' | 'alert' | 'general';

export interface NotificationClassification {
  severity: NotificationSeverity;
  label: string;
  hint: string | null;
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
  category?: NotificationBackendCategory | undefined;
}): NotificationClassification {
  if (row.category === 'alert') {
    return {
      severity: 'urgent',
      label: 'Khẩn cấp',
      hint: 'Kiểm tra lịch học hoặc hạn bài tập để tránh gián đoạn tiến độ.',
    };
  }

  if (row.category === 'spaced_review') {
    return {
      severity: 'reminder',
      label: 'Ôn tập',
      hint: 'Xem lại nhận xét buổi học và ôn các thẻ từ vựng trong Sổ từ.',
    };
  }

  if (row.category === 'lesson_reminder') {
    return {
      severity: 'reminder',
      label: 'Nhắc lịch',
      hint: 'Mở chi tiết buổi học 1-1 để kiểm tra link phòng học và mục tiêu trước giờ.',
    };
  }

  const combined = normalizeVietnameseText(`${row.title} ${row.body}`);

  if (/huy|doi gio|doi lich|qua han|canh bao|tre han|khan cap/.test(combined)) {
    return {
      severity: 'urgent',
      label: 'Khẩn cấp',
      hint: 'Kiểm tra lịch học hoặc hạn bài tập để tránh gián đoạn tiến độ.',
    };
  }

  if (
    Boolean(row.lesson_id) ||
    /lich hoc|buoi hoc|nhac lich|sap toi|bat dau|gio hoc/.test(combined)
  ) {
    return {
      severity: 'reminder',
      label: 'Nhắc lịch',
      hint: 'Mở chi tiết buổi học 1-1 để kiểm tra link phòng học và mục tiêu trước giờ.',
    };
  }

  return {
    severity: 'info',
    label: 'Thông tin',
    hint: null,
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
