import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { IconSearch } from '@tabler/icons-react';
import {
  ApiError,
  collectPages,
  listPath,
  mapConcurrent,
  readStudentProfile,
  registerSessionCacheClearer,
  request,
  useLoad,
} from './api';
import type { Enrollment, Output } from './api';
import { useCursorHistory } from './cursor-history';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { useTeacherWorkspace } from './teacher-workspace-context';
import { Empty, Field, Heading, LoadState } from './ui';
import { enrollmentStatusLabels } from './status-badges';
import { studentPreEnrollmentPath } from './student-enrollment-gate';

export type Teacher = Output<'/api/v1/teachers'>['items'][number];
type EnrollmentPage = Output<'/api/v1/enrollments'>;

const TEACHERS_CACHE_TTL_MS = 60_000;
let cachedTeachers: { value: Teacher[]; expiresAt: number } | undefined;
let teachersInFlight:
  | {
      promise: Promise<Teacher[]>;
      controller: AbortController;
      callers: number;
      generation: number;
    }
  | undefined;
let teachersCacheGeneration = 0;

export function invalidateTeachersCache() {
  teachersCacheGeneration += 1;
  cachedTeachers = undefined;
  if (teachersInFlight) {
    teachersInFlight.controller.abort();
    teachersInFlight = undefined;
  }
}

registerSessionCacheClearer(invalidateTeachersCache);

export async function loadTeachers(
  signal: AbortSignal,
  options?: { force?: boolean },
): Promise<Teacher[]> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  if (!options?.force && cachedTeachers && cachedTeachers.expiresAt > Date.now()) {
    return cachedTeachers.value;
  }
  if (options?.force) {
    invalidateTeachersCache();
  }
  let entry = teachersInFlight;
  if (!entry) {
    const generation = teachersCacheGeneration;
    const controller = new AbortController();
    const created = {
      controller,
      callers: 0,
      generation,
      promise: Promise.resolve<Teacher[]>([]),
    };
    created.promise = collectPages<Teacher>('/teachers', {}, controller.signal)
      .then((value) => {
        if (teachersCacheGeneration === generation) {
          cachedTeachers = { value, expiresAt: Date.now() + TEACHERS_CACHE_TTL_MS };
        }
        return value;
      })
      .finally(() => {
        if (teachersInFlight === created) teachersInFlight = undefined;
      });
    entry = created;
    teachersInFlight = entry;
  }
  entry.callers += 1;
  const activeEntry = entry;
  return new Promise<Teacher[]>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.callers = Math.max(0, activeEntry.callers - 1);
      if (activeEntry.callers === 0) {
        activeEntry.controller.abort();
        if (teachersInFlight === activeEntry) teachersInFlight = undefined;
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    activeEntry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export type EnrollmentSelectionNavigation =
  | { kind: 'set-params'; params: URLSearchParams }
  | { kind: 'navigate'; pathname: string; search: string }
  | { kind: 'ignore' };

export function resolveEnrollmentSelectionNavigation(input: {
  scope: string;
  selectedEnrollmentId: string;
  routePathname: string;
  routeParams: URLSearchParams;
  resetParamsOnEnrollmentChange: readonly string[];
  browserLocation?: { pathname: string; search: string } | undefined;
  syncedWithBrowserHistory: boolean;
}): EnrollmentSelectionNavigation {
  const {
    scope,
    selectedEnrollmentId,
    routePathname,
    routeParams,
    resetParamsOnEnrollmentChange,
    browserLocation,
    syncedWithBrowserHistory,
  } = input;

  if (syncedWithBrowserHistory && browserLocation && browserLocation.pathname !== routePathname) {
    const rolePrefix = scope.split(':')[0] ?? '';
    const workspaceRoot = rolePrefix ? '/' + rolePrefix : '';
    const inSameWorkspace =
      Boolean(workspaceRoot) &&
      (browserLocation.pathname === workspaceRoot ||
        browserLocation.pathname.startsWith(workspaceRoot + '/'));
    if (!inSameWorkspace) {
      return { kind: 'ignore' };
    }
    const next = new URLSearchParams(browserLocation.search);
    next.set('ho-so', selectedEnrollmentId);
    const encoded = next.toString();
    return {
      kind: 'navigate',
      pathname: browserLocation.pathname,
      search: encoded ? '?' + encoded : '',
    };
  }

  const next = new URLSearchParams(routeParams);
  next.set('ho-so', selectedEnrollmentId);
  for (const key of resetParamsOnEnrollmentChange) next.delete(key);
  return { kind: 'set-params', params: next };
}

export function isComplimentaryTrialEnrollment(
  row: Pick<Enrollment, 'agreed_price_vnd' | 'package_units_snapshot'>,
): boolean {
  return row.agreed_price_vnd === 0 && row.package_units_snapshot <= 2;
}

export function pickPreferredStudentEnrollment(
  items: readonly Enrollment[],
): Enrollment | undefined {
  return (
    items.find((row) => row.status === 'active' && !isComplimentaryTrialEnrollment(row)) ??
    items.find((row) => row.status === 'active') ??
    items.find((row) => !isComplimentaryTrialEnrollment(row)) ??
    items[0]
  );
}

export function resolveStudentSwitcherEnrollments(
  items: readonly Enrollment[],
  current: Enrollment | undefined,
): Enrollment[] {
  const hasActivePaid = items.some(
    (row) => row.status === 'active' && !isComplimentaryTrialEnrollment(row),
  );
  if (hasActivePaid && (!current || !isComplimentaryTrialEnrollment(current))) {
    return items.filter((row) => !isComplimentaryTrialEnrollment(row));
  }
  return [...items];
}

export function EnrollmentArea({
  scope,
  heading,
  resetParamsOnEnrollmentChange = [],
  children,
}: {
  scope: string;
  heading?: { title: string; description?: string | undefined; hint?: string | undefined };
  resetParamsOnEnrollmentChange?: string[] | undefined;
  children: (enrollment: Enrollment, updated: (row: Enrollment) => void) => ReactNode;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const syncedWithBrowserHistoryRef = useRef(false);
  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && window.location.pathname === location.pathname) {
      syncedWithBrowserHistoryRef.current = true;
    }
  }, [location.pathname]);
  const [updates, setUpdates] = useState<{ scope: string; rows: Record<string, Enrollment> }>();
  const admin = scope.startsWith('admin:');
  const teacher = scope.startsWith('teacher:');
  const student = scope.startsWith('student:');
  const workspace = useTeacherWorkspace();
  const reuseWorkspace = teacher && workspace.inShell;
  const selected = params.get('ho-so');
  const query = admin ? (params.get('tim-ho-so') ?? '') : '';
  const cursor = admin ? (params.get('sau-ho-so') ?? '') : '';
  const { previous, pushCursor, popCursor } = useCursorHistory(
    JSON.stringify(['enrollment', scope, query]),
    cursor,
  );
  const list = useLoad(
    reuseWorkspace ? 'workspace-enrollments:' + scope : JSON.stringify([scope, query, cursor]),
    async (signal) => {
      if (reuseWorkspace) return null;
      if (!admin) {
        const items = await collectPages<Enrollment>('/enrollments', {}, signal);
        return { items, next_cursor: null };
      }
      return request<EnrollmentPage>(
        listPath('/enrollments', { q: query || undefined, cursor: cursor || undefined }),
        { signal },
      );
    },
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
  const page: { items: Enrollment[]; next_cursor: string | null } | undefined = reuseWorkspace
    ? workspace.loading || workspace.failed
      ? undefined
      : { items: [...workspace.enrollments], next_cursor: null }
    : list.result.state === 'ready'
      ? (list.result.data ?? undefined)
      : undefined;
  const firstActive = page?.items.find(({ status }) => status === 'active');
  const findDefault = admin && !query && !cursor && !firstActive && Boolean(page?.next_cursor);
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
    : student
      ? pickPreferredStudentEnrollment(page?.items ?? [])
      : (firstActive ?? page?.items[0]);
  const row = selected
    ? detail.result.state === 'ready'
      ? detail.result.data
      : undefined
    : defaultEnrollment;
  const current = row ? withLatest(row) : undefined;
  const items = page?.items.map(withLatest) ?? [];
  if (current && !items.some((item) => item.id === current.id)) items.unshift(current);
  const switcherItems = student ? resolveStudentSwitcherEnrollments(items, current) : items;
  const teacherStudentIds =
    teacher && !reuseWorkspace && items.length > 1
      ? [
          ...new Set(
            items.filter((item) => !item.student_display_name).map((item) => item.student_id),
          ),
        ].sort()
      : [];
  const teacherStudents = useLoad(
    teacherStudentIds.length ? scope + ':students:' + teacherStudentIds.join(',') : '',
    async (signal) => {
      if (!teacherStudentIds.length) return new Map<string, string>();
      const entries = await mapConcurrent(teacherStudentIds, 4, async (id) => {
        try {
          const profile = await readStudentProfile(id, signal);
          return [id, profile.display_name] as const;
        } catch {
          return [id, ''] as const;
        }
      });
      return new Map(entries.filter(([, name]) => Boolean(name)));
    },
    { retainOnReload: true },
  );
  const teacherStudentNames = reuseWorkspace
    ? workspace.studentNames
    : teacherStudents.result.state === 'ready'
      ? teacherStudents.result.data
      : undefined;

  function browse(nextQuery: string, nextCursor: string) {
    const next = new URLSearchParams(params);
    if (current) next.set('ho-so', current.id);
    if (nextQuery) next.set('tim-ho-so', nextQuery);
    else next.delete('tim-ho-so');
    if (nextCursor) next.set('sau-ho-so', nextCursor);
    else next.delete('sau-ho-so');
    setParams(next);
  }

  const load = selected ? detail : list;
  const listLoading =
    !selected && (reuseWorkspace ? workspace.loading : load.result.state === 'loading');
  const listError =
    !selected && reuseWorkspace && workspace.failed
      ? { message: 'Không tải được danh sách hồ sơ học.', retry: workspace.reloadEnrollments }
      : !selected && load.result.state === 'error'
        ? { message: load.result.message, retry: load.reload }
        : selected && load.result.state === 'error'
          ? { message: load.result.message, retry: load.reload }
          : undefined;
  const loadingDefault = !selected && findDefault && active.result.state === 'loading';

  function handleEnrollmentChange(selectedEnrollmentId: string) {
    const target = resolveEnrollmentSelectionNavigation({
      scope,
      selectedEnrollmentId,
      routePathname: location.pathname,
      routeParams: params,
      resetParamsOnEnrollmentChange,
      browserLocation:
        typeof window !== 'undefined'
          ? { pathname: window.location.pathname, search: window.location.search }
          : undefined,
      syncedWithBrowserHistory: syncedWithBrowserHistoryRef.current,
    });
    if (target.kind === 'set-params') {
      setParams(target.params);
    } else if (target.kind === 'navigate') {
      navigate({ pathname: target.pathname, search: target.search });
    }
  }

  return (
    <>
      {!current && heading && (
        <Heading
          title={heading.title}
          {...(heading.description !== undefined && { description: heading.description })}
          {...(heading.hint !== undefined && { hint: heading.hint })}
        />
      )}
      {student
        ? switcherItems.length > 0 &&
          (switcherItems.length > 1 || !current) && (
            <div
              data-testid="student-course-switcher"
              className="mb-3 flex flex-wrap items-center justify-end gap-2"
            >
              <span aria-hidden="true" className="text-xs font-medium text-muted-foreground">
                Khóa đang học
              </span>
              <NativeSelect
                id="enrollment"
                aria-label="Hồ sơ học"
                value={current?.id ?? ''}
                className="min-h-11 w-auto max-w-full rounded-full border-border/80 bg-card px-3.5 text-xs font-semibold text-foreground shadow-xs sm:max-w-[340px]"
                onChange={(event) => handleEnrollmentChange(event.target.value)}
              >
                {!current && (
                  <option value="" disabled>
                    Chọn khóa học
                  </option>
                )}
                {switcherItems.map((item) => {
                  const statusSuffix =
                    item.status !== 'active'
                      ? ' (' + enrollmentStatusLabels[item.status] + ')'
                      : '';
                  return (
                    <option key={item.id} value={item.id}>
                      {item.course_title_snapshot + statusSuffix}
                    </option>
                  );
                })}
              </NativeSelect>
            </div>
          )
        : (admin || (items.length > 0 && (items.length > 1 || !current))) && (
            <div className="mb-5 flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3.5">
              {admin && (
                <form
                  className="flex min-w-0 flex-1 flex-wrap items-end gap-2"
                  key={query}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    browse(String(fields.get('query') ?? '').trim(), '');
                  }}
                >
                  <div className="min-w-[200px] flex-1">
                    <Field id="enrollment-query" label="Tìm theo tên học viên hoặc mã hồ sơ">
                      <Input
                        id="enrollment-query"
                        name="query"
                        type="search"
                        maxLength={120}
                        defaultValue={query}
                        placeholder="Tên học viên hoặc mã…"
                      />
                    </Field>
                  </div>
                  <Button variant="outline" type="submit">
                    <IconSearch data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    Tìm hồ sơ
                  </Button>
                </form>
              )}
              {items.length > 0 && (items.length > 1 || !current || admin) && (
                <div className="min-w-[240px] flex-1">
                  <Field id="enrollment" label="Hồ sơ học">
                    <NativeSelect
                      id="enrollment"
                      value={current?.id ?? ''}
                      onChange={(event) => handleEnrollmentChange(event.target.value)}
                    >
                      {!current && (
                        <option value="" disabled>
                          Chọn hồ sơ học
                        </option>
                      )}
                      {items.map((item) => {
                        const statusSuffix =
                          item.status !== 'active'
                            ? ' (' + enrollmentStatusLabels[item.status] + ')'
                            : '';
                        return (
                          <option key={item.id} value={item.id}>
                            {admin
                              ? [item.student_display_name, item.course_title_snapshot, item.id]
                                  .filter(Boolean)
                                  .join(' - ')
                              : teacher
                                ? [
                                    teacherStudentNames?.get(item.student_id) ??
                                      item.student_display_name,
                                    item.course_title_snapshot,
                                  ]
                                    .filter(Boolean)
                                    .join(' - ') + statusSuffix
                                : item.course_title_snapshot + statusSuffix}
                          </option>
                        );
                      })}
                    </NativeSelect>
                  </Field>
                </div>
              )}
            </div>
          )}
      {admin && query && page?.items.length === 0 && (
        <div className="mb-4">
          <Empty>Không có hồ sơ phù hợp với tìm kiếm.</Empty>
        </div>
      )}
      {admin && (cursor || page?.next_cursor) && (
        <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
          {cursor && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => browse(query, popCursor())}
            >
              {previous.length ? 'Trang trước' : 'Về trang đầu'}
            </Button>
          )}
          {page?.next_cursor && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => {
                const nextCursor = page.next_cursor ?? '';
                pushCursor(nextCursor);
                browse(query, nextCursor);
              }}
            >
              Trang sau
            </Button>
          )}
        </div>
      )}
      {selected && reuseWorkspace && workspace.failed && (
        <LoadState
          message="Không tải được danh sách hồ sơ học."
          retry={workspace.reloadEnrollments}
        />
      )}
      {selected && !reuseWorkspace && list.result.state === 'error' && (
        <LoadState message={list.result.message} retry={list.reload} />
      )}
      {current ? (
        <div key={current.id}>
          {children(current, (row) => {
            if (row.id !== current.id) return;
            setUpdates((previous) => ({
              scope,
              rows: { ...(previous?.scope === scope ? previous.rows : {}), [row.id]: row },
            }));
            if (params.get('ho-so') !== row.id) {
              const next = new URLSearchParams(params);
              next.set('ho-so', row.id);
              setParams(next, { replace: true });
            }
          })}
        </div>
      ) : listLoading || (selected && load.result.state === 'loading') || loadingDefault ? (
        <LoadState />
      ) : listError ? (
        <LoadState message={listError.message} retry={listError.retry} />
      ) : selected ? (
        <Empty>Hồ sơ này không có trong danh sách của bạn. Chọn một hồ sơ khác ở phía trên.</Empty>
      ) : scope.startsWith('student:') ? (
        <Empty
          action={
            <Button variant="outline" size="sm" asChild>
              <Link to={studentPreEnrollmentPath}>Xem đề xuất &amp; học thử miễn phí</Link>
            </Button>
          }
        >
          Chưa có hồ sơ học nào đang hoạt động. Bạn có thể xem lộ trình đề xuất hoặc đăng ký buổi
          học thử 1–1 miễn phí.
        </Empty>
      ) : (
        <Empty>
          {scope.startsWith('teacher:')
            ? 'Bạn chưa được phân công học viên. Liên hệ quản trị để kiểm tra danh sách phụ trách.'
            : 'Chưa có hồ sơ học. Các đăng ký mới nằm trong mục Hồ sơ đăng ký.'}
        </Empty>
      )}
    </>
  );
}
