import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeLotDisplayAllocations,
  formatPaymentReferenceLabel,
  isFreeTrialBillingEnrollment,
} from '../src/billing-types';
import {
  buildLearnerFolderTabs,
  buildMobilePracticeSubNav,
  isLearnerNavItemGroupedActive,
} from '../src/components/shell/learner-shell-nav';
import { getClassroomWindowState } from '../src/classroom-window';

test('V3-01: isFreeTrialBillingEnrollment detects 0 VND trial enrollments and ignores paid enrollments', () => {
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: 0 }), true);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: 2_400_000 }), false);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: null }), false);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: undefined }), false);
});

test('V3-01: formatPaymentReferenceLabel masks internal TRIAL UUID codes and preserves normal payment codes', () => {
  assert.equal(
    formatPaymentReferenceLabel('TRIAL-9c0c1234-5678-4abc-9def-0123456789ab'),
    'Gói học thử 1-1 miễn phí',
  );
  assert.equal(formatPaymentReferenceLabel('trial-abc123'), 'Gói học thử 1-1 miễn phí');
  assert.equal(formatPaymentReferenceLabel('VQR-2026-00042'), 'VQR-2026-00042');
  assert.equal(formatPaymentReferenceLabel('  '), 'Không có mã tham chiếu');
  assert.equal(formatPaymentReferenceLabel(null), 'Không có mã tham chiếu');
});

test('V3-01: computeLotDisplayAllocations subtracts consumed and lesson_reserved FIFO across lots', () => {
  const trialAlloc = computeLotDisplayAllocations(
    [{ id: 'lot-trial', remaining_units: 1, held_units: 0 }],
    { consumed: 0, lesson_reserved: 1 },
  );
  assert.deepEqual(trialAlloc.get('lot-trial'), {
    available: 0,
    reserved: 1,
    consumed: 0,
    held: 0,
  });

  const multiAlloc = computeLotDisplayAllocations(
    [
      { id: 'lot-1', remaining_units: 4, held_units: 0 },
      { id: 'lot-2', remaining_units: 6, held_units: 1 },
    ],
    { consumed: 5, lesson_reserved: 2 },
  );
  assert.deepEqual(multiAlloc.get('lot-1'), {
    available: 0,
    reserved: 0,
    consumed: 4,
    held: 0,
  });
  assert.deepEqual(multiAlloc.get('lot-2'), {
    available: 3,
    reserved: 2,
    consumed: 1,
    held: 1,
  });
});

test('V3-04 & V3-05: learner shell maps /student/lop-hoc to Lịch học and consolidates analytics folder tabs', () => {
  assert.equal(isLearnerNavItemGroupedActive('/student/lich-hoc', '/student/lop-hoc/abc-123'), true);
  assert.equal(isLearnerNavItemGroupedActive('/student/lo-trinh', '/student/lop-hoc/abc-123'), false);
  assert.equal(isLearnerNavItemGroupedActive('/student/lo-trinh', '/student/nang-luc'), true);
  assert.equal(isLearnerNavItemGroupedActive('/student/tu-luyen', '/student/de-thi/tao-de'), true);

  const classroomTabs = buildLearnerFolderTabs('/student/lop-hoc/abc-123', '?ho-so=enr-1');
  assert.deepEqual(
    classroomTabs.map((t) => [t.label, t.active]),
    [
      ['Lịch học', true],
      ['Học phí', false],
      ['Khóa học', false],
      ['Bảng học', false],
    ],
  );
  assert.equal(classroomTabs[0]?.to, '/student/lich-hoc?ho-so=enr-1');

  // V3-05: /student/nang-luc, /student/tien-bo, /student/lich-su-hoc share Learning folder tabs
  // without duplicating Năng lực / Tiến bộ / Lịch sử above LearningLinks
  for (const analyticsPath of ['/student/nang-luc', '/student/tien-bo', '/student/lich-su-hoc']) {
    const tabs = buildLearnerFolderTabs(analyticsPath, '?ho-so=enr-1');
    assert.deepEqual(
      tabs.map((t) => [t.label, t.active]),
      [
        ['Tổng quan', false],
        ['Lộ trình', true],
        ['Bảng học', false],
        ['Bài tập', false],
      ],
    );
  }
});

test('V3-02: buildMobilePracticeSubNav exposes 3 practice routes with enrollment query on practice pages only', () => {
  const practiceTabs = buildMobilePracticeSubNav('/student/tu-luyen', '?ho-so=enr-1');
  assert.ok(practiceTabs);
  assert.deepEqual(
    practiceTabs.map((t) => [t.label, t.to, t.active]),
    [
      ['Tự luyện AI', '/student/tu-luyen?ho-so=enr-1', true],
      ['Ôn tập', '/student/on-tap?ho-so=enr-1', false],
      ['Thi & Luyện đề', '/student/de-thi?ho-so=enr-1', false],
    ],
  );

  const examTabs = buildMobilePracticeSubNav('/student/de-thi/tao-de', '');
  assert.ok(examTabs);
  assert.equal(examTabs[2]?.active, true);
  assert.equal(examTabs[2]?.to, '/student/de-thi');

  assert.equal(buildMobilePracticeSubNav('/student', ''), null);
  assert.equal(buildMobilePracticeSubNav('/student/lich-hoc', ''), null);
});

test('V3-04: getClassroomWindowState matches server 15m pre-open and 30m post-end join window', () => {
  const startsAt = '2026-12-09T10:00:00.000Z';
  const endsAt = '2026-12-09T11:00:00.000Z';
  const lesson = { starts_at: startsAt, ends_at: endsAt, status: 'scheduled' as const };

  // 40 minutes before start -> too_early (25 min until 09:45 open)
  const early = getClassroomWindowState(lesson, Date.parse('2026-12-09T09:20:00.000Z'));
  assert.equal(early.state, 'too_early');
  if (early.state === 'too_early') {
    assert.equal(early.minutesUntilOpen, 25);
    assert.equal(early.opensAtIso, '2026-12-09T09:45:00.000Z');
  }

  // Exactly 15 minutes before start -> open
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T09:45:00.000Z')).state,
    'open',
  );

  // During lesson -> open
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T10:30:00.000Z')).state,
    'open',
  );

  // 30 minutes after end -> open
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T11:30:00.000Z')).state,
    'open',
  );

  // 31 minutes after end -> closed
  assert.equal(
    getClassroomWindowState(lesson, Date.parse('2026-12-09T11:31:00.000Z')).state,
    'closed',
  );

  // Cancelled lesson -> cancelled
  assert.equal(
    getClassroomWindowState(
      { starts_at: startsAt, ends_at: endsAt, status: 'cancelled' },
      Date.parse('2026-12-09T10:00:00.000Z'),
    ).state,
    'cancelled',
  );
});
