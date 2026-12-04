import { strict as assert } from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Response } from 'express';
import { ExamsController } from '../../apps/api/src/modules/exams/exams.controller';
import type { ExamsService } from '../../apps/api/src/modules/exams/exams.service';
import type { AuthRequest } from '../../apps/api/src/shared/authorization/actor';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { SqlClient } from '../../apps/api/src/shared/database/database';
import { sha256Hex, signR2Request } from '../../apps/api/src/shared/storage/r2-sigv4';
import {
  parseHttpByteRange,
  R2RangeNotSatisfiableError,
  R2StorageService,
} from '../../apps/api/src/shared/storage/r2-storage.service';
import { seedPceStarterContent } from '../../scripts/seed-pce-content-index';

const BASE_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'https://fluentduo.test',
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/fluentduo_test',
  CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
};

test('parseHttpByteRange parses valid, open-ended, suffix, clamped, malformed, inverted, and out-of-bounds ranges', () => {
  assert.equal(parseHttpByteRange('', 1024), null);
  assert.equal(parseHttpByteRange('   ', 1024), null);

  assert.deepEqual(parseHttpByteRange('bytes=0-1023', 2048), { start: 0, end: 1023 });
  assert.deepEqual(parseHttpByteRange('bytes=0-1023', 500), { start: 0, end: 499 });
  assert.deepEqual(parseHttpByteRange('bytes=500-', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseHttpByteRange('bytes=-256', 1000), { start: 744, end: 999 });
  assert.deepEqual(parseHttpByteRange('bytes=-5000', 1000), { start: 0, end: 999 });
  assert.deepEqual(parseHttpByteRange('bytes=0-0', 1), { start: 0, end: 0 });
  assert.deepEqual(parseHttpByteRange('BYTES=10-20', 100), { start: 10, end: 20 });

  assert.equal(parseHttpByteRange('bytes=99999-100000', 1000), 'unsatisfiable');
  assert.equal(parseHttpByteRange('bytes=1000-', 1000), 'unsatisfiable');
  assert.equal(parseHttpByteRange('bytes=500-100', 1000), 'unsatisfiable');
  assert.equal(parseHttpByteRange('bytes=-0', 1000), 'unsatisfiable');
  assert.equal(parseHttpByteRange('bytes=-', 1000), 'unsatisfiable');
  assert.equal(parseHttpByteRange('bytes=abc-def', 1000), 'unsatisfiable');
  assert.equal(parseHttpByteRange('bytes=0-10, 20-30', 1000), 'unsatisfiable');
  assert.equal(parseHttpByteRange('items=0-5', 1000), 'unsatisfiable');
  assert.equal(parseHttpByteRange('bytes=0-0', 0), 'unsatisfiable');
});

test('signR2Request signs optional Range header in canonical SignedHeaders', () => {
  const signed = signR2Request({
    endpoint: 'https://acct123.r2.cloudflarestorage.com',
    bucket: 'fluentduo-learning',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    region: 'auto',
    method: 'GET',
    key: 'learning-content/audio/sample.wav',
    range: 'bytes=0-1023',
    now: new Date('2026-12-04T10:00:00.000Z'),
  });

  assert.equal(signed.headers.Range, 'bytes=0-1023');
  assert.match(
    signed.headers.Authorization ?? '',
    /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,/,
  );
});

test('R2StorageService.getObjectRange serves 200, exact 206 byte slices, and throws 416 in local mode', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'fluentduo-r2-range-local-'));
  try {
    const storage = new R2StorageService(
      new AppConfig({
        ...BASE_ENV,
        R2_STORAGE_MODE: 'local',
        R2_LOCAL_DIR: tempDir,
        R2_KEY_PREFIX: 'range-test',
      }),
    );
    const payload = Buffer.from(
      '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
      'ascii',
    );
    const stored = await storage.putObject({
      relativeKey: 'learning-content/sample.bin',
      body: payload,
      contentType: 'application/octet-stream',
    });

    const full = await storage.getObjectRange(stored.key);
    assert.equal(full.status, 200);
    assert.equal(full.totalBytes, payload.length);
    assert.equal(full.start, 0);
    assert.equal(full.end, payload.length - 1);
    assert.deepEqual(full.body, payload);

    const middle = await storage.getObjectRange(stored.key, 'bytes=10-25');
    assert.equal(middle.status, 206);
    assert.equal(middle.totalBytes, payload.length);
    assert.equal(middle.start, 10);
    assert.equal(middle.end, 25);
    assert.equal(middle.body.toString('ascii'), 'ABCDEFGHIJKLMNOP');

    const openEnded = await storage.getObjectRange(stored.key, 'bytes=52-');
    assert.equal(openEnded.status, 206);
    assert.equal(openEnded.start, 52);
    assert.equal(openEnded.end, 61);
    assert.equal(openEnded.body.toString('ascii'), 'qrstuvwxyz');

    const suffix = await storage.getObjectRange(stored.key, 'bytes=-6');
    assert.equal(suffix.status, 206);
    assert.equal(suffix.start, 56);
    assert.equal(suffix.end, 61);
    assert.equal(suffix.body.toString('ascii'), 'uvwxyz');

    await assert.rejects(
      () => storage.getObjectRange(stored.key, 'bytes=99999-100000'),
      (err: unknown) =>
        err instanceof R2RangeNotSatisfiableError &&
        err.status === 416 &&
        err.totalBytes === payload.length,
    );

    await assert.rejects(
      () => storage.getObjectRange(stored.key, 'bytes=40-10'),
      (err: unknown) =>
        err instanceof R2RangeNotSatisfiableError &&
        err.status === 416 &&
        err.totalBytes === payload.length,
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('R2StorageService.getObjectRange sends signed Range headers and handles 206 and 416 in r2 mode', async () => {
  const storage = new R2StorageService(
    new AppConfig({
      ...BASE_ENV,
      R2_STORAGE_MODE: 'r2',
      R2_ENDPOINT: 'https://acct999.r2.cloudflarestorage.com',
      R2_BUCKET: 'fluentduo-learning',
      R2_ACCESS_KEY_ID: 'r2-key-id',
      R2_SECRET_ACCESS_KEY: 'r2-secret-key',
      R2_KEY_PREFIX: 'prod',
    }),
  );

  const payload = Buffer.from('RIFF....WAVEfmt audio-stream-payload-0123456789', 'ascii');
  const expectedEtag = `"${sha256Hex(payload)}"`;
  const seenRequests: Array<{
    method: string;
    range?: string | undefined;
    auth?: string | undefined;
  }> = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (_input, init) => {
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    seenRequests.push({ method, range: headers.Range, auth: headers.Authorization });

    if (method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: {
          'content-length': String(payload.length),
          'content-type': 'audio/wav',
          etag: expectedEtag,
        },
      });
    }

    if (method === 'GET' && headers.Range) {
      const parsed = parseHttpByteRange(headers.Range, payload.length);
      if (parsed === 'unsatisfiable') {
        return new Response(null, {
          status: 416,
          headers: { 'content-range': `bytes */${payload.length}` },
        });
      }
      if (parsed) {
        const slice = payload.subarray(parsed.start, parsed.end + 1);
        return new Response(new Uint8Array(slice), {
          status: 206,
          headers: {
            'content-type': 'audio/wav',
            'content-range': `bytes ${parsed.start}-${parsed.end}/${payload.length}`,
            'content-length': String(slice.length),
            etag: expectedEtag,
          },
        });
      }
    }

    return new Response(new Uint8Array(payload), {
      status: 200,
      headers: { 'content-type': 'audio/wav', etag: expectedEtag },
    });
  }) as typeof fetch;

  try {
    const partial = await storage.getObjectRange(
      'prod/learning-content/audio/a1.wav',
      'bytes=0-11',
    );
    assert.equal(partial.status, 206);
    assert.equal(partial.start, 0);
    assert.equal(partial.end, 11);
    assert.equal(partial.totalBytes, payload.length);
    assert.equal(partial.body.toString('ascii'), 'RIFF....WAVE');
    assert.equal(seenRequests[0]?.range, 'bytes=0-11');
    assert.match(seenRequests[0]?.auth ?? '', /SignedHeaders=host;range;/);

    await assert.rejects(
      () => storage.getObjectRange('prod/learning-content/audio/a1.wav', 'bytes=9999-10000'),
      (err: unknown) =>
        err instanceof R2RangeNotSatisfiableError &&
        err.status === 416 &&
        err.totalBytes === payload.length,
    );

    await assert.rejects(
      () => storage.getObjectRange('prod/learning-content/audio/a1.wav', 'bytes=20-5'),
      (err: unknown) =>
        err instanceof R2RangeNotSatisfiableError &&
        err.status === 416 &&
        err.totalBytes === payload.length,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ExamsController.downloadAttachmentContent honors Range headers with 200, 206, and 416 responses', async () => {
  const fullBody = Buffer.from('%PDF-1.7\n0123456789abcdefghijklmnopqrstuvwxyz\n%%EOF', 'ascii');
  const fakeExams = {
    downloadAttachmentContent: async () => ({
      body: fullBody,
      mimeType: 'application/pdf',
      sizeBytes: fullBody.length,
      contentDisposition: 'inline; filename="sample.pdf"',
    }),
  } as unknown as ExamsService;

  const controller = new ExamsController(fakeExams);
  const makeReq = (range?: string) =>
    ({
      actor: { id: '11111111-1111-4111-8111-111111111111', roles: ['student'], permissions: [] },
      headers: range !== undefined ? { range } : {},
    }) as unknown as AuthRequest;

  const invoke = async (range?: string) => {
    const headers = new Map<string, string>();
    let statusCode = 0;
    let sentBody: Buffer | undefined;
    let ended = false;
    const res = {
      setHeader(name: string, value: string) {
        headers.set(name.toLowerCase(), value);
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      send(body: Buffer) {
        sentBody = body;
        return this;
      },
      end() {
        ended = true;
        return this;
      },
    } as unknown as Response;

    await controller.downloadAttachmentContent(
      makeReq(range),
      '22222222-2222-4222-8222-222222222222',
      {},
      res,
    );
    return { statusCode, headers, sentBody, ended };
  };

  // Full 200 download
  const fullRes = await invoke();
  assert.equal(fullRes.statusCode, 200);
  assert.equal(fullRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(fullRes.headers.get('content-length'), String(fullBody.length));
  assert.deepEqual(fullRes.sentBody, fullBody);

  // Partial 206 download
  const partialRes = await invoke('bytes=0-14');
  assert.equal(partialRes.statusCode, 206);
  assert.equal(partialRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(partialRes.headers.get('content-range'), `bytes 0-14/${fullBody.length}`);
  assert.equal(partialRes.headers.get('content-length'), '15');
  assert.deepEqual(partialRes.sentBody, fullBody.subarray(0, 15));

  // Out-of-bounds 416
  const oobRes = await invoke('bytes=99999-100000');
  assert.equal(oobRes.statusCode, 416);
  assert.equal(oobRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(oobRes.headers.get('content-range'), `bytes */${fullBody.length}`);
  assert.equal(oobRes.ended, true);
  assert.equal(oobRes.sentBody, undefined);

  // Inverted 416
  const invRes = await invoke('bytes=30-10');
  assert.equal(invRes.statusCode, 416);
  assert.equal(invRes.headers.get('content-range'), `bytes */${fullBody.length}`);
  assert.equal(invRes.ended, true);
});

test('seedPceStarterContent uploads CEFR A1-B2 reading, dialogue, and verified WAV assets into R2 and upserts learning_content_index idempotently', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'fluentduo-pce-seeder-'));
  try {
    const storage = new R2StorageService(
      new AppConfig({
        ...BASE_ENV,
        R2_STORAGE_MODE: 'local',
        R2_LOCAL_DIR: tempDir,
        R2_KEY_PREFIX: 'starter',
      }),
    );

    const upsertedById = new Map<string, unknown[]>();
    const mockSql: SqlClient = {
      async query(text: string, params?: unknown[]) {
        assert.match(text, /INSERT\s+INTO\s+learning_content_index/i);
        assert.match(text, /ON\s+CONFLICT\s*\(\s*id\s*\)\s+DO\s+UPDATE/i);
        const id = String(params?.[0] ?? '');
        upsertedById.set(id, params ?? []);
        return { rows: [], rowCount: 1 };
      },
    };

    const first = await seedPceStarterContent(mockSql, storage);
    assert.ok(first.seededCount >= 12);
    assert.equal(first.uploadedR2Count, first.seededCount);
    assert.ok(first.audioUploadedCount >= 4);
    assert.equal(first.skippedR2Count, 0);
    assert.equal(upsertedById.size, first.seededCount);

    const levels = new Set<string>(first.items.map((item) => item.cefrLevel));
    for (const band of ['A1', 'A2', 'B1', 'B2']) {
      assert.ok(levels.has(band), `Expected starter pack to include CEFR ${band}`);
    }

    const wavItem = first.items.find((item) => item.mimeType === 'audio/wav');
    assert.ok(wavItem && wavItem.r2Key && wavItem.r2Key.includes('learning-content/'));
    const fetchedWavRange = await storage.getObjectRange(wavItem.r2Key, 'bytes=0-11');
    assert.equal(fetchedWavRange.status, 206);
    assert.equal(fetchedWavRange.body.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(fetchedWavRange.body.subarray(8, 12).toString('ascii'), 'WAVE');

    // Re-running is idempotent and keeps exact unique ID count
    const second = await seedPceStarterContent(mockSql, storage);
    assert.equal(second.seededCount, first.seededCount);
    assert.equal(upsertedById.size, first.seededCount);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
