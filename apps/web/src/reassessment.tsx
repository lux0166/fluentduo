import { useId, useState } from 'react';
import { Link } from 'react-router';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { skillNames } from './assessment-data';
import { calendarDate, dateKey, fullDay, timeLabel } from './dates';
import {
  formatCheckpointDelta,
  formatCheckpointScore,
  formatScaleSubtitle,
  resolveRubricMetadata,
} from './rubric-catalog';
import type { CheckpointWithRubric } from './rubric-catalog';
import { CancelCycle } from './submission-history';
import { Empty, Field, LoadState, Modal, Notice } from './ui';
import './learning-cycles.css';

type Page = Output<'/api/v1/enrollments/{id}/reassessment-checkpoints'>;
type Checkpoint = CheckpointWithRubric;
type Measurement = Page['measurement_options'][number];
const statusNames = {
  upcoming: 'Chưa đến mốc',
  due: 'Đến mốc đánh giá',
  completed: 'Đã tái đánh giá',
  cancelled: 'Đã hủy',
};
const listPath = (id: string) => '/enrollments/' + id + '/reassessment-checkpoints';

function CheckpointComparison({ checkpoint }: { checkpoint: Checkpoint }) {
  if (!checkpoint.comparison) return null;
  const comparison = checkpoint.comparison;
  const rubric = resolveRubricMetadata(
    checkpoint.rubric_version,
    undefined,
    comparison.rubric ?? checkpoint.rubric,
  );
  return (
    <section className="cycle-comparison" aria-label="Kết quả tái đánh giá">
      <h4>So sánh kết quả</h4>
      <p className="muted">
        {comparison.baseline
          ? calendarDate(comparison.baseline.assessed_at) +
            ' · ' +
            timeLabel(comparison.baseline.assessed_at)
          : ''}{' '}
        →{' '}
        {comparison.latest
          ? calendarDate(comparison.latest.assessed_at) +
            ' · ' +
            timeLabel(comparison.latest.assessed_at)
          : ''}{' '}
        · {formatScaleSubtitle(rubric)} · Cùng thang đánh giá
      </p>
      <div className="checkpoint-comparison">
        {comparison.skills.map((row) => (
          <div key={row.skill}>
            <strong>{skillNames[row.skill]}</strong>
            <span>
              {formatCheckpointScore(row.baseline, rubric)} →{' '}
              {formatCheckpointScore(row.latest, rubric)}
              {row.delta !== null && <> · {formatCheckpointDelta(row.delta, rubric)}</>}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
export function ReassessmentCheckpoints({
  enrollmentId,
  revision = '',
  onAssess,
  role,
}: {
  enrollmentId: string;
  revision?: string;
  onAssess?: (() => void) | undefined;
  role: 'admin' | 'teacher' | 'student';
}) {
  const [cursor, setCursor] = useState(''),
    [previous, setPrevious] = useState<string[]>([]),
    [creating, setCreating] = useState(false),
    [completing, setCompleting] = useState<Checkpoint>(),
    [cancelling, setCancelling] = useState<Checkpoint>(),
    [message, setMessage] = useState('');
  const { result, reload } = useLoad(enrollmentId + revision + cursor, (signal) =>
    request<Page>(
      listPath(enrollmentId) +
        '?limit=10' +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { signal },
    ),
  );
  function saved() {
    setCreating(false);
    setCompleting(undefined);
    setCancelling(undefined);
    reload();
  }
  const canManage = role === 'teacher' && result.state === 'ready' && result.data.can_manage;
  return (
    <section className="panel section-gap" aria-label="Mốc tái đánh giá">
      <div className="panel-heading">
        <h2>Mốc tái đánh giá</h2>
        {canManage && (
          <button
            className="button secondary"
            disabled={!result.data.measurement_options.length}
            onClick={() => setCreating(true)}
          >
            Đặt mốc tái đánh giá
          </button>
        )}
      </div>
      {message && <Notice>{message}</Notice>}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {!result.data.items.length && (
            <Empty>
              {canManage && !result.data.measurement_options.length
                ? 'Công bố đánh giá đầu tiên để đặt mốc tái đánh giá.'
                : 'Chưa có mốc tái đánh giá.'}
            </Empty>
          )}
          {result.data.items.map((row) => (
            <article className="checkpoint-card" key={row.id} aria-label={row.reason}>
              <div className="checkpoint-heading">
                <h3>{row.reason}</h3>
                <span
                  className={
                    'pill ' +
                    (row.status === 'completed'
                      ? 'positive'
                      : row.status === 'due'
                        ? 'pending'
                        : '')
                  }
                >
                  {statusNames[row.status]}
                </span>
              </div>
              <p>
                {row.trigger_kind === 'date'
                  ? 'Ngày hẹn: ' + calendarDate(row.due_date ?? '')
                  : 'Mốc sau ' + row.completed_lessons + ' buổi học thêm.'}
              </p>
              {row.trigger_kind === 'completed_lessons' && (
                <p className="muted">
                  Đã học thêm {row.completed_since} buổi
                  {row.remaining_lessons !== null && row.remaining_lessons > 0
                    ? ' · Còn ' + row.remaining_lessons + ' buổi'
                    : ''}
                  .
                </p>
              )}
              {row.plan_progress && (
                <p className="muted">
                  Lộ trình phiên bản {row.plan_progress.revision} · Đã hoàn thành{' '}
                  {row.plan_progress.completed}/{row.plan_progress.total} mục tiêu.
                </p>
              )}
              <CheckpointComparison checkpoint={row} />
              {row.cancellation_reason && <p className="prose">{row.cancellation_reason}</p>}
              {canManage && ['upcoming', 'due'].includes(row.status) && (
                <div className="form-actions">
                  {onAssess && (
                    <button className="button secondary" onClick={onAssess}>
                      Đánh giá lại
                    </button>
                  )}
                  <button
                    className="button secondary"
                    disabled={
                      !result.data.measurement_options.some(
                        (option) =>
                          option.id !== row.baseline_assessment_id &&
                          option.rubric_version === row.rubric_version &&
                          Date.parse(option.assessed_at) > Date.parse(row.baseline_assessed_at) &&
                          Date.parse(option.assessed_at) >= Date.parse(row.created_at),
                      )
                    }
                    onClick={() => setCompleting(row)}
                  >
                    Gắn kết quả tái đánh giá
                  </button>
                  <button className="text-button" onClick={() => setCancelling(row)}>
                    Hủy mốc
                  </button>
                </div>
              )}
              {row.status === 'completed' && (
                <div className="form-actions">
                  <Link
                    className="text-link"
                    to={
                      (role === 'teacher' ? '/teacher/hoc-vien' : '/' + role + '/lo-trinh') +
                      '?ho-so=' +
                      enrollmentId
                    }
                  >
                    {role === 'teacher'
                      ? 'Xem bằng chứng và điều chỉnh lộ trình'
                      : 'Xem mục tiêu và bằng chứng'}
                  </Link>
                </div>
              )}
            </article>
          ))}
          {(previous.length > 0 || result.data.next_cursor) && (
            <div className="form-actions">
              {previous.length > 0 && (
                <button
                  className="button secondary"
                  onClick={() => {
                    setCursor(previous.at(-1) ?? '');
                    setPrevious(previous.slice(0, -1));
                  }}
                >
                  Mốc mới hơn
                </button>
              )}
              {result.data.next_cursor && (
                <button
                  className="button secondary"
                  onClick={() => {
                    setPrevious([...previous, cursor]);
                    setCursor(result.data.next_cursor ?? '');
                  }}
                >
                  Mốc trước
                </button>
              )}
            </div>
          )}
          {creating && (
            <CheckpointForm
              enrollmentId={enrollmentId}
              options={result.data.measurement_options}
              close={() => setCreating(false)}
              saved={() => {
                saved();
                setMessage('Đã đặt mốc tái đánh giá.');
              }}
            />
          )}
          {completing && (
            <CompleteCheckpoint
              checkpoint={completing}
              options={result.data.measurement_options}
              close={() => setCompleting(undefined)}
              saved={() => {
                saved();
                setMessage('Đã ghi nhận kết quả tái đánh giá.');
              }}
            />
          )}
          {cancelling && (
            <CancelCycle
              title="Hủy mốc tái đánh giá"
              path={'/reassessment-checkpoints/' + cancelling.id + '/cancellations'}
              close={() => setCancelling(undefined)}
              saved={() => {
                saved();
                setMessage('Đã hủy mốc tái đánh giá. Các kết quả đã công bố vẫn được giữ.');
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
function CheckpointForm({
  enrollmentId,
  options,
  close,
  saved,
}: {
  enrollmentId: string;
  options: Measurement[];
  close: () => void;
  saved: () => void;
}) {
  const [base, setBase] = useState(options[0]?.id ?? ''),
    [trigger, setTrigger] = useState<'date' | 'completed_lessons'>('completed_lessons'),
    [date, setDate] = useState(''),
    [count, setCount] = useState(''),
    [reason, setReason] = useState('');
  const id = useId(),
    action = useAction();
  return (
    <Modal title="Đặt mốc tái đánh giá" close={close} busy={action.busy}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () => {
            await action.send(
              listPath(enrollmentId),
              {
                method: 'POST',
                body: {
                  baseline_assessment_id: base,
                  trigger_kind: trigger,
                  due_date: trigger === 'date' ? date : null,
                  completed_lessons: trigger === 'completed_lessons' ? Number(count) : null,
                  reason: reason.trim(),
                } satisfies Input<'/api/v1/enrollments/{id}/reassessment-checkpoints'>,
              },
              true,
            );
            saved();
          });
        }}
      >
        <Field
          id={id + '-base'}
          label="Kết quả làm mốc so sánh"
          {...(options.length === 30 && { help: 'Hiển thị 30 lần đánh giá gần nhất.' })}
        >
          <select
            id={id + '-base'}
            value={base}
            required
            disabled={action.busy}
            onChange={(event) => setBase(event.target.value)}
          >
            {options.map((row) => {
              const rubric = resolveRubricMetadata(row.rubric_version);
              return (
                <option key={row.id} value={row.id}>
                  {fullDay(row.assessed_at)} · {timeLabel(row.assessed_at)}
                  {row.rubric_version !== 'internal-v1' ? ' · ' + rubric.title : ''}
                </option>
              );
            })}
          </select>
        </Field>
        <Field id={id + '-kind'} label="Thời điểm đánh giá lại">
          <select
            id={id + '-kind'}
            value={trigger}
            disabled={action.busy}
            onChange={(event) => setTrigger(event.target.value as typeof trigger)}
          >
            <option value="completed_lessons">Sau một số buổi học thêm</option>
            <option value="date">Vào một ngày</option>
          </select>
        </Field>
        {trigger === 'completed_lessons' ? (
          <Field
            id={id + '-count'}
            label="Số buổi học thêm"
            help="Chỉ tính các buổi hoàn thành kể từ khi đặt mốc."
          >
            <input
              id={id + '-count'}
              type="number"
              min={1}
              max={10000}
              step={1}
              required
              value={count}
              disabled={action.busy}
              onChange={(event) => setCount(event.target.value)}
            />
          </Field>
        ) : (
          <Field id={id + '-date'} label="Ngày đánh giá lại">
            <input
              id={id + '-date'}
              type="date"
              min={dateKey(new Date())}
              required
              value={date}
              disabled={action.busy}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        )}
        <Field id={id + '-reason'} label="Điều cần đánh giá lại">
          <textarea
            id={id + '-reason'}
            rows={3}
            required
            maxLength={2000}
            value={reason}
            disabled={action.busy}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Quay lại
          </button>
          <button className="button primary" disabled={action.busy || !reason.trim()}>
            {action.busy ? 'Đang lưu…' : 'Đặt mốc tái đánh giá'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function CompleteCheckpoint({
  checkpoint,
  options,
  close,
  saved,
}: {
  checkpoint: Checkpoint;
  options: Measurement[];
  close: () => void;
  saved: () => void;
}) {
  const candidates = options.filter(
    (row) =>
      row.id !== checkpoint.baseline_assessment_id &&
      row.rubric_version === checkpoint.rubric_version &&
      Date.parse(row.assessed_at) > Date.parse(checkpoint.baseline_assessed_at) &&
      Date.parse(row.assessed_at) >= Date.parse(checkpoint.created_at),
  );
  const [selected, setSelected] = useState(candidates[0]?.id ?? ''),
    id = useId(),
    action = useAction();
  return (
    <Modal title="Gắn kết quả tái đánh giá" close={close} busy={action.busy}>
      <p className="stage-objective">{checkpoint.reason}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () => {
            await action.send(
              '/reassessment-checkpoints/' + checkpoint.id + '/completions',
              { method: 'POST', body: { assessment_id: selected } },
              true,
            );
            saved();
          });
        }}
      >
        <Field id={id} label="Kết quả đã công bố">
          <select
            id={id}
            required
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            disabled={action.busy}
          >
            {candidates.map((row) => {
              const rubric = resolveRubricMetadata(row.rubric_version);
              return (
                <option key={row.id} value={row.id}>
                  {fullDay(row.assessed_at)} · {timeLabel(row.assessed_at)}
                  {row.rubric_version !== 'internal-v1' ? ' · ' + rubric.title : ''}
                </option>
              );
            })}
          </select>
        </Field>
        <p className="muted">
          Kết quả này được dùng để đối chiếu với lần đánh giá làm mốc (
          {formatScaleSubtitle(
            resolveRubricMetadata(checkpoint.rubric_version, undefined, checkpoint.rubric),
          )}
          ).
        </p>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Quay lại
          </button>
          <button className="button primary" disabled={action.busy || !selected}>
            {action.busy ? 'Đang ghi nhận…' : 'Ghi nhận kết quả'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function ReassessmentReminder({ role }: { role: 'teacher' | 'student' }) {
  const [cursor, setCursor] = useState('');
  const { result, reload } = useLoad(role + ':due-checkpoints:' + cursor, (signal) =>
    request<Output<'/api/v1/reassessment-checkpoints'>>(
      '/reassessment-checkpoints?limit=3&role=' +
        role +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { signal },
    ),
  );
  if (result.state === 'loading') return null;
  if (result.state === 'error')
    return (
      <div className="checkpoint-reminders">
        <LoadState message={result.message} retry={reload} />
      </div>
    );
  if (!result.data.items.length) return null;
  return (
    <section className="panel checkpoint-reminders" aria-label="Mốc tái đánh giá đến hạn">
      <h2>Đến mốc tái đánh giá</h2>
      {result.data.items.map((row) => (
        <div className="list-row" key={row.id}>
          <div className="row-copy">
            <strong>
              {role === 'teacher' ? row.student_name + ' · ' : ''}
              {row.reason}
            </strong>
            <span>{row.course_title}</span>
          </div>
          <Link
            className="text-link"
            to={
              (role === 'teacher' ? '/teacher/danh-gia' : '/student/nang-luc') +
              '?ho-so=' +
              row.enrollment_id
            }
          >
            Xem đánh giá
          </Link>
        </div>
      ))}
      {result.data.next_cursor && (
        <button
          className="button secondary"
          onClick={() => setCursor(result.data.next_cursor ?? '')}
        >
          Mốc đến hạn khác
        </button>
      )}
      {cursor && (
        <button className="button secondary" onClick={() => setCursor('')}>
          Về các mốc đầu
        </button>
      )}
    </section>
  );
}
