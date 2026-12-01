import { AppError } from '../errors/app-error';

export interface AllowedAttachmentPolicy {
  mimeType: string;
  extensions: readonly string[];
  inlineSafe: boolean;
}

export const ALLOWED_ATTACHMENT_POLICIES: readonly AllowedAttachmentPolicy[] = [
  { mimeType: 'application/pdf', extensions: ['.pdf'], inlineSafe: true },
  { mimeType: 'image/png', extensions: ['.png'], inlineSafe: true },
  { mimeType: 'image/jpeg', extensions: ['.jpg', '.jpeg'], inlineSafe: true },
  { mimeType: 'image/webp', extensions: ['.webp'], inlineSafe: true },
  { mimeType: 'image/gif', extensions: ['.gif'], inlineSafe: true },
  { mimeType: 'text/plain', extensions: ['.txt'], inlineSafe: true },
  { mimeType: 'text/markdown', extensions: ['.md'], inlineSafe: false },
  {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extensions: ['.docx'],
    inlineSafe: false,
  },
  {
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    extensions: ['.pptx'],
    inlineSafe: false,
  },
  {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extensions: ['.xlsx'],
    inlineSafe: false,
  },
  { mimeType: 'audio/mpeg', extensions: ['.mp3'], inlineSafe: true },
  { mimeType: 'audio/wav', extensions: ['.wav'], inlineSafe: true },
  { mimeType: 'audio/mp4', extensions: ['.m4a'], inlineSafe: true },
  { mimeType: 'audio/ogg', extensions: ['.ogg'], inlineSafe: true },
  { mimeType: 'audio/webm', extensions: ['.webm'], inlineSafe: true },
];

const MIME_ALIAS_MAP = new Map<string, string>([
  ['image/jpg', 'image/jpeg'],
  ['audio/x-wav', 'audio/wav'],
  ['audio/wave', 'audio/wav'],
  ['audio/x-m4a', 'audio/mp4'],
  ['text/x-markdown', 'text/markdown'],
]);

const POLICY_BY_MIME = new Map<string, AllowedAttachmentPolicy>(
  ALLOWED_ATTACHMENT_POLICIES.map((policy) => [policy.mimeType, policy]),
);

const POLICY_BY_EXT = new Map<string, AllowedAttachmentPolicy>();
for (const policy of ALLOWED_ATTACHMENT_POLICIES) {
  for (const ext of policy.extensions) {
    POLICY_BY_EXT.set(ext, policy);
  }
}

export function normalizeAttachmentFileName(rawName: string): string {
  const baseName = rawName.split(/[/\\]/).pop() ?? 'attachment';
  const cleaned = baseName
    .replace(/[\x00-\x1f\x7f"<>|:*?]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const safe = cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'attachment';
  if (safe.length <= 140) return safe;
  const dot = safe.lastIndexOf('.');
  if (dot > 0 && safe.length - dot <= 12) {
    const ext = safe.slice(dot);
    return `${safe.slice(0, 140 - ext.length)}${ext}`;
  }
  return safe.slice(0, 140);
}

export function extractFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return '';
  return fileName.slice(dot).toLowerCase();
}

function startsWithBytes(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

function looksLikeText(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

export function matchesMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length === 0) return false;
  switch (mimeType) {
    case 'application/pdf':
      return buf.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'image/png':
      return startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return startsWithBytes(buf, [0xff, 0xd8, 0xff]);
    case 'image/gif': {
      const head = buf.subarray(0, 6).toString('ascii');
      return head === 'GIF87a' || head === 'GIF89a';
    }
    case 'image/webp':
      return (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
      return startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]);
    case 'audio/wav':
      return (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WAVE'
      );
    case 'audio/ogg':
      return buf.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/webm':
      return startsWithBytes(buf, [0x1a, 0x45, 0xdf, 0xa3]);
    case 'audio/mpeg':
      return (
        buf.subarray(0, 3).toString('ascii') === 'ID3' ||
        (buf.length >= 2 && buf[0] === 0xff && ((buf[1] ?? 0) & 0xe0) === 0xe0)
      );
    case 'audio/mp4':
      return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'text/plain':
    case 'text/markdown':
      return looksLikeText(buf);
    default:
      return false;
  }
}

export interface ValidatedAttachmentFile {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  inlineSafe: boolean;
}

export function validateAttachmentUpload(
  input: {
    originalName: string;
    reportedMimeType?: string | undefined;
    buffer: Buffer;
  },
  maxBytes: number,
): ValidatedAttachmentFile {
  const fileName = normalizeAttachmentFileName(input.originalName);
  if (!Buffer.isBuffer(input.buffer) || input.buffer.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Attachment file must not be empty');
  }
  if (input.buffer.length > maxBytes) {
    throw new AppError(
      413,
      'ATTACHMENT_TOO_LARGE',
      `Attachment exceeds maximum allowed size (${maxBytes} bytes)`,
    );
  }

  const ext = extractFileExtension(fileName);
  const rawMime = (input.reportedMimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const normalizedMime = MIME_ALIAS_MAP.get(rawMime) ?? rawMime;

  let policy = POLICY_BY_MIME.get(normalizedMime);
  if (!policy && (normalizedMime === '' || normalizedMime === 'application/octet-stream')) {
    policy = POLICY_BY_EXT.get(ext);
  }
  if (!policy) {
    throw new AppError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      `Unsupported attachment type (${rawMime || ext || 'unknown'})`,
    );
  }
  if (ext && !policy.extensions.includes(ext)) {
    throw new AppError(
      415,
      'UNSUPPORTED_FILE_TYPE',
      `File extension ${ext} does not match content type ${policy.mimeType}`,
    );
  }
  if (!matchesMagicBytes(input.buffer, policy.mimeType)) {
    throw new AppError(
      422,
      'INVALID_FILE_SIGNATURE',
      'Attachment content does not match its declared file format',
    );
  }

  return {
    fileName,
    mimeType: policy.mimeType,
    sizeBytes: input.buffer.length,
    inlineSafe: policy.inlineSafe,
  };
}

export function isInlineSafeMimeType(mimeType: string): boolean {
  return POLICY_BY_MIME.get(mimeType)?.inlineSafe ?? false;
}

export function contentDispositionForAttachment(
  fileName: string,
  mimeType: string,
  download: boolean,
): string {
  const safeAscii = normalizeAttachmentFileName(fileName).replace(/[^\x20-\x7e]/g, '_');
  const encodedUtf8 = encodeURIComponent(normalizeAttachmentFileName(fileName));
  const mode = !download && isInlineSafeMimeType(mimeType) ? 'inline' : 'attachment';
  return `${mode}; filename="${safeAscii}"; filename*=UTF-8''${encodedUtf8}`;
}

export function sanitizeR2KeySegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function buildPrefixedR2Key(prefix: string, relativeKey: string): string {
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');
  const cleanKey = relativeKey.replace(/^\/+|\/+$/g, '');
  return cleanPrefix ? `${cleanPrefix}/${cleanKey}` : cleanKey;
}
