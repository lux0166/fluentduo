import type { Account } from './accounts-data';
import { accountStates } from './accounts-data';
import { roles } from './copy';
import { fullDay, timeLabel } from './dates';

export function AccountSummary({ row }: { row: Account }) {
  return (
    <dl className="account-summary grid gap-3 text-sm sm:grid-cols-2">
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs font-medium text-muted-foreground">Họ và tên</dt>
        <dd className="font-medium text-foreground">{row.display_name}</dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs font-medium text-muted-foreground">Email</dt>
        <dd className="break-all font-medium text-foreground">{row.email}</dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs font-medium text-muted-foreground">Vai trò</dt>
        <dd className="font-medium text-foreground">
          {row.roles.map((role) => roles[role]).join(', ')}
        </dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs font-medium text-muted-foreground">Trạng thái</dt>
        <dd className="font-medium text-foreground">{accountStates[row.status]}</dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs font-medium text-muted-foreground">Mật khẩu</dt>
        <dd className="font-medium text-foreground">
          {row.must_change_password
            ? 'Cần đổi mật khẩu khi đăng nhập'
            : 'Không yêu cầu đổi mật khẩu'}
        </dd>
      </div>
      <div className="flex flex-col gap-0.5">
        <dt className="text-xs font-medium text-muted-foreground">Ngày tạo</dt>
        <dd className="font-medium tabular-nums text-foreground">
          {fullDay(row.created_at)} · {timeLabel(row.created_at)} (giờ Việt Nam)
        </dd>
      </div>
    </dl>
  );
}
