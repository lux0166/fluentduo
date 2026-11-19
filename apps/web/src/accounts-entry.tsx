import { useLoad } from './api';
import type { AccountsProps } from './accounts-data';
import { Empty, LoadState } from './ui';
export function AccountsEntry(props: AccountsProps) {
  const { result } = useLoad('accounts-module', () => import('./accounts'));
  if (result.state === 'loading') return <LoadState />;
  if (result.state === 'error')
    return (
      <Empty
        action={
          <button className="button secondary" onClick={() => location.reload()}>
            Tải lại trang
          </button>
        }
      >
        Chưa tải được trang tài khoản. Hãy tải lại trang để thử lại.
      </Empty>
    );
  const View = result.data.Accounts;
  return <View {...props} />;
}
