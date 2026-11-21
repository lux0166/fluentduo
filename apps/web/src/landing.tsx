import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconArrowDownRight,
  IconArrowRight,
  IconChevronDown,
  IconClock,
  IconMenu2,
  IconX,
} from '@tabler/icons-react';
import { Brand } from './ui';
import { LearningRoadmap } from './learning-roadmap';
import { MotionSettings } from './motion-settings';
import { useLandingMotion } from './landing-motion';
import './landing.css';
import './landing-refresh.css';

const mainAction = 'Đăng ký đánh giá đầu vào';
const navItems = [
  ['#lo-trinh', 'Cách học'],
  ['#cau-hoi', 'Câu hỏi thường gặp'],
] as const;
const faqs = [
  {
    id: 'danh-gia-dau-vao',
    question: 'Đánh giá đầu vào gồm những gì?',
    answer:
      'Giáo viên ghi nhận kết quả nghe, nói, đọc và viết. Kết quả này cùng mục tiêu của bạn là cơ sở để lên lộ trình học.',
  },
  {
    id: 'tai-khoan-sau-dang-ky',
    question: 'Sau khi đăng ký, tôi cần làm gì?',
    answer:
      'FluentDuo liên hệ qua email bạn cung cấp để trao đổi về đánh giá đầu vào. Bạn nhận tài khoản khi đăng ký được duyệt và đổi mật khẩu trong lần đăng nhập đầu tiên.',
  },
  {
    id: 'giao-vien',
    question: 'Tôi học với giáo viên nào?',
    answer:
      'Giáo viên phụ trách theo dõi hồ sơ và lộ trình của bạn. Nếu hồ sơ yêu cầu đánh giá đầu vào, bạn đặt buổi đánh giá với giáo viên phụ trách. Với buổi học thông thường, bạn có thể chọn giáo viên đang nhận lịch và còn giờ trống.',
  },
  {
    id: 'thoi-luong',
    question: 'Mỗi buổi học kéo dài bao lâu?',
    answer:
      'Mỗi buổi học kéo dài 60 phút, theo hình thức trực tuyến 1–1. Lịch học được hiển thị theo giờ Việt Nam.',
  },
  {
    id: 'dat-lich',
    question: 'Tôi có thể đặt lịch trước bao lâu?',
    answer:
      'Bạn có thể đặt buổi học trước ít nhất 2 giờ và tối đa 30 ngày, với giáo viên có khung giờ còn trống. Hồ sơ cần đang học và còn ít nhất 1 buổi.',
  },
  {
    id: 'goi-hoc',
    question: 'Khi nào tôi cần thanh toán học phí?',
    answer:
      'Gửi đăng ký chưa phát sinh học phí. Gói học và học phí được thống nhất trước khi thanh toán. Sau khi giao dịch được xác nhận, số buổi được cập nhật trong tài khoản để bạn đặt lịch.',
  },
  {
    id: 'huy-buoi',
    question: 'Hủy buổi học được tính như thế nào?',
    answer:
      'Hủy trước giờ bắt đầu từ 12 giờ trở lên: buổi đã giữ chỗ được trả về số buổi còn lại. Hủy khi còn dưới 12 giờ: buổi học được tính là đã sử dụng. Bạn sẽ thấy thông báo này trước khi xác nhận hủy.',
  },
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
            <IconArrowDownRight size={24} aria-hidden="true" />
          </Link>
        </nav>
        <LoginLink />
        <MotionSettings />
      </dialog>
    </header>
  );
}

export function Landing() {
  const root = useRef<HTMLDivElement>(null);
  useLandingMotion(root);
  useEffect(() => {
    document.title = 'FluentDuo · Tiếng Anh trực tuyến cùng giáo viên';
    document.documentElement.dataset.radius = 'round';
    document.documentElement.dataset.buttons = 'pill';
    return () => {
      delete document.documentElement.dataset.radius;
      delete document.documentElement.dataset.buttons;
    };
  }, []);
  return (
    <div className="landing" ref={root}>
      <a className="skip-link" href="#landing-main">
        Đến nội dung chính
      </a>
      <LandingNavigation />
      <main id="landing-main" tabIndex={-1}>
        <section className="lp-hero lp-hero-cinema" data-enter aria-labelledby="landing-title">
          <div className="lp-wrap lp-hero-content">
            <div>
              <div className="lp-hero-copy">
                <p className="lp-eyebrow">Tiếng Anh trực tuyến · Học 1–1 cùng giáo viên</p>
                <h1 id="landing-title">
                  Diễn đạt rõ ý
                  <br />
                  <span className="lp-heading-soft">bằng tiếng Anh</span>
                </h1>
                <p className="lp-lead">
                  Giáo viên lên lộ trình theo trình độ và mục tiêu của bạn, rồi điều chỉnh qua bài
                  làm và kết quả từng buổi học.
                </p>
                <div className="lp-actions">
                  <LoginLink />
                  <a href="#lo-trinh" className="lp-button lp-secondary">
                    Xem cách học
                    <IconArrowDownRight size={19} aria-hidden="true" />
                  </a>
                </div>
                <p className="lp-hero-fact">
                  Gửi đăng ký chưa phát sinh học phí. FluentDuo sẽ gửi email để hẹn đánh giá.
                </p>
                <div className="lp-hero-fact">
                  <IconClock size={19} aria-hidden="true" />
                  <span>Mỗi buổi học 60 phút</span>
                </div>
              </div>
              <div className="lp-hero-visual">
                <img
                  src="/images/lesson-pair.jpg"
                  alt="Hai người đang trao đổi qua cuộc gọi video trên máy tính, bên cạnh sổ ghi chép."
                  width={1800}
                  height={1200}
                  fetchPriority="high"
                />
              </div>
            </div>
          </div>
        </section>

        <LearningRoadmap />

        <section
          id="cau-hoi"
          className="lp-section lp-faq"
          aria-labelledby="faq-title"
          tabIndex={-1}
        >
          <div className="lp-wrap lp-faq-grid">
            <div>
              <h2 id="faq-title" data-reveal>
                Câu hỏi thường gặp
              </h2>
            </div>
            <div className="lp-faq-list">
              {faqs.map(({ id, question, answer }) => (
                <details key={id} id={id}>
                  <summary>
                    {question}
                    <IconChevronDown size={21} aria-hidden="true" />
                  </summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <footer className="lp-footer" aria-labelledby="closing-title">
        <div className="lp-wrap">
          <div className="lp-closing">
            <h2 id="closing-title" data-reveal>
              Bắt đầu bằng đánh giá đầu vào.
            </h2>
            <p>
              Gửi mục tiêu và thông tin liên hệ. FluentDuo sẽ trao đổi với bạn qua email để sắp xếp
              đánh giá đầu vào.
            </p>
            <LoginLink />
          </div>
          <div className="lp-footer-main">
            <Link to="/" aria-label="FluentDuo, trang giới thiệu">
              <Brand />
            </Link>
            <nav aria-label="Điều hướng cuối trang">
              {navItems.map(([href, text]) => (
                <a key={href} href={href}>
                  {text}
                </a>
              ))}
              <Link to="/tro-thanh-giao-vien">Trở thành giáo viên</Link>
            </nav>
            <Link to="/dang-nhap">
              Đăng nhập
              <IconArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className="lp-footer-bottom">
            <span>© {new Date().getFullYear()} FluentDuo</span>
            <a href="/photo-credits.html">Nguồn ảnh và giấy phép</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
