import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const webSrc = path.resolve(import.meta.dirname, '..', 'src');

test('enrollments empty state keeps exact student message and attaches /student/khoa-hoc CTA only for student scope', () => {
  const src = readFileSync(path.join(webSrc, 'enrollments.tsx'), 'utf8');

  assert.match(
    src,
    /Bạn chưa có hồ sơ học\. Liên hệ quản trị để xác nhận gói học và giáo viên phụ trách\./,
  );
  assert.match(
    src,
    /<Empty[\s\S]*?action=\{[\s\S]*?scope\.startsWith\('student:'\)\s*\?[\s\S]*?to="\/student\/khoa-hoc"[\s\S]*?:\s*undefined[\s\S]*?\}/,
  );
  assert.match(src, /Khám phá & đăng ký khóa học/);
});

test('learner desktop rail includes /student/khoa-hoc while keeping mobile dock at 7 items', () => {
  const src = readFileSync(path.join(webSrc, 'components', 'shell', 'learner-shell.tsx'), 'utf8');

  const desktopMatch = src.match(/const learnerDesktopNavigation = \[([\s\S]*?)\] as const;/);
  assert.ok(desktopMatch, 'Expected learnerDesktopNavigation definition');
  assert.match(desktopMatch[1] ?? '', /\['\/student\/khoa-hoc',\s*'Khóa học',\s*IconBook2\]/);
  const desktopEntries = (desktopMatch[1] ?? '').match(/\['\/student[^']*'/g) ?? [];
  assert.equal(desktopEntries.length, 9);

  const mobileMatch = src.match(/const learnerMobileNavigation = \[([\s\S]*?)\] as const;/);
  assert.ok(mobileMatch, 'Expected learnerMobileNavigation definition');
  const mobileEntries = (mobileMatch[1] ?? '').match(/\['\/student[^']*'/g) ?? [];
  assert.equal(mobileEntries.length, 7);
});
