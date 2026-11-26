import { useState } from 'react';
import { Link } from 'react-router';
import { request, safeHttpsUrl, useAction, useLoad } from './api';
import type { Input, Output, User } from './api';
import { errorCode, errorMessage, roles } from './copy';
import { VIETNAM_TIMEZONE } from './dates';
import { Heading, LoadState, Notice, Field } from './ui';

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
      <section className="panel" aria-label="Tài khoản đang đăng nhập">
        <h2>{user.display_name}</h2>
        <dl className="detail-list">
          <div>
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Vai trò</dt>
            <dd>{user.roles.map((r) => roles[r]).join(', ')}</dd>
          </div>
          <div>
            <dt>Múi giờ hiển thị lịch</dt>
            <dd>{VIETNAM_TIMEZONE}</dd>
          </div>
          {teacher && (
            <div>
              <dt>Múi giờ hồ sơ giáo viên</dt>
              <dd>{teacher.timezone}</dd>
            </div>
          )}
          {teacher?.bio && (
            <div>
              <dt>Giới thiệu giáo viên</dt>
              <dd>{teacher.bio}</dd>
            </div>
          )}
        </dl>
        <Link
          className="text-link"
          to="/doi-mat-khau"
          state={{ returnTo: '/' + role + '/thong-tin' }}
        >
          Đổi mật khẩu
        </Link>
      </section>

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
