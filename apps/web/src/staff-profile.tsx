import { useState } from 'react';
import { Link } from 'react-router';
import { IconKey, IconUser } from '@tabler/icons-react';
import { request, safeHttpsUrl, useAction, useLoad } from './api';
import type { Input, Output, User } from './api';
import { errorCode, errorMessage, roles } from './copy';
import { VIETNAM_TIMEZONE } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from './components/ui/card';
import { NotificationPreferencesCard } from './notification-preferences-card';
import { SessionDevicesCard } from './session-devices-card';
import { Field, Heading, LoadState, Notice } from './ui';

type TeacherProfile = Output<'/api/v1/teachers/me/profile'>;

export function StaffProfile({ user, role }: { user: User; role: 'admin' | 'teacher' }) {
  const hasTeacherProfile = user.roles.includes('teacher');
  const profile = useLoad('staff-profile:' + user.id + ':' + hasTeacherProfile, async (signal) =>
    hasTeacherProfile ? request<TeacherProfile>('/teachers/me/profile', { signal }) : undefined,
  );
  const teacher = profile.result.state === 'ready' ? profile.result.data : undefined;
  const [conflictNotice, setConflictNotice] = useState('');

  return (
    <>
      <Heading
        title="Thông tin cá nhân"
        description="Xem thông tin tài khoản và múi giờ của bạn."
      />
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

      <div className="mt-5 max-w-2xl">
        <NotificationPreferencesCard key={`${user.id}:email-prefs`} userId={user.id} />
      </div>

      {hasTeacherProfile && (
        <section className="panel section-gap" aria-label="Phòng học trực tuyến mặc định">
          <div className="panel-heading">
            <div>
              <h2>Phòng học trực tuyến mặc định</h2>
              <p className="muted">
                Dùng để gán nhanh cho các buổi học sắp tới chưa có liên kết phòng học.
              </p>
            </div>
          </div>
          {profile.result.state !== 'ready' ? (
            <LoadState
              {...(profile.result.state === 'error' && {
                message: profile.result.message,
                retry: profile.reload,
              })}
            />
          ) : (
            teacher && (
              <DefaultMeetingForm
                key={teacher.user_id + ':' + teacher.version}
                initial={teacher}
                conflictNotice={conflictNotice}
                onClearConflict={() => setConflictNotice('')}
                onConflict={(msg) => {
                  setConflictNotice(msg);
                  profile.reload();
                }}
              />
            )
          )}
        </section>
      )}

      <div className="section-gap max-w-2xl">
        <SessionDevicesCard key={`${user.id}:sessions`} userId={user.id} />
      </div>
    </>
  );
}

function DefaultMeetingForm({
  initial,
  conflictNotice,
  onClearConflict,
  onConflict,
}: {
  initial: TeacherProfile;
  conflictNotice: string;
  onClearConflict: () => void;
  onConflict: (message: string) => void;
}) {
  const [urlInput, setUrlInput] = useState(initial.default_meeting_url ?? '');
  const [savedUrl, setSavedUrl] = useState<string | null>(initial.default_meeting_url);
  const [version, setVersion] = useState(initial.version);
  const [fieldError, setFieldError] = useState('');
  const [notice, setNotice] = useState('');
  const action = useAction();

  async function submitPatch(nextUrl: string | null, successMessage: string) {
    onClearConflict();
    await action.run(
      async () => {
        const body: Input<'/api/v1/teachers/me/profile', 'patch'> = {
          default_meeting_url: nextUrl,
          version,
        };
        const updated = await request<TeacherProfile>('/teachers/me/profile', {
          method: 'PATCH',
          body,
        });
        setVersion(updated.version);
        setSavedUrl(updated.default_meeting_url);
        setUrlInput(updated.default_meeting_url ?? '');
        setFieldError('');
        setNotice(successMessage);
      },
      (error) => {
        const code = errorCode(error);
        if (code === 'VERSION_CONFLICT') {
          const conflictMsg =
            'Thông tin vừa thay đổi ở nơi khác — đã tải phiên bản mới nhất, hãy kiểm tra và lưu lại.';
          onConflict(conflictMsg);
          return conflictMsg;
        }
        if (code === 'INVALID_MEETING_URL') {
          setFieldError(errorMessage(error));
          document.getElementById('default-meeting-url')?.focus();
          return '';
        }
        return errorMessage(error);
      },
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setNotice('');
        const trimmed = urlInput.trim();
        if (!trimmed) {
          setFieldError('Nhập liên kết phòng học HTTPS hợp lệ hoặc nhấn Xóa link mặc định.');
          document.getElementById('default-meeting-url')?.focus();
          return;
        }
        const safe = safeHttpsUrl(trimmed);
        let hasPort = false;
        if (safe) {
          try {
            hasPort = Boolean(new URL(safe.href).port);
          } catch {
            hasPort = true;
          }
        }
        if (!safe || !safe.host || hasPort) {
          setFieldError(
            'Dán liên kết HTTPS hợp lệ từ meet.google.com hoặc zoom.us (không kèm cổng hoặc mật khẩu).',
          );
          document.getElementById('default-meeting-url')?.focus();
          return;
        }
        setFieldError('');
        void submitPatch(safe.href, 'Đã lưu link phòng học mặc định.');
      }}
    >
      <Field
        id="default-meeting-url"
        label="Liên kết phòng học mặc định"
        help="Chỉ hỗ trợ HTTPS trên meet.google.com hoặc zoom.us (ví dụ: https://meet.google.com/abc-defg-hij)."
        error={fieldError}
      >
        <input
          id="default-meeting-url"
          type="url"
          placeholder="https://meet.google.com/..."
          maxLength={2048}
          value={urlInput}
          disabled={action.busy}
          onChange={(event) => setUrlInput(event.target.value)}
        />
      </Field>
      {notice && <Notice>{notice}</Notice>}
      {(action.error || conflictNotice) && <Notice error>{action.error || conflictNotice}</Notice>}
      <div className="form-actions">
        <button type="submit" className="button primary" disabled={action.busy}>
          {action.busy ? 'Đang lưu…' : 'Lưu link mặc định'}
        </button>
        {savedUrl && (
          <button
            type="button"
            className="button secondary"
            disabled={action.busy}
            onClick={() => {
              setNotice('');
              setFieldError('');
              void submitPatch(null, 'Đã xóa link phòng học mặc định.');
            }}
          >
            Xóa link mặc định
          </button>
        )}
      </div>
    </form>
  );
}
