import { createBackup, restoreBackup } from './backup';
import { encryptionKey } from './crypto-envelope';

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command === '--help' || command === 'help') {
    console.log(
      'Usage: backup | restore-check\nRequired environment: PG_BIN, BACKUP_ENCRYPTION_KEY (64 hex), BACKUP_FILE.\nbackup: BACKUP_DATABASE_URL. restore-check: RESTORE_DATABASE_URL naming an empty *_restore_check or *_restore_test database.\nRemote URLs require sslmode=verify-full and an explicit CA file via sslrootcert or PGSSLROOTCERT.\nRestore authenticates the full encrypted dump before any target connection. Files remain local; offsite transfer must be configured separately.',
    );
    return;
  }
  const pgBin = process.env.PG_BIN;
  const file = process.env.BACKUP_FILE;
  if (!pgBin || !file) throw new Error('PG_BIN and BACKUP_FILE are required');
  const key = encryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
  try {
    if (command === 'backup') {
      const connectionString = process.env.BACKUP_DATABASE_URL;
      if (!connectionString) throw new Error('BACKUP_DATABASE_URL is required');
      const result = await createBackup({ connectionString, destination: file, key, pgBin });
      console.log(
        JSON.stringify({
          operation: 'backup',
          bytes: result.bytes,
          tables: Object.keys(result.verification.tables).length,
          migrations: result.verification.migrations.length,
        }),
      );
    } else if (command === 'restore-check') {
      const connectionString = process.env.RESTORE_DATABASE_URL;
      if (!connectionString) throw new Error('RESTORE_DATABASE_URL is required');
      const result = await restoreBackup({ connectionString, source: file, key, pgBin });
      console.log(
        JSON.stringify({
          operation: 'restore-check',
          tables: Object.keys(result.tables).length,
          migrations: result.migrations.length,
          users: result.users.total,
        }),
      );
    } else throw new Error('Expected backup or restore-check; use --help');
  } finally {
    key.fill(0);
  }
}
void main().catch(() => {
  console.error(
    'Backup operation failed; check the command, configuration, key, file and dedicated restore target.',
  );
  process.exitCode = 1;
});
