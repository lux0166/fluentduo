import { Link } from 'react-router';
import * as Tabs from '@radix-ui/react-tabs';
import { request, useLoad } from './api';
import type { Output } from './api';

type PublicTeacher = Output<'/api/v1/public/teachers'>['items'][number];

export function JourneyLesson() {
  const teachersLoad = useLoad('landing:public-teachers', (signal) =>
    request<Output<'/api/v1/public/teachers'>>('/public/teachers?limit=3', { signal }),
  );
  const teachers: readonly PublicTeacher[] =
    teachersLoad.result.state === 'ready' && Array.isArray(teachersLoad.result.data?.items)
      ? teachersLoad.result.data.items
      : [];

  return (
    <section className="lesson" id="buoi-hoc" aria-labelledby="lesson-title">
      <div className="shell">
        <div className="lesson-stage">
          <header className="lesson-intro">
            <h2 className="section-title" id="lesson-title">
              Một giáo viên.
              <br /> Một học viên.
            </h2>
            <p>
              Chuẩn bị trọng tâm trước buổi, tương tác trực tiếp 1–1 trong lớp và lưu toàn bộ nhận
              xét, từ vựng và bài tập ngay sau buổi học.
            </p>
          </header>
          <figure className="lesson-media">
            <img
              src="/images/landing-journey/video-lesson.webp"
              width={1180}
              height={800}
              alt="Bàn học có sổ và máy tính đang mở buổi học trực tuyến 1 kèm 1"
              loading="lazy"
              decoding="async"
            />
            <figcaption>Không gian học trực tuyến 1 kèm 1 cùng giáo viên</figcaption>
          </figure>
          <Tabs.Root className="lesson-content" defaultValue="live">
            <Tabs.List className="lesson-tabs" aria-label="Các giai đoạn của buổi học">
              <Tabs.Trigger value="before">Trước buổi</Tabs.Trigger>
              <Tabs.Trigger value="live">Trong buổi</Tabs.Trigger>
              <Tabs.Trigger value="after">Sau buổi</Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content value="before">
              <h3>Chuẩn bị mục tiêu buổi học.</h3>
              <p>
                Học viên và giáo viên xem trước mục tiêu chặng hiện tại và ghi chú nội dung ưu tiên
                ngay trên lịch học.
              </p>
            </Tabs.Content>
            <Tabs.Content value="live">
              <h3>Thực hành trực tiếp 1 kèm 1.</h3>
              <p>
                Vào lớp trực tuyến đúng giờ, trao đổi theo đúng kỹ năng trọng tâm và nhận chỉnh sửa
                ngay trong buổi học.
              </p>
            </Tabs.Content>
            <Tabs.Content value="after">
              <h3>Lưu nhận xét, từ vựng và bài tập.</h3>
              <p>
                Giáo viên chốt điểm danh, gửi nhận xét sau buổi, đồng bộ thẻ từ vựng vào Sổ Active
                Recall và giao bài tập nối tiếp.
              </p>
            </Tabs.Content>
          </Tabs.Root>
        </div>
        <details className="skills">
          <summary>
            Bốn kỹ năng được theo dõi xuyên suốt lộ trình{' '}
            <span aria-hidden="true" className="disclosure-icon"></span>
          </summary>
          <dl className="skills-grid">
            <div>
              <dt>Nghe</dt>
              <dd>Đánh giá mức nắm ý chính, chi tiết hội thoại và tốc độ phản hồi thực tế.</dd>
            </div>
            <div>
              <dt>Nói</dt>
              <dd>Giáo viên chấm trực tiếp phát âm, độ trôi chảy và khả năng xử lý câu hỏi mở.</dd>
            </div>
            <div>
              <dt>Đọc</dt>
              <dd>Luyện nắm cấu trúc, trích xuất bằng chứng và vốn từ vựng theo chủ đề học.</dd>
            </div>
            <div>
              <dt>Viết</dt>
              <dd>Chấm chữa theo bộ tiêu chí minh bạch và lưu các vòng sửa bài ngay trên hồ sơ.</dd>
            </div>
          </dl>
        </details>

        {teachers.length > 0 && (
          <div className="mt-8 grid gap-4 border-t border-[var(--editorial-rule)] pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-semibold text-[var(--lp-text)]">
                Giáo viên đang mở lịch
              </h3>
              <Link className="journey-text-link" to="/giao-vien">
                Xem tất cả giáo viên <span aria-hidden="true">→</span>
              </Link>
            </div>
            <div
              className={
                teachers.length <= 2 ? 'grid gap-4 md:grid-cols-2' : 'grid gap-4 md:grid-cols-3'
              }
            >
              {teachers.map((teacher) => (
                <article
                  key={teacher.id}
                  className="grid gap-2 border border-[var(--lp-border-subtle)] bg-[var(--lp-surface)] p-4"
                >
                  <p className="text-xs font-semibold text-[var(--lp-action)]">
                    {teacher.experience_years} năm kinh nghiệm
                    {teacher.avg_rating != null && teacher.review_count > 0
                      ? ` · ${teacher.avg_rating.toFixed(1)}/5 (${teacher.review_count} đánh giá)`
                      : ''}
                  </p>
                  <h4 className="text-base font-semibold text-[var(--lp-text)]">
                    {teacher.display_name}
                  </h4>
                  {(teacher.headline || teacher.specialties) && (
                    <p className="text-sm text-[var(--lp-text-muted)]">
                      {teacher.headline ?? teacher.specialties}
                    </p>
                  )}
                  <Link className="journey-text-link mt-1" to={`/giao-vien/${teacher.id}`}>
                    Xem hồ sơ &amp; lịch trống <span aria-hidden="true">→</span>
                  </Link>
                </article>
              ))}
            </div>
          </div>
        )}

        <div className="lesson-trial-cta">
          <Link className="journey-text-link" to="/hoc-thu">
            Xem các gói học thử 1–1 miễn phí <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
