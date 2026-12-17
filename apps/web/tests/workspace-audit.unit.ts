import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clearSessionToken } from '../src/api';
import { invalidateScheduleLimitsCache, loadScheduleLimits } from '../src/availability-data';
import { invalidateTeachersCache, loadTeachers } from '../src/enrollments';
import { sanitizeAudioMimeType } from '../src/practice-listening';
import {
  EnrollmentStatusBadge,
  PaymentStatusBadge,
  enrollmentStatusLabels,
  paymentStatusLabels,
} from '../src/status-badges';

test('sanitizeAudioMimeType allows safe audio MIME types and rejects active/unknown types', () => {
  assert.equal(sanitizeAudioMimeType('audio/mpeg'), 'audio/mpeg');
  assert.equal(sanitizeAudioMimeType('AUDIO/WEBM; codecs=opus'), 'audio/webm');
  assert.equal(sanitizeAudioMimeType('audio/wav'), 'audio/wav');
  for (const unsafe of [
    '',
    'text/html',
    'image/svg+xml',
    'application/javascript',
    'application/octet-stream',
    'video/mp4',
  ]) {
    assert.throws(() => sanitizeAudioMimeType(unsafe), /không được hỗ trợ/);
  }
});

test('EnrollmentStatusBadge and PaymentStatusBadge render labels, icons, and status classes', () => {
  for (const status of ['active', 'paused', 'closed'] as const) {
    const html = renderToStaticMarkup(createElement(EnrollmentStatusBadge, { status }));
    assert.ok(html.includes(enrollmentStatusLabels[status]), `Expected label for ${status}`);
    assert.ok(html.includes('<svg'), `Expected icon for ${status}`);
    assert.ok(html.includes('pill'), `Expected .pill class for ${status}`);
    if (status === 'active') assert.ok(html.includes('positive'));
  }

  for (const status of ['pending', 'confirmed', 'voided'] as const) {
    const html = renderToStaticMarkup(createElement(PaymentStatusBadge, { status }));
    assert.ok(html.includes(paymentStatusLabels[status]), `Expected label for ${status}`);
    assert.ok(html.includes('<svg'), `Expected icon for ${status}`);
    assert.ok(html.includes('pill'), `Expected .pill class for ${status}`);
    if (status === 'confirmed') assert.ok(html.includes('positive'));
    if (status === 'pending') assert.ok(html.includes('pending'));
  }
});

test('loadTeachers and loadScheduleLimits deduplicate concurrent calls, respect invalidation, and isolate sessions', async (t) => {
  clearSessionToken();
  let teacherCalls = 0;
  let limitCalls = 0;
  let releasePendingTeachers: (() => void) | undefined;

  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input.startsWith('/api/v1/teachers')) {
      teacherCalls += 1;
      const callNum = teacherCalls;
      if (callNum === 3) {
        await new Promise<void>((resolve, reject) => {
          releasePendingTeachers = resolve;
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: `t-${callNum}`,
              display_name: `Teacher ${callNum}`,
              timezone: 'Asia/Ho_Chi_Minh',
              bio: null,
            },
          ],
          next_cursor: null,
        }),
        { status: 200 },
      );
    }
    if (input === '/api/v1/scheduling/limits') {
      limitCalls += 1;
      return new Response(
        JSON.stringify({ min_availability_ms: 1_800_000, max_range_ms: 2_592_000_000 }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    // Concurrent deduplication
    const [a, b] = await Promise.all([
      loadTeachers(new AbortController().signal),
      loadTeachers(new AbortController().signal),
    ]);
    assert.equal(teacherCalls, 1);
    assert.equal(a[0]?.id, 't-1');
    assert.equal(b[0]?.id, 't-1');

    // Cache hit within TTL
    const c = await loadTeachers(new AbortController().signal);
    assert.equal(teacherCalls, 1);
    assert.equal(c[0]?.id, 't-1');

    // Explicit invalidation forces fresh fetch
    invalidateTeachersCache();
    const d = await loadTeachers(new AbortController().signal);
    assert.equal(teacherCalls, 2);
    assert.equal(d[0]?.id, 't-2');

    // Session clear during in-flight request aborts stale promise and prevents cross-session cache leak
    invalidateTeachersCache();
    const inFlight = loadTeachers(new AbortController().signal);
    await new Promise((r) => setTimeout(r, 0));
    clearSessionToken();
    releasePendingTeachers?.();
    await assert.rejects(
      inFlight,
      (err: unknown) => err instanceof Error && err.name === 'AbortError',
    );
    const afterLogout = await loadTeachers(new AbortController().signal);
    assert.equal(teacherCalls, 4);
    assert.equal(afterLogout[0]?.id, 't-4');

    // loadScheduleLimits deduplicates and caches cleanly
    const [l1, l2] = await Promise.all([
      loadScheduleLimits(new AbortController().signal),
      loadScheduleLimits(new AbortController().signal),
    ]);
    assert.equal(limitCalls, 1);
    assert.equal(l1.max_range_ms, 2_592_000_000);
    assert.equal(l2.max_range_ms, 2_592_000_000);
    invalidateScheduleLimitsCache();
    await loadScheduleLimits(new AbortController().signal);
    assert.equal(limitCalls, 2);
  } finally {
    clearSessionToken();
  }
});

test('target="_blank" anchors use aria-describedby instead of inline sr-only text that mutates accessible names', () => {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'src');
  const srcDir = existsSync(candidate) ? candidate : path.join(process.cwd(), 'src');
  function collectTsxFiles(dir: string): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) found.push(...collectTsxFiles(fullPath));
      else if (entry.name.endsWith('.tsx')) found.push(fullPath);
    }
    return found;
  }

  let blankCount = 0;
  for (const file of collectTsxFiles(srcDir)) {
    const content = readFileSync(file, 'utf8');
    assert.equal(
      content.includes('(mở trong tab mới)'),
      false,
      `${path.relative(srcDir, file)} should announce new tab via aria-describedby, not inline sr-only inside <a>`,
    );
    const anchorTagPattern = /<a(?=\s)(?:[^>"'{}]|"[^"]*"|'[^']*'|{(?:[^{}]|{[^{}]*})*})*>/g;
    for (const match of content.matchAll(anchorTagPattern)) {
      const tag = match[0];
      if (!/\btarget\s*=\s*["']_blank["']/.test(tag)) continue;
      blankCount += 1;
      assert.match(
        tag,
        /\baria-describedby\s*=/,
        `${path.relative(srcDir, file)} has target="_blank" without aria-describedby new-tab hint`,
      );
    }
  }
  assert.ok(blankCount >= 7, `Expected at least 7 target="_blank" anchors, saw ${blankCount}`);
});

test('tailwind.css :root defines safe fallbacks for every CSS custom property referenced in @theme inline', () => {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'src', 'tailwind.css');
  const cssPath = existsSync(candidate)
    ? candidate
    : path.join(process.cwd(), 'src', 'tailwind.css');
  const css = readFileSync(cssPath, 'utf8');
  const rootMatch = css.match(/:root\s*\{([\s\S]*?)\}/);
  const themeMatch = css.match(/@theme\s+inline\s*\{([\s\S]*?)\}/);
  const rootBody = rootMatch?.[1];
  const themeBody = themeMatch?.[1];
  assert.ok(rootBody, 'Expected :root block in tailwind.css');
  assert.ok(themeBody, 'Expected @theme inline block in tailwind.css');
  const rootVars = new Set(Array.from(rootBody.matchAll(/(--[a-z0-9-]+)\s*:/gi), (m) => m[1]));
  const referenced = Array.from(themeBody.matchAll(/var\((--[a-z0-9-]+)/gi), (m) => m[1]);
  assert.ok(referenced.length >= 20, 'Expected @theme inline var() mappings');
  for (const name of referenced) {
    assert.ok(name && rootVars.has(name), `Missing :root fallback for @theme inline token ${name}`);
  }
});

test('in-scope workspace TSX files do not use space-x-* or space-y-* utilities', () => {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'src');
  const srcDir = existsSync(candidate) ? candidate : path.join(process.cwd(), 'src');
  const frozen = /^(?:landing|learning-roadmap|registration|auth-page|motion-settings)/;
  function collectTsxFiles(dir: string): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) found.push(...collectTsxFiles(fullPath));
      else if (entry.name.endsWith('.tsx')) found.push(fullPath);
    }
    return found;
  }
  const violations: string[] = [];
  for (const file of collectTsxFiles(srcDir)) {
    const rel = path.relative(srcDir, file).replace(/\\/g, '/');
    if (frozen.test(rel)) continue;
    const content = readFileSync(file, 'utf8');
    if (/\bspace-[xy]-/.test(content)) violations.push(rel);
  }
  assert.deepEqual(violations, []);
});

test('in-scope workspace Button icons use data-icon without redundant size props and headings/strongs never stack bare SVGs', () => {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'src');
  const srcDir = existsSync(candidate) ? candidate : path.join(process.cwd(), 'src');
  const frozen = /^(?:landing|learning-roadmap|registration|auth-page|motion-settings)/;
  function collectTsxFiles(dir: string): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) found.push(...collectTsxFiles(fullPath));
      else if (entry.name.endsWith('.tsx')) found.push(fullPath);
    }
    return found;
  }

  let dataIconCount = 0;
  const violations: string[] = [];
  for (const file of collectTsxFiles(srcDir)) {
    const rel = path.relative(srcDir, file).replace(/\\/g, '/');
    if (frozen.test(rel)) continue;
    const content = readFileSync(file, 'utf8');

    for (const match of content.matchAll(/<Button\b[\s\S]*?<\/Button>/g)) {
      const block = match[0];
      const isIconOnly = /\bsize\s*=\s*["']icon(?:-[a-z]+)?["']/.test(block);
      for (const iconMatch of block.matchAll(/<Icon[A-Z][A-Za-z0-9]*\b[\s\S]*?\/>/g)) {
        const iconTag = iconMatch[0];
        if (/\bsize\s*=/.test(iconTag)) {
          violations.push(
            `${rel}: Button icon should not set size= prop (${iconTag.slice(0, 60)})`,
          );
        }
        const hasDataIcon = /\bdata-icon\s*=\s*["']inline-(?:start|end)["']/.test(iconTag);
        if (!isIconOnly && !hasDataIcon) {
          violations.push(`${rel}: Button icon missing data-icon (${iconTag.slice(0, 60)})`);
        }
        if (isIconOnly && hasDataIcon) {
          violations.push(
            `${rel}: icon-only Button should not set data-icon (${iconTag.slice(0, 60)})`,
          );
        }
        if (hasDataIcon) dataIconCount += 1;
      }
    }

    if (/<(?:h[1-6]|strong)>\s*<Icon[A-Z]/.test(content)) {
      violations.push(
        `${rel}: bare <h1-6>/<strong> with <Icon*> stacks vertically under Tailwind v4 Preflight`,
      );
    }
  }

  assert.deepEqual(violations, []);
  assert.ok(dataIconCount >= 80, `Expected >= 80 Button data-icon usages, saw ${dataIconCount}`);
});

export const ANTI_SLOP_STUDENT_FILES: readonly string[] = [
  'first-conversation.tsx',
  'components/ai-typewriter-utils.ts',
  'pce/student-roadmap-view.tsx',
  'assessment/deep-results-view.tsx',
  'components/shell/learner-shell.tsx',
  'components/shell/learner-fleet-aside.tsx',
  'components/shell/learner-guided-tour.tsx',
  'components/shell/learner-coach-engine.ts',
  'copy.ts',
  'student.tsx',
  'learner-progress.tsx',
  'learner-roadmap.tsx',
  'ai-practice.tsx',
  'student-study-hub.tsx',
  'student-practice-studios.tsx',
  'trial-lesson.tsx',
  'public-catalog.tsx',
  'exams/student-exams-hub.tsx',
  'exams/exam-generator-page.tsx',
  'exams/exam-runner.tsx',
  'quick-check.tsx',
  'assessment/ai-assessment-workspace.tsx',
  'assessment/ai-results-view.tsx',
];

export const FORBIDDEN_AI_SLOP_PHRASES: readonly string[] = [
  'độc nhất',
  'AI tự sinh',
  'Không trùng đề',
  'văn bản nguyên bản',
  'Phân tích AI cá nhân hóa',
  'Đề xuất cá nhân hóa',
  'Khung lộ trình cá nhân hóa',
  'Giáo trình cá nhân hóa',
  'Sẵn sàng tạo đề cá nhân hóa',
  'Lộ trình cá nhân hóa',
  'Alex · Gia sư AI',
  'Chào bạn, mình là Alex',
  'Kỹ năng bứt phá',
  'tự động lồng ghép',
  'Đề được tạo bởi Alex AI',
  'Alex chữa đề này',
  'chống trùng lặp',
  'tầng CEFR',
  'Trung cao cấp độc lập',
];

test('student-facing UI files contain zero forbidden AI writing slop phrases or raw evaluation.model leaks', () => {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'src');
  const srcDir = existsSync(candidate) ? candidate : path.join(process.cwd(), 'src');
  const violations: string[] = [];

  for (const rel of ANTI_SLOP_STUDENT_FILES) {
    const fullPath = path.join(srcDir, rel);
    assert.ok(existsSync(fullPath), `Expected student UI file to exist: ${rel}`);
    const content = readFileSync(fullPath, 'utf8');
    const lowered = content.toLocaleLowerCase('vi');

    for (const phrase of FORBIDDEN_AI_SLOP_PHRASES) {
      if (lowered.includes(phrase.toLocaleLowerCase('vi'))) {
        violations.push(`${rel}: forbidden phrase "${phrase}"`);
      }
    }
    if (/\bevaluation\.model\b/.test(content)) {
      violations.push(`${rel}: leaks raw evaluation.model onto student UI`);
    }
  }

  assert.deepEqual(violations, []);
});
