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
import { parseEnrollments, parseCourses, parseUsers, enrollmentLabels, money } from './admin-model';
import { AdminDenied, DataStatus } from './admin-status';

export function AdminEnrollmentsPage({ user }: { user: SessionUser }) {
  return user.roles.includes('admin') ? <Enrollments /> : <AdminDenied />;
}
function Enrollments() {
  const page = usePageCursor();
  const [catalogRevision, setCatalogRevision] = useState(0);
  const retry = () => {
    reload();
    setCatalogRevision((n) => n + 1);
  };
  const [revision, setRevision] = useState(0),
    [status, setStatus] = useState('all'),
    reload = () => {
      page.reset();
      setRevision((n) => n + 1);
    };
  const enrollments = useLiveData(
    `/enrollments?limit=100${status === 'all' ? '' : `&status=${status}`}${page.query}`,
    parseEnrollments,
    revision,
  );
  const students = useLiveData('/users?role=student&limit=100', parseUsers, catalogRevision, true),
    teachers = useLiveData('/users?role=teacher&limit=100', parseUsers, catalogRevision, true),
    courses = useLiveData('/courses?status=active&limit=100', parseCourses, catalogRevision, true);
  const studentName = (id: string) => students.data?.items.find((u) => u.id === id)?.name ?? id,
    teacherName = (id: string) => teachers.data?.items.find((u) => u.id === id)?.name ?? id;
  const loading = enrollments.loading || students.loading || teachers.loading || courses.loading,
    error = enrollments.error || students.error || teachers.error || courses.error;
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>Đăng ký học</h1>
      <label className="flex max-w-xs flex-col gap-2 text-sm">
        Trạng thái đăng ký
        <select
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
      </label>
      <DataStatus loading={loading} error={error} reload={retry} />
      {students.data && teachers.data && courses.data && (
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
          <SelectField name="student_id" label="Học viên">
            <option value="">Chọn học viên</option>
            {students.data.items
              .filter((u) => u.status === 'active')
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} · {u.email}
                </option>
              ))}
          </SelectField>
          <SelectField name="mentor_id" label="Giáo viên">
            <option value="">Chọn giáo viên</option>
            {teachers.data.items
              .filter((u) => u.status === 'active')
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
          </SelectField>
          <SelectField name="course_id" label="Khóa học">
            <option value="">Chọn khóa học</option>
            {courses.data.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} · {c.units} buổi · {money(c.price)}
              </option>
            ))}
          </SelectField>
        </ActionDialog>
      )}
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
                <p className="font-medium">{studentName(item.studentId)}</p>
                <p className="text-sm text-muted-foreground">
                  {item.title} · {item.units} buổi
                </p>
              </TableCell>
              <TableCell>{teacherName(item.mentorId)}</TableCell>
              <TableCell>
                <Badge variant="secondary">{enrollmentLabels[item.status]}</Badge>
              </TableCell>
              <TableCell className="tabular-nums">{money(item.price)}</TableCell>
              <TableCell>
                <ActionDialog
                  key={`${item.id}:${item.version}`}
                  label={`Sửa đăng ký của ${studentName(item.studentId)}`}
                  title="Lưu đăng ký học"
                  description="Đổi giáo viên sẽ thay đổi quyền truy cập hồ sơ học tập. Tạm dừng/đóng đăng ký ảnh hưởng khả năng đặt buổi mới."
                  onSuccess={reload}
                  action={(form, send) =>
                    send('PATCH', `/enrollments/${item.id}`, {
                      status: textValue(form, 'status'),
                      mentor_id: textValue(form, 'mentor_id'),
                      version: item.version,
                      reason: textValue(form, 'reason'),
                    })
                  }
                >
                  <SelectField
                    name="mentor_id"
                    label="Giáo viên phụ trách"
                    defaultValue={item.mentorId}
                  >
                    {teachers.data?.items.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </SelectField>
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
