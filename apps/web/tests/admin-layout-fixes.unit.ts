import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', shortCircuit: true, source: '' };
    }
    return nextLoad(url, context);
  },
});

import type { Enrollment, User } from '../src/api';
import * as adminNav from '../src/admin/admin-nav';
import { AdminSelect } from '../src/admin/admin-select';
import { tabsListVariants } from '../src/admin/ui/tabs';

const { Assessments } = await import('../src/assessments');
const { LearningHistory } = await import('../src/learning-history');
const { LearningProgress } = await import('../src/learning-progress');
const { TeacherAvailability } = await import('../src/teacher-availability');

function webSrcPath(...segments: string[]): string {
  const candidate = path.join(process.cwd(), 'apps', 'web', 'src', ...segments);
  return existsSync(candidate) ? candidate : path.join(process.cwd(), 'src', ...segments);
}

function makeUser(): User {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'admin@example.invalid',
    display_name: 'Admin Kiểm thử',
    roles: ['admin'],
    permissions: ['academics.view', 'academics.manage', 'scheduling.view', 'scheduling.manage'],
    admin_roles: [],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-10-01T00:00:00.000Z',
  };
}

function makeEnrollment(): Enrollment {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    student_id: '33333333-3333-4333-8333-333333333333',
    mentor_id: '44444444-4444-4444-8444-444444444444',
    course_id: '55555555-5555-4555-8555-555555555555',
    course_title_snapshot: 'IELTS Core 1-1',
    package_units_snapshot: 20,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    status: 'active',
    version: 1,
    created_at: '2026-10-01T00:00:00.000Z',
    student_display_name: 'Nguyễn Minh An',
  };
}

test('BUG-09: admin-nav maps /admin/tien-bo and /admin/lich-su to academics-detail, not enrollments', () => {
  const enrollments = adminNav.ADMIN_NAV_ITEMS.find((item) => item.id === 'enrollments');
  const academicsDetail = adminNav.ADMIN_NAV_ITEMS.find((item) => item.id === 'academics-detail');
  assert.ok(enrollments && academicsDetail);

  assert.equal(adminNav.isNavItemActive(academicsDetail, '/admin/tien-bo'), true);
  assert.equal(adminNav.isNavItemActive(academicsDetail, '/admin/lich-su'), true);
  assert.equal(adminNav.isNavItemActive(enrollments, '/admin/tien-bo'), false);
  assert.equal(adminNav.isNavItemActive(enrollments, '/admin/lich-su'), false);

  assert.equal(adminNav.resolveActiveAdminNavId('/admin/tien-bo'), 'academics-detail');
  assert.equal(adminNav.resolveActiveAdminNavId('/admin/lich-su'), 'academics-detail');
  assert.equal(adminNav.resolveActiveAdminNavId('/admin/lo-trinh'), 'academics-detail');
  assert.equal(adminNav.resolveActiveAdminNavId('/admin/danh-gia'), 'academics-detail');
  assert.equal(adminNav.resolveActiveAdminNavId('/admin/bai-tap'), 'academics-detail');
  assert.equal(adminNav.resolveActiveAdminNavId('/admin/ho-so'), 'enrollments');
});

test('BUG-09: Assessments, LearningHistory, and LearningProgress omit Nội dung hồ sơ học when hideLinks is true', () => {
  const enrollment = makeEnrollment();
  const user = makeUser();

  const assessmentsDefault = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/admin/danh-gia'] },
      createElement(Assessments, { enrollment, user, role: 'admin' }),
    ),
  );
  assert.match(assessmentsDefault, /Nội dung hồ sơ học/);

  const assessmentsHidden = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/admin/danh-gia'] },
      createElement(Assessments, { enrollment, user, role: 'admin', hideLinks: true }),
    ),
  );
  assert.doesNotMatch(assessmentsHidden, /Nội dung hồ sơ học/);

  const historyDefault = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/admin/lich-su'] },
      createElement(LearningHistory, { enrollment, role: 'admin' }),
    ),
  );
  assert.match(historyDefault, /Nội dung hồ sơ học/);

  const historyHidden = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/admin/lich-su'] },
      createElement(LearningHistory, { enrollment, role: 'admin', hideLinks: true }),
    ),
  );
  assert.doesNotMatch(historyHidden, /Nội dung hồ sơ học/);

  const progressDefault = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/admin/tien-bo'] },
      createElement(LearningProgress, { enrollment, role: 'admin' }),
    ),
  );
  assert.match(progressDefault, /Nội dung hồ sơ học/);

  const progressHidden = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/admin/tien-bo'] },
      createElement(LearningProgress, { enrollment, role: 'admin', hideLinks: true }),
    ),
  );
  assert.doesNotMatch(progressHidden, /Nội dung hồ sơ học/);

  const academicsSrc = readFileSync(webSrcPath('admin-academics.tsx'), 'utf8');
  assert.match(academicsSrc, /<Assessments[^>]*hideLinks/);
  const adminSrc = readFileSync(webSrcPath('admin.tsx'), 'utf8');
  assert.match(adminSrc, /<LearningHistory[^>]*hideLinks/);
  assert.match(adminSrc, /<LearningProgress[^>]*hideLinks/);
});

test('BUG-17: TeacherAvailability renders h2 instead of h1 when embedded is true', () => {
  const standaloneHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/teacher/gio-ranh'] },
      createElement(TeacherAvailability, { teacherId: 'teacher-1' }),
    ),
  );
  assert.match(standaloneHtml, /<h1\b[^>]*>Giờ rảnh<\/h1>/);

  const embeddedHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ['/admin/gio-ranh'] },
      createElement(TeacherAvailability, {
        teacherId: 'teacher-1',
        teacherName: 'Cô Lan',
        scheduleHref: '/admin/lich-hoc',
        lessonDetailBase: '/admin/buoi-hoc',
        embedded: true,
      }),
    ),
  );
  assert.doesNotMatch(embeddedHtml, /<h1\b/);
  assert.match(embeddedHtml, /<h2\b[^>]*>Giờ rảnh<\/h2>/);

  const adminScheduleSrc = readFileSync(webSrcPath('admin-schedule.tsx'), 'utf8');
  assert.match(adminScheduleSrc, /<TeacherAvailability[\s\S]*?\bembedded\b/);
});

test('BUG-08: tabsListVariants uses min-h-9 and h-auto instead of fixed horizontal h-9', () => {
  const classes = tabsListVariants({ variant: 'default' });
  assert.ok(classes.includes('group-data-[orientation=horizontal]/tabs:min-h-9'));
  assert.ok(classes.includes('group-data-[orientation=horizontal]/tabs:h-auto'));
  assert.equal(classes.includes('group-data-[orientation=horizontal]/tabs:h-9'), false);
});

test('BUG-03: admin-payroll-card form uses responsive grid with min-w-0 on wrappers and inputs', () => {
  const src = readFileSync(webSrcPath('admin', 'payments', 'admin-payroll-card.tsx'), 'utf8');
  assert.match(
    src,
    /grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-\[minmax\(0,1\.2fr\)_minmax\(0,1fr\)_minmax\(0,1fr\)_auto\] sm:items-end/,
  );
  const formMatch = src.match(/<form[\s\S]*?onSubmit=\{handleGenerateDraft\}[\s\S]*?<\/form>/);
  assert.ok(formMatch, 'Expected payroll draft form');
  const formBlock = formMatch[0];
  const minW0Wrappers = formBlock.match(/className="flex min-w-0 flex-col gap-1\.5"/g) ?? [];
  assert.equal(minW0Wrappers.length, 3);
  const minW0Inputs = formBlock.match(/<TextInput[\s\S]*?className="min-w-0"/g) ?? [];
  assert.equal(minW0Inputs.length, 3);
});

test('BUG-10: admin tables/grids unify tracks, prevent fee overflow, and keep action columns visible', () => {
  const accountsSrc = readFileSync(webSrcPath('accounts.tsx'), 'utf8');
  assert.doesNotMatch(accountsSrc, /_auto_auto/);
  assert.match(accountsSrc, /const ACCOUNTS_GRID_COLS\s*=/);

  const coursesSrc = readFileSync(webSrcPath('courses.tsx'), 'utf8');
  assert.match(coursesSrc, /const COURSES_GRID_COLS\s*=/);
  assert.match(coursesSrc, /whitespace-nowrap[^>]*>\s*\{vnd\.format\(course\.price_vnd\)\}/);
  assert.match(coursesSrc, /flex min-w-0 flex-wrap items-center gap-/);

  const workQueueSrc = readFileSync(webSrcPath('admin', 'dashboard-work-queue.tsx'), 'utf8');
  assert.doesNotMatch(workQueueSrc, /<TableCell className="p-4\b/);
  assert.match(workQueueSrc, /whitespace-normal/);

  const outboxSrc = readFileSync(webSrcPath('admin', 'admin-email-outbox.tsx'), 'utf8');
  assert.match(outboxSrc, /hidden\b[^"]*\b[a-z0-9]+:table-cell/);

  const auditSrc = readFileSync(webSrcPath('admin-audit.tsx'), 'utf8');
  assert.match(auditSrc, /hidden\b[^"]*\b[a-z0-9]+:table-cell/);
});

test('BUG-11b: AdminSelect uses min-h-9 + truncate without fixed h-9 and admin-substitutes label has nowrap', () => {
  const html = renderToStaticMarkup(
    createElement(
      AdminSelect,
      { 'aria-label': 'Chọn' },
      createElement('option', { value: 'a' }, 'A'),
    ),
  );
  const classMatch = html.match(/class="([^"]+)"/);
  const classList = classMatch?.[1];
  assert.ok(classList, 'Expected class attribute on AdminSelect');
  const tokens = classList.split(/\s+/);
  assert.ok(tokens.includes('min-h-9'), `Expected min-h-9 in ${classList}`);
  assert.ok(tokens.includes('truncate'), `Expected truncate in ${classList}`);
  assert.equal(tokens.includes('h-9'), false, `Did not expect fixed h-9 in ${classList}`);

  const substitutesSrc = readFileSync(webSrcPath('admin', 'admin-substitutes.tsx'), 'utf8');
  assert.match(
    substitutesSrc,
    /htmlFor="admin-substitute-status-filter"[\s\S]*?className="[^"]*shrink-0[^"]*whitespace-nowrap/,
  );
});

test('BUG-18b: admin-shell left topbar wrapper uses flex-1 min-w-0 and allows intermediate breadcrumb truncation', () => {
  const shellSrc = readFileSync(webSrcPath('admin', 'admin-shell.tsx'), 'utf8');
  assert.match(shellSrc, /<div className="flex min-w-0 flex-1 items-center gap-2">/);
  assert.match(shellSrc, /<Breadcrumb className="min-w-0 flex-1">/);
  assert.match(shellSrc, /max-w-\[140px\] truncate/);
});

test('BUG-20: admin-roles uses md:grid-cols-[minmax(240px,290px)_minmax(0,1fr)] instead of lg:grid-cols-12', () => {
  const rolesSrc = readFileSync(webSrcPath('admin', 'admin-roles.tsx'), 'utf8');
  assert.doesNotMatch(rolesSrc, /\blg:grid-cols-12\b/);
  assert.match(rolesSrc, /md:grid-cols-\[minmax\(240px,290px\)_minmax\(0,1fr\)\]/);
});

test('PR-46: admin-email-outbox provides native title tooltips on truncated and clamped cells', () => {
  const outboxSrc = readFileSync(webSrcPath('admin', 'admin-email-outbox.tsx'), 'utf8');
  assert.match(outboxSrc, /title=\{item\.to_email\}/);
  assert.match(outboxSrc, /title=\{item\.template_key\}/);
  assert.match(outboxSrc, /title=\{item\.subject\}/);
});
