import { Link } from 'react-router';
import * as Tabs from '@radix-ui/react-tabs';

export function JourneyLesson() {
  return (
    <section className="lesson" id="buoi-hoc" aria-labelledby="lesson-title">
      <div className="shell">
        <div className="lesson-stage">
          <header className="lesson-intro">
            <h2 className="section-title" id="lesson-title">
              Một giáo viên.
              <br /> Một học viên.
            </h2>
            <p>Tập giới thiệu một dự án, nhận góp ý ngay trong buổi học và thử lại sau buổi.</p>
          </header>
          <figure className="lesson-media">
            <img
              src="/images/landing-journey/video-lesson.webp"
              width={1180}
              height={800}
              alt="Bàn học có sổ và máy tính đang mở một cuộc gọi video"
              loading="lazy"
              decoding="async"
            />
            <figcaption>Ảnh minh họa cho buổi học trực tuyến</figcaption>
          </figure>
          <Tabs.Root className="lesson-content" defaultValue="live">
            <Tabs.List className="lesson-tabs" aria-label="Các giai đoạn của buổi học">
              <Tabs.Trigger value="before">Trước buổi</Tabs.Trigger>
              <Tabs.Trigger value="live">Trong buổi</Tabs.Trigger>
              <Tabs.Trigger value="after">Sau buổi</Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content value="before">
              <h3>Chọn một ý để bắt đầu.</h3>
              <p>Ghi lại tên dự án, vai trò của bạn và một việc bạn đã làm.</p>
              <p className="lesson-example" lang="en">
                “I worked on a project that helped new teammates get started.”
              </p>
            </Tabs.Content>
            <Tabs.Content value="live">
              <h3>Thử kể về dự án của bạn.</h3>
              <p>Giáo viên hỏi sâu hơn và góp ý cách nói rõ vai trò của bạn.</p>
              <p className="lesson-example" lang="en">
                “What did you do on the project?”
              </p>
            </Tabs.Content>
            <Tabs.Content value="after">
              <h3>Sửa một câu và nói lại.</h3>
              <p>
                Thử dùng động từ ở quá khứ khi kể chuyện đã xảy ra. Nói lại câu vừa sửa thành tiếng.
              </p>
              <p className="lesson-example feedback-sentence" lang="en">
                I <del>design</del> <ins>designed</ins> the onboarding guide.
              </p>
            </Tabs.Content>
          </Tabs.Root>
        </div>
        <details className="skills">
          <summary>
            Bốn kỹ năng trong cùng một tình huống{' '}
            <span aria-hidden="true" className="disclosure-icon"></span>
          </summary>
          <dl className="skills-grid">
            <div>
              <dt>Nghe</dt>
              <dd>
                Xác định điều giáo viên muốn biết trong lời thoại mẫu{' '}
                <span lang="en">“How did you solve it?”</span>
              </dd>
            </div>
            <div>
              <dt>Nói</dt>
              <dd>
                Nói một câu về việc bạn đã làm. Bắt đầu bằng <span lang="en">“My role was…”</span>
              </dd>
            </div>
            <div>
              <dt>Đọc</dt>
              <dd>
                Đọc câu <span lang="en">“Lan wrote a guide for new teammates.”</span> rồi xác định
                người dùng cuốn hướng dẫn.
              </dd>
            </div>
            <div>
              <dt>Viết</dt>
              <dd>
                Đổi <span lang="en">“I help the team”</span> thành{' '}
                <span lang="en">“I helped the team”</span> khi kể về dự án đã hoàn thành.
              </dd>
            </div>
          </dl>
        </details>
        <div className="lesson-trial-cta">
          <Link className="journey-text-link" to="/hoc-thu">
            Thử làm bài học mẫu 5 phút ngay <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
