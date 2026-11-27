import type { LookupAddress } from 'node:dns';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { Readable } from 'node:stream';
import {
  isPrivateOrLocalHostname,
  isSafeOutboundHttpsUrl,
} from '../../../shared/config/app-config';

export type FetchLike = typeof fetch;
export const AI_FETCH_IMPL = Symbol('AI_FETCH_IMPL');

export type DnsLookupLike = (
  hostname: string,
  options: { all: true },
) => Promise<readonly { address: string; family: number }[]>;
export const AI_DNS_LOOKUP = Symbol('AI_DNS_LOOKUP');

export class OutboundDestinationError extends Error {
  constructor(
    readonly code: 'invalid_endpoint' | 'dns_timeout' | 'dns_lookup_failed',
    message: string,
  ) {
    super(message);
  }
}

export interface PinnedOutboundAddress {
  address: string;
  family: 4 | 6;
}

export async function resolveAndAssertSafeOutboundUrl(
  rawUrl: string,
  options?: {
    dnsLookup?: DnsLookupLike | undefined;
    skipDnsWhenCustomFetch?: boolean | undefined;
    timeoutMs?: number | undefined;
  },
): Promise<{ url: URL; pinnedAddress: PinnedOutboundAddress | null }> {
  if (!isSafeOutboundHttpsUrl(rawUrl)) {
    throw new OutboundDestinationError(
      'invalid_endpoint',
      'AI API URL must be a safe public HTTPS URL without credentials',
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new OutboundDestinationError('invalid_endpoint', 'AI API URL must be valid');
  }

  const hostname = parsed.hostname.replace(/^\[(.*)\]$/, '$1');
  if (!hostname || isPrivateOrLocalHostname(hostname)) {
    throw new OutboundDestinationError(
      'invalid_endpoint',
      'AI API URL resolves to a restricted private or local address',
    );
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) {
    return {
      url: parsed,
      pinnedAddress: { address: hostname, family: hostname.includes(':') ? 6 : 4 },
    };
  }

  if (options?.skipDnsWhenCustomFetch && !options.dnsLookup) {
    return { url: parsed, pinnedAddress: null };
  }

  const lookupFn = options?.dnsLookup ?? dnsLookupDefault;
  const timeoutMs = options?.timeoutMs;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let addresses: readonly { address: string; family: number }[];
  try {
    const lookupPromise = lookupFn(hostname, { all: true });
    const resolved =
      timeoutMs !== undefined && timeoutMs > 0
        ? await Promise.race([
            lookupPromise,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                reject(
                  new OutboundDestinationError(
                    'dns_timeout',
                    'DNS resolution timed out while validating AI endpoint',
                  ),
                );
              }, timeoutMs);
            }),
          ])
        : await lookupPromise;
    addresses = Array.isArray(resolved)
      ? resolved
      : [resolved as { address: string; family: number }];
  } catch (error) {
    if (error instanceof OutboundDestinationError) {
      throw error;
    }
    throw new OutboundDestinationError(
      'dns_lookup_failed',
      'AI API URL hostname DNS lookup failed temporarily',
    );
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }

  const [first] = addresses;
  if (!first || addresses.some((entry) => isPrivateOrLocalHostname(entry.address))) {
    throw new OutboundDestinationError(
      'invalid_endpoint',
      'AI API URL resolves to a restricted private or local address',
    );
  }

  return {
    url: parsed,
    pinnedAddress: {
      address: first.address,
      family: first.family === 6 ? 6 : 4,
    },
  };
}

function toHeaderRecord(headersInit: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headersInit) return out;
  if (headersInit instanceof Headers) {
    headersInit.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(headersInit)) {
    for (const [key, value] of headersInit) {
      out[key] = value;
    }
    return out;
  }
  for (const [key, value] of Object.entries(headersInit)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export async function safeOutboundFetch(
  rawUrl: string,
  init: RequestInit,
  options: {
    fetchFn?: FetchLike | undefined;
    dnsLookup?: DnsLookupLike | undefined;
    timeoutMs: number;
    signal?: AbortSignal | undefined;
  },
): Promise<Response> {
  const startedAt = Date.now();
  const skipDns = options.fetchFn !== undefined && options.fetchFn !== fetch;
  const { url, pinnedAddress } = await resolveAndAssertSafeOutboundUrl(rawUrl, {
    dnsLookup: options.dnsLookup,
    skipDnsWhenCustomFetch: skipDns,
    timeoutMs: options.timeoutMs,
  });

  const elapsedMs = Date.now() - startedAt;
  if (elapsedMs >= options.timeoutMs) {
    throw new OutboundDestinationError(
      'dns_timeout',
      'DNS resolution timed out while validating AI endpoint',
    );
  }
  const remainingTimeoutMs = Math.max(1, options.timeoutMs - elapsedMs);
  const timeoutSignal = AbortSignal.timeout(remainingTimeoutMs);
  const combinedSignal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  if (skipDns && options.fetchFn) {
    return options.fetchFn(url.href, {
      ...init,
      redirect: 'error',
      signal: combinedSignal,
    });
  }

  const pinnedLookup: LookupFunction | undefined = pinnedAddress
    ? (_hostname, lookupOpts, callback) => {
        const wantsAll =
          typeof lookupOpts === 'object' && lookupOpts !== null && lookupOpts.all === true;
        if (wantsAll) {
          (callback as (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void)(
            null,
            [{ address: pinnedAddress.address, family: pinnedAddress.family }],
          );
        } else {
          (
            callback as (err: NodeJS.ErrnoException | null, address: string, family: number) => void
          )(null, pinnedAddress.address, pinnedAddress.family);
        }
      }
    : undefined;

  const method = (init.method ?? 'GET').toUpperCase();
  const headers = toHeaderRecord(init.headers);
  const body = typeof init.body === 'string' || Buffer.isBuffer(init.body) ? init.body : undefined;

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const finishError = (err: unknown) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };

    const req = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method,
        headers,
        servername: url.hostname,
        ...(pinnedLookup ? { lookup: pinnedLookup } : {}),
        signal: combinedSignal,
      },
      (res) => {
        const status = res.statusCode ?? 500;
        if (status >= 300 && status < 400) {
          res.resume();
          req.destroy();
          finishError(new TypeError('Redirect rejected'));
          return;
        }
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(res.headers)) {
          if (Array.isArray(value)) {
            for (const item of value) responseHeaders.append(key, item);
          } else if (value !== undefined) {
            responseHeaders.set(key, value);
          }
        }
        const responseBody =
          status === 204 || status === 304 || method === 'HEAD'
            ? null
            : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
        if (!settled) {
          settled = true;
          resolve(
            new Response(responseBody, {
              status,
              ...(res.statusMessage !== undefined ? { statusText: res.statusMessage } : {}),
              headers: responseHeaders,
            }),
          );
        }
      },
    );

    req.on('error', finishError);
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}
