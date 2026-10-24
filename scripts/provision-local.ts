import { provisionLocal } from '../database/provision-local';

void provisionLocal(process.env)
  .then((envFile) => {
    console.log(JSON.stringify({ operation: 'local_database_created', env_file: envFile }));
  })
  .catch(() => {
    console.error(
      'Local provisioning refused or failed. Check explicit loopback admin URL, fresh database name and unused .env.* filename. Existing data/files are never reset. If a new env file was created, retain it for recovery; do not rerun against the same database.',
    );
    process.exitCode = 1;
  });
