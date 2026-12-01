export type AdminQualityTab = 'teacher' | 'overview' | 'inbox';

/** Normalize `?tab=` query values on `/admin/chat-luong`, mapping legacy `feedback` to `inbox`. */
export function resolveAdminQualityTab(raw: string | null): AdminQualityTab {
  if (raw === 'overview') return 'overview';
  if (raw === 'inbox' || raw === 'feedback') return 'inbox';
  return 'teacher';
}
