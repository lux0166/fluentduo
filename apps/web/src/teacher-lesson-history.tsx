import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { collectPages, mapConcurrent, readStudentProfile, useLoad } from './api';
import type { Enrollment, Lesson, User } from './api';
import { fullDay, timeRange } from './dates';
import { defaultHistoryRange, historyRange } from './history-data';
import { avatarTone, resolveStudentName, studentInitials } from './teacher-schedule-data';
import { useTeacherWorkspace } from './teacher-shell';
import { LessonRecordingPlayer } from './lesson-recording-player';
import { Empty, Field, Heading, LoadState, Notice, lessonStatus } from './ui';

export function TeacherLessonHistory({ user }: { user: User }) {
  const [params, setParams] = useSearchParams();
  const [defaults] = useState(defaultHistoryRange);
  const workspace = useTeacherWorkspace();

  const from = params.get('tu') ?? defaults.from;
  const to = params.get('den') ?? defaults.to;
  const statusFilter = (params.get('trang-thai') ?? '') as '' | Lesson['status'];

  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [expandedRecordingId, setExpandedRecordingId] = useState<string | null>(null);
  const range = historyRange(from, to, 30);

  const { result, reload } = useLoad(
    `teacher-lesson-history:${user.id}:${from}:${to}:${statusFilter}`,
    async (signal) => {
      if (range.error || !range.from || !range.to) return null;
      const lessons = await collectPages<Lesson>(
        '/lessons',
        {
          teacher_id: user.id,
          from: range.from,
          to: range.to,
          ...(statusFilter && { status: statusFilter }),
        },
        signal,
      );
      const missingIds = [
        ...new Set(
          lessons
            .map((item) => item.student_id)
            .filter((studentId) => !workspace.studentNames.has(studentId)),
        ),
      ];
      const extraEntries = await mapConcurrent(missingIds, 4, async (studentId) => {
        try {
          const profile = await readStudentProfile(studentId, signal);
          return [studentId, profile.display_name] as const;
        } catch {
          return [studentId, 'Học viên'] as const;
        }
      });
      return {
        items: lessons.sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at)),
        extraNames: new Map(extraEntries),
      };
    },
    { retainOnReload: true },
  );

  const enrollmentById = useMemo(() => {
    const map = new Map<string, Enrollment>();
    for (const row of workspace.enrollments) map.set(row.id, row);
    return map;
  }, [workspace.enrollments]);

  const mergedNames = useMemo(() => {
    const map = new Map<string, string>(workspace.studentNames);
    if (result.state === 'ready' && result.data) {
      for (const [id, name] of result.data.extraNames) {
        if (!map.has(id) || name !== 'Học viên') map.set(id, name);
      }
    }
    return map;
  }, [workspace.studentNames, result]);

  const summary = useMemo(() => {
    const items = result.state === 'ready' && result.data ? result.data.items : [];
    let completed = 0;
    let noShow = 0;
    let cancelled = 0;
    let missingNotes = 0;
    for (const item of items) {
      if (item.status === 'completed') {
        completed += 1;
        if (!item.has_notes) missingNotes += 1;
      } else if (item.status === 'no_show' || item.status === 'teacher_no_show') {
        noShow += 1;
      } else if (item.status === 'cancelled') {
        cancelled += 1;
      }
    }
    return { total: items.length, completed, noShow, cancelled, missingNotes };
  }, [result]);

  return (
    <div className="teacher-history-page">
      <Heading
        title="Lịch sử buổi dạy"
        description="Tra cứu các buổi dạy trong tối đa 30 ngày gần đây, kiểm tra nhận xét và trạng thái buổi."
        aside={
          <Link className="button secondary" to="/teacher">
            Về lịch dạy
          </Link>
        }
      />

      <section className="panel" aria-label="Bộ lọc lịch sử buổi dạy">
        <form
          className="teacher-filter-bar"
          onSubmit={(event) => {
            event.preventDefault();
            const next = new URLSearchParams();
            next.set('tu', draftFrom);
            next.set('den', draftTo);
            if (statusFilter) next.set('trang-thai', statusFilter);
            setParams(next, { replace: true });
          }}
        >
          <Field id="history-from" label="Từ ngày">
            <input
              id="history-from"
              type="date"
              value={draftFrom}
              onChange={(event) => setDraftFrom(event.target.value)}
            />
          </Field>
          <Field id="history-to" label="Đến ngày">
            <input
              id="history-to"
              type="date"
              value={draftTo}
              onChange={(event) => setDraftTo(event.target.value)}
            />
          </Field>
          <Field id="history-status" label="Trạng thái">
            <select
              id="history-status"
              value={statusFilter}
              onChange={(event) => {
                const next = new URLSearchParams(params);
                const val = event.target.value;
                if (val) next.set('trang-thai', val);
                else next.delete('trang-thai');
                setParams(next, { replace: true });
              }}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="completed">Đã hoàn thành</option>
              <option value="no_show">Vắng mặt</option>
              <option value="teacher_no_show">Giáo viên vắng</option>
              <option value="cancelled">Đã hủy</option>
              <option value="scheduled">Đã đặt</option>
            </select>
          </Field>
          <div className="teacher-filter-submit">
            <button className="button primary" type="submit">
              Xem lịch sử
            </button>
          </div>
        </form>
        <p className="muted" style={{ marginTop: 8 }}>
          Tối đa 30 ngày cho mỗi lần tra cứu theo giờ Việt Nam.
        </p>
      </section>

      {result.state === 'ready' && result.data && (
        <section className="teacher-kpi-grid section-gap" aria-label="Thống kê buổi dạy">
          <div className="teacher-kpi-card">
            <span>Tổng số buổi</span>
            <strong>{summary.total}</strong>
          </div>
          <div className="teacher-kpi-card">
            <span>Đã hoàn thành</span>
            <strong>{summary.completed}</strong>
          </div>
          <div className="teacher-kpi-card">
            <span>Vắng / Hủy</span>
            <strong>{summary.noShow + summary.cancelled}</strong>
          </div>
          <div className={'teacher-kpi-card' + (summary.missingNotes > 0 ? ' is-warn' : '')}>
            <span>Chưa lưu nhận xét</span>
            <strong>{summary.missingNotes}</strong>
          </div>
        </section>
      )}

      <section className="panel section-gap" aria-label="Danh sách buổi dạy">
        <div className="panel-heading">
          <h2>Danh sách buổi dạy</h2>
          {result.state === 'ready' && result.data && (
            <span className="pill">{result.data.items.length} buổi</span>
          )}
        </div>

        {range.error ? (
          <Notice error>{range.error}</Notice>
        ) : result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : !result.data || result.data.items.length === 0 ? (
          <Empty>Không có buổi dạy nào trong khoảng ngày và trạng thái đã chọn.</Empty>
        ) : (
          result.data.items.map((lesson) => {
            const studentName = resolveStudentName(lesson.student_id, mergedNames);
            const enrollment = enrollmentById.get(lesson.enrollment_id);
            return (
              <div className="list-row teacher-hub-row" key={lesson.id}>
                <span className={'teacher-avatar tone-' + avatarTone(lesson.student_id)}>
                  {studentInitials(studentName)}
                </span>
                <div className="row-copy">
                  <strong>
                    {studentName} · {fullDay(lesson.starts_at)} ·{' '}
                    {timeRange(lesson.starts_at, lesson.ends_at)}
                  </strong>
                  <span>
                    {enrollment ? enrollment.course_title_snapshot : 'Buổi học 1–1'}
                    {lesson.lesson_kind === 'diagnostic' ? ' · Đánh giá đầu vào' : ''}
                    {lesson.reschedule_count > 0
                      ? ` · Đổi lịch ${lesson.reschedule_count} lần`
                      : ''}
                    {' · '}
                    {lesson.has_notes ? 'Đã lưu nhận xét' : 'Chưa lưu nhận xét'}
                  </span>
                </div>
                <span className={'pill ' + (lesson.status === 'completed' ? 'positive' : '')}>
                  {lessonStatus[lesson.status]}
                </span>
                {lesson.status === 'completed' && (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() =>
                      setExpandedRecordingId((prev) => (prev === lesson.id ? null : lesson.id))
                    }
                  >
                    {expandedRecordingId === lesson.id ? 'Ẩn bản ghi' : 'Xem lại bản ghi'}
                  </button>
                )}
                <Link className="button secondary" to={'/teacher/buoi-hoc/' + lesson.id}>
                  Chi tiết
                </Link>
                {expandedRecordingId === lesson.id && (
                  <div style={{ flexBasis: '100%' }}>
                    <LessonRecordingPlayer lessonId={lesson.id} status={lesson.status} compact />
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
