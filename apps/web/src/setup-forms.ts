import { ApiError } from './api';

export const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });

export function serverFields(error: unknown, messages: Record<string, string>) {
  const fields: Record<string, string> = {};
  if (error instanceof ApiError && error.code === 'VALIDATION_FAILED')
    for (const issue of error.errors) {
      const name = issue.path[0];
      if (typeof name === 'string' && Object.hasOwn(messages, name)) {
        const message = messages[name];
        if (message) fields[name] = message;
      }
    }
  return fields;
}

export function focusField(prefix: string, errors: Record<string, string>) {
  const first = Object.keys(errors)[0];
  if (first) document.getElementById(prefix + first)?.focus();
}

export function uncertainWrite(error: unknown) {
  return !(error instanceof ApiError) || error.status >= 500;
}
export function validEmail(value: string) {
  const clean = value.trim();
  return Boolean(clean && clean.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean));
}
export function validPassword(value: string) {
  return value.length >= 12 && value.length <= 128 && value.trim().length > 0;
}
