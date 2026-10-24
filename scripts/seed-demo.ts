import { seedDemo } from '../database/seeds/demo';

void seedDemo(process.env)
  .then(({ manifestPath }) => {
    console.log(JSON.stringify({ operation: 'demo_seeded', manifest_file: manifestPath }));
  })
  .catch(() => {
    console.error(
      'Demo seed refused or failed. Require explicit development opt-in, a loopback *_demo database with only the bootstrap admin, a strong DEMO_PASSWORD and an unused manifest path. No reset is performed.',
    );
    process.exitCode = 1;
  });
