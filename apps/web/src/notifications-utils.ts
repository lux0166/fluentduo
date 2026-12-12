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

export function shouldShowDeliveredTimestamp(
  dueAt: string,
  deliveredAt: string | null | undefined,
  formatDisplay: (iso: string) => string,
): boolean {
  if (!deliveredAt) return false;
  const dueMs = Date.parse(dueAt);
  const deliveredMs = Date.parse(deliveredAt);
  if (Number.isFinite(dueMs) && Number.isFinite(deliveredMs) && dueMs === deliveredMs) {
    return false;
  }
  return formatDisplay(dueAt) !== formatDisplay(deliveredAt);
}

export interface NotificationDeepLink {
  to: string;
  label: string;
}

function labelForNotificationPath(path: string, entityType?: string | null): string {
  if (path.includes('/lop-hoc/')) return 'Vào phòng học';
  if (path.includes('/tin-nhan') || entityType === 'chat_thread') return 'Xem tin nhắn';
  if (path.includes('/bai-tap')) return 'Xem bài tập';
  if (path.includes('/de-thi') || entityType === 'exam_attempt') return 'Xem đề thi';
  if (path.includes('/ho-tro') || entityType === 'ticket' || entityType === 'support_ticket') {
    return 'Xem yêu cầu hỗ trợ';
  }
  if (path.includes('/khieu-nai') || path.includes('/tranh-chap') || entityType === 'dispute') {
    return 'Xem khiếu nại';
  }
  if (path.includes('/day-thay')) return 'Xem dạy thay';
  if (path.includes('/dang-ky')) return 'Xem hồ sơ đăng ký';
  if (path.includes('/thanh-toan')) return 'Xem thanh toán';
  if (path.includes('/hoc-phi')) return 'Xem học phí';
  if (path.includes('/thu-nhap')) return 'Xem thu nhập';
  if (path.includes('/lo-trinh')) return 'Xem lộ trình học';
  if (path.includes('/tien-bo')) return 'Xem tiến bộ học tập';
  if (path.includes('/on-tap')) return 'Mở sổ từ vựng';
  if (path.includes('/chung-chi')) return 'Xem chứng chỉ';
  if (path.includes('/tai-khoan')) return 'Xem tài khoản';
  if (path.includes('/thong-tin')) return 'Xem hồ sơ';
  if (path.includes('/hom-nay')) return 'Xem lịch hôm nay';
  if (path.includes('/yeu-cau-ghi-danh')) return 'Xem yêu cầu học vụ';
  if (path.includes('/thong-bao') || entityType === 'broadcast') return 'Xem thông báo';
  if (path.includes('/lich-hoc/') || path.includes('/buoi-hoc/') || entityType === 'lesson') {
    return 'Xem buổi học';
  }
  return 'Mở chi tiết';
}

export function resolveNotificationDeepLink(
  row: {
    action_url?: string | null | undefined;
    lesson_id?: string | null | undefined;
    entity_type?: string | null | undefined;
  },
  role: 'student' | 'teacher' | 'admin',
): NotificationDeepLink | null {
  const raw = typeof row.action_url === 'string' ? row.action_url.trim() : '';
  if (raw) {
    if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
      return null;
    }
    let normalized = raw;
    if (
      !raw.startsWith('/student/') &&
      raw !== '/student' &&
      !raw.startsWith('/teacher/') &&
      raw !== '/teacher' &&
      !raw.startsWith('/admin/') &&
      raw !== '/admin'
    ) {
      if (
        raw.startsWith('/tin-nhan') ||
        raw.startsWith('/lop-hoc') ||
        raw.startsWith('/ho-tro') ||
        raw.startsWith('/thong-bao')
      ) {
        normalized = `/${role}${raw}`;
      } else if (raw.startsWith('/bai-tap')) {
        if (role === 'admin') {
          normalized = '/admin';
        } else if (role === 'teacher' && raw.startsWith('/bai-tap/')) {
          normalized = raw.replace(/^\/bai-tap\//, '/teacher/hoc-vien/bai-tap/');
        } else {
          normalized = `/${role}${raw}`;
        }
      } else if (raw.startsWith('/lich-hoc')) {
        normalized =
          role === 'student' ? `/student${raw}` : raw.replace(/^\/lich-hoc/, `/${role}/buoi-hoc`);
      } else if (raw.startsWith('/buoi-hoc')) {
        normalized =
          role === 'student' ? raw.replace(/^\/buoi-hoc/, '/student/lich-hoc') : `/${role}${raw}`;
      }
    }
    return {
      to: normalized,
      label: labelForNotificationPath(normalized, row.entity_type),
    };
  }

  if (row.lesson_id) {
    return {
      to:
        role === 'student'
          ? `/student/lich-hoc/${row.lesson_id}`
          : `/${role}/buoi-hoc/${row.lesson_id}`,
      label: 'Xem buổi học',
    };
  }

  return null;
}

export interface LiveNotificationPayload {
  notification_id?: string | undefined;
  lesson_id?: string | null | undefined;
  title?: string | undefined;
  body?: string | undefined;
  action_url?: string | null | undefined;
  entity_type?: string | null | undefined;
  entity_id?: string | null | undefined;
  emitted_at?: string | undefined;
}

export interface NotificationItemLike {
  id: string;
  lesson_id: string | null;
  title: string;
  body: string;
  due_at: string;
  status: 'pending' | 'delivered' | 'read';
  delivered_at: string | null;
  read_at: string | null;
  created_at: string;
  action_url?: string | null | undefined;
  entity_type?: string | null | undefined;
  entity_id?: string | null | undefined;
}

export function prependLiveNotification<T extends NotificationItemLike>(
  items: readonly T[],
  payload: LiveNotificationPayload,
): T[] {
  const id = typeof payload.notification_id === 'string' ? payload.notification_id.trim() : '';
  if (!id) return [...items];
  if (items.some((item) => item.id === id)) return [...items];
  const timestamp =
    typeof payload.emitted_at === 'string' && payload.emitted_at
      ? payload.emitted_at
      : new Date().toISOString();
  const nextItem: NotificationItemLike = {
    id,
    lesson_id: payload.lesson_id ?? null,
    title:
      typeof payload.title === 'string' && payload.title.trim() ? payload.title : 'Thông báo mới',
    body:
      typeof payload.body === 'string' ? payload.body : 'Mở để xem chi tiết thông báo mới nhất.',
    due_at: timestamp,
    status: 'delivered',
    delivered_at: timestamp,
    read_at: null,
    created_at: timestamp,
    action_url: payload.action_url ?? null,
    entity_type: payload.entity_type ?? null,
    entity_id: payload.entity_id ?? null,
  };
  return [nextItem as T, ...items];
}
