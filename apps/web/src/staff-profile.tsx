import { Link } from 'react-router';
import { IconKey, IconUser } from '@tabler/icons-react';
import { loadTeachers } from './enrollments';
import { useLoad } from './api';
import type { User } from './api';
import { roles } from './copy';
import { VIETNAM_TIMEZONE } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from './components/ui/card';
import { Heading, LoadState } from './ui';

export function StaffProfile({ user, role }: { user: User; role: 'admin' | 'teacher' }) {
  const hasTeacherProfile = user.roles.includes('teacher');
  const profile = useLoad('staff-profile:' + user.id + ':' + hasTeacherProfile, async (signal) =>
    hasTeacherProfile ? (await loadTeachers(signal)).find((row) => row.id === user.id) : undefined,
  );
  const teacher = profile.result.state === 'ready' ? profile.result.data : undefined;

  return (
    <>
      <Heading title="Thông tin cá nhân" />
      <Card aria-label="Tài khoản đang đăng nhập" className="max-w-2xl">
        <CardHeader className="items-center border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-foreground">
              <IconUser size={20} stroke={1.75} aria-hidden="true" />
            </span>
            <div>
              <CardTitle>{user.display_name}</CardTitle>
              <p className="text-xs text-muted-foreground">{user.email}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {user.roles.map((value) => (
              <Badge key={value} variant="secondary">
                {roles[value]}
              </Badge>
            ))}
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <dl className="divide-y divide-border text-sm">
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="text-muted-foreground">Email</dt>
              <dd className="font-medium text-foreground break-all">{user.email}</dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="text-muted-foreground">Vai trò</dt>
              <dd className="font-medium text-foreground">
                {user.roles.map((r) => roles[r]).join(', ')}
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="text-muted-foreground">Múi giờ hiển thị lịch</dt>
              <dd className="font-medium text-foreground tabular-nums">{VIETNAM_TIMEZONE}</dd>
            </div>
            {teacher && (
              <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
                <dt className="text-muted-foreground">Múi giờ hồ sơ giáo viên</dt>
                <dd className="font-medium text-foreground tabular-nums">{teacher.timezone}</dd>
              </div>
            )}
            {teacher?.bio && (
              <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
                <dt className="text-muted-foreground">Giới thiệu giáo viên</dt>
                <dd className="whitespace-pre-wrap text-foreground">{teacher.bio}</dd>
              </div>
            )}
          </dl>
          {hasTeacherProfile && profile.result.state !== 'ready' && (
            <LoadState
              {...(profile.result.state === 'error' && {
                message: profile.result.message,
                retry: profile.reload,
              })}
            />
          )}
        </CardContent>
        <CardFooter>
          <Button variant="outline" asChild>
            <Link to="/doi-mat-khau" state={{ returnTo: '/' + role + '/thong-tin' }}>
              <IconKey data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              Đổi mật khẩu
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </>
  );
}
