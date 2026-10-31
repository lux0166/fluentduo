import { useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { useSession } from '@/lib/auth/session-context';
import { parseEnrollments } from './live-model';
import { LiveWorkspace } from './live-workspace';
import { LearnerProfile } from './learner-profile';
import { useLiveData } from '@/lib/http/use-api-data';
import { DataStatus } from '@/components/live/data-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';

export function LiveLearningPage() {
  const { user } = useSession();
  const { enrollmentId } = useParams<{ enrollmentId: string }>();
  const [query] = useSearchParams(),
    location = useLocation();
  const [search, setSearch] = useState(''),
    [revision, setRevision] = useState(0);
  const selected = enrollmentId ?? query.get('enrollment_id') ?? '';
  const enrollments = useLiveData('/enrollments?limit=100', parseEnrollments, revision, true);
  const teacher = user.roles.includes('teacher'),
    admin = user.roles.includes('admin'),
    staff = teacher || admin;
  const selectedEnrollment = enrollments.data?.items.find((e) => e.id === selected);
  const mentor = Boolean(enrollmentId) && teacher && selectedEnrollment?.mentorId === user.id;
  if ((enrollmentId || location.pathname === '/students') && !staff)
    return <p role="alert">Tài khoản không có quyền mở hồ sơ học viên.</p>;
  const labels = { active: 'Đang học', paused: 'Tạm dừng', closed: 'Đã đóng' };
  const items =
    enrollments.data?.items.filter((item) =>
      `${item.studentName ?? ''} ${item.mentorName ?? ''} ${item.title}`
        .toLocaleLowerCase('vi')
        .includes(search.trim().toLocaleLowerCase('vi')),
    ) ?? [];
  return (
    <div className="flex flex-col gap-6">
      {!selected && (
        <>
          <h1 tabIndex={-1}>
            {staff ? (admin ? 'Học viên' : 'Học viên phụ trách') : 'Khóa học của tôi'}
          </h1>
          <label className="flex max-w-xl flex-col gap-2 text-sm">
            {staff ? 'Tìm học viên hoặc khóa học' : 'Tìm khóa học'}
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </>
      )}
      {selected && (
        <Link
          className="self-start text-sm underline underline-offset-4"
          to={staff ? '/students' : '/learn'}
        >
          {staff ? 'Danh sách học viên' : 'Danh sách khóa học'}
        </Link>
      )}
      <DataStatus {...enrollments} reload={() => setRevision((n) => n + 1)} />
      {!selected && enrollments.data && (
        <>
          <Table aria-label={staff ? 'Học viên và khóa học' : 'Khóa học của tôi'}>
            <TableHeader>
              <TableRow>
                {staff && <TableHead>Học viên</TableHead>}
                <TableHead>Khóa học</TableHead>
                <TableHead>Giáo viên</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead>Chi tiết</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  {staff && (
                    <TableCell className="font-medium">
                      {item.studentName ?? 'Chưa có tên'}
                    </TableCell>
                  )}
                  <TableCell>{item.title}</TableCell>
                  <TableCell>{item.mentorName ?? 'Chưa có tên'}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{labels[item.status]}</Badge>
                  </TableCell>
                  <TableCell>
                    <Button asChild variant="outline">
                      <Link
                        aria-label={`${staff ? 'Mở hồ sơ' : 'Mở khóa học'} ${staff ? (item.studentName ?? '') : item.title}`}
                        to={staff ? `/teach/${item.id}` : `/learn?enrollment_id=${item.id}`}
                      >
                        {staff ? 'Hồ sơ học tập' : 'Việc học'}
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {items.length === 0 && (
            <p>
              {search
                ? 'Không có kết quả phù hợp.'
                : staff
                  ? 'Chưa có học viên được phân công.'
                  : 'Chưa có khóa học.'}
            </p>
          )}
        </>
      )}
      {selected &&
        !enrollments.loading &&
        !enrollments.error &&
        (selectedEnrollment ? (
          <>
            {staff && <LearnerProfile studentId={selectedEnrollment.studentId} admin={admin} />}
            <LiveWorkspace
              key={`${user.id}:${selected}:${mentor}`}
              enrollmentId={selected}
              mentor={mentor}
              staffRead={admin || mentor}
              student={user.roles.includes('student') && selectedEnrollment.studentId === user.id}
            />
          </>
        ) : (
          <p role="alert">Không tìm thấy khóa học trong phạm vi tài khoản.</p>
        ))}
    </div>
  );
}
