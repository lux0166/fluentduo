import { createApplication } from './bootstrap/create-app';
import { AppConfig } from './shared/config/app-config';

async function main(): Promise<void> {
  const config = new AppConfig();
  const app = await createApplication(config);
  await app.listen(config.env.PORT, config.env.APP_HOST);
  console.log(JSON.stringify({ event: 'api_started', port: config.env.PORT }));
}
void main().catch(() => {
  console.error('API startup failed; verify configuration and runtime.');
  process.exitCode = 1;
});
