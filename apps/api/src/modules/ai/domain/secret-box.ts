import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { AppConfig } from '../../../shared/config/app-config';

const HKDF_SALT = 'fluentduo-ai-settings-v1';
const HKDF_INFO = 'aes-256-gcm-key';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const ENVELOPE_VERSION = 'v1';

/** Derives the 256-bit AES-GCM key for database-stored AI credentials. */
export function deriveAiSettingsKey(
  env: Pick<AppConfig['env'], 'AI_SETTINGS_ENCRYPTION_KEY' | 'CSRF_SECRET'>,
): Buffer {
  const ikm = env.AI_SETTINGS_ENCRYPTION_KEY ?? env.CSRF_SECRET;
  if (!ikm || ikm.length < 32) {
    throw new Error('AI settings encryption material must be at least 32 characters');
  }
  return Buffer.from(hkdfSync('sha256', ikm, HKDF_SALT, HKDF_INFO, KEY_BYTES));
}

function assertAes256Key(key: Buffer): void {
  if (!Buffer.isBuffer(key) || key.byteLength !== KEY_BYTES) {
    throw new Error('AES-256-GCM key must be 32 bytes');
  }
}

/** Encrypts a secret into a versioned base64url AES-256-GCM envelope. */
export function encryptSecret(plaintext: string, key: Buffer): string {
  assertAes256Key(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENVELOPE_VERSION}:${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

/** Decrypts and authenticates a versioned AES-256-GCM secret envelope. */
export function decryptSecret(envelope: string, key: Buffer): string {
  assertAes256Key(key);
  const parts = envelope.split(':');
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) {
    throw new Error('Unsupported AI secret envelope format');
  }
  const [, ivB64, tagB64, cipherB64] = parts;
  if (!ivB64 || !tagB64 || !cipherB64) {
    throw new Error('Malformed AI secret envelope');
  }
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(cipherB64, 'base64url');
  if (
    iv.byteLength !== IV_BYTES ||
    tag.byteLength !== AUTH_TAG_BYTES ||
    ciphertext.byteLength === 0
  ) {
    throw new Error('Invalid AI secret envelope component lengths');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

/** Produces a non-sensitive masked display hint for an API key. */
export function maskApiKey(plaintext: string): string {
  if (plaintext.length <= 6) {
    return '••••';
  }
  return `••••${plaintext.slice(-4)}`;
}
