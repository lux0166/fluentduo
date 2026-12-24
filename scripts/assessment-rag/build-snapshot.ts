import { Client } from 'pg';
import { rubric } from '../../apps/api/src/modules/first-conversation/dual-writing.policy';
import { buildFrozenSnapshot } from '../../apps/api/src/modules/first-conversation/rag/repository';

function parseArgs(argv: readonly string[]) {
  let scope = 'qa';
  let rubricVersion = rubric;
  let dryRun = true;
  let includeExamples = true;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--scope' && argv[i + 1]) {
      scope = argv[i + 1] ?? scope;
      i += 1;
    } else if (arg === '--rubric' && argv[i + 1]) {
      rubricVersion = argv[i + 1] ?? rubricVersion;
      i += 1;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--commit') {
      dryRun = false;
    } else if (arg === '--rules-only') {
      includeExamples = false;
    }
  }
  return { scope, rubricVersion, dryRun, includeExamples };
}

async function main(): Promise<void> {
  const { scope, rubricVersion, dryRun, includeExamples } = parseArgs(process.argv.slice(2));
  const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL or TEST_DATABASE_URL is required');
  }
  const parsedUrl = new URL(databaseUrl);
  if (
    parsedUrl.hostname !== '127.0.0.1' &&
    parsedUrl.hostname !== 'localhost' &&
    process.env.ASSESSMENT_RAG_ALLOW_REMOTE_CLI !== 'true'
  ) {
    throw new Error('Refusing to run snapshot builder against non-local database without override');
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    const summary = await buildFrozenSnapshot(client, {
      scope_id: scope,
      rubric_version: rubricVersion,
      dryRun,
      includeExamples,
    });
    if (dryRun) {
      await client.query('ROLLBACK');
    } else {
      await client.query('COMMIT');
    }
    console.log(
      JSON.stringify(
        {
          scope,
          rubric_version: rubricVersion,
          dry_run: summary.dryRun,
          snapshot_id: summary.snapshot_id,
          manifest_hash: summary.manifest_hash,
          included: summary.includedCount,
          skipped: summary.skippedCount,
          duplicate_keys: summary.duplicateKeyCount,
          blocked: summary.blockedCount,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Snapshot build failed');
  process.exitCode = 1;
});
