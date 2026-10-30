import { Link, useParams, useSearchParams } from 'react-router';
import { useSession } from '@/lib/auth/session-context';
import { parseEnrollments } from './live-model';
import { LiveWorkspace } from './live-workspace';
import { useLiveData } from '@/lib/http/use-api-data';

export function LiveLearningPage() {
  const { user } = useSession();
  const { enrollmentId } = useParams<{ enrollmentId: string }>();
  const [query] = useSearchParams();
  const selected = enrollmentId ?? query.get('enrollment_id') ?? '';
  const enrollments = useLiveData('/enrollments?limit=100', parseEnrollments, 0, true);
  const teacher = user.roles.includes('teacher');
  const selectedEnrollment = enrollments.data?.items.find((e) => e.id === selected);
  const mentor = Boolean(enrollmentId) && teacher && selectedEnrollment?.mentorId === user.id;
  if (enrollmentId && !teacher)
    return <p role="alert">Tài khoản không có quyền mở trang mentor.</p>;
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Khóa đang học" className="flex flex-wrap items-center gap-2">
        <Link className="rounded-lg border px-3 py-2 text-sm font-medium" to="/learn">
          Chọn khóa
        </Link>
        {enrollments.data?.items.map((enrollment) => (
          <Link
            className={`rounded-lg border px-3 py-2 text-sm ${selected === enrollment.id ? 'border-primary bg-primary/5 font-semibold' : ''}`}
            key={enrollment.id}
            to={
              teacher && enrollment.mentorId === user.id
                ? `/teach/${enrollment.id}`
                : `/learn?enrollment_id=${enrollment.id}`
            }
          >
            {enrollment.title}
          </Link>
        ))}
      </nav>
      {enrollments.loading && <p role="status">Đang tải khóa học…</p>}
      {enrollments.error && (
        <p role="alert" className="text-destructive">
          {enrollments.error}
        </p>
      )}
      {!enrollments.loading && !enrollments.error && enrollments.data?.items.length === 0 && (
        <p>Chưa có khóa học được phân công cho tài khoản này.</p>
      )}
      {selected && !enrollments.loading ? (
        <LiveWorkspace
          key={`${user.id}:${selected}:${mentor}`}
          enrollmentId={selected}
          mentor={mentor}
          student={user.roles.includes('student') && selectedEnrollment?.studentId === user.id}
        />
      ) : !selected ? (
        <div>
          <h1 className="text-2xl font-semibold">Khóa học của tôi</h1>
          <p className="mt-2 text-muted-foreground">Chọn khóa để xem mục tiêu và việc học.</p>
        </div>
      ) : null}
    </div>
  );
}
