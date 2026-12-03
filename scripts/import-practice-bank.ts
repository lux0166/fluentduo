import 'reflect-metadata';
import { readFile, stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { Pool } from 'pg';
import { ExamsRepository } from '../apps/api/src/modules/exams/exams.repository';
import {
  persistPracticeBank,
  PracticeManifestError,
  preparePracticeBank,
  uploadPracticeBank,
  type UploadedPaper,
} from '../apps/api/src/modules/exams/practice-bank-import';
import { parseR2StorageEnv } from '../apps/api/src/shared/config/app-config';
import { Transaction } from '../apps/api/src/shared/database/database';
import { AppError } from '../apps/api/src/shared/errors/app-error';
import { R2StorageService } from '../apps/api/src/shared/storage/r2-storage.service';

async function indexPracticeBank(
  connectionString: string,
  uploadedPapers: readonly UploadedPaper[],
  status: 'draft' | 'published',
): Promise<number> {
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const client = await pool.connect();
    try {
      const tx = new Transaction(client);
      await tx.query('BEGIN');
      try {
        const changed = await persistPracticeBank(
          tx,
          new ExamsRepository(),
          uploadedPapers,
          status,
        );
        await tx.query('COMMIT');
        return changed.length;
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

const USAGE =
  'Usage: npm run practice:import -- <manifest.json> [--dry-run | --index | --publish]\n' +
  'Upload uses the configured private R2 bucket. --index creates draft records. --publish makes verified records available to learners in DATABASE_URL.';

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: {
      'dry-run': { type: 'boolean' },
      index: { type: 'boolean' },
      publish: { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const [path] = positionals;
  if (
    positionals.length !== 1 ||
    !path ||
    [values['dry-run'], values.index, values.publish].filter(Boolean).length > 1
  ) {
    throw new Error(USAGE);
  }
  const manifest = await stat(path);
  if (!manifest.isFile() || manifest.size > 10 * 1024 * 1024) {
    throw new Error('Expected an import JSON file no larger than 10 MiB');
  }
  const input = await readFile(path, 'utf8');
  let decoded: unknown;
  try {
    decoded = JSON.parse(input);
  } catch {
    throw new Error('Import file must be valid JSON');
  }
  const papers = preparePracticeBank(decoded);
  const size = {
    papers: papers.length,
    questions: papers.reduce((total, paper) => total + paper.questions.length, 0),
    bytes: papers.reduce((total, paper) => total + paper.body.length, 0),
  };
  if (values['dry-run']) {
    console.log(JSON.stringify({ phase: 'validation', ...size }));
    return;
  }
  const databaseUrl = process.env.DATABASE_URL;
  const indexStatus = values.publish ? 'published' : values.index ? 'draft' : null;
  if (indexStatus && !databaseUrl?.startsWith('postgresql://')) {
    throw new Error('DATABASE_URL is required with --index or --publish');
  }
  const env = parseR2StorageEnv(process.env);
  if (env.R2_STORAGE_MODE !== 'r2') {
    throw new Error('Set R2_STORAGE_MODE=r2 and configure the private Cloudflare R2 bucket');
  }
  const uploaded = await uploadPracticeBank(new R2StorageService({ env }), papers);
  console.log(
    JSON.stringify({
      phase: 'r2_verified',
      ...size,
      objects: uploaded.map(({ key, sha256, uploaded }) => ({ key, sha256, uploaded })),
    }),
  );
  if (indexStatus && databaseUrl) {
    const changed = await indexPracticeBank(databaseUrl, uploaded, indexStatus);
    console.log(
      JSON.stringify({
        phase: 'postgres_index',
        status: indexStatus,
        changed,
        already_indexed: papers.length - changed,
      }),
    );
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    if (error instanceof PracticeManifestError) {
      console.error(
        JSON.stringify({
          phase: 'validation',
          status: 'pending_review',
          issues: error.issues,
        }),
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
