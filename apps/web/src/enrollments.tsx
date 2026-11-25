import { useSearchParams } from 'react-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  ApiError,
  collectPages,
  listPath,
  mapConcurrent,
  readStudentProfile,
  request,
  useLoad,
} from './api';
import type { Enrollment, Output } from './api';
import { useCursorHistory } from './cursor-history';
import { useTeacherWorkspace } from './teacher-shell';
import { Empty, Field, Heading, LoadState } from './ui';

export type Teacher = Output<'/api/v1/teachers'>['items'][number];
type EnrollmentPage = Output<'/api/v1/enrollments'>;

const enrollmentStatusLabels: Record<Enrollment['status'], string> = {
  active: 'Đang học',
  paused: 'Tạm dừng',
  closed: 'Đã kết thúc',
};

export function loadTeachers(signal: AbortSignal) {
  return collectPages<Teacher>('/teachers', {}, signal);
}

export function EnrollmentArea({
  scope,
  heading,
  resetParamsOnEnrollmentChange = [],
  children,
}: {
  scope: string;
  heading?: { title: string; description: string };
  resetParamsOnEnrollmentChange?: string[] | undefined;
  children: (enrollment: Enrollment, updated: (row: Enrollment) => void) => ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const [updates, setUpdates] = useState<{ scope: string; rows: Record<string, Enrollment> }>();
  const admin = scope.startsWith('admin:');
  const teacher = scope.startsWith('teacher:');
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
    : (firstActive ?? page?.items[0]);
  const row = selected
    ? detail.result.state === 'ready'
      ? detail.result.data
      : undefined
    : defaultEnrollment;
  const current = row ? withLatest(row) : undefined;
  const items = page?.items.map(withLatest) ?? [];
  if (current && !items.some((item) => item.id === current.id)) items.unshift(current);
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
  return (
    <>
      {!current && heading && <Heading title={heading.title} description={heading.description} />}
      {admin && (
        <form
          className="enrollment-switch"
          key={query}
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            browse(String(fields.get('query') ?? '').trim(), '');
          }}
        >
          <Field id="enrollment-query" label="Tìm theo tên học viên hoặc mã hồ sơ">
            <input
              id="enrollment-query"
              name="query"
              type="search"
              maxLength={120}
              defaultValue={query}
            />
          </Field>
          <button className="button secondary" type="submit">
            Tìm hồ sơ
          </button>
        </form>
      )}
      {items.length > 0 && (items.length > 1 || !current || admin) && (
        <div className="enrollment-switch">
          <Field id="enrollment" label="Hồ sơ học">
            <select
              id="enrollment"
              value={current?.id ?? ''}
              onChange={(event) => {
                const next = new URLSearchParams(params);
                next.set('ho-so', event.target.value);
                for (const key of resetParamsOnEnrollmentChange) next.delete(key);
                setParams(next);
              }}
            >
              {!current && (
                <option value="" disabled>
                  Chọn hồ sơ học
                </option>
              )}
              {items.map((item) => {
                const statusSuffix =
                  item.status !== 'active' ? ' (' + enrollmentStatusLabels[item.status] + ')' : '';
                return (
                  <option key={item.id} value={item.id}>
                    {admin
                      ? [item.student_display_name, item.course_title_snapshot, item.id]
                          .filter(Boolean)
                          .join(' · ')
                      : teacher
                        ? [
                            teacherStudentNames?.get(item.student_id) ?? item.student_display_name,
                            item.course_title_snapshot,
                          ]
                            .filter(Boolean)
                            .join(' · ') + statusSuffix
                        : item.course_title_snapshot}
                  </option>
                );
              })}
            </select>
          </Field>
        </div>
      )}
      {admin && query && page?.items.length === 0 && (
        <Empty>Không có hồ sơ phù hợp với tìm kiếm.</Empty>
      )}
      {admin && (cursor || page?.next_cursor) && (
        <div className="form-actions">
          {cursor && (
            <button
              className="button secondary"
              type="button"
              onClick={() => browse(query, popCursor())}
            >
              {previous.length ? 'Trang trước' : 'Về trang đầu'}
            </button>
          )}
          {page?.next_cursor && (
            <button
              className="button secondary"
              type="button"
              onClick={() => {
                const nextCursor = page.next_cursor ?? '';
                pushCursor(nextCursor);
                browse(query, nextCursor);
              }}
            >
              Trang sau
            </button>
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
      ) : (
        <Empty>
          {scope.startsWith('student:')
            ? 'Bạn chưa có hồ sơ học. Liên hệ quản trị để xác nhận gói học và giáo viên phụ trách.'
            : scope.startsWith('teacher:')
              ? 'Bạn chưa được phân công học viên. Liên hệ quản trị để kiểm tra danh sách phụ trách.'
              : 'Chưa có hồ sơ học. Các đăng ký mới nằm trong mục Hồ sơ đăng ký.'}
        </Empty>
      )}
    </>
  );
}
