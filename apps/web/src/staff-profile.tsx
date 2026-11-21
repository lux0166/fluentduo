import { Link } from 'react-router';
import { loadTeachers } from './enrollments';
import { useLoad } from './api';
import type { User } from './api';
import { roles } from './copy';
import { VIETNAM_TIMEZONE } from './dates';
import { Heading, LoadState } from './ui';

export function StaffProfile({ user, role }: { user: User; role: 'admin' | 'teacher' }) {
  const hasTeacherProfile = user.roles.includes('teacher');
  const profile = useLoad('staff-profile:' + user.id + ':' + hasTeacherProfile, async (signal) =>
    hasTeacherProfile ? (await loadTeachers(signal)).find((row) => row.id === user.id) : undefined,
  );
  const teacher = profile.result.state === 'ready' ? profile.result.data : undefined;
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
            <dd>{user.roles.map((role) => roles[role]).join(', ')}</dd>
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
        {hasTeacherProfile && profile.result.state !== 'ready' && (
          <LoadState
            {...(profile.result.state === 'error' && {
              message: profile.result.message,
              retry: profile.reload,
            })}
          />
        )}
        <Link
          className="text-link"
          to="/doi-mat-khau"
          state={{ returnTo: '/' + role + '/thong-tin' }}
        >
          Đổi mật khẩu
        </Link>
      </section>
    </>
  );
}
