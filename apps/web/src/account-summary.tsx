import type { Account } from './accounts-data';
import { accountStates } from './accounts-data';
import { roles } from './copy';
import { fullDay, timeLabel } from './dates';
export function AccountSummary({ row }: { row: Account }) {
  return (
    <dl className="detail-list account-summary">
      <div>
        <dt>Họ và tên</dt>
        <dd>{row.display_name}</dd>
      </div>
      <div>
        <dt>Email</dt>
        <dd>{row.email}</dd>
      </div>
      <div>
        <dt>Vai trò</dt>
        <dd>{row.roles.map((role) => roles[role]).join(', ')}</dd>
      </div>
      <div>
        <dt>Trạng thái</dt>
        <dd>{accountStates[row.status]}</dd>
      </div>
      <div>
        <dt>Mật khẩu</dt>
        <dd>
          {row.must_change_password
            ? 'Cần đổi mật khẩu khi đăng nhập'
            : 'Không yêu cầu đổi mật khẩu'}
        </dd>
      </div>
      <div>
        <dt>Ngày tạo</dt>
        <dd>
          {fullDay(row.created_at)} · {timeLabel(row.created_at)} (giờ Việt Nam)
        </dd>
      </div>
    </dl>
  );
}
