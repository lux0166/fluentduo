import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { z } from 'zod';
import type { SchemaObject } from '@nestjs/swagger';
import { AppError } from '../shared/errors/app-error';
import type { ValidationIssue } from '../shared/errors/app-error';

export const id = z.uuid();
export const version = z.number().int().min(1).max(2147483647);
export const instant = z.iso.datetime({ offset: true });
export const text = (max = 2000) => z.string().trim().min(1).max(max);
export const emailInput = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
  z.email().max(254),
);
export const newPassword = z
  .string()
  .min(12)
  .max(128)
  .refine((value) => value.trim().length > 0);
export const httpsPublicUrl = z
  .url({ protocol: /^https$/ })
  .max(2000)
  .refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password;
  });
export const pageInput = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(1500).optional(),
  })
  .strict();
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const errors = result.error.issues.slice(0, 100).map((issue): ValidationIssue => {
      const code: ValidationIssue['code'] =
        issue.code === 'invalid_type'
          ? 'INVALID_TYPE'
          : issue.code === 'too_small'
            ? 'TOO_SMALL'
            : issue.code === 'too_big'
              ? 'TOO_BIG'
              : issue.code === 'invalid_format'
                ? 'INVALID_FORMAT'
                : ['invalid_value', 'invalid_union', 'not_multiple_of'].includes(issue.code)
                  ? 'INVALID_VALUE'
                  : 'INVALID_INPUT';
      return {
        path: issue.path.filter(
          (part): part is string | number => typeof part === 'string' || typeof part === 'number',
        ),
        code,
      };
    });
    throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', errors);
  }
  return result.data;
}
export function ApiInput(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' });
  return applyDecorators(ApiBody({ schema: json as SchemaObject }));
}
export function ApiOutput(schema: z.ZodType, status = 200) {
  return ApiResponse({
    status,
    schema: z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'output' }) as SchemaObject,
  });
}
export function ApiQueryInput(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' }) as SchemaObject;
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, property]) =>
      ApiQuery({ name, required: json.required?.includes(name) ?? false, schema: property }),
    ),
  );
}
