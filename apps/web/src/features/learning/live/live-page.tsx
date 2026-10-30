import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ApiError,
  clearSessionState,
  errorText,
  getApi,
  loginApi,
  mutateApi,
  refreshCsrf,
} from '@/lib/http/client';
import { ActionForm, TextField, textValue } from './action-form';
import { parseEnrollments, parseUser } from './live-model';
import type { SessionUser } from './live-model';
import { LiveWorkspace } from './live-workspace';
import { useLiveData } from './use-live-data';

export function LiveLearningPage() {
  const [user, setUser] = useState<SessionUser | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [loggingOut, setLoggingOut] = useState(false);
  useEffect(() => {
    let active = true;
    void getApi('/auth/me')
      .then((input) => {
        if (active) setUser(parseUser(input));
      })
      .catch((error) => {
        if (active && !(error instanceof ApiError && error.status === 401))
          setError(errorText(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    document.title = user ? 'Việc học · FluentDuo' : 'Đăng nhập · FluentDuo';
  }, [user]);
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setError('');
    try {
      await mutateApi('DELETE', '/auth/sessions/current');
      clearSessionState();
      setUser(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSessionState();
        setUser(null);
      } else setError(errorText(error));
    } finally {
      setLoggingOut(false);
    }
  }
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link className="text-lg font-semibold text-primary" to="/learn">
            FluentDuo
          </Link>
          {user && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm">{user.name}</span>
              <Button
                variant="outline"
                disabled={loggingOut}
                onClick={() => {
                  void logout();
                }}
              >
                {loggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
              </Button>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {error && (
          <p role="alert" className="mb-4 break-words text-destructive">
            {error}
          </p>
        )}
        {loading ? (
          <p role="status">Đang kiểm tra phiên đăng nhập…</p>
        ) : user ? (
          <div key={user.id}>
            {user.mustChangePassword ? (
              <PasswordChange onChanged={setUser} />
            ) : (
              <EnrollmentWorkspace user={user} />
            )}
          </div>
        ) : (
          <Card className="mx-auto max-w-md">
            <CardHeader>
              <CardTitle>
                <h1>Đăng nhập</h1>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ActionForm
                label="Đăng nhập"
                onSuccess={() => {}}
                action={async (form) => {
                  const value = await loginApi(
                    textValue(form, 'email'),
                    textValue(form, 'password'),
                  );
                  setUser(parseUser(value));
                }}
              >
                <TextField name="email" label="Email" type="email" maxLength={254} />
                <TextField name="password" label="Mật khẩu" type="password" maxLength={200} />
              </ActionForm>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}
function PasswordChange({ onChanged }: { onChanged: (user: SessionUser) => void }) {
  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>
          <h1>Đổi mật khẩu</h1>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ActionForm
          label="Đổi mật khẩu"
          onSuccess={() => {}}
          action={async (form, send) => {
            await send('POST', '/auth/password-changes', {
              old_password: textValue(form, 'old_password'),
              new_password: textValue(form, 'new_password'),
            });
            clearSessionState();
            await refreshCsrf();
            onChanged(parseUser(await getApi('/auth/me')));
          }}
        >
          <TextField
            name="old_password"
            label="Mật khẩu hiện tại"
            type="password"
            maxLength={200}
          />
          <TextField name="new_password" label="Mật khẩu mới" type="password" maxLength={200} />
        </ActionForm>
      </CardContent>
    </Card>
  );
}
function EnrollmentWorkspace({ user }: { user: SessionUser }) {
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
