import 'reflect-metadata';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  DEEP_LISTENING_GROUPS,
  DEEP_LISTENING_QUESTIONS,
} from '../apps/api/src/modules/first-conversation/bank/deep-listening-bank';
import {
  DEEP_READING_GROUPS,
  DEEP_READING_QUESTIONS,
} from '../apps/api/src/modules/first-conversation/bank/deep-reading-bank';
import {
  PracticeManifestError,
  preparePracticeBank,
} from '../apps/api/src/modules/exams/practice-bank-import';
import { validateAttachmentUpload } from '../apps/api/src/shared/storage/file-policy';
import { sha256Hex } from '../apps/api/src/shared/storage/r2-sigv4';
import {
  buildCuratedInternalProductivePapers,
  dedupeIrfanRowsBySubjectArea,
  dedupeIrfanRowsByTopic,
  packageInternalToeicListeningPapers,
  packageInternalToeicReadingPapers,
  transformBoolQReadingRows,
  transformChilliesWritingRows,
  transformIrfanReadingRows,
  transformJackrongWritingRows,
  transformLuchoBazzListeningPaper,
  transformLuchoBazzReadingTest,
  transformLuchoBazzWritingPaper,
  transformSpeakingQaRows,
  transformTyaSpeakingPapers,
  transformUniMoeListeningPapers,
  type BoolQRow,
  type ChilliesWritingRow,
  type InternalAssetLookup,
  type IrfanReadingRow,
  type JackrongWritingRow,
  type LuchoBazzListeningManifest,
  type LuchoBazzReadingTest,
  type LuchoBazzWritingTest,
  type ManifestPaperEntry,
  type PracticeBankManifestV2,
  type SpeakingQaRow,
  type TyaSpeakingPart1Topic,
  type TyaSpeakingPart2Card,
  type UniMoeListeningRow,
  type VerifiedAudioAssetRef,
  type VerifiedMediaAssetRef,
} from './lib/practice-bank-etl';

const FETCH_TIMEOUT_MS = 30_000;
const MEDIA_FETCH_TIMEOUT_MS = 60_000;
const MAX_MEDIA_DOWNLOAD_BYTES = 10 * 1024 * 1024;
const PUBLIC_ROOT = resolve('apps/web/public');
const LUCHOBAZZ_RAW_BASE = 'https://raw.githubusercontent.com/LuchoBazz/ielts-ai-dataset/main';
const TYA_SPEAKING_RAW_BASE =
  'https://raw.githubusercontent.com/tya123233/ielts-speaking-questions-2026-sep-dec/main';

interface SourceAuditRecord {
  dataset: string;
  license: string;
  rights_url: string | null;
  status: 'accepted' | 'rejected_unavailable' | 'rejected_quality_gate' | 'skipped_offline';
  papers_built: number;
  questions_built: number;
  attachments_built: number;
  note: string;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  options?: { maxRetries?: number },
): Promise<{ ok: boolean; status: number; data?: T }> {
  const maxRetries = options?.maxRetries ?? 4;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (
        (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) &&
        attempt < maxRetries
      ) {
        const retryAfterSec = Number(res.headers.get('retry-after') ?? '0');
        const waitMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(35_000, Math.ceil(retryAfterSec * 1000) + 250)
            : Math.min(20_000, 2000 * 2 ** attempt);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      if (!res.ok) return { ok: false, status: res.status };
      const data = (await res.json()) as T;
      return { ok: true, status: res.status, data };
    } catch {
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, Math.min(8000, 1000 * 2 ** attempt)));
        continue;
      }
      return { ok: false, status: 0 };
    }
  }
  return { ok: false, status: 0 };
}

async function fetchTextWithTimeout(
  url: string,
): Promise<{ ok: boolean; status: number; text?: string }> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return { ok: false, status: res.status };
    const text = await res.text();
    return { ok: true, status: res.status, text };
  } catch {
    return { ok: false, status: 0 };
  }
}

let hfCacheDir: string | null = null;
let lastHfFetchAt = 0;

async function fetchHfRows<T>(
  dataset: string,
  config: string,
  split: string,
  length: number,
  offset = 0,
): Promise<T[]> {
  const cacheKey = sha256Hex(
    Buffer.from(`${dataset}|${config}|${split}|${offset}|${length}`, 'utf8'),
  ).slice(0, 24);
  const cachePath = hfCacheDir ? join(hfCacheDir, `${cacheKey}.json`) : null;
  if (cachePath) {
    try {
      const cached = JSON.parse(await readFile(cachePath, 'utf8')) as T[];
      if (Array.isArray(cached) && cached.length > 0) return cached;
    } catch {
      // Cache miss; fetch live below.
    }
  }

  const sinceLast = Date.now() - lastHfFetchAt;
  if (sinceLast < 500) {
    await new Promise((r) => setTimeout(r, 500 - sinceLast));
  }
  lastHfFetchAt = Date.now();

  const url =
    `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(dataset)}` +
    `&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}` +
    `&offset=${offset}&length=${length}`;
  const res = await fetchJsonWithTimeout<{ rows?: Array<{ row: T }> }>(url, { maxRetries: 4 });
  if (!res.ok || !Array.isArray(res.data?.rows)) {
    throw new Error(`Failed to fetch HF rows for ${dataset} (HTTP ${res.status})`);
  }
  const rows = res.data.rows.map((entry) => entry.row);
  if (cachePath && rows.length > 0) {
    await writeFile(cachePath, JSON.stringify(rows), 'utf8').catch(() => undefined);
  }
  return rows;
}

async function fetchIrfanTrainJsonlRows(
  offsets: readonly number[],
  perOffset: number,
): Promise<IrfanReadingRow[]> {
  const url =
    'https://huggingface.co/datasets/irfanhossainsust/ielts-style-reading-passage3/resolve/main/tests/train.jsonl';
  const cachePath = hfCacheDir ? join(hfCacheDir, 'irfan-tests-train.jsonl') : null;
  let rawText: string | null = null;
  if (cachePath) {
    rawText = await readFile(cachePath, 'utf8').catch(() => null);
  }
  if (!rawText) {
    const res = await fetch(url, { signal: AbortSignal.timeout(MEDIA_FETCH_TIMEOUT_MS) });
    if (!res.ok) {
      throw new Error(`Failed to download irfan tests/train.jsonl (HTTP ${res.status})`);
    }
    rawText = await res.text();
    if (cachePath && rawText.length > 0) {
      await writeFile(cachePath, rawText, 'utf8').catch(() => undefined);
    }
  }

  const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const buckets: IrfanReadingRow[][] = [];
  for (const offset of offsets) {
    const chunk: IrfanReadingRow[] = [];
    for (let j = 0; j < perOffset; j += 1) {
      const line = lines[offset + j];
      if (!line) break;
      try {
        chunk.push(JSON.parse(line) as IrfanReadingRow);
      } catch {
        // Ignore malformed line if any.
      }
    }
    if (chunk.length > 0) buckets.push(chunk);
  }
  if (buckets.length === 0) {
    throw new Error('No rows parsed from irfan tests/train.jsonl');
  }
  const merged: IrfanReadingRow[] = [];
  const maxLen = Math.max(...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const bucket of buckets) {
      const item = bucket[i];
      if (item !== undefined) merged.push(item);
    }
  }
  return merged;
}

async function fetchHfStratifiedRows<T>(
  dataset: string,
  config: string,
  split: string,
  offsets: readonly number[],
  perOffset: number,
): Promise<T[]> {
  const buckets: T[][] = [];
  for (const offset of offsets) {
    try {
      const chunk = await fetchHfRows<T>(dataset, config, split, perOffset, offset);
      if (chunk.length > 0) buckets.push(chunk);
    } catch {
      // Skip out-of-range offsets gracefully while preserving earlier buckets.
    }
  }
  if (buckets.length === 0) {
    throw new Error(`Failed to fetch stratified HF rows for ${dataset}`);
  }
  // Interleave buckets round-robin so contiguous slices span diverse topics.
  const merged: T[] = [];
  const maxLen = Math.max(...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const bucket of buckets) {
      const item = bucket[i];
      if (item !== undefined) merged.push(item);
    }
  }
  return merged;
}

async function downloadVerifiedMedia(
  url: string,
  destPath: string,
  fileName: string,
  expectedMimeType: 'audio/wav' | 'audio/mpeg' | 'image/jpeg',
): Promise<{ fileName: string; mimeType: string; sha256: string; sizeBytes: number } | null> {
  try {
    const existing = await stat(destPath).catch(() => null);
    if (existing?.isFile() && existing.size > 0 && existing.size <= MAX_MEDIA_DOWNLOAD_BYTES) {
      try {
        const cached = await readFile(destPath);
        const validated = validateAttachmentUpload(
          { originalName: fileName, reportedMimeType: expectedMimeType, buffer: cached },
          MAX_MEDIA_DOWNLOAD_BYTES,
        );
        return {
          fileName: validated.fileName,
          mimeType: validated.mimeType,
          sha256: sha256Hex(cached),
          sizeBytes: cached.length,
        };
      } catch {
        // Cached file failed verification; re-download fresh copy below.
      }
    }

    const res = await fetch(url, { signal: AbortSignal.timeout(MEDIA_FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    const contentLen = Number(res.headers.get('content-length') ?? '0');
    if (contentLen > MAX_MEDIA_DOWNLOAD_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_MEDIA_DOWNLOAD_BYTES) return null;

    const validated = validateAttachmentUpload(
      { originalName: fileName, reportedMimeType: expectedMimeType, buffer: buf },
      MAX_MEDIA_DOWNLOAD_BYTES,
    );
    await writeFile(destPath, buf);
    return {
      fileName: validated.fileName,
      mimeType: validated.mimeType,
      sha256: sha256Hex(buf),
      sizeBytes: buf.length,
    };
  } catch {
    return null;
  }
}

async function stageInternalToeicAssets(assetsDir: string): Promise<InternalAssetLookup> {
  const map = new Map<
    string,
    { fileName: string; mimeType: string; localPath: string; sha256: string }
  >();

  for (const group of DEEP_LISTENING_GROUPS) {
    for (const [publicPath, mimeType, prefix] of [
      [group.audioPath, 'audio/wav', 'toeic-audio'],
      [group.imagePath, 'image/jpeg', 'toeic-img'],
    ] as const) {
      if (!publicPath || map.has(publicPath)) continue;
      const rel = publicPath.replace(/^\/+/, '');
      const srcPath = resolve(PUBLIC_ROOT, rel);
      const base = basename(srcPath);
      const destFileName = `${prefix}-${base}`;
      const destPath = join(assetsDir, destFileName);
      await copyFile(srcPath, destPath);
      const buf = await readFile(destPath);
      const validated = validateAttachmentUpload(
        { originalName: destFileName, reportedMimeType: mimeType, buffer: buf },
        10 * 1024 * 1024,
      );
      map.set(publicPath, {
        fileName: validated.fileName,
        mimeType: validated.mimeType,
        localPath: `assets/${destFileName}`,
        sha256: sha256Hex(buf),
      });
    }
  }
  return map;
}

const USAGE =
  'Usage: npm run practice:crawl -- [--out-dir <dir>] [--max-unimoe-audio <n>] [--offline-only]\n' +
  'Crawls verified open-licensed GitHub & HuggingFace datasets + packages internal TOEIC banks into a 4-skill validated R2 manifest package.';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'out-dir': { type: 'string' },
      'max-unimoe-audio': { type: 'string' },
      'offline-only': { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  const outDir = resolve(values['out-dir'] ?? '.data/practice-bank-r2-package');
  const assetsDir = join(outDir, 'assets');
  const maxUniMoeAudio = Math.max(
    6,
    Math.min(50, Number(values['max-unimoe-audio'] ?? '36') || 36),
  );
  const offlineOnly = Boolean(values['offline-only']);
  const verifiedOn = new Date().toISOString().slice(0, 10);

  await mkdir(assetsDir, { recursive: true });
  hfCacheDir = join(outDir, 'hf-cache');
  await mkdir(hfCacheDir, { recursive: true });

  const allPapers: ManifestPaperEntry[] = [];
  const audits: SourceAuditRecord[] = [];

  // 1. Package internal FluentDuo TOEIC Listening (with real WAV + JPG) & TOEIC Reading + Curated Productive Packs.
  const toeicAssets = await stageInternalToeicAssets(assetsDir);
  const toeicListeningPapers = packageInternalToeicListeningPapers(
    DEEP_LISTENING_GROUPS,
    DEEP_LISTENING_QUESTIONS,
    toeicAssets,
    verifiedOn,
  );
  const toeicReadingPapers = packageInternalToeicReadingPapers(
    DEEP_READING_GROUPS,
    DEEP_READING_QUESTIONS,
    verifiedOn,
  );
  const internalProductivePapers = buildCuratedInternalProductivePapers(verifiedOn);

  allPapers.push(...toeicListeningPapers, ...toeicReadingPapers, ...internalProductivePapers);
  audits.push({
    dataset: 'FluentDuo/internal-toeic-deep-bank',
    license: 'FluentDuo-Internal',
    rights_url: null,
    status: 'accepted',
    papers_built:
      toeicListeningPapers.length + toeicReadingPapers.length + internalProductivePapers.length,
    questions_built: [
      ...toeicListeningPapers,
      ...toeicReadingPapers,
      ...internalProductivePapers,
    ].reduce((acc, p) => acc + p.questions.length, 0),
    attachments_built: toeicListeningPapers.reduce(
      (acc, p) => acc + (p.attachments?.length ?? 0),
      0,
    ),
    note: 'Packaged TOEIC Parts 1-7 (with verified WAV audio & JPG photos) + TOEIC/CEFR/General Writing & Speaking rubric packs.',
  });

  if (!offlineOnly) {
    // 2. GitHub LuchoBazz/ielts-ai-dataset (CC-BY-4.0) -> Listening (MP3) + Academic Reading + Academic Writing (Task 1 JPEG chart + Task 2)
    try {
      const licRes = await fetchTextWithTimeout(`${LUCHOBAZZ_RAW_BASE}/LICENSE`);
      if (!licRes.ok || !licRes.text || !/Creative Commons Attribution 4\.0/i.test(licRes.text)) {
        throw new Error(`GitHub LICENSE verification failed (HTTP ${licRes.status})`);
      }

      const luchoBuilt: ManifestPaperEntry[] = [];
      let verifiedMp3Count = 0;
      let readingBuiltCount = 0;
      let verifiedJpegCount = 0;

      // 2a. Listening with verified MP3 audio (4.6-6.5 MB per section)
      const listenBase = `${LUCHOBAZZ_RAW_BASE}/datasets/practice-drills/listening/ielts-listening-band-8.0-test-001`;
      const listenManifestRes = await fetchJsonWithTimeout<LuchoBazzListeningManifest>(
        `${listenBase}/manifest.json`,
      );
      if (listenManifestRes.ok && listenManifestRes.data) {
        const sectionAudio = new Map<number, VerifiedMediaAssetRef>();
        for (const section of listenManifestRes.data.sections ?? []) {
          const secNum = section.section_number;
          if (!Number.isInteger(secNum) || secNum < 1 || secNum > 4) continue;
          const fileName = `luchobazz-band8-section-${secNum}.mp3`;
          const destPath = join(assetsDir, fileName);
          const verified = await downloadVerifiedMedia(
            `${listenBase}/section-${secNum}.mp3`,
            destPath,
            fileName,
            'audio/mpeg',
          );
          if (!verified) continue;
          verifiedMp3Count += 1;
          sectionAudio.set(secNum, {
            fileName: verified.fileName,
            mimeType: verified.mimeType,
            localPath: `assets/${fileName}`,
            sha256: verified.sha256,
          });
        }
        const listenPaper = transformLuchoBazzListeningPaper(
          listenManifestRes.data,
          sectionAudio,
          verifiedOn,
          { slug: 'ielts-listening-band-8-0-test-001', cefrOverride: 'C1' },
        );
        if (listenPaper) luchoBuilt.push(listenPaper);
      }

      // 2b. Academic Reading (Band 7.0, 8.0, 9.0 + Synthetic Official Mock)
      const readingSpecs = [
        {
          path: 'datasets/practice-drills/reading/ielts-reading-academic-band-7.0-test-001.json',
          slugPrefix: 'band7-001',
          cefrOverride: 'B2' as const,
        },
        {
          path: 'datasets/practice-drills/reading/ielts-reading-academic-band-8.0-test-001.json',
          slugPrefix: 'band8-001',
          cefrOverride: 'C1' as const,
        },
        {
          path: 'datasets/practice-drills/reading/ielts-reading-academic-band-9.0-test-001.json',
          slugPrefix: 'band9-001',
          cefrOverride: 'C2' as const,
        },
        {
          path: 'datasets/synthetic-official-mocks/reading/ielts-reading-academic-001.json',
          slugPrefix: 'mock-001',
          cefrOverride: 'B2' as const,
        },
      ];
      for (const spec of readingSpecs) {
        const res = await fetchJsonWithTimeout<LuchoBazzReadingTest>(
          `${LUCHOBAZZ_RAW_BASE}/${spec.path}`,
        );
        if (!res.ok || !res.data) continue;
        const builtPassages = transformLuchoBazzReadingTest(res.data, verifiedOn, {
          slugPrefix: spec.slugPrefix,
          cefrOverride: spec.cefrOverride,
        });
        readingBuiltCount += builtPassages.length;
        luchoBuilt.push(...builtPassages);
      }

      // 2c. Academic Writing Task 1 (with real chart JPEG) + Task 2
      const writingSpecs = [
        {
          jsonPath:
            'datasets/practice-drills/writing/ielts-writing-academic-band-8.0-test-001.json',
          jpegPath:
            'datasets/practice-drills/writing/ielts-writing-academic-band-8.0-test-001.jpeg',
          fileName: 'luchobazz-writing-band8-001-chart.jpeg',
          slug: 'writing-band8-001',
          cefrOverride: 'C1' as const,
        },
        {
          jsonPath: 'datasets/synthetic-official-mocks/writing/ielts-writing-academic-001.json',
          jpegPath: 'datasets/synthetic-official-mocks/writing/ielts-writing-academic-001.jpeg',
          fileName: 'luchobazz-writing-mock-001-chart.jpeg',
          slug: 'writing-mock-001',
          cefrOverride: 'B2' as const,
        },
      ];
      for (const spec of writingSpecs) {
        const [jsonRes, imgVerified] = await Promise.all([
          fetchJsonWithTimeout<LuchoBazzWritingTest>(`${LUCHOBAZZ_RAW_BASE}/${spec.jsonPath}`),
          downloadVerifiedMedia(
            `${LUCHOBAZZ_RAW_BASE}/${spec.jpegPath}`,
            join(assetsDir, spec.fileName),
            spec.fileName,
            'image/jpeg',
          ),
        ]);
        if (!jsonRes.ok || !jsonRes.data) continue;
        const chartAsset: VerifiedMediaAssetRef | null = imgVerified
          ? {
              fileName: imgVerified.fileName,
              mimeType: imgVerified.mimeType,
              localPath: `assets/${spec.fileName}`,
              sha256: imgVerified.sha256,
            }
          : null;
        if (chartAsset) verifiedJpegCount += 1;
        const writingPaper = transformLuchoBazzWritingPaper(jsonRes.data, chartAsset, verifiedOn, {
          slug: spec.slug,
          cefrOverride: spec.cefrOverride,
        });
        if (writingPaper) luchoBuilt.push(writingPaper);
      }

      if (luchoBuilt.length === 0) {
        throw new Error('No valid IELTS papers built from GitHub LuchoBazz/ielts-ai-dataset');
      }

      allPapers.push(...luchoBuilt);
      audits.push({
        dataset: 'LuchoBazz/ielts-ai-dataset',
        license: 'CC-BY-4.0',
        rights_url: 'https://github.com/LuchoBazz/ielts-ai-dataset/blob/main/LICENSE',
        status: 'accepted',
        papers_built: luchoBuilt.length,
        questions_built: luchoBuilt.reduce((a, p) => a + p.questions.length, 0),
        attachments_built: luchoBuilt.reduce((a, p) => a + (p.attachments?.length ?? 0), 0),
        note: `Verified GitHub CC-BY-4.0 IELTS bank: ${verifiedMp3Count} MP3 listening tracks + ${readingBuiltCount} Academic Reading passages + ${verifiedJpegCount} Writing Task 1 JPEG charts & Task 2 essays with ielts_band_9 rubrics.`,
      });
    } catch (err) {
      audits.push({
        dataset: 'LuchoBazz/ielts-ai-dataset',
        license: 'CC-BY-4.0',
        rights_url: 'https://github.com/LuchoBazz/ielts-ai-dataset/blob/main/LICENSE',
        status: 'rejected_unavailable',
        papers_built: 0,
        questions_built: 0,
        attachments_built: 0,
        note: err instanceof Error ? err.message : 'GitHub fetch error',
      });
    }

    // 3. GitHub tya123233/ielts-speaking-questions-2026-sep-dec (CC-BY-4.0) -> Structured IELTS Speaking Part 1/2/3
    try {
      const licRes = await fetchTextWithTimeout(`${TYA_SPEAKING_RAW_BASE}/LICENSE`);
      if (!licRes.ok || !licRes.text || !/Attribution 4\.0/i.test(licRes.text)) {
        throw new Error(`GitHub LICENSE verification failed (HTTP ${licRes.status})`);
      }
      const [p1Res, p2Res] = await Promise.all([
        fetchJsonWithTimeout<TyaSpeakingPart1Topic[]>(`${TYA_SPEAKING_RAW_BASE}/data/part1.json`),
        fetchJsonWithTimeout<TyaSpeakingPart2Card[]>(`${TYA_SPEAKING_RAW_BASE}/data/part2.json`),
      ]);
      if (!p1Res.ok || !Array.isArray(p1Res.data) || !p2Res.ok || !Array.isArray(p2Res.data)) {
        throw new Error(
          `GitHub JSON fetch failed (part1 HTTP ${p1Res.status}, part2 HTTP ${p2Res.status})`,
        );
      }

      const tyaPapers = transformTyaSpeakingPapers(p1Res.data, p2Res.data, verifiedOn, [
        {
          slug: 'ielts-speaking-full-person-b2',
          title: 'IELTS Speaking Part 1–2–3 (B2) · Con người & Công việc/Học tập',
          summary:
            'Đề thi nói IELTS đủ 3 phần: phỏng vấn Part 1, thẻ gợi ý Cue Card Part 2 (chủ đề Con người) và thảo luận mở rộng Part 3 kèm Rubric Band 9.',
          cefr_level: 'B2',
          part1Slug: 'work-or-study',
          part2Category: 'person',
          topics: ['work and study', 'describing people', 'cue card'],
        },
        {
          slug: 'ielts-speaking-full-place-b2',
          title: 'IELTS Speaking Part 1–2–3 (B2) · Địa điểm & Không gian sống',
          summary:
            'Đề thi nói IELTS đủ 3 phần: phỏng vấn Part 1 về nhà ở, Cue Card Part 2 về địa điểm và thảo luận Part 3 về môi trường sống.',
          cefr_level: 'B2',
          part1Slug: 'home',
          part2Category: 'place',
          topics: ['accommodation', 'describing places', 'urban environment'],
        },
        {
          slug: 'ielts-speaking-full-object-c1',
          title: 'IELTS Speaking Part 1–2–3 (C1) · Văn hóa, Truyền thông & Trải nghiệm',
          summary:
            'Đề thi nói IELTS nâng cao đủ 3 phần kết hợp chủ đề du lịch (Part 1), Cue Card vật phẩm/tác phẩm (Part 2) và thảo luận văn hóa (Part 3).',
          cefr_level: 'C1',
          part1Slug: 'travelling',
          part2Category: 'object',
          topics: ['culture and media', 'describing objects', 'analytical speaking'],
        },
        {
          slug: 'ielts-speaking-full-event-c1',
          title: 'IELTS Speaking Part 1–2–3 (C1) · Sự kiện, Quyết định & Xã hội',
          summary:
            'Đề thi nói IELTS nâng cao đủ 3 phần gồm ứng xử giao tiếp (Part 1), Cue Card sự kiện/quyết định quan trọng (Part 2) và thảo luận Part 3.',
          cefr_level: 'C1',
          part1Slug: 'politeness',
          part2Category: 'event',
          topics: ['decision making', 'describing events', 'social issues'],
        },
        {
          slug: 'ielts-speaking-full-person-set2-b2',
          title: 'IELTS Speaking Part 1–2–3 (B2) · Quê hương & Nhân vật truyền cảm hứng',
          summary:
            'Đề thi nói IELTS đủ 3 phần gồm phỏng vấn quê hương (Part 1), Cue Card miêu tả nhân vật (Part 2) và thảo luận mở rộng Part 3.',
          cefr_level: 'B2',
          part1Slug: 'hometown',
          part2Category: 'person',
          topics: ['hometown', 'role models', 'cue card'],
        },
        {
          slug: 'ielts-speaking-full-place-set2-b2',
          title: 'IELTS Speaking Part 1–2–3 (B2) · Đô thị & Địa điểm đáng nhớ',
          summary:
            'Đề thi nói IELTS đủ 3 phần gồm đời sống thành phố (Part 1), Cue Card miêu tả địa điểm (Part 2) và thảo luận quy hoạch Part 3.',
          cefr_level: 'B2',
          part1Slug: 'your-city',
          part2Category: 'place',
          topics: ['city life', 'memorable places', 'urban planning'],
        },
        {
          slug: 'ielts-speaking-full-object-set2-b2',
          title: 'IELTS Speaking Part 1–2–3 (B2) · Âm nhạc, Sáng tạo & Vật phẩm',
          summary:
            'Đề thi nói IELTS đủ 3 phần gồm chủ đề âm nhạc (Part 1), Cue Card miêu tả đồ vật/tác phẩm (Part 2) và thảo luận nghệ thuật Part 3.',
          cefr_level: 'B2',
          part1Slug: 'music',
          part2Category: 'object',
          topics: ['music', 'creative objects', 'everyday culture'],
        },
        {
          slug: 'ielts-speaking-full-event-set2-b2',
          title: 'IELTS Speaking Part 1–2–3 (B2) · Thầy cô, Học tập & Sự kiện đáng nhớ',
          summary:
            'Đề thi nói IELTS đủ 3 phần gồm chủ đề giáo viên (Part 1), Cue Card trải nghiệm sự kiện (Part 2) và thảo luận giáo dục Part 3.',
          cefr_level: 'B2',
          part1Slug: 'teachers',
          part2Category: 'event',
          topics: ['teachers', 'learning experiences', 'education'],
        },
        {
          slug: 'ielts-speaking-full-person-set3-c1',
          title: 'IELTS Speaking Part 1–2–3 (C1) · Mạng xã hội & Kết nối con người',
          summary:
            'Đề thi nói IELTS nâng cao đủ 3 phần gồm chủ đề mạng xã hội (Part 1), Cue Card miêu tả con người (Part 2) và phân tích xã hội Part 3.',
          cefr_level: 'C1',
          part1Slug: 'social-media',
          part2Category: 'person',
          topics: ['social media', 'interpersonal skills', 'digital society'],
        },
        {
          slug: 'ielts-speaking-full-place-set3-c1',
          title: 'IELTS Speaking Part 1–2–3 (C1) · Công nghệ, Trang web & Không gian công cộng',
          summary:
            'Đề thi nói IELTS nâng cao đủ 3 phần gồm thói quen dùng website (Part 1), Cue Card không gian/địa điểm (Part 2) và thảo luận Part 3.',
          cefr_level: 'C1',
          part1Slug: 'websites',
          part2Category: 'place',
          topics: ['websites', 'public spaces', 'modern life'],
        },
        {
          slug: 'ielts-speaking-full-object-set3-c1',
          title: 'IELTS Speaking Part 1–2–3 (C1) · Tiêu dùng, Mua sắm & Giá trị vật chất',
          summary:
            'Đề thi nói IELTS nâng cao đủ 3 phần gồm chủ đề mua sắm (Part 1), Cue Card vật phẩm giá trị (Part 2) và thảo luận tiêu dùng Part 3.',
          cefr_level: 'C1',
          part1Slug: 'shopping',
          part2Category: 'object',
          topics: ['shopping', 'consumer choices', 'material value'],
        },
        {
          slug: 'ielts-speaking-full-event-set3-c1',
          title: 'IELTS Speaking Part 1–2–3 (C1) · Môi trường, Tái chế & Thay đổi cộng đồng',
          summary:
            'Đề thi nói IELTS nâng cao đủ 3 phần gồm bảo vệ môi trường (Part 1), Cue Card sự kiện/hành động (Part 2) và thảo luận bền vững Part 3.',
          cefr_level: 'C1',
          part1Slug: 'rubbish-recycling',
          part2Category: 'event',
          topics: ['recycling', 'sustainability', 'community action'],
        },
        {
          slug: 'ielts-speaking-full-person-set4-b2',
          title: 'IELTS Speaking Part 1–2–3 (B2) · Cơ hội phát triển & Người dẫn dắt',
          summary:
            'Đề thi nói IELTS đủ 3 phần gồm chủ đề cơ hội học tập (Part 1), Cue Card miêu tả người có ảnh hưởng (Part 2) và thảo luận Part 3.',
          cefr_level: 'B2',
          part1Slug: 'opportunities',
          part2Category: 'person',
          topics: ['opportunities', 'mentorship', 'personal growth'],
        },
        {
          slug: 'ielts-speaking-full-place-set4-b2',
          title:
            'IELTS Speaking Part 1–2–3 (B2) · Quảng cáo, Truyền thông & Không gian trải nghiệm',
          summary:
            'Đề thi nói IELTS đủ 3 phần gồm chủ đề quảng cáo (Part 1), Cue Card địa điểm ấn tượng (Part 2) và thảo luận truyền thông Part 3.',
          cefr_level: 'B2',
          part1Slug: 'advertisements',
          part2Category: 'place',
          topics: ['advertisements', 'public venues', 'media influence'],
        },
        {
          slug: 'ielts-speaking-full-object-set4-c1',
          title: 'IELTS Speaking Part 1–2–3 (C1) · Trường trung học, Tri thức & Công cụ học tập',
          summary:
            'Đề thi nói IELTS nâng cao đủ 3 phần gồm kỷ niệm trường học (Part 1), Cue Card vật phẩm/kiến thức (Part 2) và thảo luận Part 3.',
          cefr_level: 'C1',
          part1Slug: 'secondary-school',
          part2Category: 'object',
          topics: ['secondary school', 'knowledge tools', 'lifelong learning'],
        },
        {
          slug: 'ielts-speaking-full-event-set4-c1',
          title: 'IELTS Speaking Part 1–2–3 (C1) · Dinh dưỡng, Sức khỏe & Dịp đặc biệt',
          summary:
            'Đề thi nói IELTS nâng cao đủ 3 phần gồm thói quen ăn uống lành mạnh (Part 1), Cue Card dịp đáng nhớ (Part 2) và thảo luận Part 3.',
          cefr_level: 'C1',
          part1Slug: 'fruit-vegetables',
          part2Category: 'event',
          topics: ['healthy eating', 'special occasions', 'well-being'],
        },
      ]);

      if (tyaPapers.length === 0) {
        throw new Error('No valid IELTS Speaking papers built from GitHub tya123233 dataset');
      }

      allPapers.push(...tyaPapers);
      audits.push({
        dataset: 'tya123233/ielts-speaking-questions-2026-sep-dec',
        license: 'CC-BY-4.0',
        rights_url:
          'https://github.com/tya123233/ielts-speaking-questions-2026-sep-dec/blob/main/LICENSE',
        status: 'accepted',
        papers_built: tyaPapers.length,
        questions_built: tyaPapers.reduce((a, p) => a + p.questions.length, 0),
        attachments_built: 0,
        note: `Verified GitHub CC-BY-4.0 IELTS Speaking 2026 bank: ${tyaPapers.length} structured Part 1 + Part 2 Cue Card + Part 3 papers with 4-criterion ielts_band_9 rubrics.`,
      });
    } catch (err) {
      audits.push({
        dataset: 'tya123233/ielts-speaking-questions-2026-sep-dec',
        license: 'CC-BY-4.0',
        rights_url:
          'https://github.com/tya123233/ielts-speaking-questions-2026-sep-dec/blob/main/LICENSE',
        status: 'rejected_unavailable',
        papers_built: 0,
        questions_built: 0,
        attachments_built: 0,
        note: err instanceof Error ? err.message : 'GitHub fetch error',
      });
    }

    // 4. Audit testliai dataset — verified MIT license, but rejected at accuracy gate due to corrupted synthetic answer keys.
    audits.push({
      dataset: 'testliai/english-exam-vietnamese-national-hs-graduation',
      license: 'MIT',
      rights_url:
        'https://huggingface.co/datasets/testliai/english-exam-vietnamese-national-hs-graduation',
      status: 'rejected_quality_gate',
      papers_built: 0,
      questions_built: 0,
      attachments_built: 0,
      note: 'Rejected by Content Validation accuracy gate: sampled synthetic items contain broken English and mismatched answer keys; substituted with Google Research BoolQ (CC-BY-SA-3.0).',
    });

    // 5. irfanhossainsust/ielts-style-reading-passage3 (MIT) -> Stratified IELTS + CEFR Academic Reading across distinct domains & topics
    try {
      const rawRows = await fetchIrfanTrainJsonlRows(
        [0, 115, 230, 345, 460, 575, 690, 805, 900],
        2,
      );
      const rows = dedupeIrfanRowsBySubjectArea(rawRows);
      const ieltsReading: ManifestPaperEntry[] = [];
      const cefrReading: ManifestPaperEntry[] = [];
      const usedRowIds = new Set<string>();
      const usedSubjectAreas = new Set<string>();
      for (const row of rows) {
        if (ieltsReading.length < 5) {
          const builtOne = transformIrfanReadingRows([row], verifiedOn, {
            track: 'ielts',
            idPrefix: 'irfan-ielts',
          });
          if (builtOne[0]) {
            ieltsReading.push(builtOne[0]);
            usedRowIds.add(row.id);
            if (row.subject_area) usedSubjectAreas.add(row.subject_area);
          }
        } else if (cefrReading.length < 3) {
          const builtOne = transformIrfanReadingRows([row], verifiedOn, {
            track: 'cefr',
            cefrOverride: 'B2',
            idPrefix: 'irfan-cefr',
          });
          if (builtOne[0]) {
            cefrReading.push(builtOne[0]);
            usedRowIds.add(row.id);
            if (row.subject_area) usedSubjectAreas.add(row.subject_area);
          }
        } else {
          break;
        }
      }

      // Additive expansion batch 2 (reads directly from cached HF Hub JSONL; preserves exact hashes of batch 1 papers above)
      const rawRowsBatch2 = await fetchIrfanTrainJsonlRows(
        [35, 75, 155, 195, 270, 310, 390, 430, 510, 550, 630, 670, 750, 790, 860, 920],
        3,
      );
      const rowsBatch2 = dedupeIrfanRowsByTopic(rawRowsBatch2, {
        excludeIds: usedRowIds,
        preferNewSubjectAreas: usedSubjectAreas,
      });
      for (const row of rowsBatch2) {
        if (ieltsReading.length < 15) {
          const builtOne = transformIrfanReadingRows([row], verifiedOn, {
            track: 'ielts',
            idPrefix: 'irfan-ielts',
          });
          if (builtOne[0]) {
            ieltsReading.push(builtOne[0]);
            usedRowIds.add(row.id);
          }
        } else if (cefrReading.length < 9) {
          const builtOne = transformIrfanReadingRows([row], verifiedOn, {
            track: 'cefr',
            cefrOverride: 'B2',
            idPrefix: 'irfan-cefr',
          });
          if (builtOne[0]) {
            cefrReading.push(builtOne[0]);
            usedRowIds.add(row.id);
          }
        } else {
          break;
        }
      }

      const built = [...ieltsReading, ...cefrReading];
      const domains = built.map((p) => p.topics[0] || p.title).filter(Boolean);
      allPapers.push(...built);
      audits.push({
        dataset: 'irfanhossainsust/ielts-style-reading-passage3',
        license: 'MIT',
        rights_url:
          'https://huggingface.co/datasets/irfanhossainsust/ielts-style-reading-passage3/blob/main/README.md',
        status: 'accepted',
        papers_built: built.length,
        questions_built: built.reduce((a, p) => a + p.questions.length, 0),
        attachments_built: 0,
        note: `Stratified academic reading passages deduplicated across ${domains.length} distinct passages (${ieltsReading.length} IELTS + ${cefrReading.length} CEFR).`,
      });
    } catch (err) {
      audits.push({
        dataset: 'irfanhossainsust/ielts-style-reading-passage3',
        license: 'MIT',
        rights_url: 'https://huggingface.co/datasets/irfanhossainsust/ielts-style-reading-passage3',
        status: 'rejected_unavailable',
        papers_built: 0,
        questions_built: 0,
        attachments_built: 0,
        note: err instanceof Error ? err.message : 'Fetch error',
      });
    }

    // 6. Uni-MoE/College-Entrance-English-Examination-Listening-Part (Apache-2.0) + real WAV audio
    try {
      const jsonRes = await fetchJsonWithTimeout<UniMoeListeningRow[]>(
        'https://huggingface.co/datasets/Uni-MoE/College-Entrance-English-Examination-Listening-Part/resolve/main/high_exam.json',
      );
      if (!jsonRes.ok || !Array.isArray(jsonRes.data)) {
        throw new Error(`high_exam.json fetch failed (HTTP ${jsonRes.status})`);
      }
      const verifiedItems: Array<{ row: UniMoeListeningRow; audioAsset: VerifiedAudioAssetRef }> =
        [];
      const seenAudio = new Set<string>();
      for (const row of jsonRes.data) {
        if (verifiedItems.length >= maxUniMoeAudio) break;
        if (!row.audio || seenAudio.has(row.audio)) continue;
        // Prefer short single-item dialogues (subtitles 1..5 are ~1-2MB WAV files).
        if (typeof row.subtitle === 'number' && row.subtitle > 5) continue;
        seenAudio.add(row.audio);
        const safeName = `unimoe-${basename(row.audio).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const destPath = join(assetsDir, safeName);
        const audioUrl = `https://huggingface.co/datasets/Uni-MoE/College-Entrance-English-Examination-Listening-Part/resolve/main/audio/${encodeURIComponent(row.audio)}`;
        const verified = await downloadVerifiedMedia(audioUrl, destPath, safeName, 'audio/wav');
        if (!verified) continue;
        verifiedItems.push({
          row,
          audioAsset: {
            fileName: verified.fileName,
            localPath: `assets/${safeName}`,
            sha256: verified.sha256,
          },
        });
      }

      // Preserve exact slices 0..5, 6..11, 12..17 for the first 3 papers so existing R2 hashes never conflict.
      const basePerTrack =
        verifiedItems.length >= 18 ? 6 : Math.max(2, Math.floor(verifiedItems.length / 3));
      const baseSpecs = [
        {
          slug: 'ielts-listening-dialogues-b2',
          title: 'IELTS Listening Section 1–2 · Hội thoại thực tế (B2)',
          summary:
            'Luyện nghe hội thoại giao tiếp & học thuật kèm tệp âm thanh WAV gốc trên R2 và transcript sau nộp bài.',
          exam_track: 'ielts' as const,
          cefr_level: 'B2' as const,
          topics: ['ielts listening', 'everyday dialogues', 'specific details'],
          sliceStart: 0,
          sliceCount: basePerTrack,
        },
        {
          slug: 'cefr-listening-b1',
          title: 'CEFR B1 Listening · Nghe hiểu tình huống đời sống',
          summary:
            'Bộ câu hỏi nghe hiểu hội thoại chuẩn B1 có tệp âm thanh WAV xác thực và giải thích chi tiết.',
          exam_track: 'cefr' as const,
          cefr_level: 'B1' as const,
          topics: ['cefr listening', 'daily conversation', 'shopping and travel'],
          sliceStart: basePerTrack,
          sliceCount: basePerTrack,
        },
        {
          slug: 'general-listening-b1',
          title: 'Giao tiếp tổng hợp · Nghe hiểu phản xạ hội thoại (B1)',
          summary:
            'Thực hành nghe nắm ý chính và chi tiết số liệu trong các tình huống giao tiếp hằng ngày.',
          exam_track: 'general' as const,
          cefr_level: 'B1' as const,
          topics: ['general listening', 'practical conversations', 'numbers and dates'],
          sliceStart: basePerTrack * 2,
          sliceCount:
            verifiedItems.length >= 18 ? basePerTrack : verifiedItems.length - basePerTrack * 2,
        },
      ];

      const extraCount = verifiedItems.length - basePerTrack * 3;
      const extraPerTrack = extraCount >= 6 ? Math.floor(extraCount / 3) : 0;
      const extraSpecs =
        extraPerTrack >= 2
          ? [
              {
                slug: 'ielts-listening-dialogues-b2-set2',
                title: 'IELTS Listening Section 1–2 · Hội thoại thực tế Bộ 2 (B2)',
                summary:
                  'Bộ 2 luyện nghe hội thoại ngắn chuẩn IELTS với tệp WAV xác thực trên R2 và transcript đối chiếu chi tiết.',
                exam_track: 'ielts' as const,
                cefr_level: 'B2' as const,
                topics: ['ielts listening', 'everyday dialogues', 'inference'],
                sliceStart: basePerTrack * 3,
                sliceCount: extraPerTrack,
              },
              {
                slug: 'cefr-listening-b1-set2',
                title: 'CEFR B1 Listening · Nghe hiểu tình huống đời sống Bộ 2',
                summary:
                  'Bộ 2 rèn kỹ năng bắt thông tin chi tiết về thời gian, kế hoạch và dịch vụ bằng tệp âm thanh WAV chuẩn.',
                exam_track: 'cefr' as const,
                cefr_level: 'B1' as const,
                topics: ['cefr listening', 'schedules and plans', 'daily conversation'],
                sliceStart: basePerTrack * 3 + extraPerTrack,
                sliceCount: extraPerTrack,
              },
              {
                slug: 'general-listening-b1-set2',
                title: 'Giao tiếp tổng hợp · Nghe hiểu phản xạ hội thoại Bộ 2 (B1)',
                summary:
                  'Bộ 2 luyện nghe phản xạ hội thoại ngắn trong sinh hoạt, đi lại và học tập kèm transcript giải thích.',
                exam_track: 'general' as const,
                cefr_level: 'B1' as const,
                topics: ['general listening', 'everyday conversations', 'quick comprehension'],
                sliceStart: basePerTrack * 3 + extraPerTrack * 2,
                sliceCount: verifiedItems.length - (basePerTrack * 3 + extraPerTrack * 2),
              },
            ]
          : [];

      const listeningPapers = transformUniMoeListeningPapers(verifiedItems, verifiedOn, [
        ...baseSpecs,
        ...extraSpecs,
      ]);
      allPapers.push(...listeningPapers);
      audits.push({
        dataset: 'Uni-MoE/College-Entrance-English-Examination-Listening-Part',
        license: 'Apache-2.0',
        rights_url:
          'https://huggingface.co/datasets/Uni-MoE/College-Entrance-English-Examination-Listening-Part/blob/main/README.md',
        status: 'accepted',
        papers_built: listeningPapers.length,
        questions_built: listeningPapers.reduce((a, p) => a + p.questions.length, 0),
        attachments_built: listeningPapers.reduce((a, p) => a + (p.attachments?.length ?? 0), 0),
        note: `Downloaded and magic-byte verified ${verifiedItems.length} real WAV audio clips + transcripts across IELTS, CEFR, and General tracks.`,
      });
    } catch (err) {
      audits.push({
        dataset: 'Uni-MoE/College-Entrance-English-Examination-Listening-Part',
        license: 'Apache-2.0',
        rights_url:
          'https://huggingface.co/datasets/Uni-MoE/College-Entrance-English-Examination-Listening-Part',
        status: 'rejected_unavailable',
        papers_built: 0,
        questions_built: 0,
        attachments_built: 0,
        note: err instanceof Error ? err.message : 'Fetch error',
      });
    }

    // 6. chillies/ielts-writing-task2-essays (CC-BY-4.0) -> IELTS + CEFR Writing with Rubrics
    try {
      const rows = await fetchHfStratifiedRows<ChilliesWritingRow>(
        'chillies/ielts-writing-task2-essays',
        'default',
        'train',
        [0, 260, 620, 1050, 1550, 2100],
        8,
      );
      const batch1Papers = transformChilliesWritingRows(rows, verifiedOn, [
        {
          slug: 'ielts-writing-society-b2',
          title: 'IELTS Writing Task 2 (B2) · Văn hóa, Xã hội & Đô thị',
          exam_track: 'ielts',
          cefr_level: 'B2',
          sliceStart: 0,
          sliceCount: 2,
        },
        {
          slug: 'ielts-writing-education-c1',
          title: 'IELTS Writing Task 2 (C1) · Giáo dục & Chính sách công',
          exam_track: 'ielts',
          cefr_level: 'C1',
          sliceStart: 2,
          sliceCount: 2,
        },
        {
          slug: 'cefr-writing-b2-essays',
          title: 'CEFR B2 Writing · Luận điểm & Lập luận học thuật',
          exam_track: 'cefr',
          cefr_level: 'B2',
          sliceStart: 4,
          sliceCount: 2,
        },
      ]);
      const batch1Prompts = batch1Papers.flatMap((p) => p.questions.map((q) => q.prompt));

      const rowsBatch2 = await fetchHfStratifiedRows<ChilliesWritingRow>(
        'chillies/ielts-writing-task2-essays',
        'default',
        'train',
        [2700, 4400, 6200, 7500],
        100,
      );
      const batch2Papers = transformChilliesWritingRows(
        rowsBatch2,
        verifiedOn,
        [
          {
            slug: 'ielts-writing-technology-b2',
            title: 'IELTS Writing Task 2 (B2) · Công nghệ, Truyền thông & Đời sống',
            exam_track: 'ielts',
            cefr_level: 'B2',
            sliceStart: 0,
            sliceCount: 2,
          },
          {
            slug: 'ielts-writing-environment-b2',
            title: 'IELTS Writing Task 2 (B2) · Môi trường, Năng lượng & Bền vững',
            exam_track: 'ielts',
            cefr_level: 'B2',
            sliceStart: 2,
            sliceCount: 2,
          },
          {
            slug: 'ielts-writing-economy-c1',
            title: 'IELTS Writing Task 2 (C1) · Kinh tế, Việc làm & Toàn cầu hóa',
            exam_track: 'ielts',
            cefr_level: 'C1',
            sliceStart: 4,
            sliceCount: 2,
          },
          {
            slug: 'ielts-writing-health-c1',
            title: 'IELTS Writing Task 2 (C1) · Y tế, Khoa học & Phúc lợi xã hội',
            exam_track: 'ielts',
            cefr_level: 'C1',
            sliceStart: 6,
            sliceCount: 2,
          },
          {
            slug: 'cefr-writing-b2-essays-set2',
            title: 'CEFR B2 Writing · Bài luận Quan điểm & Giải pháp Bộ 2',
            exam_track: 'cefr',
            cefr_level: 'B2',
            sliceStart: 8,
            sliceCount: 2,
          },
          {
            slug: 'cefr-writing-b2-essays-set3',
            title: 'CEFR B2 Writing · Bài luận So sánh Ưu – Nhược điểm Bộ 3',
            exam_track: 'cefr',
            cefr_level: 'B2',
            sliceStart: 10,
            sliceCount: 2,
          },
          {
            slug: 'cefr-writing-c1-essays-set4',
            title: 'CEFR C1 Writing · Phân tích Chính sách & Tư duy phản biện',
            exam_track: 'cefr',
            cefr_level: 'C1',
            sliceStart: 12,
            sliceCount: 2,
          },
        ],
        batch1Prompts,
      );

      const writingPapers = [...batch1Papers, ...batch2Papers];
      allPapers.push(...writingPapers);
      audits.push({
        dataset: 'chillies/ielts-writing-task2-essays',
        license: 'CC-BY-4.0',
        rights_url: 'https://creativecommons.org/licenses/by/4.0/',
        status: 'accepted',
        papers_built: writingPapers.length,
        questions_built: writingPapers.reduce((a, p) => a + p.questions.length, 0),
        attachments_built: 0,
        note: `Stratified unique IELTS/CEFR Task 2 essay prompts (${writingPapers.length} papers) with structured 4-criterion rubrics (near-duplicate filtered).`,
      });
    } catch (err) {
      audits.push({
        dataset: 'chillies/ielts-writing-task2-essays',
        license: 'CC-BY-4.0',
        rights_url: 'https://huggingface.co/datasets/chillies/ielts-writing-task2-essays',
        status: 'rejected_unavailable',
        papers_built: 0,
        questions_built: 0,
        attachments_built: 0,
        note: err instanceof Error ? err.message : 'Fetch error',
      });
    }

    // 7. Jackrong/IELTS-writing-feedback-reasoning (Apache-2.0)
    try {
      const rows = await fetchHfStratifiedRows<JackrongWritingRow>(
        'Jackrong/IELTS-writing-feedback-reasoning',
        'default',
        'train',
        [0, 90, 210, 350, 500],
        5,
      );
      const jrBatch1 = transformJackrongWritingRows(rows, verifiedOn);
      const jrBatch1Prompts = jrBatch1.flatMap((p) => p.questions.map((q) => q.prompt));

      const rowsBatch2 = await fetchHfStratifiedRows<JackrongWritingRow>(
        'Jackrong/IELTS-writing-feedback-reasoning',
        'default',
        'train',
        [1000, 4200],
        40,
      );
      const jrBatch2 = transformJackrongWritingRows(
        rowsBatch2,
        verifiedOn,
        [
          {
            slug: 'ielts-writing-examiner-b2-set2',
            title: 'IELTS Writing Task 2 (B2) · Đề Rubric Giám khảo Bộ 2',
            summary:
              'Bộ đề luyện viết học thuật IELTS Task 2 trình độ B2 kèm tiêu chí chấm 4 trục chuẩn giám khảo.',
            exam_track: 'ielts',
            cefr_level: 'B2',
            topics: ['ielts writing', 'balanced argument', 'examiner rubric'],
            sliceStart: 0,
            sliceCount: 2,
          },
          {
            slug: 'ielts-writing-examiner-c1-set3',
            title: 'IELTS Writing Task 2 (C1) · Đề Phân tích Chuyên sâu Bộ 3',
            summary:
              'Bộ đề IELTS Writing Task 2 nâng cao rèn tư duy phản biện, lập luận chặt chẽ và từ vựng C1.',
            exam_track: 'ielts',
            cefr_level: 'C1',
            topics: ['ielts writing', 'critical thinking', 'academic style'],
            sliceStart: 2,
            sliceCount: 2,
          },
          {
            slug: 'ielts-writing-examiner-c1-set4',
            title: 'IELTS Writing Task 2 (C1) · Đề Nguyên nhân – Giải pháp Bộ 4',
            summary:
              'Tuyển chọn đề IELTS Task 2 dạng nguyên nhân – giải pháp kèm Rubric 4 tiêu chí thang Band 9.',
            exam_track: 'ielts',
            cefr_level: 'C1',
            topics: ['ielts writing', 'problem solution', 'band 9 rubric'],
            sliceStart: 4,
            sliceCount: 2,
          },
          {
            slug: 'cefr-writing-examiner-b2-set1',
            title: 'CEFR B2 Writing · Lập luận Học thuật & Dẫn chứng Thực tế',
            summary:
              'Luyện viết bài luận nghị luận trình độ CEFR B2 với cấu trúc đoạn văn mạch lạc và Rubric 4 tiêu chí.',
            exam_track: 'cefr',
            cefr_level: 'B2',
            topics: ['cefr writing', 'structured essay', 'real examples'],
            sliceStart: 6,
            sliceCount: 2,
          },
          {
            slug: 'cefr-writing-examiner-c1-set2',
            title: 'CEFR C1 Writing · Phân tích Đa chiều & Ngôn ngữ Học thuật',
            summary:
              'Thực hành viết bài luận trình độ C1 rèn khả năng phân tích đa chiều, liên kết câu phức và từ vựng chính xác.',
            exam_track: 'cefr',
            cefr_level: 'C1',
            topics: ['cefr writing', 'c1 academic', 'critical analysis'],
            sliceStart: 8,
            sliceCount: 2,
          },
        ],
        jrBatch1Prompts,
      );

      const jrPapers = [...jrBatch1, ...jrBatch2];
      allPapers.push(...jrPapers);
      audits.push({
        dataset: 'Jackrong/IELTS-writing-feedback-reasoning',
        license: 'Apache-2.0',
        rights_url: 'https://www.apache.org/licenses/LICENSE-2.0',
        status: 'accepted',
        papers_built: jrPapers.length,
        questions_built: jrPapers.reduce((a, p) => a + p.questions.length, 0),
        attachments_built: 0,
        note: `Stratified distinct IELTS/CEFR Writing Task 2 examiner prompts (${jrPapers.length} papers) + structured 4-criterion rubrics.`,
      });
    } catch (err) {
      audits.push({
        dataset: 'Jackrong/IELTS-writing-feedback-reasoning',
        license: 'Apache-2.0',
        rights_url: 'https://huggingface.co/datasets/Jackrong/IELTS-writing-feedback-reasoning',
        status: 'rejected_unavailable',
        papers_built: 0,
        questions_built: 0,
        attachments_built: 0,
        note: err instanceof Error ? err.message : 'Fetch error',
      });
    }

    // 8. qwertyuiopasdfg/IELTs-Speaking-answer (Apache-2.0) -> IELTS, CEFR, General Speaking
    try {
      const rows = await fetchHfStratifiedRows<SpeakingQaRow>(
        'qwertyuiopasdfg/IELTs-Speaking-answer',
        'default',
        'train',
        [0, 45, 95, 155, 225, 300],
        5,
      );
      const batch1Speaking = transformSpeakingQaRows(rows, verifiedOn, [
        {
          slug: 'ielts-speaking-part1-b2',
          title: 'IELTS Speaking Part 1–2 (B2) · Chủ đề Đời sống & Thói quen',
          summary:
            'Bộ câu hỏi phỏng vấn IELTS Speaking kèm Rubric 4 tiêu chí và câu trả lời mẫu mở sau khi nộp bài.',
          exam_track: 'ielts',
          cefr_level: 'B2',
          topics: ['ielts speaking', 'personal routine', 'lifestyle'],
          sliceStart: 0,
          sliceCount: 4,
        },
        {
          slug: 'cefr-speaking-b1',
          title: 'CEFR B1 Speaking · Phỏng vấn & Diễn đạt quan điểm',
          summary:
            'Luyện phản xạ nói chuẩn CEFR B1 với câu hỏi mở, tiêu chí đánh giá độ trôi chảy và bài mẫu tham khảo.',
          exam_track: 'cefr',
          cefr_level: 'B1',
          topics: ['cefr speaking', 'opinions', 'daily life'],
          sliceStart: 4,
          sliceCount: 4,
        },
        {
          slug: 'general-speaking-b1',
          title: 'Giao tiếp tổng hợp · Luyện nói tình huống hàng ngày (B1)',
          summary:
            'Thực hành trả lời tự nhiên về sở thích, di chuyển, công việc và bạn bè kèm Rubric chấm nói.',
          exam_track: 'general',
          cefr_level: 'B1',
          topics: ['general speaking', 'social communication', 'hobbies'],
          sliceStart: 8,
          sliceCount: 4,
        },
      ]);
      const batch1SpeakingPrompts = batch1Speaking.flatMap((p) => p.questions.map((q) => q.prompt));

      const rowsBatch2 = await fetchHfStratifiedRows<SpeakingQaRow>(
        'qwertyuiopasdfg/IELTs-Speaking-answer',
        'default',
        'train',
        [15, 115],
        40,
      );
      const batch2Speaking = transformSpeakingQaRows(
        rowsBatch2,
        verifiedOn,
        [
          {
            slug: 'ielts-speaking-part1-b2-set2',
            title: 'IELTS Speaking Part 1–2 (B2) · Công việc, Học tập & Mục tiêu Bộ 2',
            summary:
              'Bộ 2 câu hỏi phỏng vấn IELTS Speaking kèm câu trả lời mẫu Band cao và Rubric 4 tiêu chí.',
            exam_track: 'ielts',
            cefr_level: 'B2',
            topics: ['ielts speaking', 'career and study', 'interview'],
            sliceStart: 0,
            sliceCount: 4,
          },
          {
            slug: 'ielts-speaking-part1-c1-set3',
            title: 'IELTS Speaking Part 1–2 (C1) · Trải nghiệm, Văn hóa & Công nghệ Bộ 3',
            summary:
              'Bộ 3 câu hỏi mở rộng tư duy IELTS Speaking nâng cao kèm câu trả lời mẫu và Rubric Band 9.',
            exam_track: 'ielts',
            cefr_level: 'C1',
            topics: ['ielts speaking', 'culture and tech', 'fluency'],
            sliceStart: 4,
            sliceCount: 4,
          },
          {
            slug: 'cefr-speaking-b1-set2',
            title: 'CEFR B1 Speaking · Chia sẻ Trải nghiệm & Kế hoạch Bộ 2',
            summary:
              'Bộ 2 luyện phản xạ nói trình độ CEFR B1 với bài mẫu tham khảo và tiêu chí đánh giá rõ ràng.',
            exam_track: 'cefr',
            cefr_level: 'B1',
            topics: ['cefr speaking', 'personal experiences', 'plans'],
            sliceStart: 8,
            sliceCount: 4,
          },
          {
            slug: 'cefr-speaking-b2-set3',
            title: 'CEFR B2 Speaking · Trình bày Lập luận & So sánh Quan điểm Bộ 3',
            summary:
              'Bộ 3 luyện nói trình độ B2 tập trung mở rộng ý, dùng collocations tự nhiên và ví dụ thực tế.',
            exam_track: 'cefr',
            cefr_level: 'B2',
            topics: ['cefr speaking', 'comparing viewpoints', 'fluency'],
            sliceStart: 12,
            sliceCount: 4,
          },
          {
            slug: 'general-speaking-b2-set2',
            title: 'Giao tiếp tổng hợp · Thảo luận Đời sống & Công việc Bộ 2 (B2)',
            summary:
              'Bộ 2 luyện nói tự nhiên trong các cuộc trò chuyện hàng ngày và môi trường làm việc quốc tế.',
            exam_track: 'general',
            cefr_level: 'B2',
            topics: ['general speaking', 'workplace chat', 'everyday topics'],
            sliceStart: 16,
            sliceCount: 4,
          },
        ],
        batch1SpeakingPrompts,
      );

      const speakingPapers = [...batch1Speaking, ...batch2Speaking];
      allPapers.push(...speakingPapers);
      audits.push({
        dataset: 'qwertyuiopasdfg/IELTs-Speaking-answer',
        license: 'Apache-2.0',
        rights_url: 'https://www.apache.org/licenses/LICENSE-2.0',
        status: 'accepted',
        papers_built: speakingPapers.length,
        questions_built: speakingPapers.reduce((a, p) => a + p.questions.length, 0),
        attachments_built: 0,
        note: `Stratified speaking interview questions + model answers (${speakingPapers.length} papers) paired with 4-criterion Speaking rubric across IELTS, CEFR, General.`,
      });
    } catch (err) {
      audits.push({
        dataset: 'qwertyuiopasdfg/IELTs-Speaking-answer',
        license: 'Apache-2.0',
        rights_url: 'https://huggingface.co/datasets/qwertyuiopasdfg/IELTs-Speaking-answer',
        status: 'rejected_unavailable',
        papers_built: 0,
        questions_built: 0,
        attachments_built: 0,
        note: err instanceof Error ? err.message : 'Fetch error',
      });
    }

    // 9. google/boolq (CC-BY-SA-3.0) -> CEFR & General Reading True/False
    try {
      const rows = await fetchHfStratifiedRows<BoolQRow>(
        'google/boolq',
        'default',
        'validation',
        [0, 60],
        40,
      );
      const batch1Boolq = transformBoolQReadingRows(rows, verifiedOn, [
        {
          slug: 'cefr-reading-boolq-b1',
          title: 'CEFR B1 Reading · Đọc hiểu Đúng / Sai theo dẫn chứng',
          summary:
            '6 đoạn đọc kiến thức tổng hợp xác thực từ Google BoolQ rèn kỹ năng đọc lướt tìm bằng chứng.',
          exam_track: 'cefr',
          cefr_level: 'B1',
          topics: ['cefr reading', 'fact verification', 'general knowledge'],
          sliceStart: 0,
          sliceCount: 6,
        },
        {
          slug: 'general-reading-boolq-b1',
          title: 'Giao tiếp & Kiến thức · Đọc nhanh xác minh thông tin (B1)',
          summary:
            '6 đoạn đọc thực tế về khoa học, đời sống và lịch sử kèm câu hỏi True/False chuẩn xác.',
          exam_track: 'general',
          cefr_level: 'B1',
          topics: ['general reading', 'comprehension', 'everyday science'],
          sliceStart: 6,
          sliceCount: 6,
        },
      ]);
      const batch1BoolqPrompts = batch1Boolq.flatMap((p) => p.questions.map((q) => q.prompt));

      const rowsBatch2 = await fetchHfStratifiedRows<BoolQRow>(
        'google/boolq',
        'default',
        'validation',
        [180, 660],
        90,
      );
      const batch2Boolq = transformBoolQReadingRows(
        rowsBatch2,
        verifiedOn,
        [
          {
            slug: 'cefr-reading-boolq-b1-set2',
            title: 'CEFR B1 Reading · Xác minh thông tin & Từ khóa Bộ 2',
            summary:
              'Bộ 2 gồm 6 đoạn đọc tổng hợp rèn tốc độ quét thông tin chính xác và đối chiếu bằng chứng.',
            exam_track: 'cefr',
            cefr_level: 'B1',
            topics: ['cefr reading', 'scanning skills', 'fact verification'],
            sliceStart: 0,
            sliceCount: 6,
          },
          {
            slug: 'cefr-reading-boolq-b2-set3',
            title: 'CEFR B2 Reading · Đọc hiểu Khoa học & Lịch sử Bộ 3',
            summary:
              'Bộ 3 gồm 6 đoạn đọc kiến thức đa ngành chuẩn B2 kèm câu hỏi Đúng/Sai xác thực.',
            exam_track: 'cefr',
            cefr_level: 'B2',
            topics: ['cefr reading', 'science and history', 'evidence check'],
            sliceStart: 6,
            sliceCount: 6,
          },
          {
            slug: 'cefr-reading-boolq-b2-set4',
            title: 'CEFR B2 Reading · Phân tích Chi tiết Văn bản Bộ 4',
            summary:
              'Bộ 4 luyện đọc phân biệt thông tin khớp ngữ cảnh và chi tiết dễ gây nhầm lẫn trình độ B2.',
            exam_track: 'cefr',
            cefr_level: 'B2',
            topics: ['cefr reading', 'detail analysis', 'comprehension'],
            sliceStart: 12,
            sliceCount: 6,
          },
          {
            slug: 'cefr-reading-boolq-b2-set5',
            title: 'CEFR B2 Reading · Kiến thức Toàn cầu & Xã hội Bộ 5',
            summary:
              'Bộ 5 gồm 6 đoạn đọc chuẩn Wikipedia đã kiểm chứng rèn kỹ năng đọc hiểu học thuật B2.',
            exam_track: 'cefr',
            cefr_level: 'B2',
            topics: ['cefr reading', 'world knowledge', 'fact checking'],
            sliceStart: 18,
            sliceCount: 6,
          },
          {
            slug: 'general-reading-boolq-b1-set2',
            title: 'Giao tiếp & Kiến thức · Đọc hiểu Văn hóa & Đời sống Bộ 2 (B1)',
            summary:
              'Bộ 2 gồm 6 đoạn đọc ngắn gần gũi về văn hóa, thể thao và địa lý kèm câu hỏi True/False.',
            exam_track: 'general',
            cefr_level: 'B1',
            topics: ['general reading', 'culture and geography', 'everyday reading'],
            sliceStart: 24,
            sliceCount: 6,
          },
          {
            slug: 'general-reading-boolq-b1-set3',
            title: 'Giao tiếp & Kiến thức · Đọc nhanh Tin tức & Tự nhiên Bộ 3 (B1)',
            summary:
              'Bộ 3 luyện đọc nhanh nắm ý cốt lõi về thế giới tự nhiên, công nghệ và lịch sử hiện đại.',
            exam_track: 'general',
            cefr_level: 'B1',
            topics: ['general reading', 'nature and tech', 'quick reading'],
            sliceStart: 30,
            sliceCount: 6,
          },
          {
            slug: 'general-reading-boolq-b2-set4',
            title: 'Giao tiếp & Kiến thức · Đọc hiểu Phản biện Bộ 4 (B2)',
            summary:
              'Bộ 4 nâng cao kỹ năng đọc đối chiếu dữ kiện thực tế với các đoạn thông tin đa chủ đề.',
            exam_track: 'general',
            cefr_level: 'B2',
            topics: ['general reading', 'critical reading', 'fact verification'],
            sliceStart: 36,
            sliceCount: 6,
          },
          {
            slug: 'general-reading-boolq-b2-set5',
            title: 'Giao tiếp & Kiến thức · Đọc hiểu Chuyên đề Quốc tế Bộ 5 (B2)',
            summary:
              'Bộ 5 gồm 6 đoạn đọc tổng hợp về khoa học, xã hội và pháp lý thường thức trình độ B2.',
            exam_track: 'general',
            cefr_level: 'B2',
            topics: ['general reading', 'international topics', 'comprehension'],
            sliceStart: 42,
            sliceCount: 6,
          },
        ],
        batch1BoolqPrompts,
      );

      const boolqPapers = [...batch1Boolq, ...batch2Boolq];
      allPapers.push(...boolqPapers);
      audits.push({
        dataset: 'google/boolq',
        license: 'CC-BY-SA-3.0',
        rights_url: 'https://creativecommons.org/licenses/by-sa/3.0/',
        status: 'accepted',
        papers_built: boolqPapers.length,
        questions_built: boolqPapers.reduce((a, p) => a + p.questions.length, 0),
        attachments_built: 0,
        note: `Human-verified Wikipedia reading passages and True/False labels (${boolqPapers.length} papers) for CEFR and General Reading.`,
      });
    } catch (err) {
      audits.push({
        dataset: 'google/boolq',
        license: 'CC-BY-SA-3.0',
        rights_url: 'https://huggingface.co/datasets/google/boolq',
        status: 'rejected_unavailable',
        papers_built: 0,
        questions_built: 0,
        attachments_built: 0,
        note: err instanceof Error ? err.message : 'Fetch error',
      });
    }
  }

  const manifest: PracticeBankManifestV2 = {
    schema_version: 2,
    papers: allPapers,
  };

  // Validate ENTIRE manifest through 4-axis Content Validation + magic-byte asset checks BEFORE writing!
  const prepared = preparePracticeBank(manifest, {
    baseDir: outDir,
    maxAttachmentBytes: 10 * 1024 * 1024,
  });

  const manifestPath = join(outDir, 'manifest.json');
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  // Build Track x Skill coverage matrix
  const coverage: Record<string, Record<string, number>> = {
    ielts: { listening: 0, reading: 0, writing: 0, speaking: 0 },
    toeic: { listening: 0, reading: 0, writing: 0, speaking: 0 },
    cefr: { listening: 0, reading: 0, writing: 0, speaking: 0 },
    general: { listening: 0, reading: 0, writing: 0, speaking: 0 },
  };
  for (const p of prepared) {
    const row = coverage[p.paper.exam_track];
    if (!row) continue;
    for (const q of p.questions) {
      row[q.skill] = (row[q.skill] ?? 0) + 1;
    }
  }

  const report = {
    generated_at: new Date().toISOString(),
    offline_only: offlineOnly,
    manifest_path: manifestPath,
    totals: {
      papers: prepared.length,
      questions: prepared.reduce((acc, p) => acc + p.questions.length, 0),
      rubric_questions: prepared.reduce(
        (acc, p) => acc + p.questions.filter((q) => Boolean(q.rubric)).length,
        0,
      ),
      attachments: prepared.reduce((acc, p) => acc + p.attachments.length, 0),
      attachment_bytes: prepared.reduce(
        (acc, p) => acc + p.attachments.reduce((sum, a) => sum + a.size_bytes, 0),
        0,
      ),
      json_bytes: prepared.reduce((acc, p) => acc + p.body.length, 0),
    },
    content_validation_4_axes: {
      all_passed: prepared.every((p) => p.validation.passed),
      difficulty_passed: prepared.filter((p) => p.validation.axes.difficulty.passed).length,
      accuracy_passed: prepared.filter((p) => p.validation.axes.accuracy.passed).length,
      copyright_passed: prepared.filter((p) => p.validation.axes.copyright.passed).length,
      rubric_passed: prepared.filter((p) => p.validation.axes.rubric.passed).length,
    },
    coverage_matrix_questions_by_track_and_skill: coverage,
    sources_audit: audits,
    next_steps: {
      dry_run: `npm run practice:import -- ${manifestPath} --dry-run`,
      local_r2_staging: `npm run practice:import -- ${manifestPath} --local-r2 .data/r2-local-staging`,
      publish_to_cloudflare_r2: `npm run practice:import -- ${manifestPath} --publish`,
    },
  };

  const reportPath = join(outDir, 'crawl-report.json');
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    if (error instanceof PracticeManifestError) {
      console.error(
        JSON.stringify({ phase: 'crawl_validation_failed', issues: error.issues }, null, 2),
      );
    } else {
      console.error(error instanceof Error ? error.message : String(error));
    }
    process.exitCode = 1;
  });
}
