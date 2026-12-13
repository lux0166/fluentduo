import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { collectPages, request, useAction, useLoad } from './api';
import type { Input, Lesson, Output } from './api';
import { AvailabilityBatchModal } from './availability-batch-modal';
import { AvailabilityForm } from './availability-form';
import { availabilityTimeLabel, validateMaxLessonsPerDay } from './availability-data';
import type { Availability } from './availability-data';
export { validateMaxLessonsPerDay };
import { errorCode, errorMessage } from './copy';
import {
  dateKey,
  getUserTimezone,
  listSupportedTimezones,
  midnight,
  shiftDay,
  timezoneDisplayLabel,
  weekStart,
} from './dates';
import { uncertainWrite } from './setup-forms';
import { TeacherGoogleCalendarCard } from './teacher-google-calendar-card';
import {
  Empty,
  Field,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  Modal,
  Notice,
  TextLink,
  WeekControls,
} from './ui';
import './scheduling.css';

type AvailabilityRule = Output<'/api/v1/teacher-availability-rules'>['items'][number];
type CreateRuleInput = Input<'/api/v1/teacher-availability-rules'>;
type TeacherMeProfile = Output<'/api/v1/teachers/me/profile'>;

const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Thứ 2' },
  { value: 2, label: 'Thứ 3' },
  { value: 3, label: 'Thứ 4' },
  { value: 4, label: 'Thứ 5' },
  { value: 5, label: 'Thứ 6' },
  { value: 6, label: 'Thứ 7' },
  { value: 0, label: 'Chủ nhật' },
] as const;

const BUFFER_OPTIONS = [0, 5, 10, 15, 20, 30] as const;

function weekdayLabel(weekday: number): string {
  return WEEKDAY_OPTIONS.find((item) => item.value === weekday)?.label ?? `Thứ ${weekday}`;
}

/** Count non-cancelled lessons per availability slot (matches backend availability.repository.ts). */
export function countActiveLessonsByAvailability(
  lessons: readonly Pick<Lesson, 'availability_id' | 'status'>[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const lesson of lessons) {
    if (lesson.status === 'cancelled') continue;
    counts.set(lesson.availability_id, (counts.get(lesson.availability_id) ?? 0) + 1);
  }
  return counts;
}

export function AvailabilityDeleteConfirmation({
  availability,
  activeLessonCount,
  busy,
  error,
  unknownDelete,
  onClose,
  onConfirmDelete,
}: {
  availability: Pick<Availability, 'starts_at' | 'ends_at'>;
  activeLessonCount: number;
  busy: boolean;
  error?: string | undefined;
  unknownDelete: boolean;
  onClose: () => void;
  onConfirmDelete: () => void;
}) {
  const blocked = activeLessonCount > 0;
  return (
    <>
      <p>Xóa khung giờ rảnh này? Học viên sẽ không thể đặt thêm buổi trong khoảng này.</p>
      {blocked && (
        <Notice tone="warning">
          Khung giờ này đang có {activeLessonCount} buổi học nên hệ thống sẽ giữ lại để bảo vệ lịch
          học.
        </Notice>
      )}
      <p className="muted">
        {availabilityTimeLabel(availability.starts_at)}
        <br />
        đến {availabilityTimeLabel(availability.ends_at)}
      </p>
      {error && <Notice error>{error}</Notice>}
      {unknownDelete && (
        <p className="notice notice-error" role="status">
          Chưa xác nhận được kết quả xóa. Hãy tải lại danh sách để kiểm tra khung giờ.
        </p>
      )}
      <div className="form-actions">
        <button className="button secondary" disabled={busy} onClick={onClose}>
          {unknownDelete ? 'Đóng' : 'Giữ khung giờ'}
        </button>
        {unknownDelete ? (
          <button className="button secondary" disabled={busy} onClick={onClose}>
            Tải lại danh sách
          </button>
        ) : (
          <button
            className="button destructive"
            disabled={busy || blocked}
            onClick={onConfirmDelete}
          >
            {busy ? 'Đang xóa…' : 'Xóa giờ rảnh'}
          </button>
        )}
      </div>
    </>
  );
}

export function TeacherAvailability({
  teacherId,
  teacherName,
  scheduleHref = '/teacher',
  lessonDetailBase = '/teacher/buoi-hoc',
}: {
  teacherId: string;
  teacherName?: string;
  scheduleHref?: string;
  lessonDetailBase?: string;
}) {
  const [params, setParams] = useSearchParams();
  const week = params.get('tuan');
  const validWeek =
    week &&
    /^\d{4}-\d{2}-\d{2}$/.test(week) &&
    Number.isFinite(Date.parse(week + 'T00:00:00Z')) &&
    new Date(week + 'T00:00:00Z').toISOString().slice(0, 10) === week;
  const start = validWeek ? weekStart(week) : weekStart();
  const [tab, setTab] = useState<'week' | 'recurring'>('week');
  const [editing, setEditing] = useState<{ row?: Availability }>();
  const [batchOpen, setBatchOpen] = useState(false);
  function setStart(value: string) {
    const next = new URLSearchParams(params);
    next.set('tuan', value);
    setParams(next, { replace: true });
  }
  const [removing, setRemoving] = useState<Availability>(),
    [unknownDelete, setUnknownDelete] = useState(false);
  const [message, setMessage] = useState('');
  const action = useAction();
  const returnFocus = useRef<string | undefined>(undefined);
  function closeRemoval() {
    returnFocus.current = removing ? 'availability-delete-' + removing.id : 'availability-add';
    setRemoving(undefined);
    reload();
  }
  const { result, reload } = useLoad(teacherId + ':' + start, async (signal) => {
    const [rows, lessons] = await Promise.all([
      collectPages<Availability>(
        '/teacher-availabilities',
        { teacher_id: teacherId, from: midnight(start), to: midnight(shiftDay(start, 7)) },
        signal,
      ),
      collectPages<Lesson>(
        '/lessons',
        { teacher_id: teacherId, from: midnight(start), to: midnight(shiftDay(start, 7)) },
        signal,
      ).catch(() => [] as Lesson[]),
    ]);
    const lessonCounts = countActiveLessonsByAvailability(lessons);
    return {
      rows: rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.id.localeCompare(b.id)),
      lessonCounts,
    };
  });
  useEffect(() => {
    if (!editing && !removing && !batchOpen && result.state !== 'loading' && returnFocus.current) {
      const target =
        document.getElementById(returnFocus.current) ?? document.getElementById('availability-add');
      if (target) {
        target.focus();
        keepFocusedControlVisible(target);
      }
      returnFocus.current = undefined;
    }
  }, [editing, removing, batchOpen, result.state]);
  const activeTzLabel = timezoneDisplayLabel(getUserTimezone()).replace(/^Giờ\s+/i, '');
  return (
    <>
      <Heading
        title="Giờ rảnh"
        description={
          teacherName
            ? `Quản lý giờ nhận lịch của ${teacherName}. Múi giờ hiển thị: ${activeTzLabel}.`
            : `Mở thời gian có thể nhận buổi học. Múi giờ hiển thị: ${activeTzLabel}.`
        }
        aside={
          tab === 'week' ? (
            <div className="availability-heading-actions">
              <button
                id="availability-batch"
                type="button"
                className="button secondary"
                onClick={() => {
                  action.clearError();
                  setMessage('');
                  setBatchOpen(true);
                }}
              >
                Lặp lại / Sao chép
              </button>
              <button
                id="availability-add"
                className="button primary"
                onClick={() => {
                  action.clearError();
                  setMessage('');
                  setEditing({});
                }}
              >
                Thêm giờ rảnh
              </button>
            </div>
          ) : undefined
        }
      />
      {message && <Notice>{message}</Notice>}
      {action.error && !removing && <Notice error>{action.error}</Notice>}
      {!teacherName && (
        <div className="section-gap">
          <TeacherGoogleCalendarCard teacherId={teacherId} onSynced={reload} />
        </div>
      )}
      <div className="section-gap" role="tablist" aria-label="Chế độ thiết lập giờ rảnh">
        <div className="form-actions">
          <button
            id="availability-tab-week"
            type="button"
            role="tab"
            aria-selected={tab === 'week'}
            className={tab === 'week' ? 'button primary' : 'button secondary'}
            onClick={() => setTab('week')}
          >
            Khung giờ tuần
          </button>
          <button
            id="availability-tab-recurring"
            type="button"
            role="tab"
            aria-selected={tab === 'recurring'}
            className={tab === 'recurring' ? 'button primary' : 'button secondary'}
            onClick={() => setTab('recurring')}
          >
            Lịch lặp hàng tuần &amp; Giới hạn
          </button>
        </div>
      </div>
      {tab === 'recurring' ? (
        <RecurringAndLimitsSection
          teacherId={teacherId}
          allowSelfLimits={!teacherName}
          onMaterialized={() => reload()}
          onSavedMessage={(text) => setMessage(text)}
        />
      ) : (
        <section className="panel" aria-labelledby="availability-week-title">
          <div className="panel-heading">
            <h2 id="availability-week-title">Khung giờ trong tuần</h2>
            <WeekControls
              start={start}
              change={(next) => {
                action.clearError();
                setStart(next);
                setMessage('');
              }}
            />
          </div>
          <p className="muted availability-list-help">
            Khung giờ đã có buổi học vẫn được hiển thị ở đây.
          </p>
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : !result.data.rows.length ? (
            <Empty>Chưa có khung giờ rảnh trong tuần này.</Empty>
          ) : (
            result.data.rows.map((row) => {
              const bookedCount = result.data.lessonCounts.get(row.id) ?? 0;
              return (
                <article
                  className="availability-row"
                  key={row.id}
                  aria-label={'Giờ rảnh ' + availabilityTimeLabel(row.starts_at)}
                >
                  <dl>
                    <div>
                      <dt>Bắt đầu</dt>
                      <dd>{availabilityTimeLabel(row.starts_at)}</dd>
                    </div>
                    <div>
                      <dt>Kết thúc</dt>
                      <dd>{availabilityTimeLabel(row.ends_at)}</dd>
                    </div>
                  </dl>
                  <div className="availability-actions">
                    {bookedCount > 0 && <span className="pill">Có {bookedCount} buổi học</span>}
                    <button
                      id={'availability-edit-' + row.id}
                      className="button secondary"
                      onClick={() => {
                        action.clearError();
                        setMessage('');
                        setEditing({ row });
                      }}
                    >
                      Sửa giờ rảnh
                    </button>
                    <button
                      id={'availability-delete-' + row.id}
                      className="button secondary"
                      onClick={() => {
                        action.clearError();
                        setMessage('');
                        setUnknownDelete(false);
                        setRemoving(row);
                      }}
                    >
                      Xóa giờ rảnh
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}
      <div className="section-gap">
        <TextLink to={scheduleHref}>Xem lịch dạy đã đặt</TextLink>
      </div>
      {editing && (
        <AvailabilityForm
          teacherId={teacherId}
          initial={editing.row}
          close={() => {
            returnFocus.current = editing.row
              ? 'availability-edit-' + editing.row.id
              : 'availability-add';
            setEditing(undefined);
            reload();
          }}
          saved={(row, confirmation) => {
            action.clearError();
            returnFocus.current = 'availability-edit-' + row.id;
            setEditing(undefined);
            setStart(weekStart(dateKey(row.starts_at)));
            setMessage(confirmation);
            reload();
          }}
        />
      )}
      {removing && (
        <Modal title="Xóa giờ rảnh" close={closeRemoval} busy={action.busy}>
          <AvailabilityDeleteConfirmation
            availability={removing}
            activeLessonCount={
              result.state === 'ready' ? (result.data.lessonCounts.get(removing.id) ?? 0) : 0
            }
            busy={action.busy}
            error={action.error}
            unknownDelete={unknownDelete}
            onClose={closeRemoval}
            onConfirmDelete={() =>
              void action.run(
                async () => {
                  try {
                    await request('/teacher-availabilities/' + removing.id, {
                      method: 'DELETE',
                      body: { version: removing.version },
                    });
                    closeRemoval();
                    setMessage('Đã xóa giờ rảnh.');
                  } catch (error) {
                    if (uncertainWrite(error)) {
                      setUnknownDelete(true);
                      return;
                    }
                    if (['VERSION_CONFLICT', 'NOT_FOUND'].includes(errorCode(error))) {
                      closeRemoval();
                    }
                    throw error;
                  }
                },
                (error) =>
                  errorCode(error) === 'CONTAINS_LESSONS'
                    ? 'Khung giờ này đã có buổi học nên không thể xóa. Hãy kiểm tra lịch dạy.'
                    : errorMessage(error),
              )
            }
          />
        </Modal>
      )}
      {batchOpen && (
        <AvailabilityBatchModal
          teacherId={teacherId}
          focusDay={start}
          weekStartKey={start}
          currentWeekAvailabilities={result.state === 'ready' ? result.data.rows : undefined}
          lessonDetailBase={lessonDetailBase}
          close={() => {
            returnFocus.current = 'availability-batch';
            setBatchOpen(false);
          }}
          onCompleted={(confirmation) => {
            action.clearError();
            returnFocus.current = 'availability-batch';
            setBatchOpen(false);
            setMessage(confirmation);
            reload();
          }}
        />
      )}
    </>
  );
}

function RecurringAndLimitsSection({
  teacherId,
  allowSelfLimits,
  onMaterialized,
  onSavedMessage,
}: {
  teacherId: string;
  allowSelfLimits: boolean;
  onMaterialized: () => void;
  onSavedMessage: (message: string) => void;
}) {
  const [weekday, setWeekday] = useState<number>(1);
  const [localStart, setLocalStart] = useState('19:00');
  const [localEnd, setLocalEnd] = useState('21:00');
  const [timezone, setTimezone] = useState(() => getUserTimezone());
  const [materializeDays, setMaterializeDays] = useState(28);
  const [bufferMinutes, setBufferMinutes] = useState<number>(0);
  const [maxLessonsPerDay, setMaxLessonsPerDay] = useState<string>('');
  const [maxLessonsError, setMaxLessonsError] = useState('');
  const [limitsInitializedFor, setLimitsInitializedFor] = useState('');
  const [localNotice, setLocalNotice] = useState('');

  const ruleAction = useAction();
  const limitsAction = useAction();

  const { result, reload } = useLoad(
    `recurring-rules:${teacherId}:${allowSelfLimits ? 'self' : 'admin'}`,
    async (signal) => {
      const [rulesRes, profile] = await Promise.all([
        request<{ items: AvailabilityRule[] }>(
          '/teacher-availability-rules?teacher_id=' + encodeURIComponent(teacherId),
          { signal },
        ),
        allowSelfLimits
          ? request<TeacherMeProfile>('/teachers/me/profile', { signal }).catch(() => null)
          : Promise.resolve(null),
      ]);
      return { rules: rulesRes.items, profile };
    },
  );

  const profile = result.state === 'ready' ? result.data.profile : null;
  useEffect(() => {
    if (!profile) return;
    const stamp = `${profile.user_id}:${profile.version}`;
    if (limitsInitializedFor === stamp) return;
    setLimitsInitializedFor(stamp);
    setBufferMinutes(profile.buffer_minutes);
    setMaxLessonsPerDay(
      profile.max_lessons_per_day === null ? '' : String(profile.max_lessons_per_day),
    );
    if (profile.timezone) setTimezone(profile.timezone);
  }, [limitsInitializedFor, profile]);

  const timezoneOptions = (() => {
    const supported = listSupportedTimezones();
    return timezone && !supported.includes(timezone) ? [timezone, ...supported] : supported;
  })();

  if (result.state !== 'ready') {
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  }

  return (
    <div className="section-gap">
      {localNotice && <Notice>{localNotice}</Notice>}

      {profile && (
        <section className="panel" aria-labelledby="teacher-limits-title">
          <div className="panel-heading">
            <div>
              <h2 id="teacher-limits-title">Nghỉ giữa buổi &amp; Giới hạn buổi mỗi ngày</h2>
              <p className="muted">
                Áp dụng tự động khi hệ thống tính các khung giờ trống cho học viên đặt lịch.
              </p>
            </div>
          </div>
          <form
            className="form-grid"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              setLocalNotice('');
              const maxError = validateMaxLessonsPerDay(maxLessonsPerDay);
              if (maxError) {
                setMaxLessonsError(maxError);
                document.getElementById('teacher-max-lessons-day')?.focus();
                return;
              }
              setMaxLessonsError('');
              const trimmedMax = maxLessonsPerDay.trim();
              const parsedMax = trimmedMax === '' ? null : Number(trimmedMax);
              void limitsAction.run(async () => {
                const updated = await limitsAction.send<TeacherMeProfile>('/teachers/me/profile', {
                  method: 'PATCH',
                  body: {
                    buffer_minutes: bufferMinutes,
                    max_lessons_per_day: parsedMax,
                    version: profile.version,
                  },
                });
                setLimitsInitializedFor(`${updated.user_id}:${updated.version}`);
                setLocalNotice('Đã lưu thời gian nghỉ giữa buổi và giới hạn buổi/ngày.');
                onSavedMessage('Đã cập nhật cấu hình giờ nghỉ và giới hạn dạy mỗi ngày.');
                reload();
              });
            }}
          >
            <Field id="teacher-buffer-minutes" label="Thời gian nghỉ giữa các buổi">
              <select
                id="teacher-buffer-minutes"
                value={bufferMinutes}
                onChange={(event) => setBufferMinutes(Number(event.target.value))}
              >
                {BUFFER_OPTIONS.map((mins) => (
                  <option key={mins} value={mins}>
                    {mins === 0 ? 'Không cần nghỉ (0 phút)' : `${mins} phút`}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              id="teacher-max-lessons-day"
              label="Số buổi tối đa mỗi ngày (để trống nếu không giới hạn)"
              error={maxLessonsError}
            >
              <input
                id="teacher-max-lessons-day"
                type="number"
                min={1}
                max={20}
                step={1}
                placeholder="Không giới hạn"
                value={maxLessonsPerDay}
                aria-invalid={Boolean(maxLessonsError)}
                aria-describedby={maxLessonsError ? 'teacher-max-lessons-day-error' : undefined}
                onChange={(event) => {
                  setMaxLessonsPerDay(event.target.value);
                  if (maxLessonsError) setMaxLessonsError('');
                }}
              />
            </Field>
            {limitsAction.error && <Notice error>{limitsAction.error}</Notice>}
            <div className="form-actions">
              <button
                id="teacher-limits-save"
                type="submit"
                className="button primary"
                disabled={limitsAction.busy}
              >
                {limitsAction.busy ? 'Đang lưu…' : 'Lưu giới hạn dạy'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="panel section-gap" aria-labelledby="recurring-rules-title">
        <div className="panel-heading">
          <div>
            <h2 id="recurring-rules-title">Lịch lặp hàng tuần</h2>
            <p className="muted">
              Tạo quy tắc theo thứ và múi giờ địa phương; hệ thống tự sinh khung giờ và bỏ qua ngày
              đã có lịch hoặc bị trùng.
            </p>
          </div>
          <div className="availability-heading-actions">
            <button
              id="recurring-materialize-now"
              type="button"
              className="button secondary"
              disabled={ruleAction.busy || result.data.rules.length === 0}
              onClick={() => {
                setLocalNotice('');
                void ruleAction.run(async () => {
                  const res = await ruleAction.send<
                    Output<'/api/v1/teacher-availability-rules/materialize', 'post', 200>
                  >('/teacher-availability-rules/materialize', {
                    method: 'POST',
                    body: { teacher_id: teacherId, horizon_days: 28 },
                  });
                  const msg = `Đã đồng bộ ${res.created_count} khung giờ mới (bỏ qua ${res.skipped_count} khung đã có/trùng).`;
                  setLocalNotice(msg);
                  onSavedMessage(msg);
                  onMaterialized();
                  reload();
                });
              }}
            >
              {ruleAction.busy ? 'Đang đồng bộ…' : 'Tạo khung giờ 28 ngày tới'}
            </button>
          </div>
        </div>

        <form
          className="form-grid"
          onSubmit={(event) => {
            event.preventDefault();
            setLocalNotice('');
            void ruleAction.run(async () => {
              const body: CreateRuleInput = {
                teacher_id: teacherId,
                weekday,
                local_start: localStart,
                local_end: localEnd,
                timezone,
                materialize_days: materializeDays,
              };
              const res = await ruleAction.send<
                Output<'/api/v1/teacher-availability-rules', 'post', 201>
              >('/teacher-availability-rules', {
                method: 'POST',
                body,
              });
              const msg = `Đã thêm lịch lặp ${weekdayLabel(res.rule.weekday)} (${res.rule.local_start}–${res.rule.local_end}) và tạo ${res.materialized_count} khung giờ.`;
              setLocalNotice(msg);
              onSavedMessage(msg);
              onMaterialized();
              reload();
            });
          }}
        >
          <Field id="recurring-weekday" label="Thứ trong tuần">
            <select
              id="recurring-weekday"
              value={weekday}
              onChange={(event) => setWeekday(Number(event.target.value))}
            >
              {WEEKDAY_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <Field id="recurring-local-start" label="Bắt đầu">
            <input
              id="recurring-local-start"
              type="time"
              required
              value={localStart}
              onChange={(event) => setLocalStart(event.target.value)}
            />
          </Field>
          <Field id="recurring-local-end" label="Kết thúc">
            <input
              id="recurring-local-end"
              type="time"
              required
              value={localEnd}
              onChange={(event) => setLocalEnd(event.target.value)}
            />
          </Field>
          <Field id="recurring-timezone" label="Múi giờ quy tắc">
            <select
              id="recurring-timezone"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            >
              {timezoneOptions.map((tz) => (
                <option key={tz} value={tz}>
                  {timezoneDisplayLabel(tz)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="recurring-materialize-days" label="Tạo trước cho">
            <select
              id="recurring-materialize-days"
              value={materializeDays}
              onChange={(event) => setMaterializeDays(Number(event.target.value))}
            >
              <option value={14}>14 ngày</option>
              <option value={28}>28 ngày (4 tuần)</option>
              <option value={56}>56 ngày (8 tuần)</option>
            </select>
          </Field>
          {ruleAction.error && <Notice error>{ruleAction.error}</Notice>}
          <div className="form-actions">
            <button
              id="recurring-rule-add"
              type="submit"
              className="button primary"
              disabled={ruleAction.busy}
            >
              {ruleAction.busy ? 'Đang tạo…' : 'Thêm lịch lặp'}
            </button>
          </div>
        </form>

        <div className="section-gap">
          {result.data.rules.length === 0 ? (
            <Empty>Chưa có quy tắc lặp hàng tuần nào.</Empty>
          ) : (
            result.data.rules.map((rule) => (
              <article
                key={rule.id}
                className="availability-row"
                aria-label={`Lịch lặp ${weekdayLabel(rule.weekday)} ${rule.local_start} - ${rule.local_end}`}
              >
                <dl>
                  <div>
                    <dt>Thứ</dt>
                    <dd>{weekdayLabel(rule.weekday)}</dd>
                  </div>
                  <div>
                    <dt>Khung giờ</dt>
                    <dd>
                      {rule.local_start} – {rule.local_end} ({timezoneDisplayLabel(rule.timezone)})
                    </dd>
                  </div>
                  <div>
                    <dt>Hiệu lực từ</dt>
                    <dd>
                      {rule.effective_from}
                      {rule.effective_until ? ` đến ${rule.effective_until}` : ''}
                    </dd>
                  </div>
                </dl>
                <div className="availability-actions">
                  <span className="pill">{rule.active ? 'Đang bật' : 'Tạm tắt'}</span>
                  <button
                    id={`recurring-delete-${rule.id}`}
                    type="button"
                    className="button secondary"
                    disabled={ruleAction.busy}
                    onClick={() => {
                      setLocalNotice('');
                      void ruleAction.run(async () => {
                        await request(
                          '/teacher-availability-rules/' + encodeURIComponent(rule.id),
                          {
                            method: 'DELETE',
                          },
                        );
                        setLocalNotice('Đã xóa quy tắc lặp hàng tuần.');
                        reload();
                      });
                    }}
                  >
                    Xóa quy tắc
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
