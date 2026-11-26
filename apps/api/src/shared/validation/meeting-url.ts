import { AppError } from '../errors/app-error';

export function validateMeetingUrl(raw: string, allowedHostsCsv: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError(422, 'INVALID_MEETING_URL');
  }
  const allowed = allowedHostsCsv
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !allowed.includes(url.hostname.toLowerCase())
  ) {
    throw new AppError(422, 'INVALID_MEETING_URL');
  }
  return url.href;
}
