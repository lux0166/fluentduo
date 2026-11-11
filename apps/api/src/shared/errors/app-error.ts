export const VALIDATION_CODES = [
  'INVALID_TYPE',
  'TOO_SMALL',
  'TOO_BIG',
  'INVALID_FORMAT',
  'INVALID_VALUE',
  'INVALID_INPUT',
] as const;
export interface ValidationIssue {
  path: (string | number)[];
  code: (typeof VALIDATION_CODES)[number];
}

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = code,
    readonly errors?: readonly ValidationIssue[],
  ) {
    super(message);
  }
}

export function required<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new AppError(404, 'NOT_FOUND');
  return value;
}

export function checkVersion(actual: number, expected: number): void {
  if (actual !== expected) throw new AppError(409, 'VERSION_CONFLICT');
}
