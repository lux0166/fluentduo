import {
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import type { FocusEvent, InputHTMLAttributes, ReactNode } from 'react';
import {
  IconArrowLeft,
  IconArrowRight,
  IconCalendar,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClipboardText,
  IconEye,
  IconEyeOff,
  IconHome,
  IconLayoutList,
  IconMap2,
  IconWallet,
  IconX,
  IconBooks,
  IconChartBar,
  IconCalendarTime,
  IconBell,
  IconSparkles,
  IconUsers,
} from '@tabler/icons-react';
import { Link, NavLink, useLocation } from 'react-router';
import type { Credits, DetailedCredits, Lesson, Role } from './api';
import { copy, roles } from './copy';
import { dateKey, fullDay, shortDay, shiftDay, timeRange } from './dates';
import { isKeyboardInteraction, isMotionReduced, subscribeMotion } from './motion';
import { MotionSettings } from './motion-settings';
import { TeacherShell } from './teacher-shell';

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
    ['/teacher/hoc-vien', 'Học viên', IconLayoutList],
    ['/teacher/bai-tap', 'Bài tập', IconClipboardText],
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
      className={'brand-logo' + (compact ? ' brand-logo-compact' : '')}
      src={
        '/brand/' +
        (compact ? 'fluentduo-symbol.svg' : dark ? 'fluentduo-logo-dark.svg' : 'fluentduo-logo.svg')
      }
      alt="FluentDuo"
      width={compact ? 32 : 176}
      height={compact ? 32 : 40}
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

export function Shell({
  role,
  userId,
  name,
  unreadCount = 0,
  account,
  children,
}: {
  role: Role;
  userId?: string | undefined;
  name: string;
  unreadCount?: number | undefined;
  account: ReactNode;
  children: ReactNode;
}) {
  const { pathname, search } = useLocation();
  if (role === 'teacher') {
    return (
      <TeacherShell userId={userId ?? ''} name={name} unreadCount={unreadCount} account={account}>
        {children}
      </TeacherShell>
    );
  }
  const legacyFile =
    role === 'admin' && pathname === '/admin' && new URLSearchParams(search).has('ho-so');
  return (
    <>
      <a className="skip-link" href="#main">
        Đến nội dung chính
      </a>
      <header className="shell-header" data-role={role}>
        <Link className="brand-link" to={'/' + role} aria-label="FluentDuo">
          <Brand />
        </Link>
        <nav className="nav-dock" data-role={role} aria-label="Điều hướng chính">
          {navigation[role].map(([to, title, Icon]) => {
            const grouped =
              (to === '/student/lo-trinh' &&
                ['/student/tien-bo', '/student/lich-su-hoc'].includes(pathname)) ||
              (to === '/admin/ho-so' &&
                ([
                  '/admin/tien-bo',
                  '/admin/lich-su',
                  '/admin/ho-so-moi',
                  '/admin/danh-gia',
                  '/admin/lo-trinh',
                  '/admin/bai-tap',
                  '/admin/thang-danh-gia',
                ].includes(pathname) ||
                  pathname.startsWith('/admin/bai-tap/') ||
                  (pathname === '/admin' && new URLSearchParams(search).has('ho-so'))));
            const content = (
              <>
                <Icon size={19} stroke={1.75} aria-hidden="true" />
                <span>{title}</span>
              </>
            );
            if (to === '/admin' && legacyFile)
              return (
                <Link key={to} to={to}>
                  {content}
                </Link>
              );
            return grouped ? (
              <Link key={to} to={to} aria-current="page">
                {content}
              </Link>
            ) : (
              <NavLink key={to} to={to} end={to === '/' + role}>
                {content}
              </NavLink>
            );
          })}
        </nav>
        <div className="shell-actions">
          <NavLink
            className="icon-button notification-link"
            to={'/' + role + '/thong-bao'}
            aria-label="Thông báo"
            aria-describedby={unreadCount ? 'unread-notification-count' : undefined}
          >
            <IconBell size={21} stroke={1.75} aria-hidden="true" />
            {unreadCount > 0 && (
              <>
                <span className="notification-count" aria-hidden="true">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
                <span className="notification-count-description" id="unread-notification-count">
                  {unreadCount} thông báo chưa đọc
                </span>
              </>
            )}
          </NavLink>
          <AccountMenu name={name} role={role} account={account} />
        </div>
      </header>
      <main className="shell-main" id="main" tabIndex={-1}>
        {children}
      </main>
    </>
  );
}

export function Heading({
  title,
  description,
  aside,
}: {
  title: string;
  description?: string | undefined;
  aside?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {aside}
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Notice({ error, children }: { error?: boolean; children: ReactNode }) {
  return (
    <p
      className={'notice' + (error ? ' notice-error' : ' notice-success')}
      role={error ? 'alert' : 'status'}
    >
      {!error && <IconCheck size={19} aria-hidden="true" />}
      {children}
    </p>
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
    <nav className="form-actions" aria-label={label}>
      {previous && (
        <button type="button" className="button secondary" onClick={previous}>
          Trang trước
        </button>
      )}
      {next && (
        <button type="button" className="button secondary" onClick={next}>
          Trang sau
        </button>
      )}
    </nav>
  );
}

export function LoadState({ message, retry }: { message?: string; retry?: () => void }) {
  return message ? (
    <div className="load-state">
      <Notice error>{message}</Notice>
      <button className="button secondary" onClick={retry}>
        Thử lại
      </button>
    </div>
  ) : (
    <div className="load-state" role="status">
      <span className="loading-dot" aria-hidden="true" />
      Đang tải…
    </div>
  );
}

const FieldMetaContext = createContext<{
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
}>({});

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
    <div className="input-with-icon">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        aria-describedby={ariaDescribedBy ?? meta.describedBy}
        aria-invalid={ariaInvalid ?? (meta.invalid ? true : undefined)}
      />
      <button
        type="button"
        className="icon-button"
        disabled={props.disabled}
        onClick={() => {
          const next = !visible;
          if (onToggle) onToggle(next);
          else setInternalShow(next);
        }}
        aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
      >
        {visible ? (
          <IconEyeOff size={20} aria-hidden="true" />
        ) : (
          <IconEye size={20} aria-hidden="true" />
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
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <FieldMetaContext.Provider value={{ describedBy, invalid }}>
        {child}
      </FieldMetaContext.Provider>
      {help && <small id={id + '-help'}>{help}</small>}
      {error && (
        <small className="field-error" id={id + '-error'} role="alert">
          {error}
        </small>
      )}
    </div>
  );
}

export function keepFocusedControlVisible(target: HTMLElement) {
  const header = document.querySelector('.shell-header')?.getBoundingClientRect();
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
                getComputedStyle(dialog).getPropertyValue('--fd-duration-panel'),
              ),
              easing: getComputedStyle(dialog).getPropertyValue('--fd-ease-out').trim(),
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
      className="modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <div className="modal-inner">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="icon-button"
            onClick={close}
            disabled={busy}
            aria-label="Đóng"
          >
            <IconX size={22} />
          </button>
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
  return (
    <section className="panel balance" aria-label="Số buổi học">
      <div className="panel-kicker">
        <IconWallet size={19} aria-hidden="true" /> Số buổi học
      </div>
      <dl>
        <div className="balance-main">
          <dt>{copy.available}</dt>
          <dd>{detailed ? detailed.available : credits.available}</dd>
        </div>
        <div className="balance-pair">
          <div>
            <dt>{copy.reserved}</dt>
            <dd>{detailed ? detailed.lesson_reserved : credits.reserved}</dd>
          </div>
          <div>
            <dt>{copy.consumed}</dt>
            <dd>{detailed ? detailed.consumed : credits.consumed}</dd>
          </div>
          {detailed && detailed.refund_held > 0 && (
            <div>
              <dt>Chờ hoàn tiền</dt>
              <dd>{detailed.refund_held}</dd>
            </div>
          )}
          {detailed && detailed.refunded > 0 && (
            <div>
              <dt>Đã hoàn tiền</dt>
              <dd>{detailed.refunded}</dd>
            </div>
          )}
        </div>
      </dl>
      {action}
    </section>
  );
}

export const lessonStatus: Record<Lesson['status'], string> = {
  scheduled: 'Đã đặt',
  completed: 'Đã hoàn thành',
  no_show: 'Vắng mặt',
  cancelled: 'Đã hủy',
};

export function LessonRow({
  lesson,
  name,
  children,
}: {
  lesson: Lesson;
  name: string;
  children?: ReactNode;
}) {
  return (
    <div className="list-row lesson-row">
      <div className="date-tile">
        <strong>{dateKey(lesson.starts_at).slice(8)}</strong>
        <span>{shortDay(lesson.starts_at)}</span>
      </div>
      <div className="row-copy">
        <strong>{name}</strong>
        <span>
          {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)}
        </span>
      </div>
      <span className={'pill ' + (lesson.status === 'scheduled' ? 'positive' : '')}>
        {lessonStatus[lesson.status]}
      </span>
      {children}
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
    <div className="week-controls">
      <button
        className="icon-button"
        onClick={() => change(shiftDay(start, -7))}
        aria-label="Tuần trước"
        disabled={previousDisabled}
      >
        <IconChevronLeft size={20} />
      </button>
      <span>
        {shortDay(start)}–{shortDay(shiftDay(start, 6))}
      </span>
      <button
        className="icon-button"
        onClick={() => change(shiftDay(start, 7))}
        aria-label="Tuần sau"
        disabled={nextDisabled}
      >
        <IconChevronRight size={20} />
      </button>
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
    <Link className="text-link" to={to}>
      {direction === 'back' && <IconArrowLeft size={18} aria-hidden="true" />}
      {children}
      {direction === 'forward' && <IconArrowRight size={18} aria-hidden="true" />}
    </Link>
  );
}
