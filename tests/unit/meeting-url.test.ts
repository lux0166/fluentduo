import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateMeetingUrl } from '../../apps/api/src/shared/validation/meeting-url';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

const ALLOWED_HOSTS = 'meet.google.com,zoom.us';

test('validateMeetingUrl accepts allowed HTTPS meeting URLs and normalizes href', () => {
  assert.equal(
    validateMeetingUrl('https://meet.google.com/abc-defg-hij', ALLOWED_HOSTS),
    'https://meet.google.com/abc-defg-hij',
  );
  assert.equal(validateMeetingUrl('https://zoom.us/j/123', ALLOWED_HOSTS), 'https://zoom.us/j/123');
  assert.equal(
    validateMeetingUrl('https://MEET.GOOGLE.COM/abc-defg-hij', ' Meet.Google.com , zoom.us '),
    'https://meet.google.com/abc-defg-hij',
  );
});

test('validateMeetingUrl rejects non-HTTPS, unlisted hosts, credentials, ports, and malformed URLs', () => {
  const invalidInputs = [
    'http://meet.google.com/a',
    'https://evil.example/a',
    'https://user:pass@meet.google.com/a',
    'https://meet.google.com:8443/a',
    'not a url',
  ];

  for (const raw of invalidInputs) {
    assert.throws(
      () => validateMeetingUrl(raw, ALLOWED_HOSTS),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.status, 422);
        assert.equal(error.code, 'INVALID_MEETING_URL');
        return true;
      },
      `Expected INVALID_MEETING_URL for ${raw}`,
    );
  }

  assert.throws(
    () => validateMeetingUrl('https://meet.google.com/abc-defg-hij', ''),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.status, 422);
      assert.equal(error.code, 'INVALID_MEETING_URL');
      return true;
    },
  );
});
