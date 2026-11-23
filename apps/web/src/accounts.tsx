import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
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
        description="Quản lý thông tin đăng nhập, vai trò đã cấp và trạng thái tài khoản."
        aside={
          <button
            className="button primary"
            onClick={() => {
              setMessage('');
              setCreating(true);
            }}
          >
            Tạo tài khoản
          </button>
        }
      />
      {message && <Notice>{message}</Notice>}
      <section
        className="panel accounts-panel"
        aria-labelledby="accounts-list-title"
        {...visibility}
      >
        <h2 id="accounts-list-title" tabIndex={-1}>
          Danh sách tài khoản
        </h2>
        <form
          className="accounts-filters"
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
            <select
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
            </select>
          </Field>
          <Field id="accounts-status" label="Trạng thái tài khoản">
            <select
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
            </select>
          </Field>
          <button className="button secondary">Lọc tài khoản</button>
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
              <button className="button secondary" onClick={first}>
                Về trang đầu
              </button>
            )}
          </>
        ) : (
          result.data && (
            <>
              {result.data.items.length ? (
                <ul className="accounts-list">
                  {result.data.items.map((row) => (
                    <li key={row.id}>
                      <article className="account-item" aria-label={'Tài khoản ' + row.email}>
                        <div>
                          <h3>{row.display_name}</h3>
                          <p className="muted">{row.email}</p>
                        </div>
                        <p>{row.roles.map((role) => roles[role]).join(', ')}</p>
                        <span className={'pill ' + (row.status === 'active' ? 'positive' : '')}>
                          {accountStates[row.status]}
                        </span>
                        <button
                          id={'account-row-' + row.id}
                          type="button"
                          className="text-link"
                          onClick={() => choose(row.id)}
                        >
                          Xem tài khoản
                        </button>
                      </article>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>
                  Không có tài khoản theo bộ lọc đã chọn. Hãy chọn vai trò hoặc trạng thái khác.
                </Empty>
              )}
              <div className="accounts-pagination">
                <p className="muted">{result.data.items.length} tài khoản trên trang này.</p>
                <div className="form-actions">
                  {cursor && (
                    <button className="button secondary" onClick={first}>
                      Về trang đầu
                    </button>
                  )}
                  {previous.length > 0 && (
                    <button
                      className="button secondary"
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
                    </button>
                  )}
                  {result.data.next_cursor && (
                    <button
                      className="button secondary"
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
                    </button>
                  )}
                </div>
              </div>
            </>
          )
        )}
      </section>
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
