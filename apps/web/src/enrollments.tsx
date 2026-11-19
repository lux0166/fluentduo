import { useSearchParams } from 'react-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { collectPages, useLoad } from './api';
import type { Enrollment, Output } from './api';
import { Empty, Field, Heading, LoadState } from './ui';

export type Teacher = Output<'/api/v1/teachers'>['items'][number];

export function loadTeachers(signal: AbortSignal) {
  return collectPages<Teacher>('/teachers', {}, signal);
}

export function EnrollmentArea({
  scope,
  heading,
  children,
}: {
  scope: string;
  heading?: { title: string; description: string };
  children: (enrollment: Enrollment, updated: (row: Enrollment) => void) => ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const [updates, setUpdates] = useState<{ scope: string; rows: Record<string, Enrollment> }>();
  const enrollments = useLoad(scope, (signal) =>
    collectPages<Enrollment>('/enrollments', {}, signal),
  );
  if (enrollments.result.state === 'loading')
    return (
      <>
        {heading && <Heading title={heading.title} description={heading.description} />}
        <LoadState />
      </>
    );
  if (enrollments.result.state === 'error')
    return (
      <>
        {heading && <Heading title={heading.title} description={heading.description} />}
        <LoadState message={enrollments.result.message} retry={enrollments.reload} />
      </>
    );

  const items = enrollments.result.data.map((row) => {
    const saved = updates?.scope === scope ? updates.rows[row.id] : undefined;
    return saved && saved.version >= row.version ? saved : row;
  });
  const selected = params.get('ho-so');
  const current =
    items.find(({ id }) => id === selected) ??
    (selected ? undefined : (items.find(({ status }) => status === 'active') ?? items[0]));
  if (!items.length)
    return (
      <>
        {heading && <Heading title={heading.title} description={heading.description} />}
        <Empty>
          {scope.startsWith('student:')
            ? 'Bạn chưa có hồ sơ học. Liên hệ quản trị để xác nhận gói học và giáo viên phụ trách.'
            : scope.startsWith('teacher:')
              ? 'Bạn chưa được phân công học viên. Liên hệ quản trị để kiểm tra danh sách phụ trách.'
              : 'Chưa có hồ sơ học. Các đăng ký mới nằm trong mục Hồ sơ đăng ký.'}
        </Empty>
      </>
    );
  return (
    <>
      {!current && heading && <Heading title={heading.title} description={heading.description} />}
      {(items.length > 1 || !current) && (
        <div className="enrollment-switch">
          <Field id="enrollment" label="Hồ sơ học">
            <select
              id="enrollment"
              value={current?.id ?? ''}
              onChange={(event) => {
                const next = new URLSearchParams(params);
                next.set('ho-so', event.target.value);
                setParams(next);
              }}
            >
              {!current && (
                <option value="" disabled>
                  Chọn hồ sơ học
                </option>
              )}
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.course_title_snapshot}
                </option>
              ))}
            </select>
          </Field>
        </div>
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
      ) : (
        <Empty>Hồ sơ này không có trong danh sách của bạn. Chọn một hồ sơ khác ở phía trên.</Empty>
      )}
    </>
  );
}
