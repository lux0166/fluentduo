import { useState } from 'react';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { PageControls } from '@/components/live/page-controls';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { TextField, intValue, textValue } from '@/components/live/action-form';
import { ActionDialog } from '@/components/live/action-dialog';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { parseCourses, money } from './admin-model';
import { AdminDenied, DataStatus } from './admin-status';
import { AdminSearchInput } from './admin-search-input';
export function AdminCoursesPage({ user }: { user: SessionUser }) {
  return user.roles.includes('admin') ? <Courses /> : <AdminDenied />;
}
function Courses() {
  const page = usePageCursor();
  const [revision, setRevision] = useState(0),
    [draft, setDraft] = useState(''),
    [query, setQuery] = useState(''),
    reload = () => {
      page.reset();
      setRevision((n) => n + 1);
    };
  const data = useLiveData(
    `/courses?limit=20${query ? `&q=${encodeURIComponent(query)}` : ''}${page.query}`,
    parseCourses,
    revision,
  );
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>Khóa học</h1>
      <div className="max-w-xl">
        <AdminSearchInput
          label="Tìm mã hoặc tên khóa học"
          value={draft}
          onChange={setDraft}
          onSearch={() => {
            page.reset();
            setQuery(draft.trim());
            setRevision((value) => value + 1);
          }}
        />
      </div>
      <DataStatus {...data} reload={reload} />
      <ActionDialog
        title="Tạo khóa học"
        description="Giá và số buổi sẽ được chụp lại khi tạo đăng ký học."
        onSuccess={reload}
        action={(form, send) =>
          send('POST', '/courses', {
            code: textValue(form, 'code'),
            title: textValue(form, 'title'),
            package_units: intValue(form, 'package_units', 1, 1000),
            price_vnd: intValue(form, 'price_vnd', 0, Number.MAX_SAFE_INTEGER),
          })
        }
      >
        <TextField name="code" label="Mã khóa học" maxLength={40} />
        <TextField name="title" label="Tên khóa học" maxLength={200} />
        <TextField name="package_units" label="Số buổi" type="number" />
        <TextField name="price_vnd" label="Giá gói (VND)" type="number" />
      </ActionDialog>
      <Table aria-label="Danh sách khóa học">
        <TableHeader>
          <TableRow>
            <TableHead>Khóa học</TableHead>
            <TableHead className="text-right">Số buổi</TableHead>
            <TableHead className="text-right">Giá gói</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.data?.items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <p className="font-medium">{item.title}</p>
                <p className="text-xs text-muted-foreground">{item.code}</p>
              </TableCell>
              <TableCell className="text-right tabular-nums">{item.units}</TableCell>
              <TableCell className="text-right tabular-nums">{money(item.price)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <PageControls page={page} nextCursor={data.data?.nextCursor} loading={data.loading} />
      {data.data?.items.length === 0 && <p>Không có khóa học phù hợp.</p>}
    </div>
  );
}
