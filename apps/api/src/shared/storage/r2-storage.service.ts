import { Inject, Injectable } from '@nestjs/common';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { AppConfig, type R2StorageEnv } from '../config/app-config';
import { AppError } from '../errors/app-error';
import { buildPrefixedR2Key } from './file-policy';
import { sha256Hex, signR2Request } from './r2-sigv4';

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
