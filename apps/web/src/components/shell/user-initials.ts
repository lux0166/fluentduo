export function getUserInitials(name: string, fallback = 'HV'): string {
  const parts = name.normalize('NFC').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) {
    const chars = Array.from(parts[0] ?? '');
    return chars.slice(0, 2).join('').toUpperCase() || fallback;
  }
  const first = Array.from(parts[0] ?? '')[0] ?? '';
  const last = Array.from(parts[parts.length - 1] ?? '')[0] ?? '';
  return (first + last).toUpperCase() || fallback;
}
