import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from '../../apps/api/src/bootstrap/input';
import {
  dashboardQuery,
  dashboardWindow,
} from '../../apps/api/src/modules/admin/dashboard.contract';

test('dashboard VN dates include both selected calendar days with an exclusive following midnight', () => {
  const window = dashboardWindow(
    parse(dashboardQuery, { from: '2026-10-24', to: '2026-10-24' }),
    new Date('2026-10-24T17:00:00Z'),
  );
  assert.deepEqual(window, {
    from: '2026-10-24',
    to: '2026-10-24',
    from_instant: '2026-10-23T17:00:00.000Z',
    to_exclusive: '2026-10-24T17:00:00.000Z',
    today: '2026-10-25',
    today_start: '2026-10-24T17:00:00.000Z',
    today_end: '2026-10-25T17:00:00.000Z',
  });
});
test('dashboard rejects impossible, reversed, non-date, oversized and unexpected periods', () => {
  for (const query of [
    { from: '2026-02-30', to: '2026-03-01' },
    { from: '2026-10-25', to: '2026-10-24' },
    { from: '2026-01-01', to: '2026-04-01' },
    { from: '2026-10-24', to: '2026-10-24', page: 2 },
  ])
    assert.throws(() => parse(dashboardQuery, query));
  assert.doesNotThrow(() => parse(dashboardQuery, { from: '2026-01-01', to: '2026-03-31' }));
});
