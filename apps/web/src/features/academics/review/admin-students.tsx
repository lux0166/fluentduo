import { useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { staffStudents } from './staff-data';
import { PreviewSaveForm, StaffSearch } from './staff-controls';

export function AdminStudents() {
  const [search, setSearch] = useState('');
  const students = staffStudents.filter((item) =>
    `${item.name} ${item.email}`.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')),
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="staff-toolbar">
        <StaffSearch value={search} onChange={setSearch} label="Tìm tên hoặc email học viên" />
        <Dialog>
          <DialogTrigger asChild>
            <Button>
              <Plus data-icon="inline-start" />
              Thêm học viên
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Thêm học viên</DialogTitle>
              <DialogDescription>Bản thử · Chưa tạo tài khoản</DialogDescription>
            </DialogHeader>
            <PreviewSaveForm label="Tạo học viên">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="new-student-name">Họ tên</FieldLabel>
                  <Input id="new-student-name" required maxLength={120} autoComplete="off" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="new-student-email">Email</FieldLabel>
                  <Input id="new-student-email" type="email" required autoComplete="off" />
                </Field>
              </FieldGroup>
            </PreviewSaveForm>
          </DialogContent>
        </Dialog>
      </div>
      <Table>
        <caption className="sr-only">Học viên trong bản thử</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Học viên</TableHead>
            <TableHead>Khóa học</TableHead>
            <TableHead>Giáo viên phụ trách</TableHead>
            <TableHead>Trạng thái</TableHead>
            <TableHead>
              <span className="sr-only">Chi tiết</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {students.map((student) => (
            <TableRow key={student.id}>
              <TableCell>
                <p className="font-medium">{student.name}</p>
                <p className="mt-2 text-xs text-muted-foreground">{student.email}</p>
              </TableCell>
              <TableCell className="min-w-44">{student.course}</TableCell>
              <TableCell className="whitespace-nowrap">{student.mentor}</TableCell>
              <TableCell>
                <Badge variant="secondary">{student.status}</Badge>
              </TableCell>
              <TableCell>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label={`Xem ${student.name}`}>
                      <ArrowRight />
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>{student.name}</DialogTitle>
                      <DialogDescription>{student.email}</DialogDescription>
                    </DialogHeader>
                    <dl className="detail-list">
                      <div>
                        <dt>Khóa học</dt>
                        <dd>{student.course}</dd>
                      </div>
                      <div>
                        <dt>Giáo viên phụ trách</dt>
                        <dd>{student.mentor}</dd>
                      </div>
                      <div>
                        <dt>Ngày đăng ký</dt>
                        <dd>{student.enrolledAt}</dd>
                      </div>
                      <div>
                        <dt>Trạng thái</dt>
                        <dd>{student.status}</dd>
                      </div>
                    </dl>
                  </DialogContent>
                </Dialog>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!students.length && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Không tìm thấy học viên</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
