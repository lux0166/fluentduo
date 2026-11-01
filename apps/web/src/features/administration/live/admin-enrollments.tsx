import { useState } from 'react';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { PageControls } from '@/components/live/page-controls';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { SelectField, TextField, textValue } from '@/components/live/action-form';
import { ActionDialog } from '@/components/live/action-dialog';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { parseEnrollments, enrollmentLabels, money } from './admin-model';
import { AdminDenied, DataStatus } from './admin-status';
import { AdminLookupSelect } from './admin-lookup-select';
import { AdminSearchInput } from './admin-search-input';

export function AdminEnrollmentsPage({ user }: { user: SessionUser }) {
  return user.roles.includes('admin') ? <Enrollments /> : <AdminDenied />;
}
function Enrollments() {
  const page = usePageCursor();
  const [revision, setRevision] = useState(0),
    [draft, setDraft] = useState(''),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState('all'),
    reload = () => {
      page.reset();
      setRevision((n) => n + 1);
    };
  const enrollments = useLiveData(
    `/enrollments?limit=20${status === 'all' ? '' : `&status=${status}`}${query ? `&q=${encodeURIComponent(query)}` : ''}${page.query}`,
    parseEnrollments,
    revision,
  );
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>Đăng ký học</h1>
      <div className="max-w-xl">
        <AdminSearchInput
          label="Tìm học viên, giáo viên hoặc khóa học"
          value={draft}
          onChange={setDraft}
          onSearch={() => {
            page.reset();
            setQuery(draft.trim());
            setRevision((value) => value + 1);
          }}
        />
      </div>
      <div className="flex max-w-xs flex-col gap-2 text-sm">
        <label htmlFor="enrollment-status">Trạng thái đăng ký</label>
        <select
          id="enrollment-status"
          className="min-h-11 rounded-lg border border-input bg-card px-3"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            page.reset();
          }}
        >
          <option value="all">Tất cả</option>
          <option value="active">Đang học</option>
          <option value="paused">Tạm dừng</option>
          <option value="closed">Đã đóng</option>
        </select>
      </div>
      <DataStatus {...enrollments} reload={reload} />
      <ActionDialog
        title="Tạo đăng ký học"
        description="Chọn học viên, khóa học và giáo viên phụ trách. Số buổi chỉ được cấp khi xác nhận khoản thu."
        onSuccess={reload}
        action={(form, send) =>
          send('POST', '/enrollments', {
            student_id: textValue(form, 'student_id'),
            mentor_id: textValue(form, 'mentor_id'),
            course_id: textValue(form, 'course_id'),
          })
        }
      >
        <AdminLookupSelect kind="student" name="student_id" label="Học viên" />
        <AdminLookupSelect kind="mentor" name="mentor_id" label="Giáo viên" />
        <AdminLookupSelect kind="course" name="course_id" label="Khóa học" />
      </ActionDialog>
      <Table aria-label="Danh sách đăng ký học">
        <TableHeader>
          <TableRow>
            <TableHead>Học viên / Khóa học</TableHead>
            <TableHead>Giáo viên</TableHead>
            <TableHead>Trạng thái</TableHead>
            <TableHead>Giá thỏa thuận</TableHead>
            <TableHead>Thao tác</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {enrollments.data?.items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <p className="font-medium">{item.studentName}</p>
                <p className="text-sm text-muted-foreground">
                  {item.title} · {item.units} buổi
                </p>
              </TableCell>
              <TableCell>{item.mentorName}</TableCell>
              <TableCell>
                <Badge variant="secondary">{enrollmentLabels[item.status]}</Badge>
              </TableCell>
              <TableCell className="tabular-nums">{money(item.price)}</TableCell>
              <TableCell>
                <ActionDialog
                  key={`${item.id}:${item.version}`}
                  label={`Sửa đăng ký của ${item.studentName}`}
                  title="Lưu đăng ký học"
                  description="Đổi giáo viên sẽ thay đổi quyền truy cập hồ sơ học tập. Tạm dừng/đóng đăng ký ảnh hưởng khả năng đặt buổi mới."
                  onSuccess={reload}
                  action={(form, send) =>
                    send('PATCH', `/enrollments/${item.id}`, {
                      status: textValue(form, 'status'),
                      ...(textValue(form, 'mentor_id') !== item.mentorId
                        ? { mentor_id: textValue(form, 'mentor_id') }
                        : {}),
                      version: item.version,
                      reason: textValue(form, 'reason'),
                    })
                  }
                >
                  <AdminLookupSelect
                    kind="mentor"
                    name="mentor_id"
                    label="Giáo viên phụ trách"
                    initialOption={{ id: item.mentorId, label: item.mentorName }}
                  />
                  <SelectField name="status" label="Trạng thái" defaultValue={item.status}>
                    <option value="active">Đang học</option>
                    <option value="paused">Tạm dừng</option>
                    <option value="closed">Đã đóng</option>
                  </SelectField>
                  <TextField name="reason" label="Lý do thay đổi" maxLength={1000} />
                </ActionDialog>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <PageControls
        page={page}
        nextCursor={enrollments.data?.nextCursor}
        loading={enrollments.loading}
      />
      {enrollments.data?.items.length === 0 && <p>Chưa có đăng ký học phù hợp.</p>}
    </div>
  );
}
