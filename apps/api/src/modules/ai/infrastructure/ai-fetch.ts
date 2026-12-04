import type { LookupAddress } from 'node:dns';
import { lookup as dnsLookupDefault } from 'node:dns/promises';
import type { IncomingMessage } from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import type { LookupFunction } from 'node:net';
import { Readable, type Transform } from 'node:stream';
import { urlToHttpOptions } from 'node:url';
import * as zlib from 'node:zlib';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import {
  isPrivateOrLocalHostname,
  isSafeOutboundHttpsUrl,
} from '../../../shared/config/app-config';

export type FetchLike = typeof fetch;
export type OutboundDispatch = (start: () => Promise<Response>) => Promise<Response>;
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

function createAbortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) {
    return signal.reason;
  }
  const err = new Error('The operation was aborted');
  err.name = 'AbortError';
  return err;
}

export async function resolveAndAssertSafeOutboundUrl(
  rawUrl: string,
  options?: {
    dnsLookup?: DnsLookupLike | undefined;
    skipDnsWhenCustomFetch?: boolean | undefined;
    timeoutMs?: number | undefined;
    signal?: AbortSignal | undefined;
  },
): Promise<{
  url: URL;
  pinnedAddress: PinnedOutboundAddress | null;
  pinnedAddresses: readonly PinnedOutboundAddress[];
}> {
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

  const ipFamily = isIP(hostname);
  if (ipFamily === 4 || ipFamily === 6) {
    const pinned: PinnedOutboundAddress = { address: hostname, family: ipFamily };
    return {
      url: parsed,
      pinnedAddress: pinned,
      pinnedAddresses: [pinned],
    };
  }

  if (options?.skipDnsWhenCustomFetch && !options.dnsLookup) {
    return { url: parsed, pinnedAddress: null, pinnedAddresses: [] };
  }

  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError(signal);
  }

  const lookupFn = options?.dnsLookup ?? dnsLookupDefault;
  const timeoutMs = options?.timeoutMs;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  let abortError: Error | undefined;
  let addresses: readonly { address: string; family: number }[];
  try {
    const lookupPromise: Promise<readonly { address: string; family: number }[]> = Promise.resolve(
      lookupFn(hostname, { all: true }),
    ).then((res) => (Array.isArray(res) ? res : [res as { address: string; family: number }]));
    lookupPromise.catch(() => undefined);

    const racers: Promise<readonly { address: string; family: number }[]>[] = [lookupPromise];
    if (timeoutMs !== undefined && timeoutMs > 0) {
      racers.push(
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
      );
    }
    if (signal) {
      racers.push(
        new Promise<never>((_, reject) => {
          onAbort = () => {
            abortError = createAbortError(signal);
            reject(abortError);
          };
          if (signal.aborted) {
            onAbort();
            return;
          }
          signal.addEventListener('abort', onAbort, { once: true });
        }),
      );
    }

    const resolved = racers.length > 1 ? await Promise.race(racers) : await lookupPromise;
    if (signal?.aborted) {
      throw createAbortError(signal);
    }
    addresses = resolved;
  } catch (error) {
    if (error instanceof OutboundDestinationError) {
      throw error;
    }
    if (signal?.aborted || (abortError !== undefined && error === abortError)) {
      throw signal?.aborted ? createAbortError(signal) : error;
    }
    throw new OutboundDestinationError(
      'dns_lookup_failed',
      'AI API URL hostname DNS lookup failed temporarily',
    );
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (signal && onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
  }

  if (
    addresses.length === 0 ||
    addresses.some((entry) => isPrivateOrLocalHostname(entry.address))
  ) {
    throw new OutboundDestinationError(
      'invalid_endpoint',
      'AI API URL resolves to a restricted private or local address',
    );
  }

  const pinnedAddresses: PinnedOutboundAddress[] = addresses
    .map((entry): PinnedOutboundAddress => ({
      address: entry.address,
      family: entry.family === 6 ? 6 : 4,
    }))
    .sort((a, b) => a.family - b.family);

  return {
    url: parsed,
    pinnedAddress: pinnedAddresses[0] ?? null,
    pinnedAddresses,
  };
}

export function buildPinnedLookup(
  pinnedAddresses: readonly PinnedOutboundAddress[],
): LookupFunction | undefined {
  if (pinnedAddresses.length === 0) {
    return undefined;
  }
  return (hostname, lookupOpts, callback) => {
    const wantsAll =
      typeof lookupOpts === 'object' && lookupOpts !== null && lookupOpts.all === true;
    const requestedFamily =
      typeof lookupOpts === 'number'
        ? lookupOpts
        : typeof lookupOpts === 'object' && lookupOpts !== null
          ? lookupOpts.family
          : undefined;
    const matching =
      requestedFamily === 4 || requestedFamily === 6
        ? pinnedAddresses.filter((entry) => entry.family === requestedFamily)
        : pinnedAddresses;

    const first = matching[0];
    if (!first) {
      const err = new Error(`queryA ENOTFOUND ${hostname}`) as NodeJS.ErrnoException;
      err.code = 'ENOTFOUND';
      if (wantsAll) {
        (callback as (e: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void)(
          err,
          [],
        );
      } else {
        (callback as (e: NodeJS.ErrnoException | null, address: string, family: number) => void)(
          err,
          '',
          0,
        );
      }
      return;
    }

    if (wantsAll) {
      (callback as (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void)(
        null,
        matching.map((entry) => ({ address: entry.address, family: entry.family })),
      );
    } else {
      (callback as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
        null,
        first.address,
        first.family,
      );
    }
  };
}

export function buildHttpsRequestOptions(
  url: URL,
  method: string,
  headers: Record<string, string>,
  pinnedLookup: LookupFunction | undefined,
  signal: AbortSignal,
): https.RequestOptions {
  const urlOpts = urlToHttpOptions(url);
  const host = urlOpts.hostname ?? url.hostname.replace(/^\[(.*)\]$/, '$1');
  const isIpLiteral = isIP(host) !== 0;
  return {
    protocol: url.protocol,
    hostname: host,
    port: url.port ? Number(url.port) : 443,
    path: `${url.pathname}${url.search}`,
    method,
    headers,
    ...(isIpLiteral ? {} : { servername: host }),
    ...(pinnedLookup ? { lookup: pinnedLookup } : {}),
    signal,
  };
}

function createContentDecoder(encoding: string): Transform | null {
  if (encoding === 'gzip' || encoding === 'x-gzip') return createGunzip();
  if (encoding === 'deflate') return createInflate();
  if (encoding === 'br') return createBrotliDecompress();
  if (encoding === 'zstd' && typeof zlib.createZstdDecompress === 'function') {
    return zlib.createZstdDecompress();
  }
  return null;
}

export function incomingMessageToResponse(res: IncomingMessage, method: string): Response {
  const status = res.statusCode ?? 500;
  const responseHeaders = new Headers();
  for (const [key, value] of Object.entries(res.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) responseHeaders.append(key, item);
    } else if (value !== undefined) {
      responseHeaders.set(key, value);
    }
  }

  const isBodyless = status === 204 || status === 205 || status === 304 || method === 'HEAD';
  if (isBodyless) {
    res.resume();
    return new Response(null, {
      status,
      ...(res.statusMessage !== undefined ? { statusText: res.statusMessage } : {}),
      headers: responseHeaders,
    });
  }

  const rawEncoding = res.headers['content-encoding'];
  const encodingTokens = (
    Array.isArray(rawEncoding) ? rawEncoding : rawEncoding ? [rawEncoding] : []
  )
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry !== 'identity');

  let decodedStream: Readable = res;
  if (encodingTokens.length > 0) {
    const decoders: Transform[] = [];
    let allSupported = true;
    for (const token of [...encodingTokens].reverse()) {
      const decoder = createContentDecoder(token);
      if (!decoder) {
        allSupported = false;
        break;
      }
      decoders.push(decoder);
    }
    if (allSupported && decoders.length > 0) {
      let current: Readable = res;
      for (const decoder of decoders) {
        const upstream = current;
        upstream.on('error', (err) => {
          if (!decoder.destroyed) {
            decoder.destroy(err instanceof Error ? err : new Error(String(err)));
          }
        });
        current = upstream.pipe(decoder);
      }
      current.on('close', () => {
        for (const decoder of decoders) {
          if (!decoder.destroyed) decoder.destroy();
        }
        if (!res.destroyed) res.destroy();
      });
      decodedStream = current;
      responseHeaders.delete('content-encoding');
      responseHeaders.delete('content-length');
    } else {
      for (const decoder of decoders) {
        if (!decoder.destroyed) decoder.destroy();
      }
    }
  }

  const responseBody = Readable.toWeb(decodedStream) as ReadableStream<Uint8Array>;
  return new Response(responseBody, {
    status,
    ...(res.statusMessage !== undefined ? { statusText: res.statusMessage } : {}),
    headers: responseHeaders,
  });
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
    httpsRequest?: typeof https.request | undefined;
    timeoutMs: number;
    signal?: AbortSignal | undefined;
    dispatch?: OutboundDispatch | undefined;
  },
): Promise<Response> {
  const startedAt = Date.now();
  const skipDns = options.fetchFn !== undefined && options.fetchFn !== fetch;
  const { url, pinnedAddresses } = await resolveAndAssertSafeOutboundUrl(rawUrl, {
    dnsLookup: options.dnsLookup,
    skipDnsWhenCustomFetch: skipDns,
    timeoutMs: options.timeoutMs,
    signal: options.signal,
  });

  if (options.signal?.aborted) {
    throw createAbortError(options.signal);
  }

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
  const send: OutboundDispatch = (start) => {
    const startWhileActive = () => {
      combinedSignal.throwIfAborted();
      return start();
    };
    return options.dispatch ? options.dispatch(startWhileActive) : startWhileActive();
  };

  const fetchFn = options.fetchFn;
  if (skipDns && fetchFn) {
    return send(() => fetchFn(url.href, { ...init, redirect: 'error', signal: combinedSignal }));
  }

  const pinnedLookup = buildPinnedLookup(pinnedAddresses);
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = toHeaderRecord(init.headers);
  const body = typeof init.body === 'string' || Buffer.isBuffer(init.body) ? init.body : undefined;
  const requestFn = options.httpsRequest ?? https.request;

  return send(
    () =>
      new Promise<Response>((resolve, reject) => {
        let settled = false;
        const finishError = (err: unknown) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        };

        const req = requestFn(
          buildHttpsRequestOptions(url, method, headers, pinnedLookup, combinedSignal),
          (res) => {
            const status = res.statusCode ?? 500;
            if (status >= 300 && status < 400) {
              res.resume();
              req.destroy();
              finishError(new TypeError('Redirect rejected'));
              return;
            }
            try {
              const onBodyAbort = () => {
                if (!res.destroyed) {
                  res.destroy(createAbortError(combinedSignal));
                }
              };
              const cleanupBodyAbort = () => {
                combinedSignal.removeEventListener('abort', onBodyAbort);
              };
              const response = incomingMessageToResponse(res, method);
              if (response.body !== null) {
                if (combinedSignal.aborted) {
                  onBodyAbort();
                } else {
                  combinedSignal.addEventListener('abort', onBodyAbort, { once: true });
                  res.once('end', cleanupBodyAbort);
                  res.once('close', cleanupBodyAbort);
                  res.once('error', cleanupBodyAbort);
                }
              }
              if (!settled) {
                settled = true;
                resolve(response);
              } else {
                cleanupBodyAbort();
                res.destroy();
              }
            } catch (err) {
              res.destroy();
              req.destroy();
              finishError(err);
            }
          },
        );

        req.on('error', finishError);
        if (body !== undefined) {
          req.end(body);
        } else {
          req.end();
        }
      }),
  );
}
