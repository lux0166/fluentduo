import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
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
import { formatVnd, staffCourses } from './staff-data';
import { PreviewSaveForm } from './staff-controls';

export function AdminCourses() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <Dialog>
          <DialogTrigger asChild>
            <Button>
              <Plus data-icon="inline-start" />
              Thêm khóa học
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Thêm khóa học</DialogTitle>
              <DialogDescription>Bản thử · Chưa lưu vào hệ thống</DialogDescription>
            </DialogHeader>
            <PreviewSaveForm>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="course-title">Tên khóa học</FieldLabel>
                  <Input id="course-title" required maxLength={200} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="course-units">Số buổi</FieldLabel>
                  <Input id="course-units" type="number" min={1} step={1} required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="course-price">Giá gói (VND)</FieldLabel>
                  <Input id="course-price" type="number" min={0} step={1} required />
                </Field>
              </FieldGroup>
            </PreviewSaveForm>
          </DialogContent>
        </Dialog>
      </div>
      <Table>
        <caption className="sr-only">Gói khóa học mẫu</caption>
        <TableHeader>
          <TableRow>
            <TableHead>Khóa học</TableHead>
            <TableHead className="text-right">Số buổi</TableHead>
            <TableHead className="text-right">Giá gói</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {staffCourses.map((course) => (
            <TableRow key={course.id}>
              <TableCell className="min-w-48 font-medium">{course.title}</TableCell>
              <TableCell className="text-right tabular-nums">{course.units}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">
                {formatVnd(course.priceVnd)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
