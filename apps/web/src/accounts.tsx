import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconCheck, IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { accountStates, readAccount } from './accounts-data';
import type { Account, AccountsProps } from './accounts-data';
import { roles } from './copy';
import { useCursorHistory } from './cursor-history';
import { fullDay, timeLabel } from './dates';
import { AccountEdit } from './account-edit';
import { AccountReset } from './account-reset';
import { AccountCreate } from './account-create';
import { Empty, Heading, keepFocusedControlVisible, LoadState, useFormFocusVisibility } from './ui';
import { AdminAccountRolesDialog } from '@/admin/admin-account-roles-dialog';
import { AdminTeacherProfileSection } from '@/admin/admin-teacher-profile';
import { hasAdminPermission, isPermissionSubset } from '@/admin/admin-permissions';
import { AdminAccountsSubnav } from '@/admin/admin-roles';
import { AdminSelect } from '@/admin/admin-select';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardHeader } from '@/admin/ui/card';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/admin/ui/sheet';
import './accounts.css';

const ACCOUNTS_GRID_COLS =
  'md:grid-cols-[minmax(0,1.7fr)_minmax(0,1.1fr)_112px_124px]! md:gap-2.5! xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1.1fr)_120px_210px]! xl:gap-4!';

function AccountDetails({
  id,
  close,
  changed,
  actor,
  ownUpdated,
  revoked,
}: { id: string; close: () => void; changed: () => void } & AccountsProps) {
  const { result, reload } = useLoad(id, (signal) => readAccount(id, signal));
  const [latest, setLatest] = useState<Account>();
  const [operation, setOperation] = useState<'name' | 'status' | 'reset'>();
  const [roleOpen, setRoleOpen] = useState(false);
  const [message, setMessage] = useState('');
  const returnId = useRef('');
  const title = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);
  const row = latest ?? (result.state === 'ready' ? result.data : undefined);
  const canManageUsers = hasAdminPermission(actor, 'users.manage');
  const canManageRbac = hasAdminPermission(actor, 'rbac.manage');
  const canMutateTarget =
    canManageUsers &&
    (!Array.isArray(actor.permissions) ||
      !Array.isArray(row?.permissions) ||
      isPermissionSubset(row.permissions, actor.permissions));

  useEffect(() => {
    if (returnFocus.current && result.state !== 'loading') {
      title.current?.focus();
      if (title.current) keepFocusedControlVisible(title.current);
      returnFocus.current = false;
    }
  }, [result.state]);

  function current(nextRow: Account) {
    setLatest(nextRow);
    changed();
    if (nextRow.id === actor.id && nextRow.status === 'active') ownUpdated(nextRow);
  }

  function finished(nextRow: Account) {
    if (nextRow.id === actor.id && nextRow.status === 'blocked') {
      revoked('blocked');
      return;
    }
    current(nextRow);
    setOperation(undefined);
    setMessage(
      operation === 'name'
        ? 'Đã cập nhật tên hiển thị.'
        : nextRow.status === 'blocked'
          ? 'Đã khóa tài khoản. Các phiên đăng nhập cũ đã kết thúc.'
          : 'Đã mở khóa tài khoản. Người dùng có thể đăng nhập lại bằng mật khẩu hiện có.',
    );
  }

  if (row && operation === 'reset') {
    return (
      <AccountReset
        row={row}
        self={row.id === actor.id}
        close={() => setOperation(undefined)}
        saved={() => {
          if (row.id === actor.id) {
            revoked('password');
            return;
          }
          setLatest(undefined);
          reload();
          changed();
          setOperation(undefined);
          setMessage(
            'Đã đặt lại mật khẩu. Các phiên cũ đã kết thúc; người dùng cần đổi mật khẩu khi đăng nhập lại.',
          );
        }}
      />
    );
  }

  if (row && (operation === 'name' || operation === 'status')) {
    return (
      <AccountEdit
        row={row}
        operation={operation}
        self={row.id === actor.id}
        close={() => setOperation(undefined)}
        saved={finished}
        current={current}
      />
    );
  }

  return (
    <Sheet open onOpenChange={(open) => !open && close()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-5 overflow-y-auto p-6 sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          if (!returnId.current) return;
          const target = document.getElementById(returnId.current);
          if (target) {
            event.preventDefault();
            target.focus();
            keepFocusedControlVisible(target);
            returnId.current = '';
          }
        }}
      >
        <SheetClose
          type="button"
          aria-label="Đóng"
          className="absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-secondary"
        >
          <IconX className="size-4" aria-hidden="true" />
        </SheetClose>
        <SheetHeader className="p-0 pr-8">
          <SheetTitle className="text-lg font-semibold">Thông tin tài khoản</SheetTitle>
          <SheetDescription className="text-sm text-muted-foreground">
            {row?.email ?? 'Chi tiết tài khoản'}
          </SheetDescription>
        </SheetHeader>

        {message && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200"
          >
            <IconCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{message}</span>
          </div>
        )}

        <h3
          ref={title}
          tabIndex={-1}
          id="account-details-title"
          className="text-base font-semibold text-foreground outline-none"
        >
          {row?.display_name ?? 'Chi tiết đăng nhập'}
        </h3>

        {!row ? (
          <LoadState
            {...(result.state === 'error' && {
              message: result.message,
              retry: () => {
                returnFocus.current = true;
                reload();
              },
            })}
          />
        ) : (
          <div className="flex flex-col gap-5">
            <dl className="divide-y divide-border rounded-lg border border-border text-sm">
              <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center sm:gap-3">
                <dt className="text-xs font-medium text-muted-foreground">Họ và tên</dt>
                <dd className="min-w-0 break-words text-foreground">{row.display_name}</dd>
              </div>
              <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center sm:gap-3">
                <dt className="text-xs font-medium text-muted-foreground">Email</dt>
                <dd className="min-w-0 break-all text-foreground">{row.email}</dd>
              </div>
              <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center sm:gap-3">
                <dt className="text-xs font-medium text-muted-foreground">Vai trò</dt>
                <dd className="flex flex-wrap gap-1.5">
                  {row.roles.map((r) => (
                    <Badge key={r} variant="outline">
                      {roles[r]}
                    </Badge>
                  ))}
                  {row.admin_roles?.map((ar) => (
                    <Badge key={ar.id} variant="secondary">
                      {ar.name}
                    </Badge>
                  ))}
                </dd>
              </div>
              <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center sm:gap-3">
                <dt className="text-xs font-medium text-muted-foreground">Trạng thái</dt>
                <dd>
                  <Badge variant={row.status === 'active' ? 'success' : 'secondary'}>
                    {accountStates[row.status]}
                  </Badge>
                </dd>
              </div>
              <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center sm:gap-3">
                <dt className="text-xs font-medium text-muted-foreground">Mật khẩu</dt>
                <dd className="text-foreground">
                  {row.must_change_password
                    ? 'Cần đổi mật khẩu khi đăng nhập'
                    : 'Không yêu cầu đổi mật khẩu'}
                </dd>
              </div>
              <div className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center sm:gap-3">
                <dt className="text-xs font-medium text-muted-foreground">Ngày tạo</dt>
                <dd className="text-foreground tabular-nums">
                  {fullDay(row.created_at)} · {timeLabel(row.created_at)} (giờ Việt Nam)
                </dd>
              </div>
            </dl>

            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              {actor.id === row.id && <p>Đây là tài khoản bạn đang dùng.</p>}
              {!canManageRbac && <p>Vai trò được gán khi tạo tài khoản.</p>}
            </div>

            {row.roles.includes('teacher') && (
              <AdminTeacherProfileSection
                teacherId={row.id}
                canManage={canMutateTarget}
                canApproveProfile={hasAdminPermission(actor, 'academics.manage')}
              />
            )}

            {(canMutateTarget || canManageRbac) && (
              <div className="flex flex-wrap gap-2 pt-1">
                {canMutateTarget &&
                  (['name', 'status', 'reset'] as const).map((action) => (
                    <Button
                      key={action}
                      id={'account-' + action + '-trigger'}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setMessage('');
                        returnId.current = 'account-' + action + '-trigger';
                        setOperation(action);
                      }}
                    >
                      {action === 'name'
                        ? 'Sửa tên hiển thị'
                        : action === 'reset'
                          ? 'Đặt lại mật khẩu'
                          : row.status === 'active'
                            ? 'Khóa tài khoản'
                            : 'Mở khóa tài khoản'}
                    </Button>
                  ))}
                {canManageRbac && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setMessage('');
                      setRoleOpen(true);
                    }}
                  >
                    Phân quyền
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </SheetContent>
      {row && canManageRbac && (
        <AdminAccountRolesDialog
          account={row}
          actor={actor}
          open={roleOpen}
          onClose={() => setRoleOpen(false)}
          onSaved={(updated) => {
            setRoleOpen(false);
            current(updated);
            setMessage('Đã cập nhật vai trò tài khoản.');
          }}
        />
      )}
    </Sheet>
  );
}

export function Accounts(props: AccountsProps) {
  const [params, setParams] = useSearchParams();
  const role = params.get('vai-tro') ?? '';
  const status = params.get('trang-thai') ?? '';
  const query = params.get('q') ?? '';
  const cursor = params.get('sau') ?? '';
  const selected = params.get('tai-khoan') ?? '';
  const [values, setValues] = useState({ role, status, q: query });
  const { previous, pushCursor, popCursor, clearHistory } = useCursorHistory(
    `accounts:${role}:${status}:${query}`,
    cursor,
  );
  const [creating, setCreating] = useState(false);
  const [roleTarget, setRoleTarget] = useState<Account>();
  const [message, setMessage] = useState('');
  const canManageUsers = hasAdminPermission(props.actor, 'users.manage');
  const canManageRbac = hasAdminPermission(props.actor, 'rbac.manage');
  const focus = useRef('');
  const visibility = useFormFocusVisibility();
  const valid =
    (!role || ['student', 'teacher', 'admin'].includes(role)) &&
    (!status || ['active', 'blocked'].includes(status));

  const { result, reload } = useLoad(`accounts:${role}:${status}:${query}:${cursor}`, (signal) =>
    valid
      ? request<Output<'/api/v1/users'>>(
          listPath('/users', {
            ...(role && { role }),
            ...(status && { status }),
            ...(query && { q: query }),
            ...(cursor && { cursor }),
          }),
          { signal },
        )
      : Promise.resolve(null),
  );

  useEffect(() => {
    setValues({ role, status, q: query });
  }, [role, status, query]);

  useEffect(() => {
    if (!selected && result.state !== 'loading' && focus.current) {
      const target =
        document.getElementById(focus.current) ?? document.getElementById('accounts-list-title');
      target?.focus();
      if (target) keepFocusedControlVisible(target);
      focus.current = '';
    }
  }, [selected, result.state]);

  function choose(id: string) {
    const next = new URLSearchParams(params);
    next.set('tai-khoan', id);
    setParams(next);
  }

  function close() {
    focus.current = 'account-row-' + selected;
    const next = new URLSearchParams(params);
    next.delete('tai-khoan');
    setParams(next);
  }

  function first() {
    const next = new URLSearchParams(params);
    next.delete('sau');
    next.delete('tai-khoan');
    clearHistory();
    focus.current = 'accounts-list-title';
    if (!cursor) reload();
    else setParams(next);
  }

  const hasFilters = Boolean(role || status || query);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Heading
        title="Tài khoản"
        description="Quản lý đăng nhập, vai trò và trạng thái."
        aside={
          canManageUsers ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setMessage('');
                setCreating(true);
              }}
            >
              <IconPlus data-icon="inline-start" />
              <span>Tạo tài khoản</span>
            </Button>
          ) : undefined
        }
      />

      <AdminAccountsSubnav active="accounts" canManageRbac={canManageRbac} />

      {message && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          <IconCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </div>
      )}

      <Card
        aria-labelledby="accounts-list-title"
        className="gap-0 overflow-hidden py-0"
        {...visibility}
      >
        <CardHeader className="flex flex-col gap-3 border-b px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="accounts-list-title"
              tabIndex={-1}
              data-slot="card-title"
              className="text-base leading-none font-semibold text-foreground outline-none"
            >
              Danh sách tài khoản
            </h2>
            {result.state === 'ready' && result.data && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {result.data.items.length} tài khoản
              </span>
            )}
          </div>

          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmedQuery = values.q.trim();
              const next = new URLSearchParams();
              if (values.role) next.set('vai-tro', values.role);
              if (values.status) next.set('trang-thai', values.status);
              if (trimmedQuery) next.set('q', trimmedQuery);
              clearHistory();
              focus.current = 'accounts-list-title';
              if (
                values.role === role &&
                values.status === status &&
                trimmedQuery === query &&
                !cursor
              ) {
                reload();
              } else {
                setParams(next);
              }
            }}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="accounts-search" className="text-xs text-muted-foreground">
                Tìm kiếm
              </Label>
              <div className="relative">
                <IconSearch className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                <Input
                  id="accounts-search"
                  type="search"
                  placeholder="Tên hiển thị hoặc email…"
                  value={values.q}
                  onChange={(event) => setValues({ ...values, q: event.target.value })}
                  className="h-9 pl-8"
                />
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="accounts-role" className="text-xs text-muted-foreground">
                Vai trò
              </Label>
              <AdminSelect
                id="accounts-role"
                value={values.role}
                onChange={(event) => setValues({ ...values, role: event.target.value })}
              >
                <option value="">Tất cả vai trò</option>
                {Object.entries(roles).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </AdminSelect>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="accounts-status" className="text-xs text-muted-foreground">
                Trạng thái tài khoản
              </Label>
              <AdminSelect
                id="accounts-status"
                value={values.status}
                onChange={(event) => setValues({ ...values, status: event.target.value })}
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(accountStates).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </AdminSelect>
            </div>

            <div className="flex items-end gap-2">
              <Button type="submit" variant="outline" size="sm" className="h-9">
                Lọc tài khoản
              </Button>
              {hasFilters && (
                <Button asChild variant="ghost" size="icon-sm" className="h-9 w-9">
                  <Link to="/admin/tai-khoan" aria-label="Xóa bộ lọc">
                    <IconX className="size-4" />
                  </Link>
                </Button>
              )}
            </div>
          </form>
        </CardHeader>

        <CardContent className="p-0">
          {!valid ? (
            <div className="p-6">
              <Empty
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link to="/admin/tai-khoan">Xóa bộ lọc</Link>
                  </Button>
                }
              >
                Bộ lọc trong đường dẫn không hợp lệ. Chọn lại vai trò và trạng thái.
              </Empty>
            </div>
          ) : result.state !== 'ready' ? (
            <div className="flex flex-col items-start gap-3 p-6">
              <LoadState
                {...(result.state === 'error' && {
                  message: result.message,
                  retry: () => {
                    focus.current = 'accounts-list-title';
                    reload();
                  },
                })}
              />
              {cursor && (
                <Button type="button" variant="outline" size="sm" onClick={first}>
                  Về trang đầu
                </Button>
              )}
            </div>
          ) : (
            result.data && (
              <>
                {result.data.items.length ? (
                  <div>
                    <div
                      className={`hidden border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid ${ACCOUNTS_GRID_COLS} md:items-center`}
                    >
                      <span>Tài khoản &amp; Email</span>
                      <span>Vai trò</span>
                      <span>Trạng thái</span>
                      <span className="text-right">Thao tác</span>
                    </div>
                    <ul className="m-0 list-none divide-y divide-border p-0">
                      {result.data.items.map((row) => (
                        <li key={row.id}>
                          <article
                            aria-label={'Tài khoản ' + row.email}
                            className={`account-item grid! grid-cols-1! items-center! gap-3! border-t-0! px-4! py-3.5! ${ACCOUNTS_GRID_COLS}`}
                          >
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium text-foreground">
                                {row.display_name}
                              </div>
                              <p className="truncate text-xs text-muted-foreground">{row.email}</p>
                            </div>
                            <div className="flex min-w-0 flex-wrap gap-1.5">
                              {row.roles.map((r) => (
                                <Badge key={r} variant="outline">
                                  {roles[r]}
                                </Badge>
                              ))}
                              {row.admin_roles?.map((ar) => (
                                <Badge key={ar.id} variant="secondary">
                                  {ar.name}
                                </Badge>
                              ))}
                            </div>
                            <div className="min-w-0">
                              <Badge variant={row.status === 'active' ? 'success' : 'secondary'}>
                                {accountStates[row.status]}
                              </Badge>
                            </div>
                            <div className="flex flex-wrap justify-start gap-1.5 md:flex-col md:items-end xl:flex-row xl:justify-end">
                              {canManageRbac && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setMessage('');
                                    setRoleTarget(row);
                                  }}
                                >
                                  Phân quyền
                                </Button>
                              )}
                              <Button
                                id={'account-row-' + row.id}
                                type="button"
                                variant="outline"
                                size="sm"
                                className="text-link"
                                onClick={() => choose(row.id)}
                              >
                                Xem tài khoản
                              </Button>
                            </div>
                          </article>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="p-6">
                    <Empty>Không có tài khoản phù hợp bộ lọc.</Empty>
                  </div>
                )}

                {(cursor || previous.length > 0 || result.data.next_cursor) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {result.data.items.length} tài khoản trên trang này.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {cursor && (
                        <Button type="button" variant="outline" size="sm" onClick={first}>
                          Về trang đầu
                        </Button>
                      )}
                      {previous.length > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const next = new URLSearchParams(params);
                            const before = popCursor();
                            if (before) next.set('sau', before);
                            else next.delete('sau');
                            focus.current = 'accounts-list-title';
                            setParams(next);
                          }}
                        >
                          Trang trước
                        </Button>
                      )}
                      {result.data.next_cursor && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const next = new URLSearchParams(params);
                            const nextCursor = result.data?.next_cursor ?? '';
                            next.set('sau', nextCursor);
                            pushCursor(nextCursor);
                            focus.current = 'accounts-list-title';
                            setParams(next);
                          }}
                        >
                          Trang sau
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )
          )}
        </CardContent>
      </Card>

      {creating && canManageUsers && (
        <AccountCreate
          actor={props.actor}
          close={() => setCreating(false)}
          saved={(row) => {
            setCreating(false);
            setMessage('Đã tạo tài khoản. Người dùng cần đổi mật khẩu khi đăng nhập.');
            clearHistory();
            setParams({ 'tai-khoan': row.id });
            reload();
          }}
          view={(row) => {
            setCreating(false);
            choose(row.id);
          }}
        />
      )}

      {roleTarget && canManageRbac && (
        <AdminAccountRolesDialog
          account={roleTarget}
          actor={props.actor}
          open
          onClose={() => setRoleTarget(undefined)}
          onSaved={(updated) => {
            setRoleTarget(undefined);
            setMessage('Đã cập nhật vai trò tài khoản.');
            if (updated.id === props.actor.id) props.ownUpdated(updated);
            reload();
          }}
        />
      )}

      {selected && !creating && (
        <AccountDetails key={selected} {...props} id={selected} close={close} changed={reload} />
      )}
    </div>
  );
}
