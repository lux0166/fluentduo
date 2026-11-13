import { useRef, useState } from 'react';
import {
  IconMessageCircle,
  IconNotebook,
  IconTarget,
  IconPlayerPause,
  IconPlayerPlay,
} from '@tabler/icons-react';
import { useLearningSceneMotion } from './learning-scene-motion';
import { useMotion } from './motion';

const moments = [
  {
    Icon: IconMessageCircle,
    title: 'Luyện nói trực tiếp',
    text: 'Bạn trao đổi cùng giáo viên trong buổi học 60 phút, theo nội dung đã chọn trong lộ trình.',
  },
  {
    Icon: IconNotebook,
    title: 'Biết phần cần sửa',
    text: 'Đọc tổng kết sau buổi học. Với bài tập được giao, bạn xem điểm và góp ý ngay trong bài nộp khi giáo viên chấm xong.',
  },
  {
    Icon: IconTarget,
    title: 'Luyện tiếp phần chưa vững',
    text: 'Giáo viên đối chiếu bài làm với mục tiêu học để điều chỉnh nội dung và thời gian luyện tập.',
  },
] as const;

export function LearningScene() {
  const ref = useRef<HTMLElement>(null);
  const [paused, setPaused] = useState(false);
  const { reduced } = useMotion();
  useLearningSceneMotion(ref);
  return (
    <section
      ref={ref}
      className="lp-section lp-teacher lp-learning-scene"
      aria-labelledby="teacher-title"
    >
      <div className="lp-wrap">
        <div className="lp-scene-heading">
          <p className="lp-eyebrow">Trong và sau buổi học</p>
          <h2 id="teacher-title" data-reveal>
            Luyện nói trực tiếp.
            <span className="lp-inline-photo" aria-hidden="true">
              <img src="/images/teacher-call.jpg" alt="" width={96} height={60} loading="lazy" />
            </span>
            <br />
            Biết phần cần sửa.
          </h2>
          <p className="lp-lead">
            Giáo viên phụ trách theo dõi mục tiêu, bài làm và kết quả đánh giá trong cùng hồ sơ học.
          </p>
        </div>
        <div className="lp-scene-stage">
          <div className="lp-scene-photo lp-teacher-photo">
            <img
              className="lp-scene-image"
              src="/images/lesson-pair.jpg"
              alt="Một người trao đổi với người học đang xuất hiện trên màn hình máy tính, bên cạnh sổ ghi chép."
              width={1800}
              height={1200}
              loading="lazy"
            />
          </div>
          <div className="lp-scene-cards">
            {moments.map(({ Icon, title, text }, index) => (
              <article className="lp-scene-card" key={title} style={{ top: 116 + index * 14 }}>
                <Icon size={26} stroke={1.5} aria-hidden="true" />
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </div>
        <div className="lp-skills-band" data-paused={paused}>
          <div className="lp-skills-viewport" aria-hidden="true">
            <div className="lp-skills-track">
              {[0, 1].map((copy) => (
                <span key={copy}>
                  Nghe <i /> Nói <i /> Đọc <i /> Viết <i />
                </span>
              ))}
            </div>
          </div>
          <p className="lp-skills-caption">Đánh giá và theo dõi nghe, nói, đọc và viết.</p>
          {!reduced && (
            <button
              type="button"
              className="lp-skills-toggle"
              aria-pressed={paused}
              aria-label={paused ? 'Chạy dải kỹ năng' : 'Dừng dải kỹ năng'}
              onClick={() => setPaused((value) => !value)}
            >
              {paused ? <IconPlayerPlay size={18} /> : <IconPlayerPause size={18} />}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
