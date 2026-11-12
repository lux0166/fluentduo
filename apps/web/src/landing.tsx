import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconArrowDownRight,
  IconArrowRight,
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconMenu2,
  IconX,
} from '@tabler/icons-react';
import { Brand, Balance, LessonRow } from './ui';
import { LearningRoadmap } from './learning-roadmap';
import type { Lesson } from './api';
import './landing.css';

const mainAction = 'Đăng ký đánh giá đầu vào';
const navItems = [
  ['#cach-hoc', 'Cách học'],
  ['#lo-trinh', 'Lộ trình'],
  ['#cau-hoi', 'Câu hỏi thường gặp'],
] as const;
const steps = [
  [
    'Cho biết mục tiêu học',
    'Bạn cần tiếng Anh để phỏng vấn, làm việc hay giao tiếp hằng ngày? Ghi mục tiêu khi đăng ký.',
  ],
  [
    'Nhận lộ trình từ giáo viên',
    'Giáo viên xác định những kỹ năng cần luyện và các mục tiêu trong lộ trình của bạn.',
  ],
  ['Đặt buổi học', 'Chọn giáo viên đang nhận lịch, sau đó chọn ngày và giờ còn trống.'],
  [
    'Nộp bài và đọc nhận xét',
    'Làm bài được giao giữa các buổi học. Xem điểm và những phần cần sửa khi giáo viên chấm xong.',
  ],
];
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
    'Dùng email và mật khẩu FluentDuo đã cung cấp. Nếu chưa có tài khoản, hãy gửi đăng ký đánh giá đầu vào. FluentDuo sẽ liên hệ qua email và cấp tài khoản khi đăng ký được duyệt. Bạn cần đổi mật khẩu khi đăng nhập lần đầu.',
  ],
];

const sampleDate = '2026-11-13T12:00:00.000Z';
const sampleLesson: Lesson = {
  id: 'illustrative-lesson',
  enrollment_id: 'illustrative-enrollment',
  student_id: 'illustrative-student',
  teacher_id: 'illustrative-teacher',
  availability_id: 'illustrative-availability',
  starts_at: sampleDate,
  ends_at: '2026-11-13T13:00:00.000Z',
  status: 'scheduled',
  meeting_url: null,
  cancellation_policy: null,
  cancellation_reason: null,
  cancelled_at: null,
  ended_at: null,
  version: 1,
  created_at: '2026-11-11T00:00:00.000Z',
};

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
      <Link className="lp-nav-login" to="/dang-nhap">
        Đăng nhập
        <IconArrowRight size={17} aria-hidden="true" />
      </Link>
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
      </dialog>
    </header>
  );
}

function DemoFrame({
  children,
  label = 'Tài khoản học viên',
}: {
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <div className="lp-app-frame app-frame" data-ui="fluentduo-preview">
      <div className="lp-app-toolbar">
        <Brand compact />
        <span>Tài khoản học viên</span>
      </div>
      <div className="lp-app-body">
        <p className="lp-app-label">{label}</p>
        {children}
      </div>
    </div>
  );
}

function ScheduleDemo() {
  return (
    <DemoFrame label="Lịch học">
      <h3>Buổi học tiếp theo</h3>
      <LessonRow lesson={sampleLesson} name="Tiếng Anh 1–1" />
      <div className="lp-demo-note">
        <IconClock size={19} aria-hidden="true" />
        <span>Mỗi buổi học 60 phút</span>
      </div>
    </DemoFrame>
  );
}

function AssignmentDemo() {
  return (
    <DemoFrame label="Bài tập">
      <span className="pill pending">Chưa nộp</span>
      <h3>Viết đoạn giới thiệu bản thân</h3>
      <p>Viết 5 câu về sở thích và mục tiêu học tiếng Anh của bạn.</p>
      <div className="lp-answer">
        <span>Bài làm của bạn</span>
        <p>
          My name is Minh. I work in customer support. I like reading. I study English to talk with
          customers. I want to explain things clearly.
        </p>
      </div>
    </DemoFrame>
  );
}

function ReviewDemo() {
  return (
    <DemoFrame label="Điểm và nhận xét">
      <span className="pill positive">Đã chấm</span>
      <h3>Viết đoạn giới thiệu bản thân</h3>
      <div className="lp-demo-score">
        <strong>
          84<span>/100</span>
        </strong>
        <span>Điểm bài nộp</span>
      </div>
      <div className="lp-review">
        <IconCheck size={21} aria-hidden="true" />
        <p>
          Bạn đã nêu công việc và mục tiêu học. Ở câu cuối, hãy thêm một tình huống bạn thường gặp
          khi hỗ trợ khách hàng.
        </p>
      </div>
    </DemoFrame>
  );
}

function Experience() {
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    const modulePath = new URL('/assets/moments/moments.js', window.location.origin).href;
    void import(/* @vite-ignore */ modulePath)
      .then(async (module) => {
        if (cancelled || !root.current) return;
        const section = root.current;
        const parent = section.parentElement;
        const mounted = (await module.mount(section)) as { destroy?: () => void };
        if (cancelled) {
          mounted.destroy?.();
          return;
        }
        dispose = () => module.unmountAll(parent);
      })
      .catch(() => {
        /* The complete static version remains visible when the optional moment is unavailable. */
      });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return (
    <section
      ref={root}
      id="khong-gian-hoc"
      className="lp-section lp-experience section"
      data-moment="pinned-chapters"
      aria-labelledby="space-title"
      tabIndex={-1}
    >
      <div className="lp-wrap wrap mo-pc__grid">
        <div className="mo-pc__text">
          <p className="lp-eyebrow">Trong tài khoản học viên</p>
          <h2 id="space-title">Xem lịch, nộp bài, đọc nhận xét</h2>
          <ol className="mo-pc__steps">
            <li className="mo-pc__step">
              <h3>01 · Xem buổi học sắp tới</h3>
              <p>Kiểm tra ngày, giờ bắt đầu và trạng thái của buổi đã đặt.</p>
              <figure className="mo-pc__visual">
                <ScheduleDemo />
              </figure>
            </li>
            <li className="mo-pc__step">
              <h3>02 · Làm bài được giao</h3>
              <p>Đọc yêu cầu và hạn nộp trước khi gửi bài làm.</p>
              <figure className="mo-pc__visual">
                <AssignmentDemo />
              </figure>
            </li>
            <li className="mo-pc__step">
              <h3>03 · Xem điểm và nhận xét</h3>
              <p>Xem điểm và đọc góp ý trong bài đã chấm.</p>
              <figure className="mo-pc__visual">
                <ReviewDemo />
              </figure>
            </li>
          </ol>
        </div>
        <div className="mo-pc__visuals" />
      </div>
    </section>
  );
}

export function Landing() {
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
    <div className="landing">
      <a className="skip-link" href="#landing-main">
        Đến nội dung chính
      </a>
      <LandingNavigation />
      <main id="landing-main" tabIndex={-1}>
        <section className="lp-hero hero" data-enter aria-labelledby="landing-title">
          <div className="lp-wrap wrap lp-hero-content">
            <div className="lp-hero-grid">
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
                  src="/images/online-lesson.jpg"
                  alt="Một người đeo tai nghe đang trò chuyện qua máy tính trong không gian tại nhà."
                  width={1000}
                  height={1500}
                  fetchPriority="high"
                  data-source="stand-in"
                  data-subject="online lesson"
                />
                <div className="lp-photo-ui">
                  <div>
                    <span className="lp-status-dot" />
                    Lịch học
                  </div>
                  <strong>Buổi học sắp tới</strong>
                  <span>
                    <IconCalendar size={17} aria-hidden="true" />
                    Thứ Sáu · 19:00–20:00
                  </span>
                  <span className="lp-small-status">
                    <IconCheck size={16} aria-hidden="true" />
                    Đã đặt
                  </span>
                </div>
              </div>
            </div>
            <div className="lp-hero-bottom">
              <span>Lịch học và bài tập được cập nhật trong tài khoản của bạn.</span>
              <a href="#cach-hoc" aria-label="Xem cách học">
                <IconArrowDownRight size={22} />
              </a>
            </div>
          </div>
        </section>

        <section id="cach-hoc" className="lp-section" aria-labelledby="how-title" tabIndex={-1}>
          <div className="lp-wrap wrap">
            <div className="lp-section-head">
              <p className="lp-eyebrow">Cách học cùng FluentDuo</p>
              <h2 id="how-title">Bạn sẽ học như thế nào?</h2>
              <p>Bạn chọn giáo viên cho từng buổi học và luyện tập thêm qua bài tập được giao.</p>
            </div>
            <ol className="lp-steps">
              {steps.map(([title, description], index) => (
                <li key={title}>
                  <span className="lp-step-number">0{index + 1}</span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </li>
              ))}
            </ol>
            <div className="lp-process-photo">
              <img
                src="/images/study-notes.jpg"
                alt="Một người học đeo tai nghe ghi chép bên máy tính."
                width={1200}
                height={1798}
                loading="lazy"
                data-source="stand-in"
                data-subject="online study and notes"
              />
            </div>
          </div>
        </section>

        <LearningRoadmap />

        <section className="lp-section lp-teacher" aria-labelledby="teacher-title">
          <div className="lp-wrap wrap">
            <p className="lp-eyebrow">Giáo viên phụ trách</p>
            <div className="lp-teacher-grid">
              <div className="lp-teacher-photo">
                <img
                  src="/images/teacher-call.jpg"
                  alt="Một người đang trao đổi qua tai nghe và máy tính."
                  width={1200}
                  height={1800}
                  loading="lazy"
                  data-source="stand-in"
                  data-subject="online conversation"
                />
              </div>
              <div>
                <h2 id="teacher-title">Giáo viên theo dõi mục tiêu và bài làm</h2>
                <p className="lp-lead">
                  Bạn biết ai phụ trách lộ trình của mình và tìm được nhận xét trong từng bài tập.
                </p>
                <ul className="lp-teacher-list">
                  <li>
                    <span>01</span>
                    <div>
                      <h3>Đặt mục tiêu học</h3>
                      <p>Nêu kỹ năng cần luyện và mục tiêu cần đạt trong lộ trình.</p>
                    </div>
                  </li>
                  <li>
                    <span>02</span>
                    <div>
                      <h3>Giao bài tập</h3>
                      <p>Ghi yêu cầu và hạn nộp cho từng bài.</p>
                    </div>
                  </li>
                  <li>
                    <span>03</span>
                    <div>
                      <h3>Chấm bài và nhận xét</h3>
                      <p>Cho điểm và góp ý về bài làm để bạn biết phần cần sửa.</p>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
        <Experience />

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
            <div className="lp-credit-grid">
              <div className="lp-credit-explainer">
                <h3>Số buổi được tính thế nào?</h3>
                <dl>
                  <div>
                    <dt>Buổi còn lại</dt>
                    <dd>Số buổi bạn có thể tiếp tục đặt lịch.</dd>
                  </div>
                  <div>
                    <dt>Buổi đã giữ chỗ</dt>
                    <dd>Số buổi đang giữ cho lịch đã đặt.</dd>
                  </div>
                  <div>
                    <dt>Buổi đã sử dụng</dt>
                    <dd>
                      Buổi đã học, vắng mặt hoặc do bạn hủy khi còn dưới 12 giờ trước giờ học.
                    </dd>
                  </div>
                </dl>
                <p className="lp-plain-note">
                  Đặt 1 buổi học: số còn lại giảm 1, số đã giữ chỗ tăng 1.
                </p>
              </div>
              <DemoFrame label="Số buổi học">
                <Balance credits={{ available: 10, reserved: 1, consumed: 1 }} />
              </DemoFrame>
            </div>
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
              <h2 id="faq-title">
                Câu hỏi
                <br />
                thường gặp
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
            <h2 id="closing-title">Trao đổi về mục tiêu học của bạn</h2>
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
