import {
  cloneElement,
  isValidElement,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { FocusEvent, InputHTMLAttributes, ReactNode } from 'react';
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowLeft,
  IconArrowRight,
  IconBan,
  IconBooks,
  IconCalendar,
  IconCalendarEvent,
  IconCalendarTime,
  IconChartBar,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCircleCheck,
  IconClipboardText,
  IconEye,
  IconEyeOff,
  IconFileCheck,
  IconHome,
  IconInfoCircle,
  IconLayoutList,
  IconMap2,
  IconSparkles,
  IconUsers,
  IconWallet,
  IconX,
} from '@tabler/icons-react';
import { Link, useLocation } from 'react-router';
import type { Credits, DetailedCredits, Lesson, Role } from './api';
import { copy, roles } from './copy';
import { dateKey, fullDay, shortDay, shiftDay, timeRange } from './dates';
import { isKeyboardInteraction, isMotionReduced, subscribeMotion } from './motion';
import { MotionSettings } from './motion-settings';
import { Alert } from './components/ui/alert';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Skeleton } from './components/ui/skeleton';
import { FieldMetaContext } from './lib/field-meta';
import { cn } from './lib/utils';

const LazyInfoTip = lazy(() =>
  import('./components/ui/info-tip').then((m) => ({ default: m.InfoTip })),
);

export const navigation = {
  student: [
    ['/student', 'Hôm nay', IconHome],
    ['/student/lich-hoc', 'Lịch học', IconCalendar],
    ['/student/lo-trinh', 'Lộ trình', IconMap2],
    ['/student/bai-tap', 'Bài tập', IconClipboardText],
    ['/student/nang-luc', 'Năng lực', IconChartBar],
    ['/student/tu-luyen', 'Tự luyện AI', IconSparkles],
  ],
  teacher: [
    ['/teacher', 'Lịch dạy', IconCalendar],
    ['/teacher/hoc-vien', 'Học viên', IconUsers],
    ['/teacher/bai-tap', 'Bài tập', IconClipboardText],
    ['/teacher/de-thi', 'Đề kiểm tra', IconFileCheck],
    ['/teacher/danh-gia', 'Đánh giá', IconChartBar],
    ['/teacher/gio-ranh', 'Giờ rảnh', IconCalendarTime],
  ],
  admin: [
    ['/admin', 'Tổng quan', IconHome],
    ['/admin/ho-so', 'Hồ sơ học', IconLayoutList],
    ['/admin/khoa-hoc', 'Khóa học', IconBooks],
    ['/admin/thanh-toan', 'Thanh toán', IconWallet],
    ['/admin/dang-ky', 'Hồ sơ đăng ký', IconClipboardText],
    ['/admin/tai-khoan', 'Tài khoản', IconUsers],
  ],
} as const;

export function Brand({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  return (
    <img
      className={cn('brand-logo', compact && 'brand-logo-compact')}
      src={
        '/brand/' +
        (compact ? 'fluentduo-symbol.svg' : dark ? 'fluentduo-logo-dark.svg' : 'fluentduo-logo.svg')
      }
      alt="FluentDuo"
      width={compact ? 32 : 148}
      height={compact ? 32 : 34}
    />
  );
}

export function AccountMenu({
  name,
  role,
  account,
}: {
  name: string;
  role: Role;
  account: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pointerInside = useRef(false);
  const { pathname } = useLocation();
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);
  useEffect(() => {
    function outside(event: PointerEvent) {
      if (ref.current?.open && event.target instanceof Node && !ref.current.contains(event.target))
        ref.current.open = false;
    }
    function resetPointer() {
      pointerInside.current = false;
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('pointerup', resetPointer, true);
    document.addEventListener('pointercancel', resetPointer, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('pointerup', resetPointer, true);
      document.removeEventListener('pointercancel', resetPointer, true);
    };
  }, []);
  return (
    <details
      ref={ref}
      className="account"
      onPointerDown={() => {
        pointerInside.current = true;
      }}
      onBlur={(event) => {
        if (!ref.current?.open) return;
        const next = event.relatedTarget;
        if (next instanceof Node) {
          if (!event.currentTarget.contains(next)) event.currentTarget.open = false;
          return;
        }
        if (!pointerInside.current) {
          queueMicrotask(() => {
            if (ref.current?.open && !ref.current.contains(document.activeElement))
              ref.current.open = false;
          });
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && ref.current?.open) {
          event.preventDefault();
          event.stopPropagation();
          ref.current.open = false;
          ref.current.querySelector('summary')?.focus();
        }
      }}
    >
      <summary aria-label={'Tài khoản ' + name}>
        <span className="account-avatar" aria-hidden="true">
          {name.trim().charAt(0).toUpperCase()}
        </span>
        <span className="account-meta">
          <strong>{name}</strong>
          <span>{roles[role]}</span>
        </span>
      </summary>
      <div className="account-menu">
        {account}
        <MotionSettings />
      </div>
    </details>
  );
}
export function Heading({
  title,
  description,
  hint,
  aside,
}: {
  title: string;
  description?: string | undefined;
  hint?: string | undefined;
  aside?: ReactNode;
}) {
  return (
    <div className="page-heading mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          {hint && (
            <Suspense
              fallback={
                <span className="-my-1.5 inline-flex size-11 shrink-0" aria-hidden="true" />
              }
            >
              <LazyInfoTip label={'Giải thích: ' + title}>{hint}</LazyInfoTip>
            </Suspense>
          )}
        </div>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty flex flex-col items-start gap-3 rounded-xl border border-dashed border-border bg-muted/40 px-5 py-5 text-sm text-muted-foreground">
      <div className="leading-relaxed">{children}</div>
      {action}
    </div>
  );
}

export type NoticeVariant = 'success' | 'warning' | 'info' | 'error';

export function resolveNoticeVariant({
  error,
  variant,
}: {
  error?: boolean | undefined;
  variant?: NoticeVariant | undefined;
}): NoticeVariant {
  if (error) return 'error';
  return variant ?? 'success';
}

export function Notice({
  error,
  variant,
  children,
}: {
  error?: boolean | undefined;
  variant?: NoticeVariant | undefined;
  children: ReactNode;
}) {
  const resolved = resolveNoticeVariant({ error, variant });
  const alertVariant = resolved === 'error' ? 'destructive' : resolved;
  const Icon =
    resolved === 'error'
      ? IconAlertCircle
      : resolved === 'warning'
        ? IconAlertTriangle
        : resolved === 'info'
          ? IconInfoCircle
          : IconCheck;

  return (
    <Alert
      variant={alertVariant}
      role={resolved === 'error' ? 'alert' : 'status'}
      className={cn('my-3', `notice-${resolved}`)}
    >
      <Icon size={18} stroke={1.75} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </Alert>
  );
}

export function PageControls({
  label,
  previous,
  next,
}: {
  label: string;
  previous?: (() => void) | undefined;
  next?: (() => void) | undefined;
}) {
  if (!previous && !next) return null;
  return (
    <nav className="mt-4 flex flex-wrap items-center justify-end gap-2" aria-label={label}>
      {previous && (
        <Button type="button" variant="outline" size="sm" onClick={previous}>
          <IconChevronLeft data-icon="inline-start" stroke={1.75} aria-hidden="true" />
          Trang trước
        </Button>
      )}
      {next && (
        <Button type="button" variant="outline" size="sm" onClick={next}>
          Trang sau
          <IconChevronRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
        </Button>
      )}
    </nav>
  );
}

export function LoadState({ message, retry }: { message?: string; retry?: () => void }) {
  return message ? (
    <div className="load-state my-3 flex flex-col items-start gap-3">
      <Notice error>{message}</Notice>
      {retry && (
        <Button type="button" variant="outline" onClick={retry}>
          Thử lại
        </Button>
      )}
    </div>
  ) : (
    <div className="load-state my-4 flex flex-col gap-3" role="status">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
        <span>Đang tải…</span>
      </div>
      <div className="grid gap-2.5" aria-hidden="true">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-3/4" />
      </div>
    </div>
  );
}

export function PasswordInput({
  show: controlledShow,
  onToggle,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onToggle'> & {
  show?: boolean;
  onToggle?: (next: boolean) => void;
}) {
  const [internalShow, setInternalShow] = useState(false);
  const meta = useContext(FieldMetaContext);
  const visible = controlledShow ?? internalShow;
  return (
    <div className="input-with-icon relative">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        aria-describedby={ariaDescribedBy ?? meta.describedBy}
        aria-invalid={ariaInvalid ?? (meta.invalid ? true : undefined)}
      />
      <button
        type="button"
        className="icon-button inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
        disabled={props.disabled}
        onClick={() => {
          const next = !visible;
          if (onToggle) onToggle(next);
          else setInternalShow(next);
        }}
        aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
      >
        {visible ? (
          <IconEyeOff size={19} stroke={1.75} aria-hidden="true" />
        ) : (
          <IconEye size={19} stroke={1.75} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

export function Field({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  help?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}) {
  const describedBy =
    [help ? id + '-help' : '', error ? id + '-error' : ''].filter(Boolean).join(' ') || undefined;
  const invalid = Boolean(error);
  const child =
    isValidElement<{ 'aria-describedby'?: string; 'aria-invalid'?: boolean }>(children) &&
    typeof children.type === 'string'
      ? cloneElement(children, {
          ...(children.props['aria-describedby'] === undefined && describedBy
            ? { 'aria-describedby': describedBy }
            : {}),
          ...(children.props['aria-invalid'] === undefined && invalid
            ? { 'aria-invalid': true }
            : {}),
        })
      : children;
  return (
    <div className="field grid min-w-0 content-start gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <FieldMetaContext.Provider value={{ describedBy, invalid }}>
        {child}
      </FieldMetaContext.Provider>
      {help && (
        <small id={id + '-help'} className="text-xs leading-relaxed text-muted-foreground">
          {help}
        </small>
      )}
      {error && (
        <small
          className="field-error text-xs font-medium leading-relaxed text-status-danger-fg"
          id={id + '-error'}
          role="alert"
        >
          {error}
        </small>
      )}
    </div>
  );
}

export function keepFocusedControlVisible(target: HTMLElement) {
  const header = document
    .querySelector('.shell-header-modern, .shell-header')
    ?.getBoundingClientRect();
  const dock = document.querySelector('.nav-dock')?.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = Math.max(header?.bottom ?? 0, viewport?.offsetTop ?? 0) + 12;
  const bottom =
    Math.min(
      viewport ? viewport.offsetTop + viewport.height : innerHeight,
      dock && dock.top > innerHeight / 2 ? dock.top : innerHeight,
    ) - 12;
  const bounds = target.getBoundingClientRect();
  if (bounds.top < top || bounds.bottom > bottom)
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
}

export function useFormFocusVisibility() {
  const pointerDown = useRef(false);
  useEffect(() => {
    const reset = () => {
      pointerDown.current = false;
    };
    document.addEventListener('pointerup', reset, true);
    document.addEventListener('pointercancel', reset, true);
    return () => {
      document.removeEventListener('pointerup', reset, true);
      document.removeEventListener('pointercancel', reset, true);
    };
  }, []);
  return {
    onPointerDownCapture: () => {
      pointerDown.current = true;
    },
    onKeyDownCapture: () => {
      pointerDown.current = false;
    },
    onFocusCapture: (event: FocusEvent<HTMLElement>) => {
      if (!pointerDown.current) keepFocusedControlVisible(event.target);
    },
  };
}

export function Modal({
  title,
  close,
  children,
  busy = false,
  initialFocusId,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
  initialFocusId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    const animation =
      dialog &&
      !isKeyboardInteraction() &&
      !previousFocus?.matches(':focus-visible') &&
      !isMotionReduced()
        ? dialog.animate(
            { opacity: [0, 1] },
            {
              duration: parseFloat(
                getComputedStyle(dialog).getPropertyValue('--fd-duration-panel') || '200',
              ),
              easing:
                getComputedStyle(dialog).getPropertyValue('--fd-ease-out').trim() ||
                'cubic-bezier(0.23, 1, 0.32, 1)',
            },
          )
        : undefined;
    const unsubscribe = subscribeMotion(() => {
      if (isMotionReduced()) animation?.cancel();
    });
    if (initialFocusId) {
      const target = document.getElementById(initialFocusId);
      if (target && dialog?.contains(target)) target.focus();
    }
    return () => {
      unsubscribe();
      animation?.cancel();
      dialog?.close();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [initialFocusId]);
  const titleId = useId();
  return (
    <dialog
      ref={ref}
      className="modal m-auto max-h-[calc(100dvh-40px)] w-[min(calc(100%-24px),520px)] overflow-auto rounded-xl border border-border bg-card p-0 text-card-foreground shadow-xl backdrop:bg-foreground/45"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <div className="modal-inner grid gap-4 p-5 sm:p-6">
        <header className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={close}
            disabled={busy}
            aria-label="Đóng"
          >
            <IconX className="size-5" stroke={1.75} aria-hidden="true" />
          </Button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Balance({
  credits,
  detailed,
  action,
}: {
  credits: Credits;
  detailed?: DetailedCredits | undefined;
  action?: ReactNode;
}) {
  const available = detailed ? detailed.available : credits.available;
  const reserved = detailed ? detailed.lesson_reserved : credits.reserved;
  const consumed = detailed ? detailed.consumed : credits.consumed;

  return (
    <Card className="balance justify-between" aria-label="Số buổi học">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
          <IconWallet size={18} stroke={1.75} aria-hidden="true" />
          <span>Số buổi học</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col justify-between gap-4">
        <div className="grid gap-4">
          <dl className="m-0">
            <div className="balance-main flex flex-col-reverse gap-1">
              <dt className="text-xs font-medium text-muted-foreground">{copy.available}</dt>
              <dd className="text-4xl font-bold tracking-tight text-foreground tabular-nums">
                {available}
              </dd>
            </div>
          </dl>
          <dl className="balance-pair m-0 grid grid-cols-2 gap-3 border-t border-border pt-3">
            <div>
              <dt className="text-xs text-muted-foreground">{copy.reserved}</dt>
              <dd className="mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                {reserved}
              </dd>
            </div>
            <div className="border-l border-border pl-3">
              <dt className="text-xs text-muted-foreground">{copy.consumed}</dt>
              <dd className="mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                {consumed}
              </dd>
            </div>
            {detailed && detailed.refund_held > 0 && (
              <div className="border-t border-border pt-2">
                <dt className="text-xs text-muted-foreground">Chờ hoàn tiền</dt>
                <dd className="mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                  {detailed.refund_held}
                </dd>
              </div>
            )}
            {detailed && detailed.refunded > 0 && (
              <div className="border-t border-l border-border pt-2 pl-3">
                <dt className="text-xs text-muted-foreground">Đã hoàn tiền</dt>
                <dd className="mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                  {detailed.refunded}
                </dd>
              </div>
            )}
          </dl>
        </div>
        {action && <div className="flex flex-wrap items-center gap-2 pt-1">{action}</div>}
      </CardContent>
    </Card>
  );
}

import { LessonStatusBadge, lessonStatus } from './status-badges';

export { LessonStatusBadge, lessonStatus };

export type LessonRowStatusTone = 'info' | 'warning' | 'success' | 'destructive' | 'secondary';

export interface LessonRowStatusOverride {
  label: string;
  tone: LessonRowStatusTone;
}

function LessonRowOverrideBadge({ status }: { status: LessonRowStatusOverride }) {
  const Icon =
    status.tone === 'warning' || status.tone === 'destructive'
      ? IconAlertTriangle
      : status.tone === 'success'
        ? IconCircleCheck
        : status.tone === 'secondary'
          ? IconBan
          : IconCalendarEvent;
  return (
    <Badge
      variant={status.tone}
      className={cn(
        'pill',
        (status.tone === 'info' || status.tone === 'success') && 'positive',
        status.tone === 'warning' && 'pending',
      )}
      icon={<Icon size={13} stroke={2} aria-hidden="true" />}
    >
      {status.label}
    </Badge>
  );
}

export function LessonRow({
  lesson,
  name,
  statusOverride,
  children,
}: {
  lesson: Lesson;
  name: string;
  statusOverride?: LessonRowStatusOverride | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="list-row lesson-row flex flex-wrap items-center gap-3 rounded-[10px] border-t border-border p-4 first:border-t-0">
      <div className="date-tile flex size-12 shrink-0 flex-col items-center justify-center rounded-[6px] border border-border bg-muted text-foreground">
        <strong className="text-sm leading-none font-bold tabular-nums">
          {dateKey(lesson.starts_at).slice(8)}
        </strong>
        <span className="mt-0.5 text-[0.6875rem] font-medium text-muted-foreground">
          {shortDay(lesson.starts_at)}
        </span>
      </div>
      <div className="row-copy flex min-w-0 flex-1 flex-col gap-2">
        <strong className="block truncate text-[14px] leading-[16px] font-medium text-foreground">
          {name}
        </strong>
        <span className="block text-[13px] leading-[16px] font-medium text-muted-foreground tabular-nums">
          {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {statusOverride ? (
          <LessonRowOverrideBadge status={statusOverride} />
        ) : (
          <LessonStatusBadge status={lesson.status} />
        )}
        {children}
      </div>
    </div>
  );
}

export function WeekControls({
  start,
  change,
  previousDisabled,
  nextDisabled,
}: {
  start: string;
  change: (day: string) => void;
  previousDisabled?: boolean;
  nextDisabled?: boolean;
}) {
  return (
    <div className="week-controls inline-flex items-center gap-1 rounded-lg border border-border bg-card p-0.5">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => change(shiftDay(start, -7))}
        aria-label="Tuần trước"
        disabled={previousDisabled}
      >
        <IconChevronLeft stroke={1.75} aria-hidden="true" />
      </Button>
      <span className="px-2 text-xs font-semibold text-foreground tabular-nums whitespace-nowrap">
        {shortDay(start)}–{shortDay(shiftDay(start, 6))}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => change(shiftDay(start, 7))}
        aria-label="Tuần sau"
        disabled={nextDisabled}
      >
        <IconChevronRight stroke={1.75} aria-hidden="true" />
      </Button>
    </div>
  );
}

export function TextLink({
  to,
  direction = 'forward',
  children,
}: {
  to: string;
  direction?: 'forward' | 'back';
  children: ReactNode;
}) {
  return (
    <Link
      className="text-link inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      to={to}
    >
      {direction === 'back' && <IconArrowLeft size={16} stroke={1.75} aria-hidden="true" />}
      <span>{children}</span>
      {direction === 'forward' && <IconArrowRight size={16} stroke={1.75} aria-hidden="true" />}
    </Link>
  );
}
