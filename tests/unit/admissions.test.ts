import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admissionInput,
  decisionInput,
  verifyEmailInput,
} from '../../apps/api/src/modules/admissions/admissions.schemas';

const student = {
  kind: 'student',
  display_name: '  Nguyễn Minh  ',
  email: ' Minh@Example.invalid ',
  motivation: 'Giao tiếp trong cuộc họp',
  availability: 'Tối thứ Ba',
  consent: true,
};
test('admission requires contact consent and prevents applicants choosing account privileges', () => {
  const parsed = admissionInput.parse(student);
  assert.equal(parsed.display_name, 'Nguyễn Minh');
  assert.equal(parsed.email, 'minh@example.invalid');
  const minimalStudent = {
    kind: 'student',
    display_name: 'Nguyễn Minh',
    email: 'minh@example.invalid',
    consent: true,
  };
  assert.equal(admissionInput.safeParse(minimalStudent).success, true);
  assert.equal(admissionInput.safeParse({ ...student, consent: false }).success, false);
  assert.equal(admissionInput.safeParse({ ...student, roles: ['admin'] }).success, false);
  assert.equal(admissionInput.safeParse({ ...student, status: 'accepted' }).success, false);
  assert.equal(admissionInput.safeParse({ ...student, motivation: '  ' }).success, false);
});
test('tutor application needs qualifications and accepts only optional HTTPS evidence links', () => {
  assert.equal(admissionInput.safeParse({ ...student, kind: 'tutor' }).success, false);
  const tutor = { ...student, kind: 'tutor', specialties: 'Giao tiếp', experience_years: 0 };
  assert.equal(admissionInput.safeParse(tutor).success, true);
  assert.equal(admissionInput.safeParse({ ...tutor, motivation: undefined }).success, false);
  assert.equal(admissionInput.safeParse({ ...tutor, availability: undefined }).success, false);
  for (const profile_url of [
    'javascript:alert(1)',
    'http://example.invalid',
    'https://secret@example.invalid',
  ])
    assert.equal(admissionInput.safeParse({ ...tutor, profile_url }).success, false);
  assert.equal(admissionInput.safeParse({ ...tutor, experience_years: -1 }).success, false);
  assert.equal(
    admissionInput.safeParse({ ...tutor, profile_url: 'https://example.invalid/profile' }).success,
    true,
  );
});
test('review needs a version and reason; only acceptance carries a temporary password', () => {
  assert.equal(
    decisionInput.safeParse({ status: 'accepted', version: 1, note: 'Đã xác minh' }).success,
    false,
  );
  assert.equal(
    decisionInput.safeParse({
      status: 'accepted',
      version: 1,
      note: 'Đã xác minh',
      temporary_password: 'short',
    }).success,
    false,
  );
  assert.equal(
    decisionInput.safeParse({ status: 'rejected', version: 1, note: '  ' }).success,
    false,
  );
  assert.equal(
    decisionInput.safeParse({
      status: 'needs_information',
      version: 1,
      note: 'Bổ sung kinh nghiệm',
    }).success,
    true,
  );
});

test('student applications can set a password and staff can approve with a verified email', () => {
  const chosenPassword = 'Signup policy fixture password';
  assert.equal(admissionInput.safeParse({ ...student, password: chosenPassword }).success, true);
  assert.equal(admissionInput.safeParse({ ...student, password: 'short' }).success, false);
  assert.equal(
    decisionInput.safeParse({
      status: 'accepted',
      version: 1,
      note: 'Đã xác minh',
      email_verified: true,
    }).success,
    true,
  );
});

test('verifyEmailInput accepts a signed verification token without password and rejects password', () => {
  const token = '00000000-0000-4000-8000-000000000001.' + 'a'.repeat(64);
  assert.equal(verifyEmailInput.safeParse({ token }).success, true);
  assert.equal(
    verifyEmailInput.safeParse({ token, password: 'Signup policy fixture password' }).success,
    false,
  );
  assert.equal(verifyEmailInput.safeParse({ token: 'bad-token' }).success, false);
});
