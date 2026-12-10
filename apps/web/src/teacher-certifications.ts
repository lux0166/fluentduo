export interface NormalizedTeacherCertification {
  title: string;
  issuer: string | null;
  year: number | null;
}

export function normalizeTeacherCertifications(raw: unknown): NormalizedTeacherCertification[] {
  if (!Array.isArray(raw)) return [];
  const items: NormalizedTeacherCertification[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const title = entry.trim();
      if (title) items.push({ title, issuer: null, year: null });
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title) continue;
    const issuer = typeof rec.issuer === 'string' && rec.issuer.trim() ? rec.issuer.trim() : null;
    const year = typeof rec.year === 'number' && Number.isInteger(rec.year) ? rec.year : null;
    items.push({ title, issuer, year });
  }
  return items;
}
