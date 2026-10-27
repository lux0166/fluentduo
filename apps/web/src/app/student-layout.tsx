import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  ClipboardList,
  Coins,
  House,
  Menu,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useSearchParams } from 'react-router';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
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
import { reviewCourse, reviewStudent } from '@/features/learning/review/review-data';

const base = '/preview/student';
const navigation = [
  { to: base, label: 'Việc học', icon: House },
  { to: `${base}/schedule`, label: 'Lịch học', icon: CalendarDays },
  { to: `${base}/plan`, label: 'Lộ trình', icon: BookOpen },
  { to: `${base}/assignments`, label: 'Bài tập', icon: ClipboardList },
  { to: `${base}/progress`, label: 'Tiến bộ', icon: ChartNoAxesColumnIncreasing },
  { to: `${base}/credits`, label: 'Số buổi', icon: Coins },
];

function StudentNavigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Điều hướng học viên" className="student-navigation">
      {navigation.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === base}
          onClick={onNavigate}
          className={({ isActive }) => cn('student-nav-link', isActive && 'is-active')}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function StudentLayout() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [menuOpen, setMenuOpen] = useState(false);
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
    <div className="student-app">
      <a className="skip-link" href="#student-main">
        Đến nội dung chính
      </a>
      <aside className="student-sidebar">
        <Link to={base} className="student-brand">
          <img src="/brand/fluentduo-logo.svg" alt="FluentDuo" width="168" height="38" />
        </Link>
        <StudentNavigation />
        <div className="sidebar-footer">
          <Separator />
          <div className="flex items-center gap-3">
            <Avatar>
              <AvatarFallback>{reviewStudent.initials}</AvatarFallback>
            </Avatar>
            <div>
              <p className="text-sm font-medium">{reviewStudent.name}</p>
              <p className="text-xs text-muted-foreground">Học viên</p>
            </div>
          </div>
        </div>
      </aside>
      <div className="student-workspace">
        <header className="student-topbar">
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
                <SheetDescription className="sr-only">Điều hướng học viên</SheetDescription>
              </SheetHeader>
              <StudentNavigation onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
          <Link to={base} className="mobile-brand">
            <img src="/brand/fluentduo-symbol.svg" alt="FluentDuo" width="30" height="30" />
          </Link>
          <span className="course-context">{reviewCourse}</span>
          <div className="flex items-center gap-2 sm:gap-4">
            <Badge variant="secondary">Bản thử</Badge>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Thông báo">
                  <Bell />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end">
                <p className="font-medium">Thông báo</p>
                <p className="mt-3 text-sm text-muted-foreground">Chưa có thông báo mới.</p>
              </PopoverContent>
            </Popover>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Tài khoản Minh Anh">
                  <Avatar>
                    <AvatarFallback>MA</AvatarFallback>
                  </Avatar>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end">
                <p className="font-medium">{reviewStudent.name}</p>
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
        <main id="student-main" tabIndex={-1} className="student-main">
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
                <EmptyTitle>Chưa có dữ liệu học tập</EmptyTitle>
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
