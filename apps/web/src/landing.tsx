import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconArrowDownRight,
  IconArrowRight,
  IconVideo,
  IconChevronDown,
  IconClock,
  IconMenu2,
  IconX,
} from '@tabler/icons-react';
import { Brand } from './ui';
import { LearningRoadmap } from './learning-roadmap';
import { MotionSettings } from './motion-settings';
import { useLandingMotion } from './landing-motion';
import { LearningScene } from './learning-scene';
import { CreditExplainer } from './credit-explainer';
import './landing.css';
import './landing-refresh.css';

const mainAction = 'Đăng ký đánh giá đầu vào';
const navItems = [
  ['#lo-trinh', 'Cách học'],
  ['#goi-hoc', 'Số buổi học'],
  ['#cau-hoi', 'Câu hỏi thường gặp'],
] as const;
const faqs = [
  [
    'Mỗi buổi học kéo dài bao lâu?',
    'Mỗi buổi học trên FluentDuo kéo dài 60 phút. Ngày và giờ được hiển thị theo giờ Việt Nam.',
  ],
  [
    'Tôi có thể đặt lịch trước bao lâu?',
    'Bạn có thể đặt buổi học trước ít nhất 2 giờ và tối đa 30 ngày. Chọn giáo viên đang nhận lịch và khung giờ còn trống. Để đặt lịch, hồ sơ cần đang học và còn ít nhất 1 buổi.',
  ],
  [
    'Tôi học với giáo viên nào?',
    'Giáo viên phụ trách theo dõi hồ sơ và lộ trình của bạn. Khi đặt buổi, bạn có thể chọn giáo viên khác đang nhận lịch và còn giờ trống trong mục Lịch học.',
  ],
  [
    'Hủy buổi học được tính như thế nào?',
    'Hủy trước giờ bắt đầu từ 12 giờ trở lên: buổi đã giữ chỗ được trả về số buổi còn lại. Hủy khi còn dưới 12 giờ: buổi học được tính là đã sử dụng. Bạn sẽ thấy thông báo này trước khi xác nhận hủy.',
  ],
  [
    'Tôi xem bài tập và nhận xét ở đâu?',
    'Mở mục Bài tập sau khi đăng nhập. Chọn một bài để đọc yêu cầu, xem hạn nộp và gửi bài làm. Điểm và nhận xét xuất hiện trong bài đó khi giáo viên chấm xong.',
  ],
  [
    'Tôi đăng nhập bằng tài khoản nào?',
    'Dùng email và mật khẩu FluentDuo đã cung cấp. Nếu chưa có tài khoản, hãy gửi đăng ký đánh giá đầu vào. FluentDuo xem đăng ký, liên hệ qua email và cấp tài khoản khi đăng ký được duyệt. Bạn cần đổi mật khẩu khi đăng nhập lần đầu.',
  ],
];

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
    <header className="lp-header wrap">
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
        <section className="lp-hero lp-hero-cinema hero" data-enter aria-labelledby="landing-title">
          <div className="lp-wrap wrap lp-hero-content">
            <div className="lp-hero-composition">
              <div className="lp-hero-copy">
                <p className="lp-eyebrow">Tiếng Anh trực tuyến · Học 1–1 cùng giáo viên</p>
                <h1 id="landing-title">
                  Diễn đạt rõ ý
                  <br />
                  <span className="lp-heading-soft">bằng tiếng Anh</span>
                </h1>
                <p className="lp-lead">
                  Giáo viên lên lộ trình theo mục tiêu của bạn. Bạn chọn giờ học, làm bài được giao
                  và xem nhận xét để biết phần cần sửa.
                </p>
                <div className="lp-actions">
                  <LoginLink />
                  <a href="#cach-hoc" className="lp-button lp-secondary">
                    Xem cách học
                    <IconArrowDownRight size={19} aria-hidden="true" />
                  </a>
                </div>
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
                <div className="lp-photo-ui">
                  <IconVideo size={24} aria-hidden="true" />
                  <div>
                    <strong>Học trực tuyến 1–1</strong>
                    <p>Trao đổi trực tiếp cùng giáo viên</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div id="cach-hoc" className="lp-anchor" />
        <LearningRoadmap />

        <LearningScene />

        <section
          id="goi-hoc"
          className="lp-section lp-credits"
          aria-labelledby="credits-title"
          tabIndex={-1}
        >
          <div className="lp-wrap wrap">
            <div className="lp-section-head">
              <p className="lp-eyebrow">Gói học và số buổi</p>
              <h2 id="credits-title">Số buổi còn lại để đặt lịch</h2>
              <p>
                Sau khi thanh toán được xác nhận, số buổi được cộng vào hồ sơ học. Bạn xem riêng số
                buổi còn lại, đang giữ chỗ và đã sử dụng.
              </p>
            </div>
            <CreditExplainer />
            <p className="lp-credits-note">
              Bạn xem giao dịch và lịch sử sử dụng số buổi trong tài khoản.{' '}
              <a href="#cau-hoi">Đọc quy định đặt và hủy buổi</a>.
            </p>
          </div>
        </section>

        <section
          id="cau-hoi"
          className="lp-section lp-faq"
          aria-labelledby="faq-title"
          tabIndex={-1}
        >
          <div className="lp-wrap wrap lp-faq-grid">
            <div>
              <p className="lp-eyebrow">Trước khi bắt đầu</p>
              <h2 id="faq-title" data-reveal>
                Câu hỏi thường gặp
              </h2>
              <p className="lp-lead">Cách đặt lịch, hủy buổi và sử dụng tài khoản.</p>
            </div>
            <div className="lp-faq-list">
              {faqs.map(([question, answer]) => (
                <details key={question}>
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
      <footer className="lp-footer closing" aria-labelledby="closing-title">
        <div className="lp-wrap wrap">
          <div className="lp-closing">
            <p className="lp-eyebrow">Đăng ký học</p>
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
            <MotionSettings />
            <a href="/photo-credits.html">Nguồn ảnh và giấy phép</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
