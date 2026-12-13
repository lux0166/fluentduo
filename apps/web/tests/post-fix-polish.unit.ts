import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { getUserInitials } from '../src/components/shell/user-initials';
import { BUILT_IN_FEEDBACK_SNIPPETS } from '../src/feedback-snippets-presets';
import { teacherInitials } from '../src/learner-schedule-utils';
import { ReviewErrorTagsField } from '../src/review-error-tags';
import {
  buildMonthlySummaryOptions,
  formatVietnameseMonthLabel,
  TeacherMonthlySummary,
} from '../src/teacher-monthly-summary';
import { studentInitials } from '../src/teacher-schedule-data';
import { AccountAvatar } from '../src/ui';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', source: '', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const WEB_SRC_DIR = path.resolve(import.meta.dirname, '../src');

test('NEW-01: grading queue removes FIFO/FSRS technical jargon and localizes built-in snippet categories', () => {
  const queueSrc = readFileSync(path.join(WEB_SRC_DIR, 'teacher-grading-queue.tsx'), 'utf8');
  assert.equal(queueSrc.includes('(FIFO)'), false, 'Heading description must not expose (FIFO)');
  assert.equal(
    queueSrc.includes('Grammar, Cohesion'),
    false,
    'Category placeholder must be Vietnamese',
  );

  const errorTagsHtml = renderToStaticMarkup(
    createElement(ReviewErrorTagsField, {
      value: [],
      onChange: () => undefined,
    }),
  );
  assert.equal(
    errorTagsHtml.includes('FSRS'),
    false,
    'ReviewErrorTagsField helper copy must not expose FSRS',
  );
  assert.ok(
    errorTagsHtml.includes('Tự tạo thẻ ôn tập khi lưu điểm.'),
    'ReviewErrorTagsField must use concise single-line helper copy',
  );
  assert.equal(
    errorTagsHtml.includes('(không bắt buộc)'),
    false,
    'ReviewErrorTagsField must not pad heading with (không bắt buộc)',
  );
  const placeholderMatch = errorTagsHtml.match(/placeholder="([^"]+)"/);
  assert.ok(
    placeholderMatch && placeholderMatch[1] && placeholderMatch[1].length <= 22,
    `Custom error tag placeholder must fit cleanly without mid-word clipping, got: ${placeholderMatch?.[1]}`,
  );

  const categories = BUILT_IN_FEEDBACK_SNIPPETS.map((snippet) => snippet.category);
  const englishCategories = [
    'Pronunciation',
    'Fluency',
    'Vocabulary',
    'Cohesion',
    'Grammar',
    'Listening / Reading',
  ];
  for (const english of englishCategories) {
    assert.equal(
      categories.includes(english),
      false,
      `Snippet category "${english}" must be localized to Vietnamese`,
    );
  }
  assert.deepEqual(
    [...new Set(categories)],
    ['Phát âm', 'Độ trôi chảy', 'Từ vựng', 'Mạch lạc', 'Ngữ pháp', 'Nghe / Đọc'],
  );
});

test('UI conciseness & anti-wrap: grading queue, snippet modal, AI panels, and form-grid stay concise and aligned', () => {
  const queueSrc = readFileSync(path.join(WEB_SRC_DIR, 'teacher-grading-queue.tsx'), 'utf8');
  const aiSrc = readFileSync(path.join(WEB_SRC_DIR, 'ai-assistant.tsx'), 'utf8');
  const libSrc = readFileSync(path.join(WEB_SRC_DIR, 'teacher-library.tsx'), 'utf8');
  const stylesCss = readFileSync(path.join(WEB_SRC_DIR, 'styles.css'), 'utf8');
  const teacherCss = readFileSync(path.join(WEB_SRC_DIR, 'teacher-workspace.css'), 'utf8');

  // SnippetModal & teacher-library 1-line labels + aligned .form-grid
  assert.equal(queueSrc.includes('Nhóm / Danh mục (không bắt buộc)'), false);
  assert.equal(queueSrc.includes('Kỹ năng (không bắt buộc)'), false);
  assert.ok(queueSrc.includes('label="Kỹ năng"'));
  assert.ok(queueSrc.includes('label="Danh mục"'));
  assert.equal(libSrc.includes('Kỹ năng (không bắt buộc)'), false);
  assert.equal(libSrc.includes('Trình độ CEFR (không bắt buộc)'), false);
  assert.match(stylesCss, /\.form-grid\s*\{[^}]*align-items:\s*flex-end;/);

  // Grading queue drops verbose subtitle & prevents date split across lines
  assert.equal(
    queueSrc.includes('Chấm lần lượt các bài nộp đang chờ theo thứ tự nộp sớm nhất trước.'),
    false,
  );
  assert.ok(queueSrc.includes('grading-queue-submeta'));

  // Built-in snippet titles stay single-line (<= 22 chars) with no slash-chain breaks
  for (const snippet of BUILT_IN_FEEDBACK_SNIPPETS) {
    assert.ok(
      snippet.title.length <= 22,
      `Snippet title "${snippet.title}" is too long (${snippet.title.length} chars) and wraps awkwardly`,
    );
    assert.equal(snippet.title.includes('/'), false, `Avoid slash chains in "${snippet.title}"`);
  }
  assert.equal(
    /\.snippet-chip-btn strong\s*\{[^}]*overflow-wrap:\s*anywhere;/.test(teacherCss),
    false,
    '.snippet-chip-btn strong must not use overflow-wrap: anywhere',
  );

  // AI assistant panels drop repeated AI-slop disclaimers, lecturing copy, and truncated rubric strings
  assert.equal(aiSrc.includes('Bảo mật dữ liệu: chỉ gửi nội dung học tập đã tối giản'), false);
  assert.equal(aiSrc.includes('Giáo viên luôn xem xét, chỉnh sửa và quyết định cuối cùng.'), false);
  assert.equal(aiSrc.includes('Dịch vụ AI trực tiếp'), false);
  assert.equal(aiSrc.includes('(không bắt buộc)'), false);
  assert.equal(aiSrc.includes('(Stale)'), false);
  assert.equal(aiSrc.includes('(0–100 điểm)'), false);
});

test('NEW-02: shell header initials and ClassroomRoom avatar initials match for all multi-word names', async () => {
  const { ClassroomCameraOffOverlay } = await import('../src/classroom-room');

  assert.equal(getUserInitials('HV Video UAT'), 'HU');
  assert.equal(getUserInitials('GV Video UAT'), 'GU');
  assert.equal(getUserInitials('HV Video UAT'), studentInitials('HV Video UAT'));
  assert.equal(getUserInitials('GV Video UAT', 'GV'), teacherInitials('GV Video UAT'));
  assert.equal(getUserInitials('Nguyễn Minh An'), 'NA');
  assert.equal(getUserInitials('Trần Ngọc Mai'), 'TM');
  assert.equal(getUserInitials('Lan'), 'LA');
  assert.equal(getUserInitials('   '), 'HV');
  assert.equal(getUserInitials('', 'GV'), 'GV');

  const studentRoomHtml = renderToStaticMarkup(
    createElement(ClassroomCameraOffOverlay, {
      role: 'student',
      peerConnected: true,
      peerName: 'GV Video UAT',
      localName: 'HV Video UAT',
      remoteMedia: { audio: true, video: false, screen: false },
      localMicEnabled: true,
      localCamEnabled: false,
    }),
  );
  const expectedLocal = getUserInitials('HV Video UAT');
  const expectedPeer = getUserInitials('GV Video UAT', 'GV');
  assert.ok(
    studentRoomHtml.includes(`>${expectedLocal}<`),
    `Expected local initials ${expectedLocal}`,
  );
  assert.ok(
    studentRoomHtml.includes(`>${expectedPeer}<`),
    `Expected peer initials ${expectedPeer}`,
  );
  assert.notEqual(expectedLocal, expectedPeer, 'Student and teacher initials must remain distinct');
});

test('NEW-04: TeacherMonthlySummary renders Vietnamese month select instead of locale-dependent input[type=month]', () => {
  assert.equal(formatVietnameseMonthLabel('2026-12'), 'Tháng 12/2026');
  assert.equal(formatVietnameseMonthLabel('2026-01'), 'Tháng 01/2026');
  assert.equal(formatVietnameseMonthLabel('invalid'), 'invalid');

  const decOptions = buildMonthlySummaryOptions('2026-12', '2026-12', {
    pastMonths: 2,
    futureMonths: 2,
  });
  assert.deepEqual(
    decOptions.map((item) => item.value),
    ['2027-02', '2027-01', '2026-12', '2026-11', '2026-10'],
  );
  assert.equal(decOptions[1]?.label, 'Tháng 01/2027');

  const janOptions = buildMonthlySummaryOptions('2026-01', '2024-05', {
    pastMonths: 1,
    futureMonths: 1,
  });
  assert.deepEqual(
    janOptions.map((item) => item.value),
    ['2026-02', '2026-01', '2025-12', '2024-05'],
  );
  assert.equal(janOptions[2]?.label, 'Tháng 12/2025');
  assert.equal(janOptions[3]?.label, 'Tháng 05/2024');
  assert.deepEqual(buildMonthlySummaryOptions('bad-month'), []);

  const html = renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(TeacherMonthlySummary)),
  );
  assert.equal(html.includes('type="month"'), false, 'Must not use native <input type="month">');
  assert.ok(
    html.includes('<select') && html.includes('id="monthly-summary-month"'),
    'Must render a <select id="monthly-summary-month"> dropdown',
  );
  assert.match(
    html,
    /Tháng (0[1-9]|1[0-2])\/\d{4}/,
    'Must format options as Vietnamese Tháng MM/YYYY',
  );
  assert.equal(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/.test(
      html,
    ),
    false,
    'Must not render English month names',
  );
});

test('NEW-02 hardening: getUserInitials preserves NFD diacritics & surrogate pairs, and AccountAvatar/teacher-shell unify 2-letter role initials', () => {
  assert.equal(getUserInitials('Nguyễn Minh Ánh'.normalize('NFD')), 'NÁ');
  assert.equal(getUserInitials('Ánh'.normalize('NFD')), 'ÁN');
  assert.equal(getUserInitials('😀 Minh'), '😀M');
  assert.equal(getUserInitials('A😀'), 'A😀');
  assert.equal(Array.from(getUserInitials('😀 Minh')).length, 2);

  const teacherAvatarHtml = renderToStaticMarkup(
    createElement(AccountAvatar, {
      name: 'GV Video UAT',
      avatarUrl: null,
      fallback: 'GV',
    }),
  );
  assert.ok(
    teacherAvatarHtml.includes('>GU<'),
    `Expected unified 2-letter initials GU in AccountAvatar, got: ${teacherAvatarHtml}`,
  );

  const blankTeacherAvatarHtml = renderToStaticMarkup(
    createElement(AccountAvatar, {
      name: '   ',
      avatarUrl: null,
      fallback: 'GV',
    }),
  );
  assert.ok(
    blankTeacherAvatarHtml.includes('>GV<'),
    `Expected GV fallback in AccountAvatar for blank teacher name, got: ${blankTeacherAvatarHtml}`,
  );

  const teacherShellSrc = readFileSync(path.join(WEB_SRC_DIR, 'teacher-shell.tsx'), 'utf8');
  assert.equal(
    teacherShellSrc.includes('studentInitials(name)'),
    false,
    'Teacher sidebar avatar must not use studentInitials (which falls back to HV)',
  );
});

test('NEW-04 hardening: buildMonthlySummaryOptions stays within valid 4-digit years and finite integers, and TeacherMonthlySummary anchors on Asia/Ho_Chi_Minh', () => {
  assert.deepEqual(
    buildMonthlySummaryOptions('9999-12', '9999-12', { futureMonths: 3, pastMonths: 1 }).map(
      (item) => item.value,
    ),
    ['9999-12', '9999-11'],
  );
  assert.deepEqual(
    buildMonthlySummaryOptions('0001-01', '0001-01', { futureMonths: 1, pastMonths: 2 }).map(
      (item) => item.value,
    ),
    ['0001-02', '0001-01'],
  );
  const sanitized = buildMonthlySummaryOptions('2026-12', '2026-12', {
    pastMonths: Number.NaN,
    futureMonths: 1.8,
  });
  assert.equal(
    sanitized.length,
    26,
    'NaN pastMonths should fall back to 24 and 1.8 futureMonths truncate to 1',
  );
  for (const opt of sanitized) {
    assert.match(opt.value, /^\d{4}-(0[1-9]|1[0-2])$/);
    assert.match(opt.label, /^Tháng (0[1-9]|1[0-2])\/\d{4}$/);
  }

  const summarySrc = readFileSync(path.join(WEB_SRC_DIR, 'teacher-monthly-summary.tsx'), 'utf8');
  assert.ok(
    summarySrc.includes('VIETNAM_TIMEZONE') && summarySrc.includes('dateKeyInTimezone'),
    'TeacherMonthlySummary must compute current month in Asia/Ho_Chi_Minh rather than browser/user timezone',
  );
});

test('UI conciseness & layout invariants across quality, teacher today, and student profile', () => {
  const qualitySrc = readFileSync(path.join(WEB_SRC_DIR, 'teaching-quality.tsx'), 'utf8');
  assert.equal(
    qualitySrc.includes('type="month"'),
    false,
    'NEW-06: #quality-month must use Vietnamese <select>, not native <input type="month">',
  );
  assert.equal(
    qualitySrc.includes('Tổng hợp trượt 30 ngày gần nhất; chỉ hiển thị điểm khi đạt tối thiểu 5'),
    false,
    'TeacherQualityPulseCard must not duplicate the 5-feedback/3-student threshold rule',
  );

  const summarySrc = readFileSync(path.join(WEB_SRC_DIR, 'teacher-monthly-summary.tsx'), 'utf8');
  assert.equal(
    summarySrc.includes('Hoàn thành thiếu tổng kết'),
    false,
    'Monthly summary KPI card label must stay concise ("Thiếu tổng kết") without wrapping orphan word',
  );

  const todaySrc = readFileSync(path.join(WEB_SRC_DIR, 'teacher-today.tsx'), 'utf8');
  assert.equal(todaySrc.includes('Thiếu link phòng học'), false);
  assert.equal(todaySrc.includes('Chưa có link phòng học'), false);
  assert.equal(todaySrc.includes('Xem trên timeline'), false);

  const profileSrc = readFileSync(path.join(WEB_SRC_DIR, 'student-profile.tsx'), 'utf8');
  assert.equal(profileSrc.includes('Nói (Speaking)'), false);
  assert.equal(profileSrc.includes('Viết (Writing)'), false);
  assert.equal(profileSrc.includes('Mục tiêu tự học mỗi tuần'), false);

  const privacySrc = readFileSync(path.join(WEB_SRC_DIR, 'privacy-settings-card.tsx'), 'utf8');
  assert.equal(
    privacySrc.includes('(PDPD / GDPR)'),
    false,
    'Student privacy card title must avoid legal jargon "(PDPD / GDPR)"',
  );

  const dashboardSrc = readFileSync(path.join(WEB_SRC_DIR, 'learner-dashboard.tsx'), 'utf8');
  assert.equal(
    dashboardSrc.includes('`Kỹ năng: ${skillLabel} · ${deadlineText}`'),
    false,
    'Tracker assignment subtitle must stay concise so due date stays visible on 390px mobile',
  );
  assert.equal(
    qualitySrc.includes('Chưa có buổi học đã đến giờ kết thúc trong khoảng này.'),
    false,
    'Quality report must not repeat "đã đến giờ kết thúc" across multiple blocks',
  );
});

test('Learner floating sidebar rail expands smoothly on hover/focus-within with fixed icon slot and reduced-motion guard', () => {
  const shellSrc = readFileSync(
    path.join(WEB_SRC_DIR, 'components/shell/learner-shell.tsx'),
    'utf8',
  );
  assert.ok(shellSrc.includes('learner-rail-icon'));
  assert.ok(shellSrc.includes('learner-rail-label'));
  assert.ok(shellSrc.includes('learner-rail-btn-active'));

  const cssSrc = readFileSync(path.join(WEB_SRC_DIR, 'tailwind.css'), 'utf8');
  assert.ok(cssSrc.includes('.learner-rail-capsule:hover'));
  assert.ok(cssSrc.includes('.learner-rail-capsule:focus-within'));
  assert.ok(cssSrc.includes('background-color: var(--brand-coral)'));
  assert.ok(cssSrc.includes('@media (hover: hover) and (pointer: fine)'));
  assert.ok(cssSrc.includes('@media (prefers-reduced-motion: reduce)'));
  assert.equal(
    cssSrc.includes('.learner-rail-btn[data-tip]::after'),
    false,
    'Old floating data-tip tooltip must be removed once inline expanded capsule labels are shown',
  );
});
