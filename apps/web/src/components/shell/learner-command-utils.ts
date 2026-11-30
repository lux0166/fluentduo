export interface CommandAttentionItem {
  id: string;
  kind: 'overdue_assignment' | 'due_fsrs' | 'upcoming_lesson';
  title: string;
  subtitle: string;
  badge: string;
  tone: 'warning' | 'info' | 'danger';
  to: string;
}

export interface CommandAttentionInput {
  enrollmentId?: string | null | undefined;
  overdueTasks: number;
  pendingTasks: number;
  dueReviewCount: number;
  nextLessonAt?: string | null | undefined;
  nextLessonId?: string | null | undefined;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function shouldIgnoreGlobalShortcut(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    closest?: ((selector: string) => unknown) | undefined;
  };
  if (typeof el.tagName === 'string' && EDITABLE_TAGS.has(el.tagName.toUpperCase())) {
    return true;
  }
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.closest === 'function') {
    if (el.closest('[contenteditable="true"], [role="textbox"]')) {
      return true;
    }
  }
  return false;
}

function appendEnrollmentParam(path: string, enrollmentId?: string | null): string {
  if (!enrollmentId) return path;
  return `${path}${path.includes('?') ? '&' : '?'}ho-so=${encodeURIComponent(enrollmentId)}`;
}

function formatShortVietnamTime(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(parsed));
  } catch {
    return iso;
  }
}

export function buildCommandAttentionItems(input: CommandAttentionInput): CommandAttentionItem[] {
  const items: CommandAttentionItem[] = [];

  if (input.overdueTasks > 0) {
    items.push({
      id: 'attention-overdue-tasks',
      kind: 'overdue_assignment',
      title: 'Bài tập quá hạn cần xử lý',
      subtitle: `${input.overdueTasks} bài đã quá hạn trong ${Math.max(input.overdueTasks, input.pendingTasks)} bài chờ nộp.`,
      badge: `${input.overdueTasks} quá hạn`,
      tone: 'danger',
      to: appendEnrollmentParam('/student/bai-tap', input.enrollmentId),
    });
  } else if (input.pendingTasks > 0) {
    items.push({
      id: 'attention-pending-tasks',
      kind: 'overdue_assignment',
      title: 'Bài tập sắp đến hạn',
      subtitle: `Còn ${input.pendingTasks} bài tập đang chờ bạn hoàn thành.`,
      badge: `${input.pendingTasks} chờ làm`,
      tone: 'warning',
      to: appendEnrollmentParam('/student/bai-tap', input.enrollmentId),
    });
  }

  if (input.dueReviewCount > 0) {
    items.push({
      id: 'attention-due-fsrs',
      kind: 'due_fsrs',
      title: 'Thẻ ôn tập FSRS đến hạn',
      subtitle: `${input.dueReviewCount} thẻ từ vựng và mẫu câu cần ôn hôm nay.`,
      badge: `${input.dueReviewCount} thẻ FSRS`,
      tone: 'warning',
      to: appendEnrollmentParam('/student/on-tap?den-han=1', input.enrollmentId),
    });
  }

  if (input.nextLessonAt) {
    items.push({
      id: 'attention-upcoming-lesson',
      kind: 'upcoming_lesson',
      title: 'Buổi học 1-1 sắp tới',
      subtitle: `Bắt đầu lúc ${formatShortVietnamTime(input.nextLessonAt)} (giờ Việt Nam).`,
      badge: 'Lịch sắp tới',
      tone: 'info',
      to: input.nextLessonId
        ? `/student/lich-hoc/${encodeURIComponent(input.nextLessonId)}`
        : appendEnrollmentParam('/student/lich-hoc', input.enrollmentId),
    });
  }

  return items.slice(0, 3);
}
