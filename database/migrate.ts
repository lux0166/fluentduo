import { migrate } from './migration-runner';

async function main(): Promise<void> {
  const connection = process.env.MIGRATOR_DATABASE_URL;
  if (!connection) throw new Error('MIGRATOR_DATABASE_URL is required');
  const applied = await migrate(connection);
  console.log(JSON.stringify({ applied }));
}
void main().catch(() => {
  console.error('Migration failed; inspect the migrator configuration and migration history.');
  process.exitCode = 1;
});
