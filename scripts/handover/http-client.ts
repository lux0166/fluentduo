import { request } from 'node:https';
import { z } from 'zod';

export interface RequestEvidence {
  actor: string;
  method: string;
  path: string;
  expected: number;
  actual: number;
}

export class HandoverClient {
  private readonly cookies = new Map<string, string>();
  private csrf = '';
  constructor(
    private readonly origin: string,
    private readonly actor: string,
    private readonly evidence: RequestEvidence[],
    private readonly ca?: Buffer,
  ) {}

  async call(
    method: string,
    path: string,
    expected: number,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<unknown> {
    const url = new URL(path, this.origin);
    if (url.origin !== this.origin) throw new Error('Cross-origin collection request refused');
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string> = { origin: this.origin };
    if (this.cookies.size)
      headers.cookie = [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; ');
    if (this.csrf && method !== 'GET') headers['x-csrf-token'] = this.csrf;
    if (payload !== undefined) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(Buffer.byteLength(payload));
    }
    Object.assign(headers, extraHeaders);
    const result = await new Promise<{ status: number; body: unknown; cookies: string[] }>(
      (resolve, reject) => {
        const req = request(
          url,
          { method, headers, ...(this.ca ? { ca: this.ca } : {}) },
          (res) => {
            const chunks: Buffer[] = [];
            let bytes = 0;
            res.on('data', (chunk: Buffer) => {
              bytes += chunk.length;
              if (bytes > 1024 * 1024) res.destroy(new Error('Response too large'));
              else chunks.push(chunk);
            });
            res.on('error', reject);
            res.on('end', () => {
              try {
                const text = Buffer.concat(chunks).toString('utf8');
                const data: unknown = text ? JSON.parse(text) : null;
                resolve({
                  status: res.statusCode ?? 0,
                  body: data,
                  cookies: res.headers['set-cookie'] ?? [],
                });
              } catch {
                reject(new Error('Expected JSON response'));
              }
            });
          },
        );
        req.setTimeout(10000, () => req.destroy(new Error('HTTPS request timed out')));
        req.on('error', reject);
        req.end(payload);
      },
    );
    this.evidence.push({ actor: this.actor, method, path, expected, actual: result.status });
    for (const header of result.cookies) {
      const pair = header.split(';')[0];
      if (!pair) continue;
      const index = pair.indexOf('=');
      const name = pair.slice(0, index),
        value = pair.slice(index + 1);
      if (value) {
        if (name === 'session' && !/;\s*Secure(?:;|$)/i.test(header))
          throw new Error('Session cookie must be Secure');
        if (
          name === 'session' &&
          (!/;\s*HttpOnly(?:;|$)/i.test(header) || !/;\s*SameSite=Lax(?:;|$)/i.test(header))
        )
          throw new Error('Session cookie policy mismatch');
        this.cookies.set(name, value);
      } else this.cookies.delete(name);
    }
    if (result.status !== expected) throw new Error('Unexpected collection response status');
    return result.body;
  }

  async refreshCsrf(): Promise<void> {
    const result = await this.call('GET', '/api/v1/auth/csrf', 200);
    this.csrf = z
      .object({ csrf_token: z.string().regex(/^[a-f0-9]{64}$/) })
      .parse(result).csrf_token;
  }

  async login(
    email: string,
    password: string,
  ): Promise<{ id: string; must_change_password: boolean }> {
    await this.refreshCsrf();
    const result = await this.call('POST', '/api/v1/auth/sessions', 201, { email, password });
    const session = z
      .object({
        csrf_token: z.string(),
        user: z.object({ id: z.uuid(), must_change_password: z.boolean() }),
      })
      .parse(result);
    this.csrf = session.csrf_token;
    return session.user;
  }
}
