export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Phản hồi máy chủ không hợp lệ.');
  return value as Record<string, unknown>;
}
export function string(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Dữ liệu văn bản không hợp lệ.');
  return value;
}
export function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new Error('Dữ liệu số không hợp lệ.');
  return value;
}
export function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Dữ liệu trạng thái không hợp lệ.');
  return value;
}
export function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Danh sách không hợp lệ.');
  return value;
}
export function nullableString(value: unknown): string | null {
  return value === null ? null : string(value);
}
