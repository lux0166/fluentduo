import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = new URL('../src/' + specifier.slice(2), import.meta.url).href;
      return nextResolve(target, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', shortCircuit: true, source: '' };
    }
    return nextLoad(url, context);
  },
});

const { NativeSelect } = await import('../src/components/ui/native-select');

const webSrcDir = path.resolve(import.meta.dirname, '..', 'src');
const stylesCss = readFileSync(path.join(webSrcDir, 'styles.css'), 'utf8');
const teacherWorkspaceCss = readFileSync(path.join(webSrcDir, 'teacher-workspace.css'), 'utf8');

function extractRuleBlock(css: string, selectorPrefix: string): string | null {
  const escaped = selectorPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(css);
  if (!match) return null;
  const openBrace = match.index + match[0].length - 1;
  let depth = 1;
  let i = openBrace + 1;
  while (i < css.length && depth > 0) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') depth -= 1;
    i += 1;
  }
  return css.slice(openBrace + 1, i - 1);
}

test('BUG-11a: NativeSelect renders appearance-none, truncate, pr-9 and single chevron', () => {
  const html = renderToStaticMarkup(
    createElement(
      NativeSelect,
      { 'aria-label': 'Chọn khóa học' },
      createElement('option', { value: 'all' }, '[QA] Tiếng Anh Giao Tiếp 1-1 Nâng Cao'),
    ),
  );

  const selectMatch = /<select\b([^>]*)>/.exec(html);
  assert.ok(selectMatch, 'Expected <select> element in NativeSelect output');
  const attrs = selectMatch[1] ?? '';
  assert.match(attrs, /data-slot="native-select"/);

  const classMatch = /class="([^"]*)"/.exec(attrs);
  assert.ok(classMatch, 'Expected class attribute on <select>');
  const classes = new Set((classMatch[1] ?? '').split(/\s+/).filter(Boolean));
  assert.ok(classes.has('appearance-none'), 'NativeSelect must include appearance-none');
  assert.ok(
    classes.has('truncate'),
    'NativeSelect must include truncate to avoid chevron collision',
  );
  assert.ok(classes.has('pr-9'), 'NativeSelect must include pr-9 to reserve space for chevron');

  const svgCount = (html.match(/<svg\b/g) ?? []).length;
  assert.equal(svgCount, 1, 'NativeSelect should render exactly one IconChevronDown svg');
});

test("BUG-11a: styles.css overrides base select for [data-slot='native-select'] globally", () => {
  const globalRuleMatch = /(?:^|\n)\s*\[data-slot='native-select'\]\s*\{([^}]*)\}/.exec(stylesCss);
  assert.ok(
    globalRuleMatch,
    "Expected global [data-slot='native-select'] rule in styles.css (not gated by [data-workspace-shell])",
  );
  const block = globalRuleMatch[1] ?? '';
  assert.match(block, /-webkit-appearance:\s*none\s*;/);
  assert.match(block, /(?:^|[\s;])appearance:\s*none\s*;/);
  assert.match(block, /background-image:\s*none\s*;/);
  assert.match(block, /min-height:\s*0\s*;/);
  assert.match(block, /padding-right:\s*2\.25rem\s*;/);
});

test('BUG-19a: teacher-sidebar prevents horizontal overflow on long course titles', () => {
  const sidebarBlock = extractRuleBlock(teacherWorkspaceCss, '.teacher-workspace .teacher-sidebar');
  assert.ok(sidebarBlock, 'Expected .teacher-workspace .teacher-sidebar rule');
  assert.match(sidebarBlock, /overflow-y:\s*auto\s*;/);
  assert.match(sidebarBlock, /overflow-x:\s*hidden\s*;/);

  const extraBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-sidebar-extra',
  );
  assert.ok(extraBlock, 'Expected .teacher-workspace .teacher-sidebar-extra rule');
  assert.match(extraBlock, /min-width:\s*0\s*;/);

  const sectionBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-sidebar-section',
  );
  assert.ok(sectionBlock, 'Expected .teacher-workspace .teacher-sidebar-section rule');
  assert.match(sectionBlock, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
  assert.match(sectionBlock, /min-width:\s*0\s*;/);

  const courseListBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-course-list',
  );
  assert.ok(courseListBlock, 'Expected .teacher-workspace .teacher-course-list rule');
  assert.match(courseListBlock, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
  assert.match(courseListBlock, /min-width:\s*0\s*;/);

  const courseItemBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-course-item',
  );
  assert.ok(courseItemBlock, 'Expected .teacher-workspace .teacher-course-item rule');
  assert.match(courseItemBlock, /min-width:\s*0\s*;/);

  const courseNameBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-course-name',
  );
  assert.ok(courseNameBlock, 'Expected .teacher-workspace .teacher-course-name rule');
  assert.match(courseNameBlock, /min-width:\s*0\s*;/);
  assert.match(courseNameBlock, /overflow:\s*hidden\s*;/);
  assert.match(courseNameBlock, /text-overflow:\s*ellipsis\s*;/);
  assert.match(courseNameBlock, /white-space:\s*nowrap\s*;/);

  const courseCountBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-course-count',
  );
  assert.ok(courseCountBlock, 'Expected .teacher-workspace .teacher-course-count rule');
  assert.match(courseCountBlock, /flex:\s*none\s*;/);
});

test('BUG-18a: teacher topbar & breadcrumb allow root to shrink and preserve current page at 864px & 1280px', () => {
  const topbarLeftBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-topbar-left',
  );
  assert.ok(topbarLeftBlock, 'Expected .teacher-workspace .teacher-topbar-left rule');
  assert.match(topbarLeftBlock, /min-width:\s*0\s*;/);

  const breadcrumbBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-breadcrumb',
  );
  assert.ok(breadcrumbBlock, 'Expected .teacher-workspace .teacher-breadcrumb rule');
  assert.match(breadcrumbBlock, /min-width:\s*0\s*;/);

  const rootBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-breadcrumb-root',
  );
  assert.ok(rootBlock, 'Expected .teacher-workspace .teacher-breadcrumb-root rule');
  assert.match(rootBlock, /min-width:\s*0\s*;/);
  assert.match(rootBlock, /overflow:\s*hidden\s*;/);
  assert.match(rootBlock, /text-overflow:\s*ellipsis\s*;/);

  const currentBlock = extractRuleBlock(
    teacherWorkspaceCss,
    '.teacher-workspace .teacher-breadcrumb-current',
  );
  assert.ok(currentBlock, 'Expected .teacher-workspace .teacher-breadcrumb-current rule');
  assert.match(currentBlock, /min-width:\s*0\s*;/);
  assert.match(currentBlock, /overflow:\s*hidden\s*;/);
  assert.match(currentBlock, /text-overflow:\s*ellipsis\s*;/);

  const compactMediaBlock = extractRuleBlock(teacherWorkspaceCss, '@media (max-width: 1100px)');
  assert.ok(
    compactMediaBlock,
    'Expected @media (max-width: 1100px) block to compact topbar at 864px without breaking 1280px',
  );
  assert.match(
    compactMediaBlock,
    /\.teacher-workspace\s+\.teacher-live-clock\s*\{[^}]*display:\s*none\s*;/,
    'Expected secondary .teacher-live-clock pill to hide under 1100px so breadcrumb keeps readable width at 864px',
  );
});
