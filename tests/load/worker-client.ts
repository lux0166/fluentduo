import { fork } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { event } from './protocol';
import type { WorkerReply } from './protocol';

export async function apiWorker(env: NodeJS.ProcessEnv) {
  const child = fork(resolve('tests/load/server.ts'), [], {
    env,
    execArgv: ['--import', 'tsx'],
    silent: true,
    windowsHide: true,
  });
  child.stdout?.resume();
  child.stderr?.resume();
  let sequence = 0;
  const pending = new Map<
    number,
    {
      resolve: (reply: WorkerReply) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  let readyResolve: (base: string) => void = () => {};
  let readyReject: (error: Error) => void = () => {};
  const ready = new Promise<string>((res, rej) => {
    readyResolve = res;
    readyReject = rej;
  });
  const readyTimer = setTimeout(() => readyReject(new Error('Load API startup timed out')), 30000);
  child.on('message', (input: unknown) => {
    const parsed = event.safeParse(input);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.type === 'ready') {
      clearTimeout(readyTimer);
      readyResolve(message.base);
      return;
    }
    const request = pending.get(message.id);
    if (request) {
      clearTimeout(request.timer);
      pending.delete(message.id);
      request.resolve(message);
    }
  });
  function failed() {
    clearTimeout(readyTimer);
    readyReject(new Error('Load API worker exited'));
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error('Load API worker exited'));
    }
    pending.clear();
  }
  child.on('error', failed);
  child.on('exit', failed);
  const exited = new Promise<void>((res) => child.once('exit', () => res()));
  async function request(type: 'reset' | 'sample' | 'summary' | 'stop'): Promise<WorkerReply> {
    const id = ++sequence;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        rej(new Error('API telemetry timed out'));
      }, 10000);
      pending.set(id, { resolve: res, reject: rej, timer });
      child.send({ type, id }, (error) => {
        if (error) {
          clearTimeout(timer);
          pending.delete(id);
          rej(new Error('API telemetry send failed'));
        }
      });
    });
  }
  try {
    const base = await ready;
    return {
      base,
      pid: child.pid,
      request,
      async close() {
        if (child.connected) await request('stop').catch(() => undefined);
        const finished = await Promise.race([
          exited.then(() => true),
          delay(5000).then(() => false),
        ]);
        if (!finished) {
          child.kill();
          await exited;
        }
      },
    };
  } catch (error) {
    child.kill();
    await exited;
    throw error;
  }
}
