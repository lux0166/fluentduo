import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { accountStates, readAccount } from './accounts-data';
import type { Account, AccountsProps } from './accounts-data';
import { roles } from './copy';
import { useCursorHistory } from './cursor-history';
import { AccountSummary } from './account-summary';
import { AccountEdit } from './account-edit';
import { AccountReset } from './account-reset';
import { AccountCreate } from './account-create';
import {
  Empty,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  Modal,
  Notice,
  useFormFocusVisibility,
} from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import './accounts.css';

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
  const [message, setMessage] = useState('');
  const returnId = useRef(''),
    title = useRef<HTMLHeadingElement>(null),
    returnFocus = useRef(false);
  const row = latest ?? (result.state === 'ready' ? result.data : undefined);
  useEffect(() => {
    if (returnFocus.current && result.state !== 'loading') {
      title.current?.focus();
      if (title.current) keepFocusedControlVisible(title.current);
      returnFocus.current = false;
    }
  }, [result.state]);
  function current(row: Account) {
    setLatest(row);
    changed();
    if (row.id === actor.id && row.status === 'active') ownUpdated(row);
  }
  function finished(row: Account) {
    if (row.id === actor.id && row.status === 'blocked') {
      revoked('blocked');
      return;
    }
    current(row);
    setOperation(undefined);
    setMessage(
      operation === 'name'
        ? 'Đã cập nhật tên hiển thị.'
        : row.status === 'blocked'
          ? 'Đã khóa tài khoản. Các phiên đăng nhập cũ đã kết thúc.'
          : 'Đã mở khóa tài khoản. Người dùng có thể đăng nhập lại bằng mật khẩu hiện có.',
    );
  }
  if (row && operation === 'reset')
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
  if (row && (operation === 'name' || operation === 'status'))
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
  return (
    <Modal
      title="Thông tin tài khoản"
      close={close}
      {...(returnId.current && { initialFocusId: returnId.current })}
    >
      {message && <Notice>{message}</Notice>}
      <h3 ref={title} tabIndex={-1} id="account-details-title">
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
        <>
          <AccountSummary row={row} />
          {actor.id === row.id && <p className="muted">Đây là tài khoản bạn đang dùng.</p>}
          <p className="muted">
            Vai trò được gán khi tạo tài khoản. Hiện chưa thể thay đổi vai trò tại đây.
          </p>
          <div className="form-actions">
            {(['name', 'status', 'reset'] as const).map((action) => (
              <button
                key={action}
                id={'account-' + action + '-trigger'}
                className="button secondary"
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
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

export function Accounts(props: AccountsProps) {
  const [params, setParams] = useSearchParams();
  const role = params.get('vai-tro') ?? '',
    status = params.get('trang-thai') ?? '',
    query = params.get('q') ?? '',
    cursor = params.get('sau') ?? '',
    selected = params.get('tai-khoan') ?? '';
  const [values, setValues] = useState({ role, status, q: query });
  const { previous, pushCursor, popCursor, clearHistory } = useCursorHistory(
    `accounts:${role}:${status}:${query}`,
    cursor,
  );
  const [creating, setCreating] = useState(false),
    [message, setMessage] = useState('');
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
    <div className="flex flex-col gap-5">
      <Heading
        title="Tài khoản"
        description="Quản lý thông tin đăng nhập, vai trò đã cấp và trạng thái tài khoản."
        aside={
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              setMessage('');
              setCreating(true);
            }}
          >
            <IconPlus className="size-4" data-icon="inline-start" />
            <span>Tạo tài khoản</span>
          </Button>
        }
      />
      {message && <Notice>{message}</Notice>}
      <Card
        aria-labelledby="accounts-list-title"
        className="gap-4 py-4 shadow-none"
        {...visibility}
      >
        <CardHeader className="px-4 pb-0">
          <CardTitle id="accounts-list-title" tabIndex={-1} className="text-base font-semibold">
            Danh sách tài khoản
          </CardTitle>
        </CardHeader>

        <CardContent className="flex flex-col gap-4 px-4">
          <form
            className="grid gap-3 rounded-lg border border-border bg-background/50 p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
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
            <div className="flex flex-col gap-1">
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

            <div className="flex flex-col gap-1">
              <Label htmlFor="accounts-role" className="text-xs text-muted-foreground">
                Vai trò
              </Label>
              <select
                id="accounts-role"
                value={values.role}
                onChange={(event) => setValues({ ...values, role: event.target.value })}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Tất cả vai trò</option>
                {Object.entries(roles).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="accounts-status" className="text-xs text-muted-foreground">
                Trạng thái tài khoản
              </Label>
              <select
                id="accounts-status"
                value={values.status}
                onChange={(event) => setValues({ ...values, status: event.target.value })}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(accountStates).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end gap-2">
              <Button type="submit" variant="outline" size="sm" className="h-9">
                Lọc tài khoản
              </Button>
              {hasFilters && (
                <Button asChild type="button" variant="ghost" size="sm" className="h-9 px-2">
                  <Link to="/admin/tai-khoan" aria-label="Xóa bộ lọc">
                    <IconX className="size-4" />
                  </Link>
                </Button>
              )}
            </div>
          </form>

          {!valid ? (
            <Empty
              action={
                <Link className="button secondary" to="/admin/tai-khoan">
                  Xóa bộ lọc
                </Link>
              }
            >
              Bộ lọc trong đường dẫn không hợp lệ. Chọn lại vai trò và trạng thái.
            </Empty>
          ) : result.state !== 'ready' ? (
            <>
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
            </>
          ) : (
            result.data && (
              <>
                {result.data.items.length ? (
                  <div className="overflow-hidden rounded-lg border border-border">
                    <div className="hidden md:grid md:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_auto_auto] md:items-center md:gap-4 border-b border-border bg-muted/50 px-4 py-2.5 text-xs font-medium text-muted-foreground">
                      <span>Tài khoản</span>
                      <span>Vai trò</span>
                      <span>Trạng thái</span>
                      <span className="text-right">Thao tác</span>
                    </div>
                    <ul className="m-0 list-none divide-y divide-border p-0">
                      {result.data.items.map((row) => (
                        <li key={row.id}>
                          <article
                            aria-label={'Tài khoản ' + row.email}
                            className="grid items-center gap-3 px-4 py-3 md:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_auto_auto] md:gap-4"
                          >
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-semibold text-foreground">
                                {row.display_name}
                              </h3>
                              <p className="truncate text-xs text-muted-foreground">{row.email}</p>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {row.roles.map((r) => roles[r]).join(', ')}
                            </p>
                            <div>
                              <Badge variant={row.status === 'active' ? 'default' : 'secondary'}>
                                {accountStates[row.status]}
                              </Badge>
                            </div>
                            <div className="flex justify-end">
                              <Button
                                id={'account-row-' + row.id}
                                type="button"
                                variant="outline"
                                size="sm"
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
                  <Empty>
                    Không có tài khoản theo bộ lọc đã chọn. Hãy chọn vai trò hoặc trạng thái khác.
                  </Empty>
                )}
                {(cursor || previous.length > 0 || result.data.next_cursor) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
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
                            const next = new URLSearchParams(params),
                              before = popCursor();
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
      {creating && (
        <AccountCreate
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
      {selected && !creating && (
        <AccountDetails key={selected} {...props} id={selected} close={close} changed={reload} />
      )}
    </div>
  );
}
