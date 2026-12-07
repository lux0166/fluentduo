import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { PublicHeader } from './public-header';
import { useLandingMotion } from './landing-motion';
import { JourneyRoadmap } from './landing-journey-roadmap';
import { JourneyLesson } from './landing-journey-lesson';
import { JourneyAssessmentLink, JourneyTrialLink } from './landing-journey-links';
import './landing-journey.css';

const faqs = [
  {
    id: 'danh-gia-dau-vao',
    question: 'Đánh giá đầu vào gồm những gì?',
    answer:
      'Sau khi kích hoạt tài khoản, bạn làm bài đánh giá đầu vào trực tuyến (Nghe – Đọc 7 phần và phần Nói tùy chọn) để nhận lộ trình AI sơ bộ. Giáo viên sau đó xác nhận và tinh chỉnh kỹ năng trong buổi học thử 1–1 miễn phí.',
  },
  {
    id: 'tai-khoan-sau-dang-ky',
    question: 'Sau khi đăng ký, tôi cần làm gì?',
    answer:
      'FluentDuo gửi email xác minh sau khi bạn đăng ký. Mở liên kết để kích hoạt tài khoản, làm bài đánh giá đầu vào trực tuyến ngay trên web và nhận 1 buổi học thử 1–1 miễn phí (0 ₫).',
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
      'Đăng ký tài khoản và 1 buổi học thử 1–1 miễn phí (0 ₫) chưa phát sinh học phí. Bạn chỉ thanh toán qua VietQR khi chọn gói học chính thức phù hợp; sau khi giao dịch được xác nhận, số buổi được cập nhật ngay để bạn đặt lịch.',
  },
  {
    id: 'huy-buoi',
    question: 'Hủy buổi học được tính như thế nào?',
    answer:
      'Hủy trước giờ bắt đầu từ 12 giờ trở lên: buổi đã giữ chỗ được trả về số buổi còn lại. Hủy khi còn dưới 12 giờ: buổi học được tính là đã sử dụng. Bạn sẽ thấy thông báo này trước khi xác nhận hủy.',
  },
] as const;

function JourneyTagline() {
  return (
    <section className="interlude" aria-label="Bài luyện theo mục tiêu và thời gian">
      <div className="shell interlude-layout">
        <p className="interlude-statement">
          <span className="tagline-line">Mục tiêu của bạn dẫn đường.</span>{' '}
          <span className="tagline-line">Bài luyện vừa với thời gian bạn có.</span>
        </p>
      </div>
    </section>
  );
}

function JourneyFaq() {
  return (
    <section className="faq" id="cau-hoi" aria-labelledby="faq-title">
      <div className="shell faq-layout">
        <h2 className="section-title" id="faq-title">
          Câu hỏi thường gặp.
        </h2>
        <div className="faq-list">
          {faqs.map(({ id, question, answer }) => (
            <details key={id} id={id}>
              <summary>
                {question}
                <span aria-hidden="true" className="disclosure-icon"></span>
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function JourneyFooter() {
  return (
    <footer className="site-footer scene-dark" data-brand-section="dark">
      <div className="shell footer-layout">
        <a className="footer-brand" href="#top" aria-label="FluentDuo, về đầu trang">
          <img
            src="/brand/fluentduo-wordmark-white.svg"
            width={184}
            height={68}
            alt="FluentDuo"
            loading="lazy"
          />
        </a>
        <nav aria-label="Điều hướng cuối trang">
          <a href="#lo-trinh">Lộ trình</a>
          <a href="#cau-hoi">Câu hỏi</a>
          <Link to="/hoc-thu">Học thử ngay</Link>
          <Link to="/khoa-hoc">Khóa học</Link>
          <Link to="/giao-vien">Giáo viên</Link>
          <Link to="/tro-thanh-giao-vien">Trở thành giáo viên</Link>
          <Link to="/dang-nhap">Đăng nhập</Link>
        </nav>
        <div className="footer-meta">
          <Link to="/dieu-khoan">Điều khoản sử dụng</Link>
          <Link to="/chinh-sach-bao-mat">Chính sách bảo mật</Link>
          <Link to="/chinh-sach-hoan-huy">Chính sách hoàn hủy</Link>
          <a href="/photo-credits.html">Nguồn ảnh và giấy phép</a>
          <span>© {new Date().getFullYear()} FluentDuo</span>
        </div>
      </div>
    </footer>
  );
}

export function Landing() {
  const { hash } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Direct fragment links can arrive before React has mounted the target section.
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [hash]);
  useLandingMotion(root);
  useEffect(() => {
    document.title = 'FluentDuo · Tiếng Anh trực tuyến cùng giáo viên';
  }, []);

  return (
    <div id="top" className="fd-public fd-journey" ref={root}>
      <a className="journey-skip-link" href="#landing-main">
        Đến nội dung chính
      </a>
      <PublicHeader navigation="local" />
      <main id="landing-main" tabIndex={-1}>
        <section className="hero" aria-labelledby="hero-title">
          <div className="shell hero-layout">
            <div className="hero-copy">
              <p className="hero-kicker">Tiếng Anh 1 kèm 1</p>
              <h1 className="display" id="hero-title">
                Mỗi người <span>một hành trình.</span>
              </h1>
              <p className="hero-description">
                Giáo viên lên lộ trình theo trình độ, mục&nbsp;tiêu và thời gian bạn có.
              </p>
              <div className="hero-actions">
                <JourneyAssessmentLink />
                <JourneyTrialLink />
              </div>
              <p className="hero-fact">
                Đăng ký chưa phát sinh học phí · Tặng 1 buổi học thử 1–1 miễn phí (0 ₫) hoặc thử mẫu
                5 phút không cần tài khoản.
              </p>
            </div>
            <figure className="hero-media">
              <picture>
                <source
                  media="(max-width: 720px)"
                  srcSet="/images/landing-journey/learner-notes-mobile.webp"
                />
                <img
                  src="/images/landing-journey/learner-notes.webp"
                  width={1040}
                  height={1120}
                  alt="Người đeo tai nghe ghi chép trong sổ tay"
                  fetchPriority="high"
                  decoding="async"
                />
              </picture>
              <figcaption className="hero-feedback">
                <p>Góp ý trong buổi học mẫu</p>
                <p className="feedback-sentence" lang="en">
                  I <del>design</del>{' '}
                  <ins>
                    designed
                    <span
                      className="correction-underline"
                      data-journey-cue="correction"
                      aria-hidden="true"
                    />
                  </ins>{' '}
                  the onboarding guide.
                </p>
                <p>Dùng thì quá khứ để kể việc đã làm.</p>
              </figcaption>
            </figure>
          </div>
        </section>

        <section
          className="context scene-dark"
          id="cach-hoc"
          aria-labelledby="context-title"
          data-brand-section="dark"
        >
          <div className="shell">
            <h2 className="section-title" id="context-title">
              Hiểu bạn, trước khi dạy bạn.
            </h2>
            <div className="context-layout">
              <figure className="context-quote">
                <blockquote>
                  “Tôi sắp phỏng vấn. Ngày thường học được 20 phút, ngày bận chỉ có 5 phút.”
                </blockquote>
                <figcaption>Tình huống minh họa</figcaption>
              </figure>
              <svg
                className="context-thread"
                data-journey-cue="context"
                viewBox="0 0 140 150"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path d="M0 75 H33 C79 75 63 25 109 25 H140 M0 75 H140 M33 75 C79 75 63 125 109 125 H140" />
              </svg>
              <dl className="context-map">
                <div>
                  <dt>Mục tiêu</dt>
                  <dd>Luyện phỏng vấn</dd>
                </div>
                <div>
                  <dt>Thời gian học</dt>
                  <dd>20 phút, hoặc 5 phút ngày bận</dd>
                </div>
                <div>
                  <dt>Ngày phỏng vấn</dt>
                  <dd>Cần xác nhận</dd>
                </div>
              </dl>
            </div>
            <ol className="context-steps" aria-label="Thứ tự tìm hiểu và đánh giá">
              <li>Xác nhận hoàn cảnh</li>
              <li>Kiểm tra đầu vào</li>
              <li>Đề xuất lộ trình</li>
            </ol>
            <p className="context-assessment">Giáo viên ghi nhận kết quả nghe, nói, đọc và viết.</p>
          </div>
        </section>

        <JourneyRoadmap />
        <JourneyTagline />
        <JourneyLesson />

        <section className="progress" id="tien-bo" aria-labelledby="progress-title">
          <div className="shell">
            <div className="section-intro">
              <h2 className="section-title" id="progress-title">
                Tiến bộ có thể nhìn thấy.
              </h2>
              <p>
                Nhìn lại những gì bạn đã nói được, điều cần luyện thêm và cách bạn làm ở lần tiếp
                theo.
              </p>
            </div>
            <figure className="progress-figure">
              <figcaption>Ví dụ minh họa · Giới thiệu một dự án</figcaption>
              <svg
                className="progress-thread"
                data-journey-cue="progress"
                viewBox="0 0 1000 148"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path className="progress-start" d="M 4,72 H 344" />
                <path
                  className="progress-next"
                  d="M 344,72 H 476 C 540,72 558,14 506,14 C 457,14 464,72 529,72 H 1000"
                />
              </svg>
              <ol className="progress-list">
                <li>
                  <h3>Có gợi ý</h3>
                  <p>Giới thiệu được dự án khi có mẫu câu trước mặt.</p>
                </li>
                <li>
                  <h3>Luyện lại</h3>
                  <p>Thử dùng thì quá khứ để kể rõ phần việc đã làm.</p>
                </li>
                <li>
                  <h3>Tự trình bày</h3>
                  <p>Kể về vai trò của mình và trả lời một câu hỏi tiếp nối.</p>
                </li>
              </ol>
            </figure>
          </div>
        </section>

        <JourneyFaq />

        <section
          className="finale scene-dark"
          aria-labelledby="finale-title"
          data-brand-section="dark"
        >
          <div className="shell finale-layout">
            <div className="finale-copy">
              <h2 className="display" id="finale-title">
                Bắt đầu từ
                <br /> chính bạn<span>.</span>
              </h2>
              <p>
                Đăng ký tài khoản để làm đánh giá đầu vào trực tuyến, nhận lộ trình đề xuất và 1
                buổi học thử 1–1 miễn phí (0 ₫).
              </p>
              <div className="finale-actions">
                <JourneyAssessmentLink light />
                <JourneyTrialLink dark />
              </div>
            </div>
            <svg className="finale-thread" viewBox="0 0 480 355" aria-hidden="true">
              <path
                className="finale-secondary-path"
                d="M8 304 H106 C192 304 161 182 253 182 H462"
              />
              <path d="M8 304 H106 C231 304 138 65 282 65 H442" />
              <circle cx="442" cy="65" r="18" className="node-ring" />
              <circle cx="442" cy="65" r="6" className="node-solid" />
            </svg>
          </div>
        </section>
      </main>
      <JourneyFooter />
    </div>
  );
}
