import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import openapiTS, { astToString } from 'openapi-typescript';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createApplication, openApiDocument } from '../apps/api/src/bootstrap/create-app';
import { AppConfig } from '../apps/api/src/shared/config/app-config';

async function main(): Promise<void> {
  const config = new AppConfig({
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://contract:unused@127.0.0.1:1/contract',
    APP_ORIGIN: process.env.APP_ORIGIN ?? 'https://contract.example.invalid',
    CSRF_SECRET: process.env.CSRF_SECRET ?? randomUUID() + randomUUID(),
  });
  const app = await createApplication(config);
  try {
    const doc = openApiDocument(app);
    const document = JSON.parse(JSON.stringify(doc));
    await SwaggerParser.validate(document);
    const spec = JSON.stringify(doc, null, 2) + '\n';
    const types = astToString(await openapiTS(Buffer.from(spec)));
    const files = [
      ['packages/contracts/openapi/fluentduo.openapi.json', spec],
      ['packages/contracts/src/generated/api.d.ts', types],
    ] as const;
    for (const [path, content] of files) {
      if (process.argv.includes('--check')) {
        if ((await readFile(path, 'utf8')) !== content) throw new Error(`Contract drift: ${path}`);
      } else {
        await mkdir(resolve(path, '..'), { recursive: true });
        await writeFile(path, content);
      }
    }
    console.log(
      JSON.stringify({
        contract_paths: Object.keys(doc.paths).length,
        mode: process.argv.includes('--check') ? 'check' : 'export',
      }),
    );
  } finally {
    await app.close();
  }
}
void main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Contract export failed');
  process.exitCode = 1;
});
