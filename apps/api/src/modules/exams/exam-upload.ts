import { createRequire } from 'node:module';
import type { Request, Response } from 'express';
import { AppError } from '../../shared/errors/app-error';
import type { UploadedFileInput } from '../learning/application/attachments.service';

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

export async function parseExamFile(
  req: Request,
  res: Response,
  maxBytes: number,
): Promise<UploadedFileInput> {
  const contentType = (req.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE');
  }

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 4,
      fieldSize: 32 * 1024,
    },
  }).single('file');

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
        reject(new AppError(413, 'ATTACHMENT_TOO_LARGE'));
        return;
      }
      reject(new AppError(400, 'VALIDATION_FAILED'));
    });
  });

  const file = Reflect.get(req, 'file') as
    | {
        originalname?: string;
        mimetype?: string;
        buffer?: Buffer;
      }
    | undefined;

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.byteLength === 0) {
    throw new AppError(400, 'VALIDATION_FAILED');
  }

  return {
    originalName: file.originalname || 'attachment',
    reportedMimeType: file.mimetype,
    buffer: file.buffer,
  };
}
