import { isIP } from 'node:net';

export function normalizeIpAddress(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    const mapped = trimmed.slice(7);
    if (isIP(mapped) === 4) return mapped;
  }
  return isIP(trimmed) !== 0 ? trimmed : null;
}

export function parseDeviceLabel(userAgent?: string | null): string {
  const ua = userAgent?.trim() ?? '';
  if (!ua) return 'Thiết bị không xác định';

  let browser = 'Trình duyệt khác';
  if (/Edg(?:e|A|iOS)?\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser\//i.test(ua)) browser = 'Samsung Internet';
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = 'Firefox';
  else if (/CriOS\/|Chrome\/|Chromium\/|HeadlessChrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  else if (/^curl\//i.test(ua)) browser = 'curl';

  let os = 'Thiết bị khác';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux|X11/i.test(ua)) os = 'Linux';

  return `${browser} · ${os}`;
}
