import { Link } from 'react-router';
import { IconShieldLock } from '@tabler/icons-react';
import type { User } from '../api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { firstAllowedAdminPath } from './admin-permissions';

/** Standard access-denied view for admin routes blocked by missing RBAC permissions. */
export function AdminForbiddenPage({ user }: { user: User }) {
  const fallbackPath = firstAllowedAdminPath(user);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card role="alert" aria-label="Không đủ quyền truy cập" className="py-2">
        <CardContent className="px-4 sm:px-6">
          <Empty className="border border-dashed border-border py-10 md:py-14">
            <EmptyHeader>
              <EmptyMedia
                variant="icon"
                className="size-12 rounded-xl bg-muted text-muted-foreground"
              >
                <IconShieldLock className="size-6" aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-lg font-semibold text-foreground">
                Không đủ quyền truy cập
              </EmptyTitle>
              <EmptyDescription>
                Tài khoản của bạn chưa được cấp quyền xem hoặc thao tác phân hệ này.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild size="sm">
                <Link to={fallbackPath}>Về trang được phép</Link>
              </Button>
            </EmptyContent>
          </Empty>
        </CardContent>
      </Card>
    </div>
  );
}
