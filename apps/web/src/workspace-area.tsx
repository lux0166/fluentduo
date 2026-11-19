import { useLoad } from './api';
import type { Role, User } from './api';
import type { AccountsProps } from './accounts-data';
import { Empty, LoadState } from './ui';

type Props = { role: Role; user: User } & Pick<AccountsProps, 'ownUpdated' | 'revoked'>;

async function loadArea(role: Role) {
  if (role === 'student') {
    const { StudentArea } = await import('./student');
    return { View: ({ user }: Props) => <StudentArea user={user} /> };
  }
  if (role === 'teacher') {
    const { TeacherArea } = await import('./teacher');
    return { View: ({ user }: Props) => <TeacherArea user={user} /> };
  }
  const { AdminArea } = await import('./admin');
  return {
    View: ({ user, ownUpdated, revoked }: Props) => (
      <AdminArea actor={user} ownUpdated={ownUpdated} revoked={revoked} />
    ),
  };
}

export function WorkspaceArea(props: Props) {
  const { result } = useLoad('workspace:' + props.role, () => loadArea(props.role));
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
        Chưa tải được nội dung. Hãy tải lại trang để tiếp tục.
      </Empty>
    );
  const View = result.data.View;
  return <View {...props} />;
}
