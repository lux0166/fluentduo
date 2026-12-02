import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildOtpAuthUri,
  decodeBase32,
  encodeBase32,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  hashRecoveryCode,
  verifyRecoveryCode,
  verifyTotpCode,
} from '../../apps/api/src/modules/identity/domain/totp';
import {
  decryptSecret,
  deriveAiSettingsKey,
  encryptSecret,
} from '../../apps/api/src/modules/ai/domain/secret-box';

test('Base32 encode/decode roundtrips RFC 4648 test vectors and ignores padding/spaces', () => {
  const encoded = encodeBase32(Buffer.from('12345678901234567890', 'ascii'));
  assert.equal(encoded, ['GEZDGNBV', 'GY3TQOJQ', 'GEZDGNBV', 'GY3TQOJQ'].join(''));
  assert.deepEqual(
    decodeBase32('gezd gnbv gy3t qojq gezd gnbv gy3t qojq===='),
    Buffer.from('12345678901234567890', 'ascii'),
  );
  assert.throws(() => decodeBase32('INVALID!189'));
});

test('RFC 6238 SHA-1 TOTP matches official test vectors', () => {
  // RFC 6238 Appendix B (8-digit vectors truncated to last 6 digits for 6-digit TOTP)
  const secretBase32 = encodeBase32(Buffer.from('12345678901234567890', 'ascii'));
  assert.equal(generateTotpCode(secretBase32, 59 * 1000, 30, 8), '94287082');
  assert.equal(generateTotpCode(secretBase32, 59 * 1000, 30, 6), '287082');
  assert.equal(generateTotpCode(secretBase32, 1111111109 * 1000, 30, 8), '07081804');
  assert.equal(generateTotpCode(secretBase32, 1111111109 * 1000, 30, 6), '081804');
  assert.equal(generateTotpCode(secretBase32, 1234567890 * 1000, 30, 8), '89005924');
  assert.equal(generateTotpCode(secretBase32, 1234567890 * 1000, 30, 6), '005924');
});

test('verifyTotpCode enforces +/- 1 step (30s) window and rejects stale/malformed codes', () => {
  const secret = generateTotpSecret();
  assert.equal(secret.length, 32);
  const nowMs = 1_761_300_000_000;
  const prevCode = generateTotpCode(secret, nowMs - 30_000);
  const currentCode = generateTotpCode(secret, nowMs);
  const nextCode = generateTotpCode(secret, nowMs + 30_000);
  const staleCode = generateTotpCode(secret, nowMs - 60_000);
  const futureCode = generateTotpCode(secret, nowMs + 60_000);

  assert.equal(verifyTotpCode(secret, prevCode, nowMs, 1), true);
  assert.equal(verifyTotpCode(secret, currentCode, nowMs, 1), true);
  assert.equal(verifyTotpCode(secret, nextCode, nowMs, 1), true);
  assert.equal(verifyTotpCode(secret, staleCode, nowMs, 1), false);
  assert.equal(verifyTotpCode(secret, futureCode, nowMs, 1), false);
  assert.equal(verifyTotpCode(secret, '12345', nowMs, 1), false);
  assert.equal(verifyTotpCode(secret, 'abcdef', nowMs, 1), false);
});

test('buildOtpAuthUri formats issuer, email, and secret cleanly', () => {
  const sampleSecret = encodeBase32(Buffer.from('12345678901234567890', 'ascii'));
  const uri = buildOtpAuthUri({
    issuer: 'FluentDuo',
    accountEmail: 'admin@example.invalid',
    secret: sampleSecret,
  });
  assert.ok(uri.startsWith('otpauth://totp/FluentDuo:admin%40example.invalid?'));
  const parsed = new URL(uri);
  assert.equal(parsed.searchParams.get('secret'), sampleSecret);
  assert.equal(parsed.searchParams.get('issuer'), 'FluentDuo');
  assert.equal(parsed.searchParams.get('digits'), '6');
  assert.equal(parsed.searchParams.get('period'), '30');
});

test('recovery codes hash with salted scrypt and TOTP secret encrypts via secret-box', () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);

  const hashes = codes.map((c) => hashRecoveryCode(c));
  assert.ok(hashes.every((h) => h.startsWith('scrypt:')));
  const firstCode = codes[0];
  const secondCode = codes[1];
  const firstHash = hashes[0];
  assert.ok(firstCode && secondCode && firstHash);
  assert.equal(verifyRecoveryCode(firstCode, firstHash), true);
  assert.equal(verifyRecoveryCode(firstCode.toLowerCase().replace('-', ''), firstHash), true);
  assert.equal(verifyRecoveryCode(secondCode, firstHash), false);

  const key = deriveAiSettingsKey({
    AI_SETTINGS_ENCRYPTION_KEY: undefined,
    CSRF_SECRET: 'test-csrf-material-'.padEnd(32, 'x'),
  });
  const secret = generateTotpSecret();
  const envelope = encryptSecret(secret, key);
  assert.notEqual(envelope, secret);
  assert.equal(decryptSecret(envelope, key), secret);
});
