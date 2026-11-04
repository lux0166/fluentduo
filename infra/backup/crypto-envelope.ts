import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, mkdir, mkdtemp, open, rm, rmdir, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform, type Readable } from 'node:stream';

const MAGIC = Buffer.from('FLDUBK01', 'ascii');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + IV_BYTES;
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

export async function encryptStream(
  input: Readable,
  destination: string,
  key: Buffer,
  maxBytes?: number,
): Promise<void> {
  checkKey(key);
  if (
    maxBytes !== undefined &&
    (!Number.isSafeInteger(maxBytes) || maxBytes <= HEADER_BYTES + TAG_BYTES)
  )
    throw new Error('Invalid encrypted backup size limit');
  const path = resolve(destination);
  await mkdir(dirname(path), { recursive: true });
  const header = Buffer.concat([MAGIC, randomBytes(IV_BYTES)]);
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(header);
  } finally {
    await handle.close();
  }
  try {
    const cipher = createCipheriv('aes-256-gcm', key, header.subarray(MAGIC.length));
    cipher.setAAD(header);
    const output = createWriteStream(path, { flags: 'a', mode: 0o600 });
    if (maxBytes === undefined) await pipeline(input, cipher, output);
    else {
      let bytes = HEADER_BYTES + TAG_BYTES;
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          bytes += chunk.length;
          if (bytes > maxBytes) done(new Error('Encrypted backup size limit exceeded'));
          else done(null, chunk);
        },
      });
      await pipeline(input, cipher, limit, output);
    }
    await appendFile(path, cipher.getAuthTag());
  } catch {
    await rm(path, { force: true });
    throw new Error('Encrypted backup stream failed');
  }
}

export async function decryptAuthenticated(
  source: string,
  key: Buffer,
  stagingRoot = resolve('.data/restore-staging'),
): Promise<{ path: string; dispose: () => Promise<void> }> {
  const stagingLocation = relative(resolve('.data'), resolve(stagingRoot));
  if (stagingLocation.startsWith('..') || isAbsolute(stagingLocation))
    throw new Error('Restore staging must remain inside the local .data directory');
  checkKey(key);
  const sourcePath = resolve(source);
  const size = (await stat(sourcePath)).size;
  if (size <= HEADER_BYTES + TAG_BYTES) throw new Error('Backup authentication failed');
  const handle = await open(sourcePath, 'r');
  const header = Buffer.alloc(HEADER_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  try {
    await handle.read(header, 0, header.length, 0);
    await handle.read(tag, 0, tag.length, size - TAG_BYTES);
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC))
    throw new Error('Backup authentication failed');
  await mkdir(stagingRoot, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(resolve(stagingRoot, 'dump-'));
  const path = resolve(directory, 'authenticated.dump');
  const dispose = async () => {
    await rm(path, { force: true });
    await rmdir(directory);
  };
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC.length));
    cipher.setAAD(header);
    cipher.setAuthTag(tag);
    await pipeline(
      createReadStream(sourcePath, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 }),
      cipher,
      createWriteStream(path, { flags: 'wx', mode: 0o600 }),
    );
    const dump = await open(path, 'r');
    const signature = Buffer.alloc(5);
    try {
      await dump.read(signature, 0, 5, 0);
    } finally {
      await dump.close();
    }
    if (signature.toString('ascii') !== 'PGDMP') throw new Error('Invalid custom dump');
    return { path, dispose };
  } catch {
    await dispose();
    throw new Error('Backup authentication failed');
  }
}
