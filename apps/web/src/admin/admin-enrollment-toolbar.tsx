import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { IconSearch } from '@tabler/icons-react';
import { ApiError, listPath, request, useLoad } from '../api';
import type { Enrollment, Output } from '../api';
import { useCursorHistory } from '../cursor-history';
import { Heading, LoadState } from '../ui';
import { cn } from '@/lib/utils';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent } from '@/admin/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/admin/ui/empty';
import { Input } from '@/admin/ui/input';
import { AdminSelect } from './admin-select';

type EnrollmentPage = Output<'/api/v1/enrollments'>;

const ENROLLMENT_STATUS_LABELS: Record<Enrollment['status'], string> = {
  active: 'Đang học',
  paused: 'Tạm dừng',
  closed: 'Đã kết thúc',
};

const ENROLLMENT_STATUS_VARIANTS: Record<
  Enrollment['status'],
  'success' | 'warning' | 'secondary'
> = {
  active: 'success',
  paused: 'warning',
  closed: 'secondary',
};

/** Compact 1-row shadcn toolbar for searching, picking, and paginating admin enrollments. */
export function AdminEnrollmentToolbar({
  query,
  onSearch,
  items,
  current,
  onSelectEnrollment,
  cursor = '',
  nextCursor,
  hasPrevious = false,
  onPrevPage,
  onNextPage,
  aside,
  className,
}: {
  query: string;
  onSearch: (nextQuery: string) => void;
  items: Enrollment[];
  current?: Enrollment | undefined;
  onSelectEnrollment: (enrollmentId: string) => void;
  cursor?: string | undefined;
  nextCursor?: string | null | undefined;
  hasPrevious?: boolean | undefined;
  onPrevPage?: (() => void) | undefined;
  onNextPage?: (() => void) | undefined;
  aside?: ReactNode | undefined;
  className?: string | undefined;
}) {
  return (
    <Card className={cn('py-3', className)}>
      <CardContent className="flex flex-col gap-2.5 px-4 lg:flex-row lg:items-center lg:justify-between">
        <form
          key={query}
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            onSearch(String(fields.get('query') ?? '').trim());
          }}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-nowrap"
        >
          <label htmlFor="enrollment-query" className="sr-only">
            Tìm theo tên học viên hoặc mã hồ sơ
          </label>
          <Input
            id="enrollment-query"
            name="query"
            type="search"
            maxLength={120}
            defaultValue={query}
            placeholder="Tìm theo tên học viên hoặc mã hồ sơ..."
            aria-label="Tìm theo tên học viên hoặc mã hồ sơ"
            className="min-w-0 flex-1"
          />
          <Button type="submit" variant="outline" size="sm" className="shrink-0">
            <IconSearch data-icon="inline-start" />
            Tìm hồ sơ
          </Button>
        </form>

        {items.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap lg:w-[400px]">
            <label htmlFor="enrollment" className="sr-only">
              Hồ sơ học
            </label>
            <AdminSelect
              id="enrollment"
              aria-label="Hồ sơ học"
              value={current?.id ?? ''}
              onChange={(event) => onSelectEnrollment(event.target.value)}
              className="min-w-0 flex-1"
            >
              {!current && (
                <option value="" disabled>
                  Chọn hồ sơ học
                </option>
              )}
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {[item.student_display_name, item.course_title_snapshot, item.id]
                    .filter(Boolean)
                    .join(' · ')}
                </option>
              ))}
            </AdminSelect>
            {current && (
              <Badge variant={ENROLLMENT_STATUS_VARIANTS[current.status]} className="shrink-0">
                {ENROLLMENT_STATUS_LABELS[current.status]}
              </Badge>
            )}
          </div>
        )}

        {(cursor || nextCursor) && (
          <div className="flex flex-wrap items-center gap-2">
            {cursor && onPrevPage && (
              <Button type="button" variant="outline" size="sm" onClick={onPrevPage}>
                {hasPrevious ? 'Trang trước' : 'Về trang đầu'}
              </Button>
            )}
            {nextCursor && onNextPage && (
              <Button type="button" variant="outline" size="sm" onClick={onNextPage}>
                Trang sau
              </Button>
            )}
          </div>
        )}

        {aside && <div className="flex flex-wrap items-center gap-2 lg:shrink-0">{aside}</div>}
      </CardContent>
    </Card>
  );
}

/**
 * Drop-in shadcn Admin enrollment loader + toolbar wrapper replacing `<EnrollmentArea scope="admin:*">`.
 * Preserves search filtering, `?ho-so=<id>` URL sync, default active fallback, and mutation callbacks.
 */
export function AdminEnrollmentSection({
  scope,
  heading,
  aside,
  beforeToolbar,
  resetParamsOnEnrollmentChange = [],
  children,
}: {
  scope: string;
  heading?: { title: string; description: string } | undefined;
  aside?: ReactNode | undefined;
  beforeToolbar?: ((current: Enrollment | undefined) => ReactNode) | undefined;
  resetParamsOnEnrollmentChange?: string[] | undefined;
  children: (
    enrollment: Enrollment,
    updated: (row: Enrollment) => void,
    reload: () => void,
  ) => ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const [updates, setUpdates] = useState<{ scope: string; rows: Record<string, Enrollment> }>();

  const selected = params.get('ho-so');
  const query = params.get('tim-ho-so') ?? '';
  const cursor = params.get('sau-ho-so') ?? '';

  const { previous, pushCursor, popCursor } = useCursorHistory(
    JSON.stringify(['enrollment', scope, query]),
    cursor,
  );

  const list = useLoad(JSON.stringify([scope, query, cursor]), (signal) =>
    request<EnrollmentPage>(
      listPath('/enrollments', { q: query || undefined, cursor: cursor || undefined }),
      { signal },
    ),
  );

  const detail = useLoad(JSON.stringify([scope, selected]), async (signal) => {
    if (!selected) return null;
    try {
      return await request<Enrollment>('/enrollments/' + encodeURIComponent(selected), { signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  });

  const page = list.result.state === 'ready' ? list.result.data : undefined;
  const firstActive = page?.items.find(({ status }) => status === 'active');
  const findDefault = !query && !cursor && !firstActive && Boolean(page?.next_cursor);

  const active = useLoad(JSON.stringify([scope, findDefault]), (signal) =>
    findDefault
      ? request<EnrollmentPage>(listPath('/enrollments', { status: 'active', limit: '1' }), {
          signal,
        })
      : Promise.resolve(null),
  );

  function withLatest(row: Enrollment): Enrollment {
    const saved = updates?.scope === scope ? updates.rows[row.id] : undefined;
    return saved && saved.version >= row.version ? { ...row, ...saved } : row;
  }

  const defaultEnrollment = findDefault
    ? ((active.result.state === 'ready' ? active.result.data?.items[0] : undefined) ??
      (active.result.state === 'loading' ? undefined : page?.items[0]))
    : (firstActive ?? page?.items[0]);

  const fallbackSelected = selected
    ? ((updates?.scope === scope ? updates.rows[selected] : undefined) ??
      page?.items.find((item) => item.id === selected) ??
      (defaultEnrollment?.id === selected ? defaultEnrollment : undefined))
    : undefined;

  const row = selected
    ? detail.result.state === 'ready'
      ? detail.result.data
      : detail.result.state === 'loading'
        ? fallbackSelected
        : undefined
    : defaultEnrollment;
  const current = row ? withLatest(row) : undefined;
  const items = page?.items.map(withLatest) ?? [];
  if (current && !items.some((item) => item.id === current.id)) items.unshift(current);

  useEffect(() => {
    if (selected || !defaultEnrollment?.id) return;
    const next = new URLSearchParams(params);
    next.set('ho-so', defaultEnrollment.id);
    setParams(next, { replace: true });
  }, [selected, defaultEnrollment?.id, params, setParams]);

  function browse(nextQuery: string, nextCursor: string) {
    const next = new URLSearchParams(params);
    if (current) next.set('ho-so', current.id);
    if (nextQuery) next.set('tim-ho-so', nextQuery);
    else next.delete('tim-ho-so');
    if (nextCursor) next.set('sau-ho-so', nextCursor);
    else next.delete('sau-ho-so');
    setParams(next);
  }

  function selectEnrollment(enrollmentId: string) {
    const next = new URLSearchParams(params);
    next.set('ho-so', enrollmentId);
    for (const key of resetParamsOnEnrollmentChange) next.delete(key);
    setParams(next);
  }

  function handleUpdated(nextRow: Enrollment) {
    if (nextRow.id !== current?.id) return;
    setUpdates((prev) => ({
      scope,
      rows: { ...(prev?.scope === scope ? prev.rows : {}), [nextRow.id]: nextRow },
    }));
    if (params.get('ho-so') !== nextRow.id) {
      const next = new URLSearchParams(params);
      next.set('ho-so', nextRow.id);
      setParams(next, { replace: true });
    }
  }

  function reloadAll() {
    list.reload();
    if (selected) detail.reload();
    if (findDefault) active.reload();
  }

  const load = selected ? detail : list;
  const listLoading = !selected && list.result.state === 'loading';
  const loadingDefault = !selected && findDefault && active.result.state === 'loading';
  const listError =
    !selected && list.result.state === 'error'
      ? { message: list.result.message, retry: list.reload }
      : selected && detail.result.state === 'error'
        ? { message: detail.result.message, retry: detail.reload }
        : undefined;

  return (
    <div className="flex flex-col gap-5">
      {beforeToolbar?.(current)}
      {!current && heading && <Heading title={heading.title} description={heading.description} />}

      <AdminEnrollmentToolbar
        query={query}
        onSearch={(nextQuery) => browse(nextQuery, '')}
        items={items}
        current={current}
        onSelectEnrollment={selectEnrollment}
        cursor={cursor}
        nextCursor={page?.next_cursor}
        hasPrevious={previous.length > 0}
        onPrevPage={() => browse(query, popCursor())}
        onNextPage={() => {
          const nextCursor = page?.next_cursor ?? '';
          pushCursor(nextCursor);
          browse(query, nextCursor);
        }}
        aside={aside}
      />

      {current && query && page?.items.length === 0 && (
        <Empty className="border border-dashed py-6 md:py-6">
          <EmptyHeader>
            <EmptyTitle className="text-base font-medium">Không tìm thấy hồ sơ</EmptyTitle>
            <EmptyDescription>Không có hồ sơ phù hợp với tìm kiếm.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {selected && list.result.state === 'error' && (
        <LoadState message={list.result.message} retry={list.reload} />
      )}

      {current ? (
        <div key={current.id}>{children(current, handleUpdated, reloadAll)}</div>
      ) : listLoading || (selected && load.result.state === 'loading') || loadingDefault ? (
        <LoadState />
      ) : listError ? (
        <LoadState message={listError.message} retry={listError.retry} />
      ) : query && page?.items.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyTitle className="text-base font-medium">Không tìm thấy hồ sơ</EmptyTitle>
            <EmptyDescription>Không có hồ sơ phù hợp với tìm kiếm.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyTitle className="text-base font-medium">
              {selected ? 'Không tìm thấy hồ sơ' : 'Chưa có hồ sơ học'}
            </EmptyTitle>
            <EmptyDescription>
              {selected
                ? 'Hồ sơ này không có trong danh sách của bạn. Chọn một hồ sơ khác ở phía trên.'
                : 'Chưa có hồ sơ học. Các đăng ký mới nằm trong mục Hồ sơ đăng ký.'}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
