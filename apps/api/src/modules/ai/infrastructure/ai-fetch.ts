import { lookup as dnsLookupDefault } from 'node:dns/promises';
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
    readonly code: 'invalid_endpoint' | 'dns_timeout',
    message: string,
  ) {
    super(message);
  }
}

export async function resolveAndAssertSafeOutboundUrl(
  rawUrl: string,
  options?: {
    dnsLookup?: DnsLookupLike | undefined;
    skipDnsWhenCustomFetch?: boolean | undefined;
    timeoutMs?: number | undefined;
  },
): Promise<URL> {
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

  if (options?.skipDnsWhenCustomFetch && !options.dnsLookup) {
    return parsed;
  }

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) {
    return parsed;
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
      'invalid_endpoint',
      'AI API URL hostname could not be resolved safely',
    );
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }

  if (!addresses.length || addresses.some((entry) => isPrivateOrLocalHostname(entry.address))) {
    throw new OutboundDestinationError(
      'invalid_endpoint',
      'AI API URL resolves to a restricted private or local address',
    );
  }

  return parsed;
}
