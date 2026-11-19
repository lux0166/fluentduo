import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { collectPages, useLoad } from './api';
import type { Enrollment, Lesson } from './api';
import { defaultHistoryRange, historyRange } from './history-data';
import { HistoryFilters } from './history-filters';
import { LearningLinks } from './learning-links';
import {
  Empty,
  Heading,
  keepFocusedControlVisible,
  LessonRow,
  LoadState,
  Notice,
  TextLink,
} from './ui';
import './learning-history.css';

export function LearningJournal({ enrollment }: { enrollment: Enrollment }) {
  const [params, setParams] = useSearchParams();
  const [defaults] = useState(defaultHistoryRange);
  const from = params.get('tu') ?? defaults.from,
    to = params.get('den') ?? defaults.to;
  const range = historyRange(from, to, 30);
  const focusResults = useRef(false);
  const { result, reload } = useLoad(JSON.stringify([enrollment.id, from, to]), async (signal) => {
    if (range.error || !range.from || !range.to) return [];
    const rows = await collectPages<Lesson>('/lessons', { from: range.from, to: range.to }, signal);
    return rows
      .filter((row) => row.enrollment_id === enrollment.id && row.status !== 'scheduled')
      .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  });
  useEffect(() => {
    if (focusResults.current && result.state !== 'loading') {
      const target = document.getElementById('journal-results-title');
      target?.focus();
      if (target) keepFocusedControlVisible(target);
      focusResults.current = false;
    }
  }, [result.state]);
  return (
    <>
      <Heading title="Buổi học đã kết thúc" description={enrollment.course_title_snapshot} />
      <LearningLinks role="student" enrollment={enrollment} />
      <section className="panel learning-journal" aria-label="Lịch sử buổi học">
        <HistoryFilters
          key={from + to}
          from={from}
          to={to}
          maxDays={30}
          apply={(start, end) => {
            focusResults.current = true;
            setParams({ 'ho-so': enrollment.id, tu: start, den: end });
            reload();
          }}
        />
        <h2 id="journal-results-title" tabIndex={-1}>
          Buổi học trong khoảng đã chọn
        </h2>
        <p className="muted">
          Mở từng buổi để đọc nhận xét giáo viên đã lưu. Buổi đã hủy được giữ lại trong lịch sử.
        </p>
        {range.error ? (
          <Notice error>{range.error}</Notice>
        ) : result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && {
              message: result.message,
              retry: () => {
                focusResults.current = true;
                reload();
              },
            })}
          />
        ) : result.data.length ? (
          result.data.map((lesson) => (
            <LessonRow key={lesson.id} lesson={lesson} name={enrollment.course_title_snapshot}>
              <TextLink to={'/student/lich-hoc/' + lesson.id + '?ho-so=' + enrollment.id}>
                Xem buổi học
              </TextLink>
            </LessonRow>
          ))
        ) : (
          <Empty>
            Chưa có buổi học đã kết thúc trong khoảng này. Bạn có thể chọn khoảng ngày khác.
          </Empty>
        )}
      </section>
    </>
  );
}
