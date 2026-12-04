import { createHash, createHmac } from 'node:crypto';

export interface R2SigV4Credentials {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
}

export interface SignR2RequestInput extends R2SigV4Credentials {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
  key: string;
  payloadHash?: string;
  contentType?: string;
  range?: string;
  query?: Record<string, string | undefined>;
  now?: Date;
}

export interface SignedR2Request {
  url: string;
  headers: Record<string, string>;
  amzDate: string;
  payloadHash: string;
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function encodeS3Path(key: string): string {
  return key
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(encodeRfc3986)
    .join('/');
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

export function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString();
  const dateStamp = iso.slice(0, 10).replace(/-/g, '');
  const timeStamp = iso.slice(11, 19).replace(/:/g, '');
  return {
    amzDate: `${dateStamp}T${timeStamp}Z`,
    dateStamp,
  };
}

export function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service = 's3',
): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

export function signR2Request(input: SignR2RequestInput): SignedR2Request {
  const baseUrl = new URL(input.endpoint);
  const region = (input.region ?? 'auto').trim() || 'auto';
  const now = input.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const payloadHash = input.payloadHash ?? sha256Hex('');

  const encodedBucket = encodeRfc3986(input.bucket.replace(/^\/+|\/+$/g, ''));
  const encodedKey = encodeS3Path(input.key);
  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const canonicalUri = `${basePath}/${encodedBucket}${encodedKey ? `/${encodedKey}` : ''}`;

  const queryPairs: Array<[string, string]> = [];
  if (input.query) {
    for (const [k, v] of Object.entries(input.query)) {
      if (v !== undefined) {
        queryPairs.push([encodeRfc3986(k), encodeRfc3986(v)]);
      }
    }
  }
  queryPairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const canonicalQuery = queryPairs.map(([k, v]) => `${k}=${v}`).join('&');

  const headerMap = new Map<string, string>();
  headerMap.set('host', baseUrl.host);
  headerMap.set('x-amz-content-sha256', payloadHash);
  headerMap.set('x-amz-date', amzDate);
  if (input.contentType) {
    headerMap.set('content-type', input.contentType.trim());
  }
  if (input.range) {
    headerMap.set('range', input.range.trim());
  }

  const sortedHeaders = [...headerMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const canonicalHeaders = sortedHeaders.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = sortedHeaders.map(([k]) => k).join(';');

  const canonicalRequest = [
    input.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(input.secretAccessKey, dateStamp, region, 's3');
  const signature = createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const url = `${baseUrl.origin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  const headers: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (input.contentType) {
    headers['Content-Type'] = input.contentType.trim();
  }
  if (input.range) {
    headers.Range = input.range.trim();
  }

  return {
    url,
    headers,
    amzDate,
    payloadHash,
  };
}
