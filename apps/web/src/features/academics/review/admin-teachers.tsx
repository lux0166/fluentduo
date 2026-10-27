import { useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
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
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { staffTeachers } from './staff-data';
import { PreviewSaveForm, StaffSearch } from './staff-controls';

export function AdminTeachers() {
  const [search, setSearch] = useState('');
  const teachers = staffTeachers.filter((item) =>
    item.name.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')),
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="staff-toolbar">
        <StaffSearch value={search} onChange={setSearch} label="Tìm giáo viên" />
        <Dialog>
          <DialogTrigger asChild>
            <Button>
              <Plus data-icon="inline-start" />
              Thêm giáo viên
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Thêm giáo viên</DialogTitle>
              <DialogDescription>Bản thử · Chưa tạo tài khoản</DialogDescription>
            </DialogHeader>
            <PreviewSaveForm label="Tạo giáo viên">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="teacher-name">Họ tên</FieldLabel>
                  <Input id="teacher-name" required maxLength={120} autoComplete="off" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="teacher-email">Email</FieldLabel>
                  <Input id="teacher-email" type="email" required autoComplete="off" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="teacher-bio">Giới thiệu</FieldLabel>
                  <Textarea id="teacher-bio" rows={3} />
                </Field>
              </FieldGroup>
            </PreviewSaveForm>
          </DialogContent>
        </Dialog>
      </div>
      <Table>
        <caption className="sr-only">Giáo viên trong bản thử</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Giáo viên</TableHead>
            <TableHead>Giới thiệu</TableHead>
            <TableHead>Múi giờ</TableHead>
            <TableHead>
              <span className="sr-only">Chi tiết</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {teachers.map((teacher) => (
            <TableRow key={teacher.id}>
              <TableCell className="whitespace-nowrap font-medium">{teacher.name}</TableCell>
              <TableCell className="min-w-64">{teacher.bio}</TableCell>
              <TableCell>Giờ Việt Nam</TableCell>
              <TableCell>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Xem giáo viên ${teacher.name}`}
                    >
                      <ArrowRight />
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>{teacher.name}</DialogTitle>
                      <DialogDescription>{teacher.timezone}</DialogDescription>
                    </DialogHeader>
                    <p className="text-sm leading-relaxed">{teacher.bio}</p>
                  </DialogContent>
                </Dialog>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!teachers.length && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Không tìm thấy giáo viên</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
