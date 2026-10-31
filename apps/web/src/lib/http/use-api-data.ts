import { useEffect, useState } from 'react';
import { ApiError, getApi, errorText } from '@/lib/http/client';

async function readPages(path: string): Promise<unknown> {
  const items: unknown[] = [];
  let cursor: string | null = null;
  const seen = new Set<string>();
  for (let page = 0; page < 50; page++) {
    const input = await getApi(
      path +
        (cursor ? `${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}` : ''),
    );
    if (typeof input !== 'object' || input === null || Array.isArray(input))
      throw new Error('Danh sách máy chủ không hợp lệ.');
    const row = input as Record<string, unknown>;
    if (!Array.isArray(row['items'])) throw new Error('Danh sách máy chủ không hợp lệ.');
    items.push(...row['items']);
    const next = row['next_cursor'];
    // Bounded catalogues may explicitly omit a cursor; regular paged APIs return null.
    if (next === null || next === undefined) return { items, next_cursor: null };
    if (typeof next !== 'string' || seen.has(next))
      throw new Error('Không đọc được trang dữ liệu tiếp theo.');
    seen.add(next);
    cursor = next;
  }
  throw new Error('Danh sách quá lớn để tải. Cần thu hẹp phạm vi dữ liệu.');
}
export function useLiveData<T>(
  path: string | null,
  parse: (input: unknown) => T,
  revision = 0,
  paged = false,
  allowMissing = false,
) {
  const [state, setState] = useState<{
    path: string | null;
    data: T | null;
    error: string;
    loading: boolean;
  }>({
    path,
    data: null,
    error: '',
    loading: Boolean(path),
  });
  useEffect(() => {
    let active = true;
    setState((previous) => ({
      path,
      data: previous.path === path ? previous.data : null,
      error: '',
      loading: Boolean(path),
    }));
    if (path)
      void (paged ? readPages(path) : getApi(path))
        .then((input) => {
          if (active) setState({ path, data: parse(input), error: '', loading: false });
        })
        .catch((error) => {
          if (active)
            setState((previous) => ({
              path,
              data:
                previous.path === path &&
                !(error instanceof ApiError && [401, 403, 404].includes(error.status))
                  ? previous.data
                  : null,
              error:
                allowMissing && error instanceof ApiError && error.status === 404
                  ? ''
                  : errorText(error),
              loading: false,
            }));
        });
    return () => {
      active = false;
    };
  }, [path, parse, revision, paged, allowMissing]);
  return state.path === path ? state : { path, data: null, error: '', loading: Boolean(path) };
}
