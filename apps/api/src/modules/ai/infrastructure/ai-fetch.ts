export type FetchLike = typeof fetch;
export const AI_FETCH_IMPL = Symbol('AI_FETCH_IMPL');

export type DnsLookupLike = (
  hostname: string,
  options: { all: true },
) => Promise<readonly { address: string; family: number }[]>;
export const AI_DNS_LOOKUP = Symbol('AI_DNS_LOOKUP');
