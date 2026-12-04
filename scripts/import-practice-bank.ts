import 'reflect-metadata';
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Pool } from 'pg';
import { ExamsRepository } from '../apps/api/src/modules/exams/exams.repository';
import {
  syncAllPublishedExamPapersToLearningContentIndex,
  type LearningContentIndexSyncResult,
} from '../apps/api/src/modules/exams/learning-content-index-sync';
import {
  persistPracticeBank,
  PracticeManifestError,
  preparePracticeBank,
  uploadPracticeBank,
  type PreparedPaper,
  type UploadedPaper,
} from '../apps/api/src/modules/exams/practice-bank-import';
import { parseR2StorageEnv } from '../apps/api/src/shared/config/app-config';
import { Transaction } from '../apps/api/src/shared/database/database';
import { AppError } from '../apps/api/src/shared/errors/app-error';
import { R2StorageService } from '../apps/api/src/shared/storage/r2-storage.service';

const MAX_CLI_MANIFEST_BYTES = 50 * 1024 * 1024;

function isPostgresConnectionString(value: string | undefined): value is string {
  return Boolean(value && /^postgres(?:ql)?:\/\//i.test(value));
}

async function indexPracticeBank(
  connectionString: string,
  uploadedPapers: readonly UploadedPaper[],
  status: 'draft' | 'published',
): Promise<{ changed: number; contentIndex: LearningContentIndexSyncResult }> {
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const client = await pool.connect();
    try {
      const tx = new Transaction(client);
      await tx.query('BEGIN');
      try {
        let contentIndex: LearningContentIndexSyncResult = {
          skipped: false,
          synced: 0,
          retired: 0,
        };
        const changed = await persistPracticeBank(
          tx,
          new ExamsRepository(),
          uploadedPapers,
          status,
          null,
          {
            onContentIndexSync: (result) => {
              contentIndex = result;
            },
          },
        );
        await tx.query('COMMIT');
        return { changed: changed.length, contentIndex };
      } catch (error) {
        await tx.query('ROLLBACK');
        throw error;
      }
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function syncAllContentIndex(
  connectionString: string,
): Promise<LearningContentIndexSyncResult> {
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const client = await pool.connect();
    try {
      const tx = new Transaction(client);
      await tx.query('BEGIN');
      try {
        const result = await syncAllPublishedExamPapersToLearningContentIndex(tx);
        await tx.query('COMMIT');
        return result;
      } catch (error) {
        await tx.query('ROLLBACK');
        throw error;
      }
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

function summarizePrepared(papers: readonly PreparedPaper[]) {
  const tracks: Record<string, number> = {};
  const skills: Record<string, number> = {};
  const cefrLevels: Record<string, number> = {};
  let rubricQuestions = 0;
  let attachments = 0;
  let attachmentBytes = 0;
  let audioAttachments = 0;
  let imageAttachments = 0;

  for (const item of papers) {
    tracks[item.paper.exam_track] = (tracks[item.paper.exam_track] ?? 0) + 1;
    cefrLevels[item.paper.cefr_level] = (cefrLevels[item.paper.cefr_level] ?? 0) + 1;
    for (const q of item.questions) {
      skills[q.skill] = (skills[q.skill] ?? 0) + 1;
      if (q.rubric) rubricQuestions += 1;
    }
    for (const att of item.attachments) {
      attachments += 1;
      attachmentBytes += att.size_bytes;
      if (att.mime_type.startsWith('audio/')) audioAttachments += 1;
      if (att.mime_type.startsWith('image/')) imageAttachments += 1;
    }
  }

  return {
    papers: papers.length,
    questions: papers.reduce((total, paper) => total + paper.questions.length, 0),
    rubric_questions: rubricQuestions,
    attachments,
    audio_attachments: audioAttachments,
    image_attachments: imageAttachments,
    bytes: papers.reduce((total, paper) => total + paper.body.length, 0),
    attachment_bytes: attachmentBytes,
    tracks,
    skills,
    cefr_levels: cefrLevels,
    content_validation: {
      difficulty_passed: papers.filter((p) => p.validation.axes.difficulty.passed).length,
      accuracy_passed: papers.filter((p) => p.validation.axes.accuracy.passed).length,
      copyright_passed: papers.filter((p) => p.validation.axes.copyright.passed).length,
      rubric_passed: papers.filter((p) => p.validation.axes.rubric.passed).length,
    },
  };
}

const USAGE =
  'Usage: npm run practice:import -- <manifest.json> [--dry-run | --index | --publish] [--local-r2 <dir>]\n' +
  '   or: npm run practice:import -- --sync-content-index\n' +
  'Upload uses the configured private Cloudflare R2 bucket (or --local-r2 <dir> for local staging/testing).\n' +
  '--index creates draft records. --publish makes verified records available to learners and syncs learning_content_index.\n' +
  '--sync-content-index idempotently syncs all published library exam_papers into learning_content_index.';

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: {
      'dry-run': { type: 'boolean' },
      index: { type: 'boolean' },
      publish: { type: 'boolean' },
      'sync-content-index': { type: 'boolean' },
      'local-r2': { type: 'string' },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const modeCount = [
    values['dry-run'],
    values.index,
    values.publish,
    values['sync-content-index'],
  ].filter(Boolean).length;
  if (modeCount > 1) {
    throw new Error(USAGE);
  }
  if (values['sync-content-index']) {
    if (positionals.length !== 0 || values['local-r2']) {
      throw new Error(USAGE);
    }
    const databaseUrl = process.env.DATABASE_URL;
    if (!isPostgresConnectionString(databaseUrl)) {
      throw new Error('DATABASE_URL is required with --sync-content-index');
    }
    const syncResult = await syncAllContentIndex(databaseUrl);
    console.log(
      JSON.stringify(
        {
          phase: 'learning_content_index_sync',
          ...syncResult,
        },
        null,
        2,
      ),
    );
    return;
  }
  const [path] = positionals;
  if (positionals.length !== 1 || !path) {
    throw new Error(USAGE);
  }
  const manifestPath = resolve(path);
  const manifest = await stat(manifestPath);
  if (!manifest.isFile() || manifest.size > MAX_CLI_MANIFEST_BYTES) {
    throw new Error('Expected an import JSON file no larger than 50 MiB');
  }
  const input = await readFile(manifestPath, 'utf8');
  let decoded: unknown;
  try {
    decoded = JSON.parse(input);
  } catch {
    throw new Error('Import file must be valid JSON');
  }

  const maxAttachmentBytes = Number(process.env.R2_MAX_UPLOAD_BYTES) || 10 * 1024 * 1024;
  const papers = preparePracticeBank(decoded, {
    baseDir: dirname(manifestPath),
    maxAttachmentBytes,
  });
  const summary = summarizePrepared(papers);
  if (values['dry-run']) {
    console.log(JSON.stringify({ phase: 'validation', status: 'verified', ...summary }, null, 2));
    return;
  }
  const databaseUrl = process.env.DATABASE_URL;
  const indexStatus = values.publish ? 'published' : values.index ? 'draft' : null;
  if (indexStatus && !isPostgresConnectionString(databaseUrl)) {
    throw new Error('DATABASE_URL is required with --index or --publish');
  }

  const localR2Dir = values['local-r2']?.trim();
  const envInput: NodeJS.ProcessEnv = localR2Dir
    ? {
        ...process.env,
        R2_STORAGE_MODE: 'local',
        R2_LOCAL_DIR: resolve(localR2Dir),
      }
    : process.env;
  const env = parseR2StorageEnv(envInput);
  if (!localR2Dir && env.R2_STORAGE_MODE !== 'r2') {
    throw new Error(
      'Set R2_STORAGE_MODE=r2 and configure the private Cloudflare R2 bucket (or pass --local-r2 <dir> for local staging)',
    );
  }

  const uploaded = await uploadPracticeBank(new R2StorageService({ env }), papers);
  const uploadedAttachmentsCount = uploaded.reduce(
    (sum, p) => sum + p.attachments.filter((a) => a.uploaded).length,
    0,
  );
  console.log(
    JSON.stringify(
      {
        phase: 'r2_verified',
        storage_mode: env.R2_STORAGE_MODE,
        ...summary,
        uploaded_papers: uploaded.filter((p) => p.uploaded).length,
        uploaded_attachments: uploadedAttachmentsCount,
        objects: uploaded.map(({ key, sha256, uploaded: isNew, attachments }) => ({
          key,
          sha256,
          uploaded: isNew,
          attachments: attachments.map((att) => ({
            id: att.id,
            key: att.key,
            mime_type: att.mime_type,
            sha256: att.sha256,
            uploaded: att.uploaded,
          })),
        })),
      },
      null,
      2,
    ),
  );
  if (indexStatus && databaseUrl) {
    const { changed, contentIndex } = await indexPracticeBank(databaseUrl, uploaded, indexStatus);
    console.log(
      JSON.stringify(
        {
          phase: 'postgres_index',
          status: indexStatus,
          changed,
          already_indexed: papers.length - changed,
          content_index_synced: contentIndex.synced,
          content_index_retired: contentIndex.retired,
          content_index_skipped: contentIndex.skipped,
        },
        null,
        2,
      ),
    );
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    if (error instanceof PracticeManifestError) {
      console.error(
        JSON.stringify(
          {
            phase: 'validation',
            status: 'pending_review',
            issues: error.issues,
          },
          null,
          2,
        ),
      );
    } else if (error instanceof AppError || (error instanceof Error && !('code' in error))) {
      console.error(error.message);
    } else {
      console.error(
        'Practice import failed; check the input file, R2 access and database configuration',
      );
    }
    process.exitCode = 1;
  });
}
