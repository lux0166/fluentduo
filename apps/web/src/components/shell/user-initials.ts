export function getUserInitials(name: string, fallback = 'HV'): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? fallback).toUpperCase();
  const a = parts[parts.length - 2]?.charAt(0) ?? '';
  const b = parts[parts.length - 1]?.charAt(0) ?? '';
  return (a + b).toUpperCase() || fallback;
}
