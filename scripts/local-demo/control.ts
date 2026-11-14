import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { DemoFailure } from './config';
import type { Manifest } from './manifest';

const sign = (key: string, value: string) => createHmac('sha256', key).update(value).digest('hex');
function equal(left: string, right: string) {
  return left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}
export async function controlServer(manifest: Manifest, key: string, stop: () => void) {
  const identity = { runId: manifest.runId, startedAt: manifest.startedAt, pid: process.pid };
  const nonces = new Set<string>();
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1'),
      nonce = url.searchParams.get('nonce') ?? '';
    if (!/^[a-f0-9]{48}$/.test(nonce)) {
      res.writeHead(400).end();
      return;
    }
    if (req.method === 'GET' && url.pathname === '/identity') {
      if (nonces.size >= 64) nonces.clear();
      nonces.add(nonce);
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({ identity, signature: sign(key, nonce + ':' + JSON.stringify(identity)) }),
      );
      return;
    }
    if (
      req.method === 'POST' &&
      url.pathname === '/stop' &&
      nonces.delete(nonce) &&
      equal(
        String(req.headers['x-demo-signature'] ?? ''),
        sign(key, 'stop:' + nonce + ':' + JSON.stringify(identity)),
      )
    ) {
      res.end('stopping');
      stop();
      return;
    }
    res.writeHead(403).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new DemoFailure('Supervisor control socket could not start.');
  return {
    port: address.port,
    close: async () => {
      server.closeIdleConnections();
      const closed = once(server, 'close');
      server.close();
      await closed;
    },
  };
}
export async function requestStop(manifest: Manifest, key: string) {
  if (manifest.state === 'stopped' || manifest.state === 'failed') return;
  if (manifest.state !== 'running' || !manifest.controlPort || !manifest.startedAt)
    throw new DemoFailure(
      'The run has no active supervisor. Inspect its manifest; no process was stopped.',
    );
  const origin = 'http://127.0.0.1:' + manifest.controlPort,
    nonce = randomBytes(24).toString('hex');
  try {
    const response = await fetch(origin + '/identity?nonce=' + nonce, {
      signal: AbortSignal.timeout(2000),
    });
    const body: unknown = await response.json();
    if (
      !body ||
      typeof body !== 'object' ||
      !('identity' in body) ||
      !('signature' in body) ||
      !body.identity ||
      typeof body.identity !== 'object' ||
      !('runId' in body.identity) ||
      !('startedAt' in body.identity) ||
      body.identity.runId !== manifest.runId ||
      body.identity.startedAt !== manifest.startedAt ||
      !equal(String(body.signature), sign(key, nonce + ':' + JSON.stringify(body.identity)))
    )
      throw new Error('identity');
    const stopped = await fetch(origin + '/stop?nonce=' + nonce, {
      method: 'POST',
      headers: {
        'X-Demo-Signature': sign(key, 'stop:' + nonce + ':' + JSON.stringify(body.identity)),
      },
      signal: AbortSignal.timeout(3000),
    });
    if (!stopped.ok) throw new Error('stop');
  } catch {
    throw new DemoFailure(
      'Cannot authenticate the run supervisor. No PID or port owner was terminated. Inspect the retained run logs.',
    );
  }
}
