import { AppError } from '../../shared/errors/app-error';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AUDIT_WINDOW_MS = 90 * DAY_MS;
export function auditWindow(
  now: Date,
  input: { from?: string | undefined; to?: string | undefined },
) {
  // UTC calendar boundaries keep signed cursor scopes stable throughout the day.
  const to = input.to
    ? new Date(input.to).getTime()
    : (Math.floor(now.getTime() / DAY_MS) + 1) * DAY_MS;
  const from = input.from ? new Date(input.from).getTime() : to - MAX_AUDIT_WINDOW_MS;
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    to <= from ||
    to - from > MAX_AUDIT_WINDOW_MS
  )
    throw new AppError(422, 'INVALID_AUDIT_WINDOW');
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
}
