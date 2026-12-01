import { strict as assert } from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AssignmentContentStore } from '../../apps/api/src/modules/learning/application/assignment-content.store';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import {
  contentDispositionForAttachment,
  normalizeAttachmentFileName,
  validateAttachmentUpload,
} from '../../apps/api/src/shared/storage/file-policy';
import { sha256Hex, signR2Request } from '../../apps/api/src/shared/storage/r2-sigv4';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';

const BASE_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'https://fluentduo.test',
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/fluentduo_test',
  CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
};

test('AppConfig validates R2 storage modes correctly', () => {
  const disabled = new AppConfig(BASE_ENV);
  assert.equal(disabled.env.R2_STORAGE_MODE, 'disabled');

  assert.throws(
    () => new AppConfig({ ...BASE_ENV, R2_STORAGE_MODE: 'local' }),
    /Invalid configuration keys: R2_LOCAL_DIR/,
  );

  const localCfg = new AppConfig({
    ...BASE_ENV,
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: join(tmpdir(), 'fluentduo-r2-cfg'),
  });
  assert.equal(localCfg.env.R2_STORAGE_MODE, 'local');

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_ENV,
        NODE_ENV: 'production',
        TRUST_PROXY_HOPS: '1',
        BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
        BILLING_WEBHOOK_SECRET: 'prod-webhook-secret-at-least-32-characters',
        AI_EXECUTION_MODE: 'disabled',
        MEETING_LINK_PROVIDER: 'manual',
        R2_STORAGE_MODE: 'local',
        R2_LOCAL_DIR: join(tmpdir(), 'fluentduo-r2-cfg'),
      }),
    /Invalid configuration keys: R2_STORAGE_MODE/,
  );

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_ENV,
        R2_STORAGE_MODE: 'r2',
        R2_ENDPOINT: 'https://127.0.0.1/r2',
        R2_BUCKET: 'test-bucket',
        R2_ACCESS_KEY_ID: 'ak-test',
        R2_SECRET_ACCESS_KEY: 'sk-test',
      }),
    /Invalid configuration keys: R2_ENDPOINT/,
  );

  const r2Cfg = new AppConfig({
    ...BASE_ENV,
    R2_STORAGE_MODE: 'r2',
    R2_ENDPOINT: 'https://acct123.r2.cloudflarestorage.com',
    R2_BUCKET: 'fluentduo-learning',
    R2_ACCESS_KEY_ID: 'test-access-key-id',
    R2_SECRET_ACCESS_KEY: 'test-secret-access-key',
  });
  assert.equal(r2Cfg.env.R2_STORAGE_MODE, 'r2');
  assert.equal(r2Cfg.env.R2_REGION, 'auto');
});

test('signR2Request produces deterministic AWS SigV4 Authorization headers and encoded paths', () => {
  const fixedDate = new Date('2026-06-01T12:34:56.000Z');
  const signed = signR2Request({
    endpoint: 'https://acct123.r2.cloudflarestorage.com',
    bucket: 'fluentduo-bucket',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    region: 'auto',
    method: 'PUT',
    key: 'fluentduo/assignments/id 1/test file.pdf',
    payloadHash: sha256Hex(Buffer.from('%PDF-1.7')),
    contentType: 'application/pdf',
    query: { z: '2', a: '1' },
    now: fixedDate,
  });

  assert.equal(
    signed.url,
    'https://acct123.r2.cloudflarestorage.com/fluentduo-bucket/fluentduo/assignments/id%201/test%20file.pdf?a=1&z=2',
  );
  assert.equal(signed.amzDate, '20260601T123456Z');
  assert.match(
    signed.headers.Authorization ?? '',
    /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20260601\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
  );
});

test('file-policy validates magic bytes, sanitizes filenames, and rejects spoofed/dangerous files', () => {
  const pdf = validateAttachmentUpload(
    {
      originalName: '../../evil\\bai-tap?.pdf',
      reportedMimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\n1 0 obj\n', 'ascii'),
    },
    1024 * 1024,
  );
  assert.equal(pdf.fileName, 'bai-tap_.pdf');
  assert.equal(pdf.mimeType, 'application/pdf');
  assert.equal(pdf.inlineSafe, true);

  const png = validateAttachmentUpload(
    {
      originalName: 'chart.png',
      reportedMimeType: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
    },
    1024 * 1024,
  );
  assert.equal(png.mimeType, 'image/png');

  const docx = validateAttachmentUpload(
    {
      originalName: 'essay.docx',
      reportedMimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
    },
    1024 * 1024,
  );
  assert.equal(docx.inlineSafe, false);

  assert.throws(
    () =>
      validateAttachmentUpload(
        {
          originalName: 'xss.svg',
          reportedMimeType: 'image/svg+xml',
          buffer: Buffer.from('<svg></svg>', 'utf8'),
        },
        1024 * 1024,
      ),
    (err: unknown) => err instanceof AppError && err.code === 'UNSUPPORTED_FILE_TYPE',
  );

  assert.throws(
    () =>
      validateAttachmentUpload(
        {
          originalName: 'fake.pdf',
          reportedMimeType: 'application/pdf',
          buffer: Buffer.from('<html><script>alert(1)</script></html>', 'utf8'),
        },
        1024 * 1024,
      ),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_FILE_SIGNATURE',
  );

  assert.throws(
    () =>
      validateAttachmentUpload(
        {
          originalName: 'big.txt',
          reportedMimeType: 'text/plain',
          buffer: Buffer.from('hello world', 'utf8'),
        },
        5,
      ),
    (err: unknown) => err instanceof AppError && err.code === 'ATTACHMENT_TOO_LARGE',
  );

  assert.equal(normalizeAttachmentFileName('../foo/../bar.txt'), 'bar.txt');
  assert.match(
    contentDispositionForAttachment('bài tập.pdf', 'application/pdf', false),
    /^inline; filename="/,
  );
  assert.match(
    contentDispositionForAttachment('essay.docx', docx.mimeType, false),
    /^attachment; filename="/,
  );
});

test('R2StorageService disabled, local, and r2 modes behave correctly', async () => {
  const disabledStorage = new R2StorageService(new AppConfig(BASE_ENV));
  assert.equal(disabledStorage.isEnabled(), false);
  await assert.rejects(
    () => disabledStorage.putText('assignments/1/a.txt', 'hello'),
    (err: unknown) => err instanceof AppError && err.code === 'R2_STORAGE_DISABLED',
  );

  const tempDir = await mkdtemp(join(tmpdir(), 'fluentduo-r2-local-'));
  try {
    const localConfig = new AppConfig({
      ...BASE_ENV,
      R2_STORAGE_MODE: 'local',
      R2_LOCAL_DIR: tempDir,
      R2_KEY_PREFIX: 'test-prefix',
    });
    const localStorage = new R2StorageService(localConfig);
    const meta = await localStorage.putText('assignments/a1/instructions.txt', 'Xin chào R2');
    assert.equal(meta.key, 'test-prefix/assignments/a1/instructions.txt');
    const fetchedText = await localStorage.getText(meta.key);
    assert.equal(fetchedText, 'Xin chào R2');

    await assert.rejects(
      () => localStorage.getObject('../../etc/passwd'),
      (err: unknown) => err instanceof AppError && err.code === 'NOT_FOUND',
    );

    await localStorage.deleteObject(meta.key);
    await assert.rejects(
      () => localStorage.getText(meta.key),
      (err: unknown) => err instanceof AppError && err.code === 'NOT_FOUND',
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }

  const r2Config = new AppConfig({
    ...BASE_ENV,
    R2_STORAGE_MODE: 'r2',
    R2_ENDPOINT: 'https://acct999.r2.cloudflarestorage.com',
    R2_BUCKET: 'learning-bucket',
    R2_ACCESS_KEY_ID: 'r2-access-key',
    R2_SECRET_ACCESS_KEY: 'r2-secret-key',
    R2_KEY_PREFIX: 'prod',
  });
  const r2Storage = new R2StorageService(r2Config);
  const store = new Map<string, { body: Buffer; contentType: string }>();
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    assert.match(headers.Authorization ?? '', /^AWS4-HMAC-SHA256 Credential=r2-access-key\//);
    const method = init?.method ?? 'GET';
    if (method === 'PUT') {
      const body = Buffer.from(init?.body as Uint8Array);
      store.set(url, { body, contentType: headers['Content-Type'] ?? 'application/octet-stream' });
      return new Response(null, { status: 200, headers: { etag: `"${sha256Hex(body)}"` } });
    }
    if (method === 'GET') {
      const hit = store.get(url);
      if (!hit) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(hit.body), {
        status: 200,
        headers: { 'content-type': hit.contentType },
      });
    }
    if (method === 'DELETE') {
      store.delete(url);
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 405 });
  }) as typeof fetch;

  try {
    const contentStore = new AssignmentContentStore(r2Storage);
    const prepared = await contentStore.prepareAssignmentInstructions(
      '11111111-1111-4111-8111-111111111111',
      'Write a 250-word essay on renewable energy.',
    );
    assert.equal(prepared.inlineText, '');
    assert.ok(prepared.r2Key?.startsWith('prod/assignments/11111111-1111-4111-8111-111111111111/'));
    assert.ok(prepared.sha256?.length === 64);

    const hydrated = await contentStore.hydrateAssignment({
      id: '11111111-1111-4111-8111-111111111111',
      instructions: prepared.inlineText,
      content_r2_key: prepared.r2Key,
      content_sha256: prepared.sha256,
    });
    assert.equal(hydrated.instructions, 'Write a 250-word essay on renewable energy.');
    assert.equal('content_r2_key' in hydrated, false);

    await contentStore.cleanupKeys([prepared.r2Key]);
    assert.equal(store.size, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
