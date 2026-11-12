import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestAssessment } from '../src/assessment-data';
import type { Assessment } from '../src/assessment-data';

function row(
  id: string,
  assessed: string,
  supersedes: string | null = null,
  status: 'draft' | 'published' = 'published',
): Assessment {
  return {
    id,
    enrollment_id: 'enrollment',
    lesson_id: null,
    assessor_id: 'teacher',
    rubric_version: 'internal-v1',
    status,
    assessed_at: assessed,
    published_at: status === 'published' ? '2026-11-12T10:00:00Z' : null,
    supersedes_id: supersedes,
    correction_reason: supersedes ? 'Điều chỉnh điểm' : null,
    comment: '',
    version: 1,
    created_at: '2026-11-12T09:00:00Z',
    scores: [],
  };
}

test('a draft correction does not hide the published result; publication replaces its source', () => {
  const source = row('source', '2026-11-01T10:00:00Z');
  const draft = row('correction', source.assessed_at, source.id, 'draft');
  assert.equal(latestAssessment([draft, source])?.id, source.id);
  assert.equal(latestAssessment([{ ...draft, status: 'published' }, source])?.id, draft.id);
  assert.equal(latestAssessment([draft]), undefined);
});

test('correcting an older assessment does not make it the latest measurement', () => {
  const baseline = row('baseline', '2026-10-01T10:00:00Z');
  const latest = row('latest', '2026-11-01T10:00:00Z');
  const correction = row('correction', baseline.assessed_at, baseline.id);
  assert.equal(latestAssessment([correction, latest, baseline])?.id, latest.id);
});
