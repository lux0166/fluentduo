import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { IconArrowDownRight, IconArrowRight, IconMenu2, IconX } from '@tabler/icons-react';
import { Brand } from './ui';
import { MotionSettings } from './motion-settings';
import './landing.css';
import './landing-refresh.css';

const mainAction = 'Đăng ký đánh giá đầu vào';
const navItems = [
  ['#lo-trinh', 'Cách học'],
  ['#cau-hoi', 'Câu hỏi thường gặp'],
] as const;
function LoginLink() {
  return (
    <Link className="lp-button lp-primary" to="/dang-ky">
      {mainAction}
      <IconArrowRight size={19} aria-hidden="true" />
    </Link>
  );
}

export function LandingNavigation() {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  function close() {
    dialog.current?.close();
    setOpen(false);
  }
  function selectAnchor() {
    close();
  }
  return (
    <header className="lp-header">
      <Link to="/" className="lp-brand" aria-label="FluentDuo, trang giới thiệu">
        <Brand />
      </Link>
      <nav className="lp-desktop-nav" aria-label="Điều hướng trang giới thiệu">
        {navItems.map(([href, text]) => (
          <a key={href} href={'/' + href}>
            {text}
          </a>
        ))}
        <Link to="/tro-thanh-giao-vien">Trở thành giáo viên</Link>
      </nav>
      <div className="lp-header-actions">
        <Link className="lp-nav-login" to="/dang-nhap">
          Đăng nhập
          <IconArrowRight size={17} aria-hidden="true" />
        </Link>
        <MotionSettings compact />
      </div>
      <button
        ref={trigger}
        type="button"
        className="lp-menu-button"
        aria-label="Mở menu"
        aria-controls="landing-menu"
        aria-expanded={open}
        onClick={() => {
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        <IconMenu2 size={23} />
      </button>
      <dialog
        ref={dialog}
        id="landing-menu"
        className="lp-menu"
        aria-label="Menu điều hướng"
        onClose={() => {
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="lp-menu-top">
          <Brand />
          <button type="button" className="lp-menu-close" aria-label="Đóng menu" onClick={close}>
            <IconX size={23} />
          </button>
        </div>
        <nav aria-label="Điều hướng mobile">
          {navItems.map(([href, text]) => (
            <a key={href} href={'/' + href} onClick={selectAnchor}>
              {text}
              <IconArrowDownRight size={24} aria-hidden="true" />
            </a>
          ))}
          <Link to="/tro-thanh-giao-vien" onClick={close}>
            Trở thành giáo viên
            <IconArrowRight size={24} aria-hidden="true" />
          </Link>
        </nav>
        <LoginLink />
        <MotionSettings />
      </dialog>
    </header>
  );
}
