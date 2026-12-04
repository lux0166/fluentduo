import { Inject, Injectable } from '@nestjs/common';
import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { AppConfig, type R2StorageEnv } from '../config/app-config';
import { AppError } from '../errors/app-error';
import { buildPrefixedR2Key } from './file-policy';
import { sha256Hex, signR2Request } from './r2-sigv4';

export interface ByteRange {
  start: number;
  end: number;
}

export class R2RangeNotSatisfiableError extends AppError {
  constructor(
    readonly totalBytes: number,
    message = 'Requested byte range is not satisfiable',
  ) {
    super(416, 'RANGE_NOT_SATISFIABLE', message);
  }
}

export function parseHttpByteRange(
  header: string,
  totalBytes: number,
): ByteRange | 'unsatisfiable' | null {
  const trimmed = header.trim();
  if (!trimmed) {
    return null;
  }
  if (!Number.isInteger(totalBytes) || totalBytes <= 0) {
    return 'unsatisfiable';
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) {
    return 'unsatisfiable';
  }
  const startRaw = match[1] ?? '';
  const endRaw = match[2] ?? '';
  if (!startRaw && !endRaw) {
    return 'unsatisfiable';
  }

  // Suffix byte range: bytes=-N
  if (!startRaw) {
    const suffixLength = Number(endRaw);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return 'unsatisfiable';
    }
    const start = Math.max(0, totalBytes - suffixLength);
    return { start, end: totalBytes - 1 };
  }

  const start = Number(startRaw);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalBytes) {
    return 'unsatisfiable';
  }

  // Open-ended byte range: bytes=start-
  if (!endRaw) {
    return { start, end: totalBytes - 1 };
  }

  const rawEnd = Number(endRaw);
  if (!Number.isSafeInteger(rawEnd) || start > rawEnd) {
    return 'unsatisfiable';
  }
  return { start, end: Math.min(rawEnd, totalBytes - 1) };
}

export interface PutObjectInput {
  relativeKey: string;
  body: Buffer;
  contentType: string;
  cacheControl?: string | undefined;
}

export interface StoredObjectMeta {
  key: string;
  sha256: string;
  sizeBytes: number;
  etag?: string | undefined;
}

export interface RetrievedObject {
  key: string;
  body: Buffer;
  contentType: string;
  sizeBytes: number;
  etag?: string | undefined;
}

export interface RetrievedRangeObject {
  key: string;
  status: 200 | 206;
  body: Buffer;
  contentType: string;
  totalBytes: number;
  start: number;
  end: number;
  etag?: string | undefined;
}

function parseContentRangeHeader(
  header: string | null,
): { start: number; end: number; totalBytes: number } | null {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const totalBytes = Number(match[3]);
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    !Number.isSafeInteger(totalBytes) ||
    start > end ||
    end >= totalBytes
  ) {
    return null;
  }
  return { start, end, totalBytes };
}

function parseUnsatisfiableTotalBytes(header: string | null): number | null {
  if (!header) return null;
  const match = /^bytes\s+\*\/(\d+)$/i.exec(header.trim());
  if (!match) return null;
  const totalBytes = Number(match[1]);
  return Number.isSafeInteger(totalBytes) && totalBytes >= 0 ? totalBytes : null;
}

interface LocalObjectMeta {
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

@Injectable()
export class R2StorageService {
  constructor(@Inject(AppConfig) private readonly config: { env: R2StorageEnv }) {}

  get mode(): 'disabled' | 'local' | 'r2' {
    return this.config.env.R2_STORAGE_MODE;
  }

  get maxUploadBytes(): number {
    return this.config.env.R2_MAX_UPLOAD_BYTES;
  }

  isEnabled(): boolean {
    return this.mode !== 'disabled';
  }

  buildKey(relativeKey: string): string {
    return buildPrefixedR2Key(this.config.env.R2_KEY_PREFIX, relativeKey);
  }

  private assertEnabled(): void {
    if (!this.isEnabled()) {
      throw new AppError(
        503,
        'R2_STORAGE_DISABLED',
        'Object storage is currently disabled in server configuration',
      );
    }
  }

  private resolveLocalPaths(objectKey: string): { dataPath: string; metaPath: string } {
    const rootDir = resolve(this.config.env.R2_LOCAL_DIR ?? '');
    const normalizedKey = objectKey.replace(/^\/+/, '');
    if (!normalizedKey || normalizedKey.includes('..') || normalizedKey.includes('\0')) {
      throw new AppError(404, 'NOT_FOUND', 'Invalid object key');
    }
    const dataPath = resolve(rootDir, normalizedKey);
    const rel = relative(rootDir, dataPath);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new AppError(404, 'NOT_FOUND', 'Invalid object key path');
    }
    return { dataPath, metaPath: `${dataPath}.meta.json` };
  }

  private r2Credentials() {
    const endpoint = this.config.env.R2_ENDPOINT;
    const bucket = this.config.env.R2_BUCKET;
    const accessKeyId = this.config.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = this.config.env.R2_SECRET_ACCESS_KEY;
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      throw new AppError(503, 'R2_STORAGE_DISABLED', 'Cloudflare R2 credentials are incomplete');
    }
    return {
      endpoint,
      bucket,
      accessKeyId,
      secretAccessKey,
      region: this.config.env.R2_REGION,
    };
  }

  async putText(relativeKey: string, text: string): Promise<StoredObjectMeta> {
    return this.putObject({
      relativeKey,
      body: Buffer.from(text, 'utf8'),
      contentType: 'text/plain; charset=utf-8',
    });
  }

  async getText(objectKey: string): Promise<string> {
    const obj = await this.getObject(objectKey);
    return obj.body.toString('utf8');
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectMeta> {
    this.assertEnabled();
    const key = this.buildKey(input.relativeKey);
    const payloadHash = sha256Hex(input.body);

    if (this.mode === 'local') {
      const { dataPath, metaPath } = this.resolveLocalPaths(key);
      await mkdir(dirname(dataPath), { recursive: true });
      const meta: LocalObjectMeta = {
        contentType: input.contentType,
        sizeBytes: input.body.length,
        sha256: payloadHash,
      };
      await writeFile(dataPath, input.body);
      await writeFile(metaPath, JSON.stringify(meta), 'utf8');
      return {
        key,
        sha256: payloadHash,
        sizeBytes: input.body.length,
        etag: `"${payloadHash}"`,
      };
    }

    const signed = signR2Request({
      ...this.r2Credentials(),
      method: 'PUT',
      key,
      payloadHash,
      contentType: input.contentType,
    });
    if (input.cacheControl) {
      signed.headers['Cache-Control'] = input.cacheControl;
    }

    const response = await this.executeFetch(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: new Uint8Array(input.body),
    });
    if (!response.ok) {
      throw new AppError(
        502,
        'R2_UPLOAD_FAILED',
        `Cloudflare R2 upload failed with HTTP ${response.status}`,
      );
    }
    return {
      key,
      sha256: payloadHash,
      sizeBytes: input.body.length,
      etag: response.headers.get('etag') ?? undefined,
    };
  }

  async getObject(objectKey: string): Promise<RetrievedObject> {
    this.assertEnabled();
    if (this.mode === 'local') {
      const { dataPath, metaPath } = this.resolveLocalPaths(objectKey);
      try {
        const [body, metaRaw] = await Promise.all([
          readFile(dataPath),
          readFile(metaPath, 'utf8').catch(() => null),
        ]);
        const parsed = metaRaw ? (JSON.parse(metaRaw) as Partial<LocalObjectMeta>) : null;
        return {
          key: objectKey,
          body,
          contentType: parsed?.contentType ?? 'application/octet-stream',
          sizeBytes: body.length,
          etag: parsed?.sha256 ? `"${parsed.sha256}"` : undefined,
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          throw new AppError(404, 'NOT_FOUND', 'Object not found in storage');
        }
        throw error;
      }
    }

    const signed = signR2Request({
      ...this.r2Credentials(),
      method: 'GET',
      key: objectKey,
    });

    const response = await this.executeFetch(signed.url, {
      method: 'GET',
      headers: signed.headers,
    });
    if (response.status === 404) {
      throw new AppError(404, 'NOT_FOUND', 'Object not found in R2 storage');
    }
    if (!response.ok) {
      throw new AppError(
        502,
        'R2_DOWNLOAD_FAILED',
        `Cloudflare R2 download failed with HTTP ${response.status}`,
      );
    }
    const body = Buffer.from(await response.arrayBuffer());
    return {
      key: objectKey,
      body,
      contentType: response.headers.get('content-type') ?? 'application/octet-stream',
      sizeBytes: body.length,
      etag: response.headers.get('etag') ?? undefined,
    };
  }

  private async headR2ObjectSize(objectKey: string): Promise<number> {
    const signed = signR2Request({
      ...this.r2Credentials(),
      method: 'HEAD',
      key: objectKey,
    });
    const response = await this.executeFetch(signed.url, {
      method: 'HEAD',
      headers: signed.headers,
    });
    if (response.status === 404) {
      throw new AppError(404, 'NOT_FOUND', 'Object not found in R2 storage');
    }
    if (!response.ok) {
      throw new AppError(
        502,
        'R2_DOWNLOAD_FAILED',
        `Cloudflare R2 head request failed with HTTP ${response.status}`,
      );
    }
    const rawLen = response.headers.get('content-length');
    const parsed = rawLen ? Number(rawLen) : 0;
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
  }

  async getObjectRange(objectKey: string, rangeHeader?: string): Promise<RetrievedRangeObject> {
    this.assertEnabled();
    const trimmedRange = rangeHeader?.trim() ?? '';

    if (this.mode === 'local') {
      const { dataPath, metaPath } = this.resolveLocalPaths(objectKey);
      let fileSize: number;
      let parsedMeta: Partial<LocalObjectMeta> | null = null;
      try {
        const [fileStat, metaRaw] = await Promise.all([
          stat(dataPath),
          readFile(metaPath, 'utf8').catch(() => null),
        ]);
        fileSize = fileStat.size;
        parsedMeta = metaRaw ? (JSON.parse(metaRaw) as Partial<LocalObjectMeta>) : null;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          throw new AppError(404, 'NOT_FOUND', 'Object not found in storage');
        }
        throw error;
      }

      const contentType = parsedMeta?.contentType ?? 'application/octet-stream';
      const etag = parsedMeta?.sha256 ? `"${parsedMeta.sha256}"` : undefined;

      if (!trimmedRange) {
        const body = await readFile(dataPath);
        return {
          key: objectKey,
          status: 200,
          body,
          contentType,
          totalBytes: body.length,
          start: 0,
          end: body.length > 0 ? body.length - 1 : 0,
          etag,
        };
      }

      const parsedRange = parseHttpByteRange(trimmedRange, fileSize);
      if (parsedRange === 'unsatisfiable') {
        throw new R2RangeNotSatisfiableError(fileSize);
      }
      if (parsedRange === null) {
        const body = await readFile(dataPath);
        return {
          key: objectKey,
          status: 200,
          body,
          contentType,
          totalBytes: body.length,
          start: 0,
          end: body.length > 0 ? body.length - 1 : 0,
          etag,
        };
      }

      const length = parsedRange.end - parsedRange.start + 1;
      const buf = Buffer.alloc(length);
      const handle = await open(dataPath, 'r');
      let totalRead = 0;
      try {
        while (totalRead < length) {
          const { bytesRead } = await handle.read(
            buf,
            totalRead,
            length - totalRead,
            parsedRange.start + totalRead,
          );
          if (bytesRead === 0) break;
          totalRead += bytesRead;
        }
      } finally {
        await handle.close();
      }

      const slice = totalRead === length ? buf : buf.subarray(0, totalRead);
      return {
        key: objectKey,
        status: 206,
        body: slice,
        contentType,
        totalBytes: fileSize,
        start: parsedRange.start,
        end: totalRead > 0 ? parsedRange.start + totalRead - 1 : parsedRange.start,
        etag,
      };
    }

    if (!trimmedRange) {
      const full = await this.getObject(objectKey);
      return {
        key: objectKey,
        status: 200,
        body: full.body,
        contentType: full.contentType,
        totalBytes: full.sizeBytes,
        start: 0,
        end: full.sizeBytes > 0 ? full.sizeBytes - 1 : 0,
        etag: full.etag,
      };
    }

    // Reject syntactically malformed or inverted Range headers before upstream GET
    if (parseHttpByteRange(trimmedRange, Number.MAX_SAFE_INTEGER) === 'unsatisfiable') {
      const totalBytes = await this.headR2ObjectSize(objectKey);
      throw new R2RangeNotSatisfiableError(totalBytes);
    }

    const signed = signR2Request({
      ...this.r2Credentials(),
      method: 'GET',
      key: objectKey,
      range: trimmedRange,
    });
    const response = await this.executeFetch(signed.url, {
      method: 'GET',
      headers: signed.headers,
    });
    if (response.status === 404) {
      throw new AppError(404, 'NOT_FOUND', 'Object not found in R2 storage');
    }
    if (response.status === 416) {
      await response.body?.cancel().catch(() => undefined);
      const parsedTotal = parseUnsatisfiableTotalBytes(response.headers.get('content-range'));
      const totalBytes = parsedTotal ?? (await this.headR2ObjectSize(objectKey));
      throw new R2RangeNotSatisfiableError(totalBytes);
    }
    if (!response.ok) {
      throw new AppError(
        502,
        'R2_DOWNLOAD_FAILED',
        `Cloudflare R2 range download failed with HTTP ${response.status}`,
      );
    }

    const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
    const etag = response.headers.get('etag') ?? undefined;
    const body = Buffer.from(await response.arrayBuffer());

    if (response.status === 206) {
      const parsedContentRange = parseContentRangeHeader(response.headers.get('content-range'));
      if (parsedContentRange) {
        return {
          key: objectKey,
          status: 206,
          body,
          contentType,
          totalBytes: parsedContentRange.totalBytes,
          start: parsedContentRange.start,
          end: parsedContentRange.end,
          etag,
        };
      }
      return {
        key: objectKey,
        status: 206,
        body,
        contentType,
        totalBytes: body.length,
        start: 0,
        end: body.length > 0 ? body.length - 1 : 0,
        etag,
      };
    }

    const totalBytes = body.length;
    const localSlice = parseHttpByteRange(trimmedRange, totalBytes);
    if (localSlice === 'unsatisfiable') {
      throw new R2RangeNotSatisfiableError(totalBytes);
    }
    if (localSlice !== null) {
      return {
        key: objectKey,
        status: 206,
        body: body.subarray(localSlice.start, localSlice.end + 1),
        contentType,
        totalBytes,
        start: localSlice.start,
        end: localSlice.end,
        etag,
      };
    }
    return {
      key: objectKey,
      status: 200,
      body,
      contentType,
      totalBytes,
      start: 0,
      end: totalBytes > 0 ? totalBytes - 1 : 0,
      etag,
    };
  }

  async deleteObject(objectKey: string): Promise<void> {
    if (!this.isEnabled() || !objectKey) return;
    if (this.mode === 'local') {
      const { dataPath, metaPath } = this.resolveLocalPaths(objectKey);
      await Promise.all([
        rm(dataPath, { force: true }).catch(() => undefined),
        rm(metaPath, { force: true }).catch(() => undefined),
      ]);
      return;
    }

    const signed = signR2Request({
      ...this.r2Credentials(),
      method: 'DELETE',
      key: objectKey,
    });

    const response = await this.executeFetch(signed.url, {
      method: 'DELETE',
      headers: signed.headers,
    });
    if (!response.ok && response.status !== 404) {
      throw new AppError(
        502,
        'R2_DELETE_FAILED',
        `Cloudflare R2 delete failed with HTTP ${response.status}`,
      );
    }
  }

  private async executeFetch(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(this.config.env.R2_TIMEOUT_MS),
      });
    } catch (error) {
      throw new AppError(
        502,
        'R2_REQUEST_ERROR',
        `Cloudflare R2 request failed: ${error instanceof Error ? error.message : 'network error'}`,
      );
    }
  }
}
