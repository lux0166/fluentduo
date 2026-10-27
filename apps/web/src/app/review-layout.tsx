import { useEffect, useRef, useState } from 'react';
import { Bell, ChevronRight, Menu, X } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useSearchParams } from 'react-router';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { reviewWorkspaces } from '@/app/review-workspaces';
import type { ReviewWorkspace, ReviewWorkspaceKind } from '@/app/review-workspaces';

function ReviewNavigation({
  workspace,
  onNavigate,
}: {
  workspace: ReviewWorkspace;
  onNavigate?: () => void;
}) {
  return (
    <nav
      aria-label={`Điều hướng ${workspace.label.toLocaleLowerCase('vi')}`}
      className="review-navigation"
    >
      {workspace.navigation.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === workspace.root}
          onClick={onNavigate}
          className={({ isActive }) => cn('review-nav-link', isActive && 'is-active')}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function ReviewLayout({
  workspaceKind = 'student',
}: {
  workspaceKind?: ReviewWorkspaceKind;
}) {
  const workspace = reviewWorkspaces[workspaceKind];
  const base = workspace.root;
  const navigation = workspace.navigation;
  const previewUser = workspace.user;
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
  const [previewMenuOpen, setPreviewMenuOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousPath = useRef(location.pathname);
  const title =
    [...navigation]
      .reverse()
      .find((item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`))
      ?.label ?? 'Việc học';
  const state = params.get('state');

  useEffect(() => {
    document.title = `${title} · FluentDuo`;
    if (previousPath.current !== location.pathname) heading.current?.focus();
    previousPath.current = location.pathname;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname, title]);

  return (
    <div className="review-app">
      <a className="skip-link" href="#review-main">
        Đến nội dung chính
      </a>
      <aside className="review-sidebar">
        <Link to={base} className="review-brand">
          <img src="/brand/fluentduo-logo.svg" alt="FluentDuo" width="168" height="38" />
        </Link>
        <ReviewNavigation workspace={workspace} />
        <div className="sidebar-footer">
          <Separator />
          <div className="flex items-center gap-3">
            <Avatar>
              <AvatarFallback>{previewUser.initials}</AvatarFallback>
            </Avatar>
            <div>
              <p className="text-sm font-medium">{previewUser.name}</p>
              <p className="text-xs text-muted-foreground">{workspace.label}</p>
            </div>
          </div>
        </div>
      </aside>
      <div className="review-workspace">
        <header className="review-topbar">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="mobile-menu-button"
                aria-label="Mở điều hướng"
              >
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>
                  <img src="/brand/fluentduo-logo.svg" alt="FluentDuo" width="152" height="35" />
                </SheetTitle>
                <SheetDescription className="sr-only">
                  Điều hướng {workspace.label.toLocaleLowerCase('vi')}
                </SheetDescription>
              </SheetHeader>
              <ReviewNavigation workspace={workspace} onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
          <Link to={base} className="mobile-brand">
            <img src="/brand/fluentduo-symbol.svg" alt="FluentDuo" width="30" height="30" />
          </Link>
          <span className="course-context">{workspace.context}</span>
          <div className="flex items-center gap-2 sm:gap-4">
            <Popover open={previewMenuOpen} onOpenChange={setPreviewMenuOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  aria-label="Chọn bản thử"
                >
                  Bản thử
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" aria-label="Chọn bản thử">
                <p className="text-sm font-medium">Xem giao diện</p>
                <nav aria-label="Các bản thử" className="mt-3 flex flex-col gap-1">
                  {Object.values(reviewWorkspaces).map((item) => (
                    <Link
                      key={item.root}
                      to={item.root}
                      onClick={() => setPreviewMenuOpen(false)}
                      className="review-nav-link"
                    >
                      {item.label}
                    </Link>
                  ))}
                </nav>
              </PopoverContent>
            </Popover>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Thông báo">
                  <Bell />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" aria-label="Thông báo">
                <p className="font-medium">Thông báo</p>
                <p className="mt-3 text-sm text-muted-foreground">Chưa có thông báo mới.</p>
              </PopoverContent>
            </Popover>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`Tài khoản ${previewUser.name}`}>
                  <Avatar>
                    <AvatarFallback>{previewUser.initials}</AvatarFallback>
                  </Avatar>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" aria-label={`Tài khoản ${previewUser.name}`}>
                <p className="font-medium">{previewUser.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Dữ liệu mẫu để duyệt giao diện.
                </p>
                <Separator className="my-3" />
                <Link to="/components" className="text-sm underline underline-offset-4">
                  Bộ thành phần
                </Link>
              </PopoverContent>
            </Popover>
          </div>
        </header>
        <main id="review-main" tabIndex={-1} className="review-main">
          <div className="page-heading">
            <h1 ref={heading} tabIndex={-1}>
              {title}
            </h1>
            <span className="text-sm text-muted-foreground">26 tháng 10, 2026</span>
          </div>
          {state === 'error' ? (
            <Alert variant="destructive">
              <X aria-hidden="true" />
              <AlertTitle>Không tải được dữ liệu.</AlertTitle>
              <Button
                variant="outline"
                className="mt-3 justify-self-start"
                onClick={() => {
                  const next = new URLSearchParams(params);
                  next.delete('state');
                  setParams(next);
                }}
              >
                Thử lại
              </Button>
            </Alert>
          ) : state === 'empty' ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>Chưa có dữ liệu</EmptyTitle>
              </EmptyHeader>
              <Button variant="outline" onClick={() => setParams({})}>
                Xem dữ liệu mẫu
                <ChevronRight data-icon="inline-end" />
              </Button>
            </Empty>
          ) : state === 'loading' ? (
            <div
              aria-busy="true"
              role="group"
              aria-label="Đang tải"
              className="flex flex-col gap-5"
            >
              <Skeleton className="h-64 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
    </div>
  );
}
