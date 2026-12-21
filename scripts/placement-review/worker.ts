import { readFileSync, writeFileSync, renameSync, existsSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import {
  LiveOpenAiCompatibleAdapter,
  AiProviderException,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { prepareSubmitted, review, type Send } from './review';
import { z } from 'zod';

async function main() {
  const config = '/etc/fluentduo-review';
  const state = z.string().min(1).parse(process.env.STATE_DIRECTORY);
  const runtime = z.string().min(1).parse(process.env.RUNTIME_DIRECTORY);
  const line = readFileSync(join(runtime, 'input'), 'utf8').trim();
  if (!line) return;
  const student = z.uuid().parse(readFileSync(join(config, 'student'), 'utf8').trim());
  const data = prepareSubmitted(JSON.parse(line), new Set([student]));
  const resultFile = join(state, data.key + '.json');
  if (existsSync(resultFile)) return;
  const key = readFileSync(
    join(z.string().min(1).parse(process.env.CREDENTIALS_DIRECTORY), 'nvidia'),
    'utf8',
  ).trim();
  if (!key.startsWith('nvapi-')) throw Error('Credential');
  // Reserve before the first request. A crash requires manual review, never a retry loop.
  const claim = join(state, data.key + '.started');
  if (existsSync(claim)) return;
  closeSync(openSync(claim, 'wx', 0o600));
  // Leave 12 seconds for startup and persistence in the 110-second service window.
  const deadline = Date.now() + 98_000;
  const signal = AbortSignal.timeout(98_000);
  const send: Send = async (model, prompt) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw Error('Review deadline exceeded');
    const adapter = new LiveOpenAiCompatibleAdapter(
      'https://integrate.api.nvidia.com/v1/chat/completions',
      key,
      model,
      remaining,
      (url, init) =>
        fetch(url, {
          ...init,
          signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
        }),
      undefined,
      { maxRetries: 0, requireExactModel: true, stream: model.startsWith('qwen/') },
    );
    const start = Date.now();
    let status = 'ok';
    try {
      return await adapter.generateStructuredJson(prompt);
    } catch (error) {
      status = error instanceof AiProviderException ? error.code : 'unavailable';
      throw error;
    } finally {
      console.log(model, prompt.schemaName, status, Date.now() - start);
    }
  };
  const result = await review(data, send);
  writeFileSync(
    resultFile + '.tmp',
    JSON.stringify({ ...result, recordedAt: new Date().toISOString() }) + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  renameSync(resultFile + '.tmp', resultFile);
  console.log('Review recorded', result.complete ? 'complete' : 'needs review', result.review);
}
main().catch(() => {
  console.error('Review stopped without changing the assessment');
  process.exitCode = 1;
});
