import { createRequire } from 'node:module';
import type { Request, Response } from 'express';
import { AppError } from '../../../shared/errors/app-error';

interface MulterOptions {
  storage?: unknown;
  limits?: {
    fileSize?: number;
    files?: number;
    fields?: number;
    fieldSize?: number;
  };
}

interface MulterInstance {
  single(
    fieldName: string,
  ): (req: Request, res: Response, callback: (error?: unknown) => void) => void;
}

interface MulterFactory {
  (options?: MulterOptions): MulterInstance;
  memoryStorage(): unknown;
}

const localRequire = createRequire(__filename);
const multer = localRequire('multer') as MulterFactory;

export interface ParsedAudioAttemptPayload {
  buffer: Buffer;
  mimeType: string;
  transcriptText?: string | undefined;
}

export async function parseAudioAttemptRequest(
  req: Request,
  res: Response,
  maxAudioBytes: number,
  { maxFields = 5 } = {},
): Promise<ParsedAudioAttemptPayload> {
  const contentType = (req.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE');
  }

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxAudioBytes,
      files: 1,
      fields: maxFields,
      fieldSize: 64 * 1024,
    },
  }).single('audio');

  await new Promise<void>((resolve, reject) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        resolve();
        return;
      }
      if (
        typeof err === 'object' &&
        err !== null &&
        Reflect.get(err, 'code') === 'LIMIT_FILE_SIZE'
      ) {
        reject(new AppError(413, 'PAYLOAD_TOO_LARGE'));
        return;
      }
      reject(new AppError(422, 'INVALID_AUDIO_FORMAT'));
    });
  });

  const file = Reflect.get(req, 'file') as
    | {
        buffer?: Buffer;
        mimetype?: string;
      }
    | undefined;

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.byteLength === 0) {
    throw new AppError(422, 'INVALID_AUDIO_FORMAT');
  }

  const bodyRecord =
    typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
  const rawTranscript = bodyRecord['transcript_text'];
  const transcriptText =
    typeof rawTranscript === 'string' && rawTranscript.trim().length > 0
      ? rawTranscript.trim()
      : undefined;

  return {
    buffer: file.buffer,
    mimeType: file.mimetype ?? '',
    transcriptText,
  };
}
