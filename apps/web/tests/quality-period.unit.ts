import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildQualityMonthOptions,
  defaultQualityMonth,
  qualityMonthRange,
} from '../src/history-data';

test('quality months preserve the complete year across century and December boundaries', () => {
  for (const [month, from, to] of [
    ['0001-01', '0001-01-01T00:00:00.000Z', '0001-02-01T00:00:00.000Z'],
    ['0099-12', '0099-12-01T00:00:00.000Z', '0100-01-01T00:00:00.000Z'],
    ['2026-08', '2026-08-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z'],
    ['9998-12', '9998-12-01T00:00:00.000Z', '9999-01-01T00:00:00.000Z'],
  ] as const) {
    assert.deepEqual(qualityMonthRange(month), { from, to, error: '' });
  }
});

test('quality months use UTC boundaries through leap and non-leap Februaries', () => {
  for (const [month, days] of [
    ['0004-02', 29],
    ['1900-02', 28],
    ['2000-02', 29],
    ['2026-02', 28],
  ] as const) {
    const range = qualityMonthRange(month);
    assert.equal(range.error, '');
    assert.ok(range.from && range.to);
    assert.equal(Date.parse(range.to) - Date.parse(range.from), days * 86_400_000);
  }
});

test('quality months reject unsupported years and malformed values before making a range', () => {
  for (const value of [
    '',
    '0000-01',
    '9999-01',
    '10000-01',
    '2026-00',
    '2026-13',
    '2026-8',
    '2026-08-01',
  ]) {
    const result = qualityMonthRange(value);
    assert.ok(result.error, value);
    assert.equal(result.from, undefined);
    assert.equal(result.to, undefined);
  }
});

test('the default quality month respects the strictly-more-than-thirty-day finalization boundary', () => {
  assert.equal(defaultQualityMonth(new Date('2026-11-13T12:00:00Z')), '2026-09');
  assert.equal(defaultQualityMonth(new Date('2026-12-01T00:00:00Z')), '2026-09');
  assert.equal(defaultQualityMonth(new Date('2026-12-01T00:00:00.001Z')), '2026-10');
});

test('buildQualityMonthOptions renders closed months in pure Vietnamese descending order and preserves valid deep links', () => {
  const options = buildQualityMonthOptions('2026-10', '0099-12', 3);
  assert.deepEqual(options, [
    { value: '2026-10', label: 'Tháng 10/2026' },
    { value: '2026-09', label: 'Tháng 09/2026' },
    { value: '2026-08', label: 'Tháng 08/2026' },
    { value: '2026-07', label: 'Tháng 07/2026' },
    { value: '0099-12', label: 'Tháng 12/0099' },
  ]);

  // Clamps to valid 4-digit quality years (0001..9998) and ignores invalid deep links.
  assert.deepEqual(buildQualityMonthOptions('0001-02', '9999-01', 5), [
    { value: '0001-02', label: 'Tháng 02/0001' },
    { value: '0001-01', label: 'Tháng 01/0001' },
  ]);
  assert.deepEqual(buildQualityMonthOptions('2026-10', 'not-a-month', 1), [
    { value: '2026-10', label: 'Tháng 10/2026' },
    { value: '2026-09', label: 'Tháng 09/2026' },
  ]);
});
