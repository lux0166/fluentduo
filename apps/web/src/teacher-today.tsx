import { useState } from 'react';
import { Link } from 'react-router';
import {
  IconAlertCircle,
  IconArrowRight,
  IconCalendar,
  IconCheck,
  IconClipboardText,
  IconLinkOff,
  IconRobot,
  IconUserCheck,
} from '@tabler/icons-react';
import { request, safeHttpsUrl, useAction, useLoad } from './api';
import type { Output, User } from './api';
import { skillNames } from './assessment-data';
import { errorCode, errorMessage } from './copy';
import { calendarDate, fullDay, timeLabel, timeRange } from './dates';
import { avatarTone, studentInitials } from './teacher-schedule-data';
import { Empty, Heading, LoadState, Notice, lessonStatus } from './ui';

type TeacherDashboard = Output<'/api/v1/teacher/dashboard'>;

const ONBOARDING_LABELS: Record<string, string> = {
  awaiting_diagnostic: 'Chờ buổi đánh giá đầu vào',
  awaiting_plan: 'Chờ công bố đánh giá & lộ trình',
};

const AI_TASK_LABELS: Record<string, string> = {
  assignment_suggestion: 'Gợi ý bài tập',
  plan_adaptation_suggestion: 'Gợi ý điều chỉnh lộ trình',
  writing_review: 'Gợi ý chấm bài viết',
};

const AI_STATUS_LABELS: Record<string, string> = {
  queued: 'Đang xếp hàng',
  running: 'Đang xử lý',
  succeeded: 'Chờ giáo viên duyệt',
  failed: 'Thất bại',
  stale: 'Cần tạo lại',
  cancelled: 'Đã hủy',
};

export function TeacherToday({ user }: { user: User }) {
  const [bulkNotice, setBulkNotice] = useState('');
  const [bulkMissingDefaultUrl, setBulkMissingDefaultUrl] = useState(false);
  const bulkAction = useAction();
  const { result, reload } = useLoad('teacher:dashboard:' + user.id, (signal) =>
    request<TeacherDashboard>('/teacher/dashboard', { signal }),
  );

  if (result.state !== 'ready') {
    return (
      <div className="teacher-hub-page">
        <Heading title="Hôm nay" description="Tổng hợp việc cần xử lý và lịch dạy trong ngày." />
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      </div>
    );
  }

  const data = result.data;
  const c = data.counts;

  return (
    <div className="teacher-hub-page">
      <Heading
        title="Hôm nay"
        description={`${fullDay(data.today)} · Cập nhật lúc ${timeLabel(data.as_of)} (giờ Việt Nam)`}
        aside={
          <Link className="button secondary" to="/teacher">
            Mở lịch dạy
          </Link>
        }
      />

      {bulkNotice && <Notice>{bulkNotice}</Notice>}
      {bulkMissingDefaultUrl && (
        <Notice error>
          Bạn chưa cài liên kết phòng học mặc định.{' '}
          <Link className="text-link" to="/teacher/thong-tin">
            Cài link mặc định ngay
          </Link>
        </Notice>
      )}
      {bulkAction.error && <Notice error>{bulkAction.error}</Notice>}

      <section className="teacher-kpi-grid" aria-label="Tổng quan công việc">
        <Link className="teacher-kpi-card" to="/teacher">
          <span>Buổi học hôm nay</span>
          <strong>{c.lessons_today}</strong>
        </Link>
        <div className={'teacher-kpi-card' + (c.overdue_lessons > 0 ? ' is-warn' : '')}>
          <span>Chờ xác nhận kết thúc</span>
          <strong>{c.overdue_lessons}</strong>
        </div>
        <div className={'teacher-kpi-card' + (c.missing_meeting_links > 0 ? ' is-warn' : '')}>
          <span>Thiếu link phòng học</span>
          <strong>{c.missing_meeting_links}</strong>
        </div>
        <Link
          className={'teacher-kpi-card' + (c.pending_grading > 0 ? ' is-warn' : '')}
          to="/teacher/bai-tap"
        >
          <span>Bài tập chờ chấm</span>
          <strong>{c.pending_grading}</strong>
        </Link>
        <Link
          className={'teacher-kpi-card' + (c.awaiting_onboarding > 0 ? ' is-warn' : '')}
          to="/teacher/hoc-vien"
        >
          <span>Chờ lộ trình đầu vào</span>
          <strong>{c.awaiting_onboarding}</strong>
        </Link>
        <div className={'teacher-kpi-card' + (c.due_reassessments > 0 ? ' is-warn' : '')}>
          <span>Mốc tái đánh giá</span>
          <strong>{c.due_reassessments}</strong>
        </div>
        <Link className="teacher-kpi-card" to="/teacher/tac-vu-ai">
          <span>Tác vụ AI chờ xử lý</span>
          <strong>{c.pending_ai_jobs}</strong>
        </Link>
      </section>

      <section className="panel section-gap" aria-labelledby="today-lessons-heading">
        <div className="panel-heading">
          <div>
            <h2 id="today-lessons-heading">
              <IconCalendar size={18} aria-hidden="true" /> Lịch dạy hôm nay
            </h2>
            <p className="muted">
              {c.lessons_today} buổi dạy trong ngày · Đang phụ trách {c.active_students} học viên
            </p>
          </div>
          <Link className="text-link" to="/teacher?xem=day">
            Xem trên timeline <IconArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        {data.lessons_today.items.length === 0 ? (
          <Empty
            action={
              <Link className="button secondary" to="/teacher/gio-ranh">
                Quản lý giờ rảnh
              </Link>
            }
          >
            Hôm nay chưa có buổi học nào được đặt.
          </Empty>
        ) : (
          data.lessons_today.items.map((lesson) => {
            const hasLink = Boolean(safeHttpsUrl(lesson.meeting_url));
            return (
              <div className="list-row teacher-hub-row" key={lesson.id}>
                <span className={'teacher-avatar tone-' + avatarTone(lesson.student_id)}>
                  {studentInitials(lesson.student_name)}
                </span>
                <div className="row-copy">
                  <strong>
                    {lesson.student_name} · {timeRange(lesson.starts_at, lesson.ends_at)}
                  </strong>
                  <span>
                    {lesson.course_title}
                    {lesson.lesson_kind === 'diagnostic' ? ' · Đánh giá đầu vào' : ''}
                    {' · '}
                    {hasLink ? 'Đã có link phòng học' : 'Chưa có link phòng học'}
                    {lesson.has_notes ? ' · Đã lưu nhận xét' : ''}
                  </span>
                </div>
                <span className={'pill ' + (lesson.status === 'scheduled' ? 'positive' : '')}>
                  {lessonStatus[lesson.status]}
                </span>
                <Link className="button secondary" to={'/teacher/buoi-hoc/' + lesson.id}>
                  Mở buổi học
                </Link>
              </div>
            );
          })
        )}
      </section>

      {data.overdue_lessons.items.length > 0 && (
        <section className="panel section-gap" aria-labelledby="overdue-lessons-heading">
          <div className="panel-heading">
            <div>
              <h2 id="overdue-lessons-heading">
                <IconAlertCircle size={18} aria-hidden="true" /> Buổi học cần xác nhận kết thúc
              </h2>
              <p className="muted">Đã qua giờ kết thúc nhưng chưa ghi nhận hoàn thành hoặc vắng.</p>
            </div>
            <span className="pill pending">{data.overdue_lessons.count} buổi</span>
          </div>
          {data.overdue_lessons.items.map((lesson) => (
            <div className="list-row teacher-hub-row" key={lesson.id}>
              <span className={'teacher-avatar tone-' + avatarTone(lesson.student_id)}>
                {studentInitials(lesson.student_name)}
              </span>
              <div className="row-copy">
                <strong>{lesson.student_name}</strong>
                <span>
                  {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)} ·{' '}
                  {lesson.course_title}
                </span>
              </div>
              <Link className="button primary" to={'/teacher/buoi-hoc/' + lesson.id}>
                Xác nhận kết thúc
              </Link>
            </div>
          ))}
        </section>
      )}

      {data.missing_meeting_link_lessons.items.length > 0 && (
        <section className="panel section-gap" aria-labelledby="missing-links-heading">
          <div className="panel-heading">
            <div>
              <h2 id="missing-links-heading">
                <IconLinkOff size={18} aria-hidden="true" /> Buổi sắp tới chưa có liên kết phòng học
              </h2>
              <p className="muted">Thêm liên kết phòng học để học viên tham gia đúng giờ.</p>
            </div>
            <div className="teacher-hub-actions">
              <span className="pill pending">{data.missing_meeting_link_lessons.count} buổi</span>
              <button
                type="button"
                className="button secondary"
                disabled={bulkAction.busy}
                onClick={() => {
                  setBulkNotice('');
                  setBulkMissingDefaultUrl(false);
                  void bulkAction.run(
                    async () => {
                      const res = await bulkAction.send<
                        Output<'/api/v1/lessons/bulk-meeting-link', 'post', 200>
                      >(
                        '/lessons/bulk-meeting-link',
                        { method: 'POST', body: { only_missing: true } },
                        true,
                      );
                      setBulkNotice(`Đã gán link phòng học cho ${res.updated_count} buổi.`);
                      reload();
                    },
                    (error) => {
                      if (errorCode(error) === 'DEFAULT_MEETING_URL_NOT_SET') {
                        setBulkMissingDefaultUrl(true);
                        return '';
                      }
                      return errorMessage(error);
                    },
                  );
                }}
              >
                {bulkAction.busy
                  ? 'Đang gán…'
                  : `Gán link mặc định (${data.missing_meeting_link_lessons.count})`}
              </button>
            </div>
          </div>
          {data.missing_meeting_link_lessons.items.map((lesson) => (
            <div className="list-row teacher-hub-row" key={lesson.id}>
              <span className={'teacher-avatar tone-' + avatarTone(lesson.student_id)}>
                {studentInitials(lesson.student_name)}
              </span>
              <div className="row-copy">
                <strong>{lesson.student_name}</strong>
                <span>
                  {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)} ·{' '}
                  {lesson.course_title}
                </span>
              </div>
              <Link className="button secondary" to={'/teacher/buoi-hoc/' + lesson.id}>
                Thêm liên kết
              </Link>
            </div>
          ))}
        </section>
      )}

      {data.pending_grading_assignments.items.length > 0 && (
        <section className="panel section-gap" aria-labelledby="pending-grading-heading">
          <div className="panel-heading">
            <div>
              <h2 id="pending-grading-heading">
                <IconClipboardText size={18} aria-hidden="true" /> Bài tập chờ chấm điểm
              </h2>
              <p className="muted">Học viên đã nộp bài và đang chờ nhận xét.</p>
            </div>
            <Link className="text-link" to="/teacher/bai-tap?trang-thai=submitted">
              Xem tất cả ({data.pending_grading_assignments.count}){' '}
              <IconArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          {data.pending_grading_assignments.items.map((item) => (
            <div className="list-row teacher-hub-row" key={item.id}>
              <span className={'teacher-avatar tone-' + avatarTone(item.student_id)}>
                {studentInitials(item.student_name)}
              </span>
              <div className="row-copy">
                <strong>{item.title}</strong>
                <span>
                  {item.student_name} · {item.course_title}
                  {item.focus_skill ? ' · ' + skillNames[item.focus_skill] : ''} · Nộp{' '}
                  {fullDay(item.submitted_at)}
                </span>
              </div>
              <Link
                className="button primary"
                to={'/teacher/hoc-vien/bai-tap/' + item.id + '?ho-so=' + item.enrollment_id}
              >
                Chấm bài
              </Link>
            </div>
          ))}
        </section>
      )}

      {data.awaiting_onboarding_enrollments.items.length > 0 && (
        <section className="panel section-gap" aria-labelledby="onboarding-heading">
          <div className="panel-heading">
            <div>
              <h2 id="onboarding-heading">
                <IconUserCheck size={18} aria-hidden="true" /> Hồ sơ cần hoàn tất đánh giá &amp; lộ
                trình
              </h2>
              <p className="muted">
                Học viên đang ở trạng thái chờ đánh giá đầu vào hoặc công bố lộ trình học.
              </p>
            </div>
            <span className="pill pending">{data.awaiting_onboarding_enrollments.count} hồ sơ</span>
          </div>
          {data.awaiting_onboarding_enrollments.items.map((item) => (
            <div className="list-row teacher-hub-row" key={item.enrollment_id}>
              <span className={'teacher-avatar tone-' + avatarTone(item.student_id)}>
                {studentInitials(item.student_name)}
              </span>
              <div className="row-copy">
                <strong>{item.student_name}</strong>
                <span>
                  {item.course_title} ·{' '}
                  {ONBOARDING_LABELS[item.onboarding_status] ?? item.onboarding_status}
                </span>
              </div>
              <div className="teacher-hub-actions">
                <Link
                  className="button secondary"
                  to={'/teacher/danh-gia?ho-so=' + item.enrollment_id}
                >
                  Đánh giá
                </Link>
                <Link
                  className="button primary"
                  to={'/teacher/hoc-vien?ho-so=' + item.enrollment_id}
                >
                  Mở lộ trình
                </Link>
              </div>
            </div>
          ))}
        </section>
      )}

      {data.due_reassessments.items.length > 0 && (
        <section className="panel section-gap" aria-labelledby="due-reassessments-heading">
          <div className="panel-heading">
            <div>
              <h2 id="due-reassessments-heading">
                <IconCheck size={18} aria-hidden="true" /> Mốc tái đánh giá đến hạn
              </h2>
              <p className="muted">Thực hiện tái đánh giá để đo mức độ tiến bộ của học viên.</p>
            </div>
            <span className="pill pending">{data.due_reassessments.count} mốc</span>
          </div>
          {data.due_reassessments.items.map((item) => (
            <div className="list-row teacher-hub-row" key={item.id}>
              <span className={'teacher-avatar tone-' + avatarTone(item.student_id)}>
                {studentInitials(item.student_name)}
              </span>
              <div className="row-copy">
                <strong>
                  {item.student_name} · {item.reason}
                </strong>
                <span>
                  {item.course_title} ·{' '}
                  {item.trigger_kind === 'date' && item.due_date
                    ? 'Ngày hẹn ' + calendarDate(item.due_date)
                    : 'Sau ' + (item.completed_lessons ?? 0) + ' buổi học'}
                </span>
              </div>
              <Link
                className="button secondary"
                to={'/teacher/danh-gia?ho-so=' + item.enrollment_id}
              >
                Xem đánh giá
              </Link>
            </div>
          ))}
        </section>
      )}

      {data.pending_ai_jobs.items.length > 0 && (
        <section className="panel section-gap" aria-labelledby="pending-ai-heading">
          <div className="panel-heading">
            <div>
              <h2 id="pending-ai-heading">
                <IconRobot size={18} aria-hidden="true" /> Tác vụ Trợ lý AI chờ duyệt
              </h2>
              <p className="muted">Các gợi ý đã tạo cần bạn xem xét, chỉnh sửa hoặc phê duyệt.</p>
            </div>
            <Link className="text-link" to="/teacher/tac-vu-ai">
              Mở Trợ lý AI <IconArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          {data.pending_ai_jobs.items.map((job) => (
            <div className="list-row teacher-hub-row" key={job.id}>
              <span className={'teacher-avatar tone-' + avatarTone(job.student_id)}>
                {studentInitials(job.student_name)}
              </span>
              <div className="row-copy">
                <strong>
                  {job.student_name} · {AI_TASK_LABELS[job.task_kind] ?? job.task_kind}
                </strong>
                <span>
                  {job.course_title} · Tạo lúc {fullDay(job.created_at)} {timeLabel(job.created_at)}
                </span>
              </div>
              <span className="pill pending">{AI_STATUS_LABELS[job.status] ?? job.status}</span>
              <Link className="button secondary" to="/teacher/tac-vu-ai">
                Xem tác vụ
              </Link>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
