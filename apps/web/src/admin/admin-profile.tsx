import { Link } from 'react-router';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconBell,
  IconClock,
  IconId,
  IconKey,
  IconMail,
  IconShieldCheck,
  IconSparkles,
  IconUserCog,
} from '@tabler/icons-react';
import { useLoad } from '../api';
import type { User } from '../api';
import { roles } from '../copy';
import { VIETNAM_TIMEZONE, timezoneDisplayLabel } from '../dates';
import { loadTeachers } from '../enrollments';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import { Separator } from '@/admin/ui/separator';
import { Skeleton } from '@/admin/ui/skeleton';
import { MfaSetupCard } from '../mfa-setup-card';
import { SessionDevicesCard } from '../session-devices-card';
import { hasAdminPermission } from './admin-permissions';

/** Pure shadcn/ui Bento profile page for Admin users (/admin/thong-tin). */
export function AdminProfilePage({
  user,
  role = 'admin',
}: {
  user: User;
  role?: 'admin' | 'teacher' | undefined;
}) {
  const hasTeacherProfile = user.roles.includes('teacher');
  const profile = useLoad('staff-profile:' + user.id + ':' + hasTeacherProfile, async (signal) =>
    hasTeacherProfile ? (await loadTeachers(signal)).find((row) => row.id === user.id) : undefined,
  );
  const teacher = profile.result.state === 'ready' ? profile.result.data : undefined;
  const secondaryRoles = user.roles.filter((item) => item !== 'admin');
  const canManageAiSettings = hasAdminPermission(user, 'ai.settings.manage');

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="page-heading flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Thông tin cá nhân
          </h1>
          <p className="text-sm text-muted-foreground">
            Xem thông tin tài khoản, múi giờ hiển thị và lối tắt điều hành.
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card aria-label="Tài khoản đang đăng nhập" className="gap-4 py-5 lg:col-span-2">
          <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pb-0 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <IconUserCog className="size-5" aria-hidden="true" />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <CardTitle className="truncate text-lg font-semibold text-foreground">
                  {user.display_name}
                </CardTitle>
                <CardDescription className="truncate text-xs">
                  Hồ sơ tài khoản quản trị hệ thống
                </CardDescription>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Badge variant="outline" className="border-primary/40 bg-primary/10 text-foreground">
                <IconShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                Quản trị viên
              </Badge>
              {secondaryRoles.map((item) => (
                <Badge key={item} variant="secondary">
                  {roles[item]}
                </Badge>
              ))}
            </div>
          </CardHeader>

          <CardContent className="flex flex-col gap-4 px-4 sm:px-6">
            <Separator />

            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <IconMail className="size-3.5 shrink-0" aria-hidden="true" />
                  Email
                </dt>
                <dd className="text-sm text-foreground break-all">{user.email}</dd>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <IconId className="size-3.5 shrink-0" aria-hidden="true" />
                  Mã tài khoản
                </dt>
                <dd className="font-mono text-xs text-foreground break-all tabular-nums">
                  {user.id}
                </dd>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <IconClock className="size-3.5 shrink-0" aria-hidden="true" />
                  Múi giờ hiển thị lịch
                </dt>
                <dd className="text-sm text-foreground">
                  {timezoneDisplayLabel(VIETNAM_TIMEZONE)}
                </dd>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <dt className="text-xs font-medium text-muted-foreground">Vai trò được cấp</dt>
                <dd className="text-sm text-foreground">
                  {user.roles.map((item) => roles[item]).join(', ')}
                </dd>
              </div>

              {teacher && (
                <div className="flex min-w-0 flex-col gap-1">
                  <dt className="text-xs font-medium text-muted-foreground">
                    Múi giờ hồ sơ giáo viên
                  </dt>
                  <dd className="text-sm text-foreground">
                    {timezoneDisplayLabel(teacher.timezone)}
                  </dd>
                </div>
              )}

              {teacher?.bio && (
                <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
                  <dt className="text-xs font-medium text-muted-foreground">
                    Giới thiệu giáo viên
                  </dt>
                  <dd className="text-sm leading-relaxed text-foreground whitespace-pre-line break-words">
                    {teacher.bio}
                  </dd>
                </div>
              )}
            </dl>

            {hasTeacherProfile && profile.result.state === 'loading' && (
              <div className="flex flex-col gap-2 pt-1" aria-busy="true" aria-label="Đang tải…">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-4 w-64" />
              </div>
            )}

            {hasTeacherProfile && profile.result.state === 'error' && (
              <div className="flex flex-col items-start gap-2.5 pt-1">
                <Alert variant="destructive">
                  <IconAlertTriangle className="size-4" aria-hidden="true" />
                  <AlertDescription>{profile.result.message}</AlertDescription>
                </Alert>
                <Button type="button" variant="outline" size="sm" onClick={profile.reload}>
                  Thử lại
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="gap-3 py-5">
            <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0 sm:px-5">
              <div className="flex min-w-0 flex-col gap-0.5">
                <CardTitle className="text-sm font-semibold text-foreground">
                  Bảo mật &amp; phiên đăng nhập
                </CardTitle>
                <CardDescription className="text-xs">
                  Cập nhật mật khẩu định kỳ cho tài khoản quản trị.
                </CardDescription>
              </div>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <IconKey className="size-4" aria-hidden="true" />
              </span>
            </CardHeader>
            <CardContent className="px-4 sm:px-5">
              <Button asChild variant="outline" size="sm" className="w-full justify-between">
                <Link to="/doi-mat-khau" state={{ returnTo: `/${role}/thong-tin` }}>
                  <span>Đổi mật khẩu</span>
                  <IconArrowRight data-icon="inline-end" className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card className="gap-3 py-5">
            <CardHeader className="px-4 pb-0 sm:px-5">
              <CardTitle className="text-sm font-semibold text-foreground">
                Truy cập nhanh
              </CardTitle>
              <CardDescription className="text-xs">
                {canManageAiSettings
                  ? 'Mở nhanh thông báo cá nhân và cấu hình hệ thống AI.'
                  : 'Mở nhanh thông báo cá nhân.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5 px-4 sm:px-5">
              <Link
                to="/admin/thong-bao"
                className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <IconBell className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">Thông báo</span>
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      Nhắc lịch &amp; cảnh báo hệ thống
                    </span>
                  </span>
                </span>
                <IconArrowRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>

              {canManageAiSettings && (
                <Link
                  to="/admin/tac-vu-ai/cau-hinh"
                  className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                      <IconSparkles className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">Cấu hình AI</span>
                      <span className="block truncate text-xs font-normal text-muted-foreground">
                        Nhà cung cấp, mô hình &amp; hạn mức
                      </span>
                    </span>
                  </span>
                  <IconArrowRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </Link>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <MfaSetupCard key={`${user.id}:mfa`} userId={user.id} />

      <SessionDevicesCard key={`${user.id}:sessions`} userId={user.id} />
    </div>
  );
}
