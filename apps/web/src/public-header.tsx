import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { JourneyAssessmentLink } from './landing-journey-links';
import { MotionSettings } from './motion-settings';
import './public-foundation.css';

const navItems = [
  ['#cach-hoc', 'Cách học'],
  ['#lo-trinh', 'Lộ trình'],
  ['#buoi-hoc', 'Buổi học 1 kèm 1'],
  ['#cau-hoi', 'Câu hỏi'],
] as const;

const catalogNavItems = [
  ['/hoc-thu', 'Học thử'],
  ['/khoa-hoc', 'Khóa học'],
  ['/giao-vien', 'Giáo viên'],
] as const;

export function PublicHeader({ navigation }: { navigation?: 'local' | 'home' | undefined }) {
  const { pathname } = useLocation();
  const menu = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);

  function closeMenu() {
    if (menu.current) menu.current.open = false;
  }

  useEffect(() => {
    const desktop = matchMedia('(min-width: 51.001rem)');
    desktop.addEventListener('change', closeMenu);
    return () => desktop.removeEventListener('change', closeMenu);
  }, []);

  return (
    <header
      className="site-header"
      data-enhanced="true"
      data-compact={navigation ? undefined : true}
    >
      <div className="header-inner">
        <Link className="brand-link" to="/" aria-label="FluentDuo, trang giới thiệu">
          <img src="/brand/fluentduo-logo.svg" width={176} height={40} alt="FluentDuo" />
        </Link>
        {navigation && (
          <nav className="desktop-nav" aria-label="Điều hướng trang giới thiệu">
            {navItems.map(([href, label]) => (
              <a key={href} href={navigation === 'local' ? href : '/' + href}>
                {label}
              </a>
            ))}
            {catalogNavItems.map(([to, label]) => (
              <Link
                key={to}
                to={to}
                aria-current={pathname === to || pathname.startsWith(to + '/') ? 'page' : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
        <div className="header-actions">
          {navigation && (
            <Link className="header-cta" to="/dang-nhap">
              Đăng nhập <span aria-hidden="true">→</span>
            </Link>
          )}
          <MotionSettings compact />
        </div>
        {navigation && (
          <details
            className="mobile-menu"
            ref={menu}
            onBlur={(event) => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                closeMenu();
            }}
            onKeyDown={(event) => {
              if (event.defaultPrevented || event.key !== 'Escape' || !menu.current?.open) return;
              event.preventDefault();
              summary.current?.focus();
              closeMenu();
            }}
          >
            <summary ref={summary}>
              <span className="menu-icon" aria-hidden="true"></span>Menu
            </summary>
            <nav aria-label="Điều hướng trên điện thoại">
              {navItems.map(([href, label]) => (
                <a key={href} href={navigation === 'local' ? href : '/' + href} onClick={closeMenu}>
                  {label}
                </a>
              ))}
              {catalogNavItems.map(([to, label]) => (
                <Link key={to} to={to} onClick={closeMenu}>
                  {label}
                </Link>
              ))}
              <Link to="/dang-nhap" onClick={closeMenu}>
                Đăng nhập
              </Link>
              <Link to="/tro-thanh-giao-vien" onClick={closeMenu}>
                Trở thành giáo viên
              </Link>
              <JourneyAssessmentLink onClick={closeMenu} />
              <MotionSettings />
            </nav>
          </details>
        )}
      </div>
    </header>
  );
}
