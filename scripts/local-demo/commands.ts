import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { appendFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { DemoFailure, redact } from './config';

export type OwnedProcess = {
  child: ChildProcess;
  done: Promise<number>;
  flush: () => Promise<void>;
};
export async function launch(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  log: string,
  cwd = process.cwd(),
): Promise<OwnedProcess> {
  await writeFile(log, '', { mode: 0o600 });
  const child = spawn(command, args, {
    env,
    cwd,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let writes = Promise.resolve(),
    failure = false;
  const capture = (data: Buffer) => {
    writes = writes
      .then(() => appendFile(log, redact(data.toString('utf8'), env)))
      .catch(() => {
        failure = true;
      });
  };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);
  const done = new Promise<number>((resolve) => {
    child.once('error', () => resolve(1));
    child.once('close', (code) => resolve(code ?? 1));
  });
  // Register error handling immediately; callers may not await startup until later.
  return {
    child,
    done,
    flush: async () => {
      await writes;
      if (failure)
        throw new DemoFailure('Cannot write the private process log. Check workspace permissions.');
    },
  };
}
export async function stopOwned(process: OwnedProcess) {
  const child = process.child;
  if (child.exitCode === null && child.signalCode === null && !child.killed) {
    const closed = once(child, 'close').catch(() => undefined);
    child.kill('SIGTERM');
    await Promise.race([closed, delay(5000, undefined, { ref: false })]);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await Promise.race([closed, delay(3000, undefined, { ref: false })]);
    }
  }
  await process.flush();
}
export async function command(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  log: string,
  cwd = process.cwd(),
  signal?: AbortSignal,
) {
  if (signal?.aborted) throw new DemoFailure('The run was cancelled.');
  const process = await launch(command, args, env, log, cwd);
  const stop = () => {
    void stopOwned(process);
  };
  globalThis.process.once('SIGINT', stop);
  globalThis.process.once('SIGTERM', stop);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const code = await process.done;
    await process.flush();
    if (code !== 0)
      throw new DemoFailure(
        'A preparation command failed. Inspect its private log; the existing database was preserved.',
        code,
      );
  } finally {
    globalThis.process.off('SIGINT', stop);
    globalThis.process.off('SIGTERM', stop);
    signal?.removeEventListener('abort', stop);
  }
}
