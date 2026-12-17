import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  LEARNER_DESKTOP_NAV_GROUPS,
  buildLearnerFolderTabs,
  buildMobilePracticeSubNav,
  buildPracticeSkillPath,
  isLearnerFocusPath,
  isLearnerMobileNavItemGroupedActive,
  isLearnerNavItemGroupedActive,
  parsePracticeSkillSlug,
  resolveLearnerFocusMeta,
  resolveLegacyPracticeRedirect,
  resolveSafeDashboardReturnTo,
} from '../src/components/shell/learner-shell-nav';
import { buildExamAttemptLaunchUrl } from '../src/exams/exams-utils';
import { detectCoachRouteContext } from '../src/components/shell/learner-coach-engine';

test('LEARNER_DESKTOP_NAV_GROUPS organizes 7 streamlined dashboard routes into 3 clear groups', () => {
  assert.deepEqual(
    LEARNER_DESKTOP_NAV_GROUPS.map((group) => group.label),
    ['Học 1–1', 'Ôn & Thi', 'Cá nhân'],
  );

  assert.deepEqual(
    LEARNER_DESKTOP_NAV_GROUPS[0]?.items.map((item) => [item.to, item.label]),
    [
      ['/student', 'Hôm nay'],
      ['/student/lich-hoc', 'Lịch học 1-1'],
      ['/student/lo-trinh', 'Lộ trình'],
      ['/student/bai-tap', 'Bài tập'],
    ],
  );

  assert.deepEqual(
    LEARNER_DESKTOP_NAV_GROUPS[1]?.items.map((item) => [item.to, item.label]),
    [
      ['/student/tu-luyen', 'Chọn ôn tập'],
      ['/student/de-thi', 'Thi & Luyện đề'],
    ],
  );

  assert.deepEqual(
    LEARNER_DESKTOP_NAV_GROUPS[2]?.items.map((item) => [item.to, item.label]),
    [['/student/hoc-phi', 'Học phí']],
  );

  const allPaths = LEARNER_DESKTOP_NAV_GROUPS.flatMap((group) => group.items.map((i) => i.to));
  assert.equal(allPaths.length, 7);
  assert.equal(new Set(allPaths).size, 7);
});

test('isLearnerFocusPath isolates every active study, assignment, and exam screen from the student dashboard', () => {
  const focusRoutes = [
    '/student/tu-luyen/nghe',
    '/student/tu-luyen/noi',
    '/student/tu-luyen/doc',
    '/student/tu-luyen/viet',
    '/student/tu-luyen/phien/sess-123',
    '/student/luyen-cau',
    '/student/cum-tu',
    '/student/video',
    '/student/luyen-noi',
    '/student/on-tap',
    '/student/bai-tap/asgn-456',
    '/student/de-thi/lam-bai/attempt-789',
    '/student/de-thi/tao-de',
  ];

  for (const path of focusRoutes) {
    assert.equal(
      isLearnerFocusPath(path),
      true,
      `Expected ${path} to run in standalone focus mode`,
    );
    assert.deepEqual(
      buildLearnerFolderTabs(path, '?ho-so=enr-1'),
      [],
      `Expected no dashboard folder tabs on focus route ${path}`,
    );
  }

  const dashboardRoutes = [
    '/student',
    '/student/lich-hoc',
    '/student/lich-hoc/lesson-1',
    '/student/lo-trinh',
    '/student/nang-luc',
    '/student/bai-tap',
    '/student/tu-luyen',
    '/student/de-thi',
    '/student/hoc-phi',
    '/student/khoa-hoc',
    '/student/ho-so',
  ];

  for (const path of dashboardRoutes) {
    assert.equal(
      isLearnerFocusPath(path),
      false,
      `Expected dashboard/selector route ${path} to stay inside dashboard shell`,
    );
  }

  // Hub routes omit redundant top folder tabs while core dashboard routes preserve them
  assert.deepEqual(buildLearnerFolderTabs('/student/tu-luyen', '?ho-so=enr-1'), []);
  assert.deepEqual(buildLearnerFolderTabs('/student/de-thi', '?ho-so=enr-1'), []);
  assert.equal(buildLearnerFolderTabs('/student', '?ho-so=enr-1').length, 4);
  assert.equal(buildLearnerFolderTabs('/student/lich-hoc', '?ho-so=enr-1').length, 4);
});

test('resolveLearnerFocusMeta resolves canonical Return targets, respects safe state.returnTo, and blocks unsafe or cyclic return URLs', () => {
  const listening = resolveLearnerFocusMeta('/student/tu-luyen/nghe', '?ho-so=enr-1');
  assert.equal(listening.title, 'Ôn Nghe');
  assert.equal(listening.skill, 'listening');
  assert.equal(listening.returnTo, '/student/tu-luyen?ho-so=enr-1');
  assert.equal(listening.returnLabel, 'Về chọn ôn');

  const assignment = resolveLearnerFocusMeta('/student/bai-tap/a1', '?ho-so=enr-2');
  assert.equal(assignment.title, 'Bài tập');
  assert.equal(assignment.returnTo, '/student/bai-tap?ho-so=enr-2');
  assert.equal(assignment.returnLabel, 'Về bài tập');

  const examRun = resolveLearnerFocusMeta('/student/de-thi/lam-bai/att-1', '?ho-so=enr-3');
  assert.equal(examRun.title, 'Làm bài thi');
  assert.equal(examRun.returnTo, '/student/de-thi?ho-so=enr-3');
  assert.equal(examRun.returnLabel, 'Về đề thi');

  // Honors safe dashboard returnTo from location.state
  const fromToday = resolveLearnerFocusMeta('/student/bai-tap/a1', '?ho-so=enr-2', {
    returnTo: '/student?ho-so=enr-2',
  });
  assert.equal(fromToday.returnTo, '/student?ho-so=enr-2');
  assert.equal(fromToday.returnLabel, 'Về Hôm nay');

  const fromRoadmap = resolveLearnerFocusMeta('/student/tu-luyen/viet', '?ho-so=enr-2', {
    returnTo: '/student/lo-trinh?ho-so=enr-2',
  });
  assert.equal(fromRoadmap.returnTo, '/student/lo-trinh?ho-so=enr-2');
  assert.equal(fromRoadmap.returnLabel, 'Về lộ trình');

  const fromLessonDetail = resolveLearnerFocusMeta('/student/bai-tap/a1', '?ho-so=enr-2', {
    returnTo: '/student/lich-hoc/lesson-99?ho-so=enr-2',
  });
  assert.equal(fromLessonDetail.returnTo, '/student/lich-hoc/lesson-99?ho-so=enr-2');
  assert.equal(fromLessonDetail.returnLabel, 'Về buổi học');

  // Syncs active enrollment ?ho-so= onto returnTo when user switches enrollment inside Focus Mode
  const switchedEnrollment = resolveLearnerFocusMeta('/student/tu-luyen/nghe', '?ho-so=enr-2', {
    returnTo: '/student/tu-luyen?ho-so=enr-1&muc=lich-su',
  });
  assert.equal(switchedEnrollment.returnTo, '/student/tu-luyen?ho-so=enr-2&muc=lich-su');
  assert.equal(switchedEnrollment.returnLabel, 'Về chọn ôn');

  // Non-enrollment account routes keep clean path without injecting ?ho-so=
  const fromCatalog = resolveLearnerFocusMeta('/student/tu-luyen/nghe', '?ho-so=enr-2', {
    returnTo: '/student/khoa-hoc',
  });
  assert.equal(fromCatalog.returnTo, '/student/khoa-hoc');
  assert.equal(fromCatalog.returnLabel, 'Về khóa học');

  // Rejects external / protocol-relative / backslash / prefix-bypass / traversal / non-student / focus-to-focus cyclic returnTo
  for (const badReturnTo of [
    'https://evil.example/student',
    '//evil.example/student',
    '/student\\evil',
    '/student-evil',
    '/studentfoo?x=1',
    '/student/../admin',
    '/student/%2e%2e/admin',
    '/student\n/evil',
    '/admin',
    '/student/tu-luyen/doc',
    '/student/bai-tap/other-id',
  ]) {
    assert.equal(
      resolveSafeDashboardReturnTo({ returnTo: badReturnTo }),
      null,
      `resolveSafeDashboardReturnTo must reject: ${badReturnTo}`,
    );
    const guarded = resolveLearnerFocusMeta('/student/tu-luyen/nghe', '?ho-so=enr-9', {
      returnTo: badReturnTo,
    });
    assert.equal(
      guarded.returnTo,
      '/student/tu-luyen?ho-so=enr-9',
      `Must reject unsafe or cyclic returnTo: ${badReturnTo}`,
    );
  }
});

test('buildExamAttemptLaunchUrl preserves optional focusSkill first and enrollmentId second', () => {
  assert.equal(buildExamAttemptLaunchUrl('att-1'), '/student/de-thi/lam-bai/att-1');
  assert.equal(
    buildExamAttemptLaunchUrl('att-1', 'reading'),
    '/student/de-thi/lam-bai/att-1?ky-nang=reading',
  );
  assert.equal(
    buildExamAttemptLaunchUrl('att-1', 'reading', 'enr-7'),
    '/student/de-thi/lam-bai/att-1?ky-nang=reading&ho-so=enr-7',
  );
  assert.equal(
    buildExamAttemptLaunchUrl('att-1', null, 'enr-7'),
    '/student/de-thi/lam-bai/att-1?ho-so=enr-7',
  );
});

test('parsePracticeSkillSlug and buildPracticeSkillPath round-trip all 4 Vietnamese skill slugs cleanly', () => {
  assert.equal(parsePracticeSkillSlug('nghe'), 'listening');
  assert.equal(parsePracticeSkillSlug('NOI'), 'speaking');
  assert.equal(parsePracticeSkillSlug(' doc '), 'reading');
  assert.equal(parsePracticeSkillSlug('viet'), 'writing');
  assert.equal(parsePracticeSkillSlug('unknown'), null);
  assert.equal(parsePracticeSkillSlug(undefined), null);

  assert.equal(
    buildPracticeSkillPath('listening', 'enr-1', { phien: 's-1' }),
    '/student/tu-luyen/nghe?ho-so=enr-1&phien=s-1',
  );
  assert.equal(buildPracticeSkillPath('writing', null), '/student/tu-luyen/viet');
});

test('sidebar grouped active state maps sub-routes cleanly without stealing sibling top-level hubs', () => {
  assert.equal(isLearnerNavItemGroupedActive('/student/tu-luyen', '/student/tu-luyen/nghe'), true);
  assert.equal(isLearnerNavItemGroupedActive('/student/tu-luyen', '/student/luyen-cau'), true);
  assert.equal(isLearnerNavItemGroupedActive('/student/tu-luyen', '/student/de-thi'), false);
  assert.equal(isLearnerMobileNavItemGroupedActive('/student/tu-luyen', '/student/de-thi'), true);
  assert.equal(isLearnerNavItemGroupedActive('/student/lo-trinh', '/student/nang-luc'), true);
  assert.equal(isLearnerNavItemGroupedActive('/student/lich-hoc', '/student/lop-hoc/abc'), true);
});

test('buildMobilePracticeSubNav shows Chọn ôn & Thi & Đề switcher on hub routes only and hides on focus pages', () => {
  const hubNav = buildMobilePracticeSubNav('/student/tu-luyen', '?ho-so=enr-9');
  assert.ok(hubNav);
  assert.deepEqual(
    hubNav.map((tab) => [tab.label, tab.to, tab.active]),
    [
      ['Chọn ôn', '/student/tu-luyen?ho-so=enr-9', true],
      ['Thi & Đề', '/student/de-thi?ho-so=enr-9', false],
    ],
  );

  const examHubNav = buildMobilePracticeSubNav('/student/de-thi', '');
  assert.ok(examHubNav);
  assert.equal(examHubNav[1]?.active, true);
  assert.equal(examHubNav[1]?.to, '/student/de-thi');

  // Focus pages & unrelated dashboard routes omit mobile practice subnav
  assert.equal(buildMobilePracticeSubNav('/student/tu-luyen/nghe', '?ho-so=enr-9'), null);
  assert.equal(buildMobilePracticeSubNav('/student/cum-tu', '?ho-so=enr-9'), null);
  assert.equal(buildMobilePracticeSubNav('/student/de-thi/tao-de', ''), null);
  assert.equal(buildMobilePracticeSubNav('/student', ''), null);
  assert.equal(buildMobilePracticeSubNav('/student/lich-hoc', ''), null);
  assert.equal(buildMobilePracticeSubNav('/student/bai-tap', ''), null);
});

test('resolveLegacyPracticeRedirect maps legacy ?che-do=, ?muc=, ?ky-nang=, and ?phien= deep links to dedicated focus pages', () => {
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&che-do=luyen-cau')),
    '/student/luyen-cau?ho-so=enr-1',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&muc=luyen-cau')),
    '/student/luyen-cau?ho-so=enr-1',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(
      new URLSearchParams('ho-so=enr-1&che-do=cum-tu&module=collocations-make-vs-do'),
    ),
    '/student/cum-tu?ho-so=enr-1&module=collocations-make-vs-do',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(
      new URLSearchParams('ho-so=enr-1&che-do=video&clip=teacher-cafe-order'),
    ),
    '/student/video?ho-so=enr-1&clip=teacher-cafe-order',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(
      new URLSearchParams('ho-so=enr-1&che-do=tro-chuyen&chu-de=Job%20interview'),
    ),
    '/student/luyen-noi?ho-so=enr-1&chu-de=Job+interview',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&muc=so-tu')),
    '/student/on-tap?ho-so=enr-1&xem=danh-sach',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&den-han=1')),
    '/student/on-tap?ho-so=enr-1&den-han=1',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&ky-nang=listening')),
    '/student/tu-luyen/nghe?ho-so=enr-1',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&ky-nang=reading&phien=sess-1')),
    '/student/tu-luyen/doc?ho-so=enr-1&phien=sess-1',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&phien=sess-1')),
    '/student/tu-luyen/phien/sess-1?ho-so=enr-1',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(
      new URLSearchParams('ho-so=enr-1&che-do=video&clip=teacher-cafe-order'),
      '#transcript',
    ),
    '/student/video?ho-so=enr-1&clip=teacher-cafe-order#transcript',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(
      new URLSearchParams('ho-so=enr-1&che-do= TRO-CHUYEN &chu-de=Sync'),
      '#mic',
    ),
    '/student/luyen-noi?ho-so=enr-1&chu-de=Sync#mic',
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('che-do=luyen-cau'), '#'),
    '/student/luyen-cau',
  );

  // Bare hub URL stays on /student/tu-luyen
  assert.equal(resolveLegacyPracticeRedirect(new URLSearchParams('')), null);
  assert.equal(resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1')), null);
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&che-do=unknown')),
    null,
  );
});

test('detectCoachRouteContext treats all dedicated skill studio routes as practice context', () => {
  assert.equal(detectCoachRouteContext('/student/tu-luyen'), 'practice');
  assert.equal(detectCoachRouteContext('/student/tu-luyen/nghe'), 'practice');
  assert.equal(detectCoachRouteContext('/student/tu-luyen/noi'), 'practice');
  assert.equal(detectCoachRouteContext('/student/tu-luyen/doc'), 'practice');
  assert.equal(detectCoachRouteContext('/student/tu-luyen/viet'), 'practice');
  assert.equal(detectCoachRouteContext('/student/luyen-cau'), 'practice');
  assert.equal(detectCoachRouteContext('/student/cum-tu'), 'practice');
  assert.equal(detectCoachRouteContext('/student/video'), 'practice');
  assert.equal(detectCoachRouteContext('/student/luyen-noi'), 'practice');
  assert.equal(detectCoachRouteContext('/student/de-thi'), 'practice');
  assert.equal(detectCoachRouteContext('/student/on-tap'), 'review');
});

test('P3-3 & clean architecture guards: font-sans on Vietnamese gloss box and zero nested 5-tab bar in ai-practice', () => {
  const srcRoot = resolve(import.meta.dirname, '../src');
  const readingSrc = readFileSync(resolve(srcRoot, 'practice-reading.tsx'), 'utf8');
  const supportIdx = readingSrc.indexOf('reading-bilingual-support-');
  assert.ok(supportIdx > 0, 'reading-bilingual-support testid must exist');
  const supportBlock = readingSrc.slice(Math.max(0, supportIdx - 260), supportIdx + 80);
  assert.ok(
    /\bfont-sans\b/.test(supportBlock),
    'P3-3: reading-bilingual-support container must apply font-sans for crisp Vietnamese diacritics',
  );

  const aiPracticeSrc = readFileSync(resolve(srcRoot, 'ai-practice.tsx'), 'utf8');
  assert.equal(aiPracticeSrc.includes('ai-practice-tab-sentence-drills'), false);
  assert.equal(aiPracticeSrc.includes('ai-practice-tab-phrases'), false);
  assert.equal(aiPracticeSrc.includes('ai-practice-tab-video-drills'), false);
  assert.equal(/\bFSRS\b/i.test(aiPracticeSrc), false);

  const cssSrc = readFileSync(resolve(srcRoot, 'tailwind.css'), 'utf8');
  assert.ok(
    cssSrc.includes(".learner-tabs-row[data-has-folder-tabs='false']"),
    'Desktop header utility cluster must stay right-aligned when folder tabs are omitted',
  );
  assert.ok(
    cssSrc.includes('flex: 0 1 auto;') && cssSrc.includes('overscroll-behavior: contain;'),
    'Middle rail nav capsule must shrink and scroll internally on short desktop viewports without clipping bottom capsules',
  );
  assert.equal(
    cssSrc.includes('--learner-highlight-accent: #78350f;'),
    false,
    'Dark mode --learner-highlight-accent must not use low-contrast dark brown #78350f',
  );
  assert.ok(
    cssSrc.includes('--learner-highlight-accent: #fde047;'),
    'Dark mode --learner-highlight-accent must use high-contrast gold #fde047 for WCAG AA compliance',
  );

  const shellSrc = readFileSync(resolve(srcRoot, 'components/shell/learner-shell.tsx'), 'utf8');
  assert.ok(
    shellSrc.includes('const [focusAiOpen, setFocusAiOpen] = useState(false);'),
    'LearnerShell must isolate ephemeral Focus Mode AI popup state from dashboard preference',
  );
  assert.ok(
    shellSrc.includes('md:grid-rows-[minmax(0,1fr)]'),
    'Desktop shell grid must bound row height so short viewports never clip bottom sidebar capsules',
  );
  assert.ok(
    shellSrc.includes('if (event.detail > 0)'),
    'Keyboard Enter activation (event.detail === 0) must not latch data-collapsed-after-click',
  );
  assert.ok(
    shellSrc.includes('onFocus={() => setCollapsedNavTarget(null)}'),
    'Keyboard focus returning to rail nav must clear collapsed-after-click latch',
  );
  assert.ok(
    shellSrc.includes('data-testid="learner-focus-return"'),
    'Standalone focus shell must expose an accessible Return link',
  );

  // Guard against awkward Vietnamese calques ("nói đuổi" / "đọc đuổi") in learner Video & Shadowing UI
  for (const relPath of [
    'components/shell/learner-shell-nav.ts',
    'components/shell/learner-shell.tsx',
    'lib/video-shadowing-utils.ts',
    'student-practice-studios.tsx',
    'student-study-hub.tsx',
    'student.tsx',
    'video-shadowing-studio.tsx',
  ]) {
    const fileContent = readFileSync(resolve(srcRoot, relPath), 'utf8');
    assert.equal(
      /nói đuổi|đọc đuổi/i.test(fileContent),
      false,
      `${relPath} must use Shadowing rather than "nói đuổi"/"đọc đuổi"`,
    );
  }
});
