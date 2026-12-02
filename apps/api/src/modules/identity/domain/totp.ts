import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Encodes raw bytes to unpadded RFC 4648 Base32 uppercase string. */
export function encodeBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

/** Decodes an RFC 4648 Base32 string (ignoring spaces, hyphens, case, and trailing '='). */
export function decodeBase32(input: string): Buffer {
  const cleaned = input
    .replace(/[\s-]+/g, '')
    .replace(/=+$/, '')
    .toUpperCase();
  if (!cleaned) {
    throw new Error('Empty Base32 secret');
  }
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character: ${ch}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Generates a 160-bit Base32 TOTP secret (32 chars). */
export function generateTotpSecret(numBytes = 20): string {
  return encodeBase32(randomBytes(numBytes));
}

/** Builds an otpauth:// URI compatible with Google Authenticator, Authy, and 1Password. */
export function buildOtpAuthUri({
  issuer,
  accountEmail,
  secret,
}: {
  issuer: string;
  accountEmail: string;
  secret: string;
}): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountEmail)}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** Computes an RFC 6238 HMAC-SHA1 TOTP code for the given Unix timestamp (ms). */
export function generateTotpCode(
  secretBase32: string,
  timestampMs: number,
  periodSeconds = 30,
  digits = 6,
): string {
  const key = decodeBase32(secretBase32);
  const counter = BigInt(Math.floor(timestampMs / 1000 / periodSeconds));
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter);

  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

/** Verifies a 6-digit TOTP code within +/- `window` steps (default 1 = +/- 30s) in constant time. */
export function verifyTotpCode(
  secretBase32: string,
  candidateCode: string,
  timestampMs: number,
  window = 1,
  periodSeconds = 30,
  digits = 6,
): boolean {
  const normalized = candidateCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    return false;
  }
  const providedBuf = Buffer.from(normalized, 'utf8');
  let matched = false;
  for (let step = -window; step <= window; step++) {
    const stepTimeMs = timestampMs + step * periodSeconds * 1000;
    const expected = generateTotpCode(secretBase32, stepTimeMs, periodSeconds, digits);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf)) {
      matched = true;
    }
  }
  return matched;
}

/** Generates `count` single-use recovery codes formatted as XXXX-XXXX. */
export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_ALPHABET[(bytes[j] ?? 0) % RECOVERY_ALPHABET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[\s-]+/g, '').toUpperCase();
}

/** Hashes a recovery code with salted scrypt (`scrypt:<saltHex>:<hashHex>`). */
export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(normalized, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/** Verifies a recovery code against a stored salted scrypt hash in constant time. */
export function verifyRecoveryCode(code: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) {
    return false;
  }
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) {
    return false;
  }
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(normalized, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
