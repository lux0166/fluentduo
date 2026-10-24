import { Inject, Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AppConfig } from '../config/app-config';
import { AppError } from '../errors/app-error';

const cursorTimestamp = z
  .string()
  .max(50)
  .regex(/^\d{4}-\d{2}-\d{2}[T ][\d:.]+(?:Z|[+-]\d{2}(?::?\d{2})?)$/)
  .refine((v) => Number.isFinite(Date.parse(v)));
const cursorSchema = z
  .object({ scope: z.string(), id: z.uuid(), created_at: cursorTimestamp })
  .strict();
@Injectable()
export class Pagination {
  constructor(@Inject(AppConfig) private readonly config: AppConfig) {}
  private signature(value: string): string {
    return createHmac('sha256', this.config.env.CSRF_SECRET)
      .update(`cursor:${value}`)
      .digest('base64url');
  }
  read(cursor: string | undefined, scope: string): { id: string; created_at: string } | null {
    if (!cursor) return null;
    try {
      const [encoded, signature, extra] = cursor.split('.');
      if (!encoded || !signature || extra || signature.length !== 43)
        throw new Error('Invalid cursor');
      const expected = this.signature(encoded);
      if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
        throw new Error('Invalid signature');
      const data = cursorSchema.parse(
        JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')),
      );
      if (data.scope !== scope) throw new Error('Invalid scope');
      return { id: data.id, created_at: data.created_at };
    } catch {
      throw new AppError(422, 'INVALID_CURSOR');
    }
  }
  page<T extends { id: string; created_at: Date | string }>(
    rows: T[],
    limit: number,
    scope: string,
  ): { items: T[]; next_cursor: string | null } {
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    if (rows.length <= limit || !last) return { items, next_cursor: null };
    const timestamp =
      typeof last.created_at === 'string' ? last.created_at : last.created_at.toISOString();
    const encoded = Buffer.from(
      JSON.stringify({ scope, id: last.id, created_at: timestamp }),
    ).toString('base64url');
    return { items, next_cursor: `${encoded}.${this.signature(encoded)}` };
  }
}
