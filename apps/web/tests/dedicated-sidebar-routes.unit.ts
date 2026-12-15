import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  LEARNER_DESKTOP_NAV_GROUPS,
  buildLearnerFolderTabs,
  buildMobilePracticeSubNav,
  isLearnerMobileNavItemGroupedActive,
  isLearnerNavItemGroupedActive,
  resolveLegacyPracticeRedirect,
} from '../src/components/shell/learner-shell-nav';
import { detectCoachRouteContext } from '../src/components/shell/learner-coach-engine';

test('LEARNER_DESKTOP_NAV_GROUPS organizes 12 dedicated learner routes into 3 clear groups', () => {
  assert.deepEqual(
    LEARNER_DESKTOP_NAV_GROUPS.map((group) => group.label),
    ['Học 1–1', 'Tự luyện kỹ năng', 'Cá nhân'],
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
      ['/student/tu-luyen', 'Luyện 4 kỹ năng'],
      ['/student/luyen-cau', 'Chép & dịch câu'],
      ['/student/cum-tu', 'Cụm từ thực chiến'],
      ['/student/video', 'Video & Shadowing'],
      ['/student/luyen-noi', 'Luyện nói với AI'],
      ['/student/on-tap', 'Ôn tập & Sổ tay'],
      ['/student/de-thi', 'Thi & Luyện đề'],
    ],
  );

  assert.deepEqual(
    LEARNER_DESKTOP_NAV_GROUPS[2]?.items.map((item) => [item.to, item.label]),
    [['/student/hoc-phi', 'Học phí']],
  );

  const allPaths = LEARNER_DESKTOP_NAV_GROUPS.flatMap((group) => group.items.map((i) => i.to));
  assert.equal(allPaths.length, 12);
  assert.equal(new Set(allPaths).size, 12);
});

test('buildLearnerFolderTabs returns empty array on all 7 dedicated self-study skill routes', () => {
  const dedicatedSkillRoutes = [
    '/student/tu-luyen',
    '/student/luyen-cau',
    '/student/cum-tu',
    '/student/video',
    '/student/luyen-noi',
    '/student/on-tap',
    '/student/de-thi',
    '/student/de-thi/tao-de',
    '/student/de-thi/lam-bai/attempt-123',
  ];

  for (const path of dedicatedSkillRoutes) {
    assert.deepEqual(
      buildLearnerFolderTabs(path, '?ho-so=enr-1'),
      [],
      `Expected no redundant folder tabs on ${path}`,
    );
  }

  // Non-practice routes preserve their top folder tabs
  assert.equal(buildLearnerFolderTabs('/student', '?ho-so=enr-1').length, 4);
  assert.equal(buildLearnerFolderTabs('/student/lich-hoc', '?ho-so=enr-1').length, 4);
});

test('desktop sidebar keeps each skill route independent while mobile bottom dock groups all 7 under /student/tu-luyen', () => {
  const siblingSkillRoutes = [
    '/student/luyen-cau',
    '/student/cum-tu',
    '/student/video',
    '/student/luyen-noi',
    '/student/on-tap',
    '/student/de-thi',
    '/student/de-thi/tao-de',
  ];

  for (const path of siblingSkillRoutes) {
    assert.equal(
      isLearnerNavItemGroupedActive('/student/tu-luyen', path),
      false,
      `Desktop /student/tu-luyen must not steal active state from ${path}`,
    );
    assert.equal(
      isLearnerMobileNavItemGroupedActive('/student/tu-luyen', path),
      true,
      `Mobile bottom dock Tự luyện must stay active on ${path}`,
    );
  }

  assert.equal(isLearnerNavItemGroupedActive('/student/lo-trinh', '/student/nang-luc'), true);
  assert.equal(isLearnerNavItemGroupedActive('/student/lich-hoc', '/student/lop-hoc/abc'), true);
});

test('buildMobilePracticeSubNav exposes all 7 dedicated skill studios with enrollment query on skill routes only', () => {
  const subNav = buildMobilePracticeSubNav('/student/cum-tu', '?ho-so=enr-9');
  assert.ok(subNav);
  assert.equal(subNav.length, 7);
  assert.deepEqual(
    subNav.map((tab) => [tab.to, tab.active]),
    [
      ['/student/tu-luyen?ho-so=enr-9', false],
      ['/student/luyen-cau?ho-so=enr-9', false],
      ['/student/cum-tu?ho-so=enr-9', true],
      ['/student/video?ho-so=enr-9', false],
      ['/student/luyen-noi?ho-so=enr-9', false],
      ['/student/on-tap?ho-so=enr-9', false],
      ['/student/de-thi?ho-so=enr-9', false],
    ],
  );

  const examSubNav = buildMobilePracticeSubNav('/student/de-thi/tao-de', '');
  assert.ok(examSubNav);
  assert.equal(examSubNav[6]?.active, true);
  assert.equal(examSubNav[6]?.to, '/student/de-thi');

  assert.equal(buildMobilePracticeSubNav('/student', ''), null);
  assert.equal(buildMobilePracticeSubNav('/student/lich-hoc', ''), null);
  assert.equal(buildMobilePracticeSubNav('/student/bai-tap', ''), null);
});

test('resolveLegacyPracticeRedirect seamlessly maps legacy ?che-do= and ?muc= deep links while preserving parameters', () => {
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
    resolveLegacyPracticeRedirect(new URLSearchParams('che-do=video')),
    '/student/video',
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

  // Non-legacy 4-skill practice queries stay on /student/tu-luyen
  assert.equal(resolveLegacyPracticeRedirect(new URLSearchParams('')), null);
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&ky-nang=reading')),
    null,
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&phien=sess-1')),
    null,
  );
  assert.equal(
    resolveLegacyPracticeRedirect(new URLSearchParams('ho-so=enr-1&che-do=unknown')),
    null,
  );
});

test('detectCoachRouteContext treats all dedicated skill studio routes as practice context', () => {
  assert.equal(detectCoachRouteContext('/student/tu-luyen'), 'practice');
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

  const shellSrc = readFileSync(resolve(srcRoot, 'components/shell/learner-shell.tsx'), 'utf8');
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

  // Guard against awkward Vietnamese calques ("nói đuổi" / "đọc đuổi") in learner Video & Shadowing UI
  for (const relPath of [
    'components/shell/learner-shell-nav.ts',
    'components/shell/learner-shell.tsx',
    'lib/video-shadowing-utils.ts',
    'student-practice-studios.tsx',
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
