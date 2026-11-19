import { createRequire } from 'node:module';
import type { Request, Response } from 'express';
import { parse } from '../../../bootstrap/input';
import { AppError } from '../../../shared/errors/app-error';
import { createPracticeAudioAttemptJsonInput } from '../ai-practice.dto';

interface MulterOptions {
  storage?: unknown;
  limits?: {
    fileSize?: number;
    files?: number;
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
  durationSeconds: number;
  transcriptText?: string | undefined;
}

export async function parseAudioAttemptRequest(
  req: Request,
  res: Response,
  maxAudioBytes: number,
): Promise<ParsedAudioAttemptPayload> {
  const contentType = (req.headers['content-type'] ?? '').toLowerCase();

  if (contentType.includes('multipart/form-data')) {
    const upload = multer({
      storage: multer.memoryStorage(),
      limits: {
        fileSize: maxAudioBytes,
        files: 1,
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

    if (!file || !Buffer.isBuffer(file.buffer)) {
      throw new AppError(422, 'INVALID_AUDIO_FORMAT');
    }

    const bodyRecord =
      typeof req.body === 'object' && req.body !== null
        ? (req.body as Record<string, unknown>)
        : {};
    const rawDuration = bodyRecord['duration_seconds'];
    const durationSeconds =
      rawDuration !== undefined && rawDuration !== '' ? Number(rawDuration) : 60;
    const rawTranscript = bodyRecord['transcript_text'];
    const transcriptText =
      typeof rawTranscript === 'string' && rawTranscript.trim().length > 0
        ? rawTranscript.trim()
        : undefined;

    return {
      buffer: file.buffer,
      mimeType: file.mimetype ?? '',
      durationSeconds,
      transcriptText,
    };
  }

  const parsed = parse(createPracticeAudioAttemptJsonInput, req.body);
  if (!parsed.audio_base64 || !parsed.audio_mime_type) {
    throw new AppError(422, 'INVALID_AUDIO_FORMAT');
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(parsed.audio_base64, 'base64');
  } catch {
    throw new AppError(422, 'INVALID_AUDIO_FORMAT');
  }

  return {
    buffer,
    mimeType: parsed.audio_mime_type,
    durationSeconds: parsed.duration_seconds ?? 60,
    transcriptText: parsed.transcript_text,
  };
}
