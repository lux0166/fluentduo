import { useState } from 'react';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { PageControls } from '@/components/live/page-controls';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { TextField, SelectField, textValue, passwordValue } from '@/components/live/action-form';
import { ActionDialog } from '@/components/live/action-dialog';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { parseUsers, roleLabels } from './admin-model';
import { AdminDenied, DataStatus } from './admin-status';
import { AdminSearchInput } from './admin-search-input';

export function AdminUsersPage({ user }: { user: SessionUser }) {
  return user.roles.includes('admin') ? <Users /> : <AdminDenied />;
}
function Users() {
  const page = usePageCursor();
  const [revision, setRevision] = useState(0),
    [draft, setDraft] = useState(''),
    [query, setQuery] = useState(''),
    [role, setRole] = useState('student');
  const reload = () => {
    page.reset();
    setRevision((n) => n + 1);
  };
  const data = useLiveData(
    `/users?role=${role}&limit=20${query ? `&q=${encodeURIComponent(query)}` : ''}${page.query}`,
    parseUsers,
    revision,
  );
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>Tài khoản</h1>
      <div className="max-w-xl">
        <AdminSearchInput
          label="Tìm họ tên hoặc email"
          value={draft}
          onChange={setDraft}
          onSearch={() => {
            page.reset();
            setQuery(draft.trim());
            setRevision((value) => value + 1);
          }}
        />
      </div>
      <div className="flex max-w-xs flex-col gap-2 text-sm">
        <label htmlFor="user-role">Vai trò</label>
        <select
          id="user-role"
          className="min-h-11 rounded-lg border border-input bg-card px-3"
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            page.reset();
          }}
        >
          <option value="student">Học viên</option>
          <option value="teacher">Giáo viên</option>
          <option value="admin">Quản trị</option>
        </select>
      </div>
      <DataStatus {...data} reload={reload} />
      <ActionDialog
        title="Tạo tài khoản"
        description="Tài khoản mới cần đổi mật khẩu tạm khi đăng nhập lần đầu."
        onSuccess={reload}
        action={(form, send) =>
          send('POST', '/users', {
            email: textValue(form, 'email'),
            display_name: textValue(form, 'display_name'),
            temporary_password: passwordValue(form, 'temporary_password'),
            roles: [textValue(form, 'role')],
          })
        }
      >
        <TextField name="display_name" label="Họ tên" maxLength={120} />
        <TextField name="email" label="Email" type="email" maxLength={254} />
        <SelectField name="role" label="Vai trò" defaultValue={role}>
          <option value="student">Học viên</option>
          <option value="teacher">Giáo viên</option>
          <option value="admin">Quản trị</option>
        </SelectField>
        <TextField
          name="temporary_password"
          label="Mật khẩu tạm (ít nhất 12 ký tự)"
          type="password"
          maxLength={128}
        />
      </ActionDialog>
      <Table aria-label="Danh sách tài khoản">
        <TableHeader>
          <TableRow>
            <TableHead>Họ tên / Email</TableHead>
            <TableHead>Vai trò</TableHead>
            <TableHead>Trạng thái</TableHead>
            <TableHead>Thao tác</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.data?.items.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <p className="font-medium">{item.name}</p>
                <p className="text-sm text-muted-foreground">{item.email}</p>
              </TableCell>
              <TableCell>{item.roles.map((r) => roleLabels[r]).join(', ')}</TableCell>
              <TableCell>
                <Badge variant="secondary">
                  {item.status === 'active' ? 'Đang hoạt động' : 'Đã khóa'}
                </Badge>
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-3">
                  <ActionDialog
                    key={`edit:${item.id}:${item.version}`}
                    label={`Sửa ${item.name}`}
                    title="Lưu tài khoản"
                    description="Khóa tài khoản sẽ kết thúc quyền truy cập của tài khoản đó."
                    onSuccess={reload}
                    action={(form, send) =>
                      send('PATCH', `/users/${item.id}`, {
                        display_name: textValue(form, 'display_name'),
                        status: textValue(form, 'status'),
                        version: item.version,
                      })
                    }
                  >
                    <TextField
                      name="display_name"
                      label="Họ tên"
                      value={item.name}
                      maxLength={120}
                    />
                    <SelectField name="status" label="Trạng thái" defaultValue={item.status}>
                      <option value="active">Đang hoạt động</option>
                      <option value="blocked">Khóa tài khoản</option>
                    </SelectField>
                  </ActionDialog>
                  <ActionDialog
                    key={`password:${item.id}:${item.version}`}
                    label={`Đặt lại mật khẩu ${item.name}`}
                    title="Đặt lại mật khẩu"
                    description="Các phiên hiện tại sẽ kết thúc. Người dùng phải đổi mật khẩu tạm khi đăng nhập lại."
                    onSuccess={reload}
                    action={(form, send) =>
                      send('POST', `/users/${item.id}/password-resets`, {
                        temporary_password: passwordValue(form, 'temporary_password'),
                        reason: textValue(form, 'reason'),
                        version: item.version,
                      })
                    }
                  >
                    <TextField
                      name="temporary_password"
                      label="Mật khẩu tạm (ít nhất 12 ký tự)"
                      type="password"
                      maxLength={128}
                    />
                    <TextField name="reason" label="Lý do" maxLength={500} />
                  </ActionDialog>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <PageControls page={page} nextCursor={data.data?.nextCursor} loading={data.loading} />
      {data.data?.items.length === 0 && <p>Không có tài khoản phù hợp.</p>}
    </div>
  );
}
