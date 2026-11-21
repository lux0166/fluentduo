import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, open, realpath, rm, rmdir } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { Readable } from 'node:stream';

const MAGIC_V1 = Buffer.from('FLDUBK01', 'ascii');
const MAGIC_V2 = Buffer.from('FLDUBK02', 'ascii');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC_V2.length + IV_BYTES;
const CHUNK_SIZE_BYTES = 1024 * 1024;
const CHUNK_LEN_BYTES = 4;

export function encryptionKey(value: string | undefined): Buffer {
  if (!value || !/^[a-f0-9]{64}$/i.test(value))
    throw new Error(
      'BACKUP_ENCRYPTION_KEY must contain exactly 32 random bytes encoded as 64 hex characters',
    );
  return Buffer.from(value, 'hex');
}

function checkKey(key: Buffer): void {
  if (key.length !== 32) throw new Error('Backup encryption key must contain 32 bytes');
}

function deriveChunkNonce(baseNonce: Buffer, chunkIndex: number): Buffer {
  const nonce = Buffer.from(baseNonce);
  const counter = BigInt(chunkIndex);
  for (let i = 0; i < 8; i++) {
    const shift = BigInt((7 - i) * 8);
    nonce[4 + i] = (nonce[4 + i] ?? 0) ^ Number((counter >> shift) & 0xffn);
  }
  return nonce;
}

function buildChunkAad(header: Buffer, chunkIndex: number, isFinal: boolean): Buffer {
  const aad = Buffer.alloc(header.length + 5);
  header.copy(aad, 0);
  aad.writeUInt32BE(chunkIndex, header.length);
  aad[header.length + 4] = isFinal ? 1 : 0;
  return aad;
}

async function writeAll(handle: FileHandle, buffer: Buffer): Promise<void> {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset);
    if (bytesWritten <= 0) throw new Error('Short write while persisting encrypted backup');
    offset += bytesWritten;
  }
}

async function readExact(
  handle: FileHandle,
  length: number,
  position: number,
): Promise<Buffer | null> {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(buffer, offset, length - offset, position + offset);
    if (bytesRead === 0) return null;
    offset += bytesRead;
  }
  return buffer;
}

async function writeEncryptedChunk(
  handle: FileHandle,
  key: Buffer,
  header: Buffer,
  baseNonce: Buffer,
  chunkIndex: number,
  plaintext: Buffer,
  isFinal: boolean,
): Promise<void> {
  const cipher = createCipheriv('aes-256-gcm', key, deriveChunkNonce(baseNonce, chunkIndex));
  cipher.setAAD(buildChunkAad(header, chunkIndex, isFinal));
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const lenPrefix = Buffer.alloc(CHUNK_LEN_BYTES);
  lenPrefix.writeUInt32BE(encrypted.length, 0);
  await writeAll(handle, lenPrefix);
  if (encrypted.length > 0) await writeAll(handle, encrypted);
  await writeAll(handle, tag);
}

export async function encryptStream(
  input: Readable,
  destination: string,
  key: Buffer,
): Promise<void> {
  checkKey(key);
  const path = resolve(destination);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const baseNonce = randomBytes(IV_BYTES);
  const header = Buffer.concat([MAGIC_V2, baseNonce]);
  const handle = await open(path, 'wx', 0o600);
  let failed = false;
  try {
    await writeAll(handle, header);
    let pending: Buffer[] = [];
    let pendingLength = 0;
    let chunkIndex = 0;

    for await (const raw of input) {
      const piece = Buffer.isBuffer(raw) ? raw : Buffer.from(raw as Uint8Array);
      if (piece.length === 0) continue;
      pending.push(piece);
      pendingLength += piece.length;

      while (pendingLength >= CHUNK_SIZE_BYTES) {
        const first = pending[0];
        const merged =
          pending.length === 1 && first ? first : Buffer.concat(pending, pendingLength);
        const frame = merged.subarray(0, CHUNK_SIZE_BYTES);
        await writeEncryptedChunk(handle, key, header, baseNonce, chunkIndex, frame, false);
        chunkIndex += 1;
        const remainder = merged.subarray(CHUNK_SIZE_BYTES);
        pending = remainder.length > 0 ? [remainder] : [];
        pendingLength = remainder.length;
      }
    }

    const lastOnly = pending[0];
    const finalPlaintext =
      pendingLength > 0
        ? pending.length === 1 && lastOnly
          ? lastOnly
          : Buffer.concat(pending, pendingLength)
        : Buffer.alloc(0);
    await writeEncryptedChunk(handle, key, header, baseNonce, chunkIndex, finalPlaintext, true);
    await handle.sync();
  } catch {
    failed = true;
    throw new Error('Encrypted backup stream failed');
  } finally {
    await handle.close().catch(() => undefined);
    if (failed) {
      await rm(path, { force: true }).catch(() => undefined);
    }
  }
}

export async function decryptAuthenticated(
  source: string,
  key: Buffer,
  stagingRoot = resolve('.data/restore-staging'),
): Promise<{ path: string; dispose: () => Promise<void> }> {
  const dataRoot = resolve('.data');
  const resolvedStaging = resolve(stagingRoot);
  const preCheck = relative(dataRoot, resolvedStaging);
  if (preCheck.startsWith('..') || isAbsolute(preCheck))
    throw new Error('Restore staging must remain inside the local .data directory');
  checkKey(key);

  await mkdir(dataRoot, { recursive: true, mode: 0o700 });
  await mkdir(resolvedStaging, { recursive: true, mode: 0o700 });
  const realDataRoot = await realpath(dataRoot);
  const realStagingRoot = await realpath(resolvedStaging);
  const realCheck = relative(realDataRoot, realStagingRoot);
  if (realCheck.startsWith('..') || isAbsolute(realCheck))
    throw new Error('Restore staging must remain inside the local .data directory');

  const sourcePath = resolve(source);
  const sourceHandle = await open(sourcePath, 'r');
  try {
    const size = (await sourceHandle.stat()).size;
    if (size <= HEADER_BYTES + TAG_BYTES) throw new Error('Backup authentication failed');

    const header = await readExact(sourceHandle, HEADER_BYTES, 0);
    if (!header) throw new Error('Backup authentication failed');
    const magic = header.subarray(0, MAGIC_V2.length);
    const isV2 = magic.equals(MAGIC_V2);
    const isV1 = !isV2 && magic.equals(MAGIC_V1);
    if (!isV1 && !isV2) throw new Error('Backup authentication failed');

    const directory = await mkdtemp(resolve(realStagingRoot, 'dump-'));
    const path = resolve(directory, 'authenticated.dump');
    const dispose = async () => {
      await rm(path, { force: true });
      await rmdir(directory);
    };

    let outHandle: FileHandle | undefined;
    try {
      outHandle = await open(path, 'wx+', 0o600);
      if (isV2) {
        const baseNonce = header.subarray(MAGIC_V2.length);
        let position = HEADER_BYTES;
        let chunkIndex = 0;
        let sawFinal = false;
        let checkedHeader = false;
        let leading = Buffer.alloc(0);

        while (position < size) {
          const lenBuf = await readExact(sourceHandle, CHUNK_LEN_BYTES, position);
          if (!lenBuf) throw new Error('Backup authentication failed');
          position += CHUNK_LEN_BYTES;
          const chunkLen = lenBuf.readUInt32BE(0);
          if (chunkLen > CHUNK_SIZE_BYTES || position + chunkLen + TAG_BYTES > size) {
            throw new Error('Backup authentication failed');
          }
          const ciphertext =
            chunkLen > 0 ? await readExact(sourceHandle, chunkLen, position) : Buffer.alloc(0);
          if (!ciphertext) throw new Error('Backup authentication failed');
          position += chunkLen;
          const tag = await readExact(sourceHandle, TAG_BYTES, position);
          if (!tag) throw new Error('Backup authentication failed');
          position += TAG_BYTES;

          const isFinal = position === size;
          const decipher = createDecipheriv(
            'aes-256-gcm',
            key,
            deriveChunkNonce(baseNonce, chunkIndex),
          );
          decipher.setAAD(buildChunkAad(header, chunkIndex, isFinal));
          decipher.setAuthTag(tag);
          // Authenticate entire chunk in memory BEFORE writing any plaintext to disk.
          const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
          if (!checkedHeader && plaintext.length > 0) {
            leading = Buffer.concat([
              leading,
              plaintext.subarray(0, Math.max(0, 5 - leading.length)),
            ]);
            if (leading.length >= 5) {
              if (leading.subarray(0, 5).toString('ascii') !== 'PGDMP') {
                throw new Error('Invalid custom dump');
              }
              checkedHeader = true;
            }
          }
          if (plaintext.length > 0) {
            await writeAll(outHandle, plaintext);
          }
          chunkIndex += 1;
          if (isFinal) sawFinal = true;
        }
        if (!sawFinal || !checkedHeader) throw new Error('Invalid custom dump');
        await outHandle.sync();
      } else {
        // Legacy FLDUBK01 read compatibility using the already-opened file descriptors (no TOCTOU reopen).
        const tag = await readExact(sourceHandle, TAG_BYTES, size - TAG_BYTES);
        if (!tag) throw new Error('Backup authentication failed');
        const cipher = createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC_V1.length));
        cipher.setAAD(header);
        cipher.setAuthTag(tag);
        let position = HEADER_BYTES;
        const cipherEnd = size - TAG_BYTES;
        while (position < cipherEnd) {
          const toRead = Math.min(CHUNK_SIZE_BYTES, cipherEnd - position);
          const chunk = await readExact(sourceHandle, toRead, position);
          if (!chunk) throw new Error('Backup authentication failed');
          position += toRead;
          const plain = cipher.update(chunk);
          if (plain.length > 0) await writeAll(outHandle, plain);
        }
        const finalPlain = cipher.final();
        if (finalPlain.length > 0) await writeAll(outHandle, finalPlain);
        await outHandle.sync();
        const signature = await readExact(outHandle, 5, 0);
        if (!signature || signature.toString('ascii') !== 'PGDMP') {
          throw new Error('Invalid custom dump');
        }
      }
      await outHandle.close();
      outHandle = undefined;
      return { path, dispose };
    } catch {
      if (outHandle) await outHandle.close().catch(() => undefined);
      await dispose().catch(() => undefined);
      throw new Error('Backup authentication failed');
    }
  } finally {
    await sourceHandle.close().catch(() => undefined);
  }
}
