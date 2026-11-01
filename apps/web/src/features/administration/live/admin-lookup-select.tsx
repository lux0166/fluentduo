import { useId, useState } from 'react';
import { DataStatus } from '@/components/live/data-state';
import { PageControls } from '@/components/live/page-controls';
import { useLiveData } from '@/lib/http/use-api-data';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { AdminSearchInput } from './admin-search-input';
import { enrollmentLabels, money, parseCourses, parseEnrollments, parseUsers } from './admin-model';

export interface LookupOption {
  id: string;
  label: string;
  disabled?: boolean;
}
function users(input: unknown) {
  const page = parseUsers(input);
  return {
    items: page.items.map((user) => ({
      id: user.id,
      label: `${user.name} · ${user.email}`,
      disabled: user.status !== 'active',
    })),
    nextCursor: page.nextCursor,
  };
}
function courses(input: unknown) {
  const page = parseCourses(input);
  return {
    items: page.items.map((course) => ({
      id: course.id,
      label: `${course.title} · ${course.units} buổi · ${money(course.price)}`,
      disabled: !course.active,
    })),
    nextCursor: page.nextCursor,
  };
}
function enrollments(input: unknown) {
  const page = parseEnrollments(input);
  return {
    items: page.items.map((item) => ({
      id: item.id,
      label: `${item.studentName} · ${item.title} · ${item.mentorName} · ${enrollmentLabels[item.status]}`,
      disabled: item.status === 'closed',
    })),
    nextCursor: page.nextCursor,
  };
}
const lookups = {
  student: { path: '/users?role=student&status=active', parse: users },
  mentor: { path: '/users?role=teacher&status=active', parse: users },
  course: { path: '/courses?status=active', parse: courses },
  enrollment: { path: '/enrollments?', parse: enrollments },
} as const;

export function AdminLookupSelect({
  kind,
  name,
  label,
  initialOption,
}: {
  kind: keyof typeof lookups;
  name: string;
  label: string;
  initialOption?: LookupOption;
}) {
  const id = useId(),
    page = usePageCursor();
  const [draft, setDraft] = useState(''),
    [query, setQuery] = useState(''),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<LookupOption | null>(initialOption ?? null);
  const lookup = lookups[kind],
    parameters = new URLSearchParams({ limit: '20' });
  if (query) parameters.set('q', query);
  const data = useLiveData(
    `${lookup.path}${lookup.path.endsWith('?') ? '' : '&'}${parameters}${page.query}`,
    lookup.parse,
    revision,
  );
  const items = data.data?.items ?? [];
  const pinned = selected && !items.some((item) => item.id === selected.id) ? selected : null;
  const search = () => {
    page.reset();
    setQuery(draft.trim());
    setRevision((value) => value + 1);
  };
  return (
    <fieldset
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-3"
      aria-label={`Chọn ${label.toLocaleLowerCase('vi')}`}
    >
      <AdminSearchInput
        label={`Tìm ${label.toLocaleLowerCase('vi')}`}
        value={draft}
        onChange={setDraft}
        onSearch={search}
      />
      <DataStatus {...data} reload={() => setRevision((value) => value + 1)} />
      <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
        <label htmlFor={id}>{label}</label>
        <select
          id={id}
          name={name}
          value={selected?.id ?? ''}
          required
          aria-busy={data.loading}
          className="min-h-11 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 text-base font-normal"
          onChange={(event) =>
            setSelected(
              items.find((item) => item.id === event.target.value) ??
                (pinned?.id === event.target.value ? pinned : null),
            )
          }
        >
          <option value="">Chọn {label.toLocaleLowerCase('vi')}</option>
          {pinned && (
            <option value={pinned.id} disabled={pinned.disabled}>
              Đang chọn · {pinned.label}
            </option>
          )}
          {items.map((item) => (
            <option key={item.id} value={item.id} disabled={item.disabled}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      {!data.loading && !data.error && items.length === 0 && (
        <p className="text-sm">Không có kết quả phù hợp.</p>
      )}
      {(page.hasPrevious || data.data?.nextCursor) && (
        <PageControls page={page} nextCursor={data.data?.nextCursor} loading={data.loading} />
      )}
    </fieldset>
  );
}
