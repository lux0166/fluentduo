import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { listPath, readStudentProfile, request, useLoad } from './api';
import type { Enrollment } from './api';
import { skillNames } from './assessment-data';
import { useCursorHistory } from './cursor-history';
import { fullDay, timeLabel } from './dates';
import {
  defaultHistoryRange,
  HISTORY_MODAL_TYPES,
  historyActions,
  historyMasteryDecisionLabels,
  historyRange,
  historyReviewRatingLabels,
  historyTypes,
} from './history-data';
import type { HistoryPage } from './history-data';
import { HistoryFilters } from './history-filters';
import { HistoryResource } from './history-resource';
import { LearningLinks } from './learning-links';
import { stageNames } from './stage-data';
import { Empty, Heading, keepFocusedControlVisible, LoadState, Modal, Notice } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import './learning-history.css';

export function LearningHistory({
  enrollment,
  role,
}: {
  enrollment: Enrollment;
  role: 'admin' | 'teacher';
}) {
  const [params, setParams] = useSearchParams();
  const [defaults] = useState(defaultHistoryRange);
  const from = params.get('tu') ?? defaults.from,
    to = params.get('den') ?? defaults.to;
  const type = params.get('nhom') ?? '',
    cursor = params.get('sau') ?? '';
  const range = historyRange(from, to, 90);
  const filterError =
    range.error ||
    (type && !Object.hasOwn(historyTypes, type) ? 'Chọn một loại nội dung trong bộ lọc.' : '');
  const selectedType = params.get('loai'),
    selectedId = params.get('noi-dung');
  const { previous, pushCursor, popCursor, clearHistory } = useCursorHistory(
    `history:${enrollment.id}:${from}:${to}:${type}`,
    cursor,
  );
  const focusTarget = useRef('');
  const returnTarget = useRef('history-results-title');
  const key = JSON.stringify([enrollment.id, from, to, type, cursor]);
  const { result, reload } = useLoad(key, (signal) =>
    filterError
      ? Promise.resolve(null)
      : Promise.all([
          request<HistoryPage>(
            listPath('/enrollments/' + enrollment.id + '/learning-history', {
              from: range.from,
              to: range.to,
              ...(type && { entity_type: type }),
              ...(cursor && { cursor }),
            }),
            { signal },
          ),
          readStudentProfile(enrollment.student_id, signal),
        ]).then(([page, profile]) => ({ ...page, studentName: profile.display_name })),
  );
  useEffect(() => {
    if (result.state !== 'loading' && focusTarget.current) {
      const element =
        document.getElementById(focusTarget.current) ??
        document.getElementById('history-results-title');
      element?.focus();
      if (element) keepFocusedControlVisible(element);
      focusTarget.current = '';
    }
  }, [result.state, selectedId]);
  function page(next: string, direction: 'next' | 'prev' | 'reset' = 'next') {
    if (direction === 'next') pushCursor(next);
    else if (direction === 'reset') clearHistory();
    const query = new URLSearchParams(params);
    query.set('ho-so', enrollment.id);
    query.set('tu', from);
    query.set('den', to);
    query.delete('loai');
    query.delete('noi-dung');
    if (next) query.set('sau', next);
    else query.delete('sau');
    focusTarget.current = 'history-results-title';
    setParams(query);
  }
  function close() {
    const query = new URLSearchParams(params);
    query.delete('loai');
    query.delete('noi-dung');
    setParams(query);
    focusTarget.current = returnTarget.current;
  }
  return (
    <div className="flex flex-col gap-5 learning-history">
      <Heading
        title="Nhật ký thay đổi"
        description={
          (result.state === 'ready' && result.data ? result.data.studentName + ' · ' : '') +
          enrollment.course_title_snapshot
        }
      />
      <LearningLinks role={role} enrollment={enrollment} />
      <Card aria-label="Nhật ký hồ sơ học">
        <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
          <HistoryFilters
            key={from + to + type}
            from={from}
            to={to}
            type={type}
            maxDays={90}
            apply={(start, end, kind) => {
              const query = new URLSearchParams({ 'ho-so': enrollment.id, tu: start, den: end });
              if (kind) query.set('nhom', kind);
              clearHistory();
              focusTarget.current = 'history-results-title';
              setParams(query);
              reload();
            }}
          />
          <h2 id="history-results-title" tabIndex={-1}>
            Các thay đổi trong khoảng đã chọn
          </h2>
          {filterError ? (
            <Notice error>{filterError}</Notice>
          ) : result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && {
                message: result.message,
                retry: () => {
                  focusTarget.current = 'history-results-title';
                  reload();
                },
              })}
            />
          ) : (
            result.data && (
              <>
                {result.data.items.length ? (
                  <ol className="history-events">
                    {result.data.items.map((event) => {
                      const meta = event.safe_metadata;
                      return (
                        <li key={event.id} aria-label={historyActions[event.action]}>
                          <div className="history-event-heading">
                            <h3>{historyActions[event.action]}</h3>
                            <time dateTime={event.created_at}>
                              {fullDay(event.created_at)} · {timeLabel(event.created_at)}
                            </time>
                          </div>
                          <p className="muted">
                            {event.actor_display_name ?? 'Không có thông tin người thực hiện'} ·{' '}
                            {historyTypes[event.entity_type]}
                          </p>
                          {meta.title && (
                            <p className="prose font-medium text-foreground">{meta.title}</p>
                          )}
                          {meta.reason && <p className="prose">{meta.reason}</p>}
                          <dl className="history-metadata">
                            {meta.skill && (
                              <div>
                                <dt>Kỹ năng</dt>
                                <dd>{skillNames[meta.skill]}</dd>
                              </div>
                            )}
                            {meta.score_percent !== undefined && (
                              <div>
                                <dt>Tỷ lệ đạt</dt>
                                <dd>{Math.round(meta.score_percent)}%</dd>
                              </div>
                            )}
                            {meta.score_value !== undefined && (
                              <div>
                                <dt>Kết quả</dt>
                                <dd>
                                  {meta.unit_label?.toLowerCase() === 'band' ? 'Band ' : ''}
                                  {String(Math.round(meta.score_value * 100) / 100).replace(
                                    '.',
                                    ',',
                                  )}
                                  {meta.score_max !== undefined
                                    ? '/' +
                                      String(Math.round(meta.score_max * 100) / 100).replace(
                                        '.',
                                        ',',
                                      )
                                    : meta.unit_label && meta.unit_label.toLowerCase() !== 'band'
                                      ? ' ' + meta.unit_label
                                      : ''}
                                </dd>
                              </div>
                            )}
                            {meta.rating && (
                              <div>
                                <dt>Mức độ ghi nhớ</dt>
                                <dd>{historyReviewRatingLabels[meta.rating] ?? meta.rating}</dd>
                              </div>
                            )}
                            {meta.turn_count !== undefined && (
                              <div>
                                <dt>Số lượt hội thoại</dt>
                                <dd>{meta.turn_count} lượt</dd>
                              </div>
                            )}
                            {meta.achieved_cefr && (
                              <div>
                                <dt>Trình độ đạt</dt>
                                <dd>{meta.achieved_cefr}</dd>
                              </div>
                            )}
                            {meta.mastery_decision && (
                              <div>
                                <dt>Kết luận chặng</dt>
                                <dd>
                                  {historyMasteryDecisionLabels[meta.mastery_decision] ??
                                    meta.mastery_decision}
                                </dd>
                              </div>
                            )}
                            {meta.revision !== undefined && (
                              <div>
                                <dt>Phiên bản lộ trình</dt>
                                <dd>{meta.revision}</dd>
                              </div>
                            )}
                            {meta.status && (
                              <div>
                                <dt>Trạng thái mục tiêu</dt>
                                <dd>
                                  {meta.previous_status
                                    ? stageNames[meta.previous_status] + ' → '
                                    : ''}
                                  {stageNames[meta.status]}
                                </dd>
                              </div>
                            )}
                            {meta.shift_days !== undefined && (
                              <div>
                                <dt>Gia hạn</dt>
                                <dd>{meta.shift_days} ngày</dd>
                              </div>
                            )}
                            {meta.attendance && (
                              <div>
                                <dt>Kết quả buổi học</dt>
                                <dd>{meta.attendance === 'attended' ? 'Đã học' : 'Vắng mặt'}</dd>
                              </div>
                            )}
                            {meta.new_score !== undefined && (
                              <div>
                                <dt>Điểm bài nộp</dt>
                                <dd>
                                  {meta.previous_score != null ? meta.previous_score + ' → ' : ''}
                                  {meta.new_score}/100
                                </dd>
                              </div>
                            )}
                            {meta.policy && (
                              <div>
                                <dt>Số buổi khi hủy</dt>
                                <dd>
                                  {meta.policy === 'late'
                                    ? 'Tính là đã sử dụng'
                                    : 'Hoàn lại buổi giữ chỗ'}
                                </dd>
                              </div>
                            )}
                          </dl>
                          {HISTORY_MODAL_TYPES.has(event.entity_type) ? (
                            <Button
                              type="button"
                              variant="outline"
                              id={'history-open-' + event.id}
                              onClick={() => {
                                returnTarget.current = 'history-open-' + event.id;
                                const query = new URLSearchParams(params);
                                query.set('ho-so', enrollment.id);
                                query.set('loai', event.entity_type);
                                query.set('noi-dung', event.entity_id);
                                setParams(query);
                              }}
                            >
                              Xem nội dung
                            </Button>
                          ) : role === 'teacher' &&
                            (event.entity_type === 'exam' ||
                              event.entity_type === 'ai_conversation' ||
                              event.entity_type === 'pce_evaluation') ? (
                            <Button variant="outline" asChild>
                              <Link
                                to={
                                  event.entity_type === 'exam'
                                    ? '/teacher/de-thi'
                                    : '/teacher/hoc-vien?ho-so=' + encodeURIComponent(enrollment.id)
                                }
                              >
                                {event.entity_type === 'exam'
                                  ? 'Mở kho đề thi'
                                  : 'Xem hồ sơ học viên'}
                              </Link>
                            </Button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <Empty>Không có thay đổi nào trong khoảng và loại nội dung đã chọn.</Empty>
                )}
                <div className="history-pagination flex flex-wrap gap-2">
                  {cursor && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        const next = popCursor();
                        page(next, 'prev');
                      }}
                    >
                      {previous.length ? 'Trang trước' : 'Về trang đầu'}
                    </Button>
                  )}
                  {result.data.next_cursor && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => page(result.data?.next_cursor ?? '')}
                    >
                      Trang sau
                    </Button>
                  )}
                </div>
              </>
            )
          )}
        </CardContent>
      </Card>
      {selectedId && selectedType && HISTORY_MODAL_TYPES.has(selectedType) && (
        <Modal title="Nội dung liên quan" close={close}>
          <p className="muted">
            Các chi tiết bên dưới có thể đã được cập nhật sau lần ghi nhận này.
          </p>
          {selectedType === 'lesson' && (
            <p className="muted">
              Chỉ giáo viên đứng lớp, học viên của buổi và quản trị được mở nội dung buổi học.
            </p>
          )}
          <HistoryResource
            enrollment={enrollment}
            type={selectedType}
            id={selectedId}
            canReadFeedback={role === 'admin'}
          />
        </Modal>
      )}
    </div>
  );
}
