export interface SchedulingPolicySummary {
  min_advance_booking_hours: number;
  max_booking_days: number;
  refund_notice_hours: number;
  reschedule_notice_hours: number;
  max_student_reschedules: number;
  noshow_grace_minutes?: number | undefined;
  allowed_meeting_hosts: readonly string[];
}

let latestSchedulingPolicy: SchedulingPolicySummary | undefined;

export function setLatestSchedulingPolicy(policy: SchedulingPolicySummary | undefined) {
  latestSchedulingPolicy = policy;
}

export function getLatestSchedulingPolicy(): SchedulingPolicySummary | undefined {
  return latestSchedulingPolicy;
}

export function formatAllowedMeetingHosts(hosts: readonly string[]): string {
  const clean = hosts.map((item) => item.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0] ?? '';
  if (clean.length === 2) return `${clean[0]} hoặc ${clean[1]}`;
  return `${clean.slice(0, -1).join(', ')} hoặc ${clean[clean.length - 1]}`;
}
