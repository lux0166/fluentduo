import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconBan, IconCircleCheck, IconFilter, IconPlus } from '@tabler/icons-react';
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
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { NativeSelect } from './components/ui/native-select';
import {
  Empty,
  Field,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  Modal,
  Notice,
  useFormFocusVisibility,
} from './ui';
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
      <h3 ref={title} tabIndex={-1} id="account-details-title" className="text-base font-semibold">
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
          {actor.id === row.id && (
            <p className="text-xs text-muted-foreground">Đây là tài khoản bạn đang dùng.</p>
          )}
          <p className="text-xs text-muted-foreground">
            Vai trò được gán khi tạo tài khoản. Hiện chưa thể thay đổi vai trò tại đây.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {(['name', 'status', 'reset'] as const).map((action) => (
              <Button
                key={action}
                id={'account-' + action + '-trigger'}
                type="button"
                variant="outline"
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
    cursor = params.get('sau') ?? '',
    selected = params.get('tai-khoan') ?? '';
  const [values, setValues] = useState({ role, status });
  const { previous, pushCursor, popCursor, clearHistory } = useCursorHistory(
    `accounts:${role}:${status}`,
    cursor,
  );
  const [creating, setCreating] = useState(false),
    [message, setMessage] = useState('');
  const focus = useRef('');
  const visibility = useFormFocusVisibility();
  const valid =
    (!role || ['student', 'teacher', 'admin'].includes(role)) &&
    (!status || ['active', 'blocked'].includes(status));
  const { result, reload } = useLoad('accounts:' + role + ':' + status + ':' + cursor, (signal) =>
    valid
      ? request<Output<'/api/v1/users'>>(
          listPath('/users', {
            ...(role && { role }),
            ...(status && { status }),
            ...(cursor && { cursor }),
          }),
          { signal },
        )
      : Promise.resolve(null),
  );
  useEffect(() => {
    setValues({ role, status });
  }, [role, status]);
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

  return (
    <>
      <Heading
        title="Tài khoản"
        aside={
          <Button
            type="button"
            onClick={() => {
              setMessage('');
              setCreating(true);
            }}
          >
            <IconPlus data-icon="inline-start" stroke={2} aria-hidden="true" />
            Tạo tài khoản
          </Button>
        }
      />
      {message && <Notice>{message}</Notice>}
      <Card aria-labelledby="accounts-list-title" {...visibility}>
        <CardHeader>
          <CardTitle id="accounts-list-title" tabIndex={-1}>
            Danh sách tài khoản
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form
            className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              const next = new URLSearchParams();
              if (values.role) next.set('vai-tro', values.role);
              if (values.status) next.set('trang-thai', values.status);
              clearHistory();
              focus.current = 'accounts-list-title';
              if (values.role === role && values.status === status && !cursor) reload();
              else setParams(next);
            }}
          >
            <Field id="accounts-role" label="Vai trò">
              <NativeSelect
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
              </NativeSelect>
            </Field>
            <Field id="accounts-status" label="Trạng thái tài khoản">
              <NativeSelect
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
              </NativeSelect>
            </Field>
            <Button variant="outline" type="submit">
              <IconFilter data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              Lọc tài khoản
            </Button>
          </form>

          {!valid ? (
            <Empty
              action={
                <Button variant="outline" asChild>
                  <Link to="/admin/tai-khoan">Xóa bộ lọc</Link>
                </Button>
              }
            >
              Bộ lọc trong đường dẫn không hợp lệ. Chọn lại vai trò và trạng thái.
            </Empty>
          ) : result.state !== 'ready' ? (
            <div className="flex flex-col gap-2">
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
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={first}
                >
                  Về trang đầu
                </Button>
              )}
            </div>
          ) : (
            result.data && (
              <>
                {result.data.items.length ? (
                  <ul className="m-0 list-none divide-y divide-border p-0">
                    {result.data.items.map((row) => (
                      <li key={row.id}>
                        <article
                          className="account-item grid grid-cols-1 items-center gap-2 py-3.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto_auto] sm:gap-4"
                          aria-label={'Tài khoản ' + row.email}
                        >
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold text-foreground">
                              {row.display_name}
                            </h3>
                            <p className="truncate text-xs text-muted-foreground">{row.email}</p>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {row.roles.map((r) => (
                              <Badge key={r} variant="outline">
                                {roles[r]}
                              </Badge>
                            ))}
                          </div>
                          <Badge
                            variant={row.status === 'active' ? 'success' : 'secondary'}
                            className={cn('pill w-fit', row.status === 'active' && 'positive')}
                            icon={
                              row.status === 'active' ? (
                                <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
                              ) : (
                                <IconBan size={13} stroke={2} aria-hidden="true" />
                              )
                            }
                          >
                            {accountStates[row.status]}
                          </Badge>
                          <Button
                            id={'account-row-' + row.id}
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-link justify-self-start sm:justify-self-end"
                            onClick={() => choose(row.id)}
                          >
                            Xem tài khoản
                          </Button>
                        </article>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>
                    Không có tài khoản theo bộ lọc đã chọn. Hãy chọn vai trò hoặc trạng thái khác.
                  </Empty>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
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
    </>
  );
}
