import { useEffect, useId, useState } from 'react';
import { getSubmission, request, safeHttpsUrl, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Output, Submission } from './api';
import { errorCode } from './copy';
import { fullDay, timeLabel, vietnamDateTime } from './dates';
import { Empty, Field, LoadState, Modal, Notice } from './ui';
import './learning-cycles.css';

type Attempts = Output<'/api/v1/assignments/{id}/submission-attempts'>;
type Review = Output<'/api/v1/submission-attempts/{id}/reviews'>['items'][number];
export type Revision = Output<'/api/v1/submissions/{id}/revision-requests'>['items'][number];
const requestNames = {
  open: 'Đang chờ bản sửa',
  expired: 'Quá hạn sửa',
  fulfilled: 'Đã nhận bản sửa',
  cancelled: 'Đã rút yêu cầu',
};

function ReviewContent({ review }: { review: Review }) {
  return (
    <div className="submission-review">
      <strong>{review.score}/100</strong>
      <p className="prose">{review.feedback}</p>
      <p className="muted">
        {review.reviewer_name} · {fullDay(review.created_at)} · {timeLabel(review.created_at)}
      </p>
    </div>
  );
}
function ReviewHistory({ attemptId }: { attemptId: string }) {
  const [cursor, setCursor] = useState(''),
    [previous, setPrevious] = useState<string[]>([]);
  const { result, reload } = useLoad(attemptId + cursor, (signal) =>
    request<Output<'/api/v1/submission-attempts/{id}/reviews'>>(
      '/submission-attempts/' +
        attemptId +
        '/reviews?limit=10' +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { signal },
    ),
  );
  if (result.state !== 'ready')
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  return (
    <>
      {result.data.items.map((row) => (
        <ReviewContent review={row} key={row.id} />
      ))}
      <div className="form-actions">
        {previous.length > 0 && (
          <button
            className="button secondary"
            onClick={() => {
              setCursor(previous.at(-1) ?? '');
              setPrevious(previous.slice(0, -1));
            }}
          >
            Lần chấm mới hơn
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
            Lần chấm trước
          </button>
        )}
      </div>
    </>
  );
}
function RevisionHistory({ submissionId }: { submissionId: string }) {
  const [cursor, setCursor] = useState(''),
    [previous, setPrevious] = useState<string[]>([]);
  const { result, reload } = useLoad(submissionId + cursor, (signal) =>
    request<Output<'/api/v1/submissions/{id}/revision-requests'>>(
      '/submissions/' +
        submissionId +
        '/revision-requests?limit=10' +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { signal },
    ),
  );
  if (result.state !== 'ready')
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  return (
    <>
      {result.data.items.map((row) => (
        <article className="submission-review" key={row.id}>
          <h3>
            Bản nộp {row.attempt_no} · {requestNames[row.status]}
          </h3>
          <p className="prose">{row.instructions}</p>
          <p className="muted">
            {row.requested_by_name} · {fullDay(row.created_at)} · {timeLabel(row.created_at)}
          </p>
          <p>
            Hạn sửa {fullDay(row.due_at)} · {timeLabel(row.due_at)}
          </p>
          {row.cancellation_reason && <p className="prose">{row.cancellation_reason}</p>}
        </article>
      ))}
      <div className="form-actions">
        {previous.length > 0 && (
          <button
            className="button secondary"
            onClick={() => {
              setCursor(previous.at(-1) ?? '');
              setPrevious(previous.slice(0, -1));
            }}
          >
            Yêu cầu mới hơn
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
            Yêu cầu trước
          </button>
        )}
      </div>
    </>
  );
}
export function SubmissionHistory({
  assignmentId,
  revision,
  permissions,
  alwaysShow = false,
}: {
  assignmentId: string;
  revision: string;
  permissions: (value: boolean) => void;
  alwaysShow?: boolean;
}) {
  const [cursor, setCursor] = useState(''),
    [previous, setPrevious] = useState<string[]>([]),
    [reviews, setReviews] = useState<string>(),
    [requests, setRequests] = useState<string>();
  const { result, reload } = useLoad(assignmentId + ':' + revision + ':' + cursor, (signal) =>
    request<Attempts>(
      '/assignments/' +
        assignmentId +
        '/submission-attempts?limit=10' +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { signal },
    ),
  );
  useEffect(() => {
    if (result.state === 'ready') permissions(result.data.can_review);
  }, [result, permissions]);
  if (
    !alwaysShow &&
    result.state === 'ready' &&
    !previous.length &&
    !result.data.next_cursor &&
    result.data.items.length <= 1 &&
    !result.data.items.some((row) => row.imported || row.review_count > 1 || row.latest_revision)
  )
    return null;
  return (
    <section className="panel section-gap submission-history" aria-label="Lịch sử bài nộp">
      <h2>Lịch sử bài nộp</h2>
      {result.state === 'ready' &&
        result.data.items.some((row) => (row.latest_revision?.request_no ?? 0) > 1) &&
        result.data.items[0] && (
          <button
            className="button secondary"
            onClick={() => setRequests(result.data.items[0]?.submission_id)}
          >
            Xem các yêu cầu sửa bài
          </button>
        )}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {!result.data.items.length ? (
            <Empty>Chưa có bài nộp để xem lịch sử.</Empty>
          ) : (
            result.data.items.map((row) => (
              <article className="submission-attempt" key={row.id}>
                <h3>{row.imported ? 'Bản nộp đã lưu' : 'Bản nộp ' + row.attempt_no}</h3>
                <p className="muted">
                  {fullDay(row.created_at)} · {timeLabel(row.created_at)}
                </p>
                {row.imported && (
                  <p className="muted">Đây là bản nộp hiện có khi bắt đầu lưu lịch sử.</p>
                )}
                <details>
                  <summary>Nội dung bài nộp</summary>
                  <p className="prose">{row.answer_text}</p>
                  {(() => {
                    const answerLink = safeHttpsUrl(row.answer_url);
                    return (
                      answerLink && (
                        <a
                          className="text-link"
                          href={answerLink.href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Mở liên kết bài làm ({answerLink.host})
                        </a>
                      )
                    );
                  })()}
                </details>
                {row.latest_review ? (
                  <ReviewContent review={row.latest_review} />
                ) : (
                  <p className="muted">Bản này chưa có điểm được lưu.</p>
                )}
                {row.review_count > 1 && (
                  <button className="button secondary" onClick={() => setReviews(row.id)}>
                    Xem các lần chấm
                    <span className="cycle-sr-only"> · bản nộp {row.attempt_no}</span>
                  </button>
                )}
                {row.latest_revision && (
                  <div className="revision-summary">
                    <strong>{requestNames[row.latest_revision.status]}</strong>
                    <p className="prose">{row.latest_revision.instructions}</p>
                    <p className="muted">
                      Hạn sửa {fullDay(row.latest_revision.due_at)} ·{' '}
                      {timeLabel(row.latest_revision.due_at)}
                    </p>
                    {row.latest_revision.cancellation_reason && (
                      <p>{row.latest_revision.cancellation_reason}</p>
                    )}
                  </div>
                )}
              </article>
            ))
          )}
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
                  Bản nộp mới hơn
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
                  Bản nộp trước
                </button>
              )}
            </div>
          )}
        </>
      )}
      {requests && (
        <Modal title="Các yêu cầu sửa bài" close={() => setRequests(undefined)}>
          <RevisionHistory submissionId={requests} />
        </Modal>
      )}
      {reviews && (
        <Modal title="Các lần chấm bài" close={() => setReviews(undefined)}>
          <ReviewHistory attemptId={reviews} />
        </Modal>
      )}
    </section>
  );
}

export function RevisionControls({
  submission,
  assignmentId,
  changed,
  refresh,
}: {
  submission: Submission;
  assignmentId: string;
  changed: (revision: Revision) => void;
  refresh: () => void;
}) {
  const [creating, setCreating] = useState(false),
    [cancelling, setCancelling] = useState(false),
    [message, setMessage] = useState('');
  const expired =
    submission.revision_due_at !== null && Date.parse(submission.revision_due_at) <= Date.now();
  return (
    <div className="revision-controls">
      {message && <Notice>{message}</Notice>}
      <div className="form-actions">
        {(!submission.revision_request_id || expired) && (
          <button className="button secondary" onClick={() => setCreating(true)}>
            Yêu cầu sửa bài
          </button>
        )}
        {submission.revision_request_id && (
          <button className="button secondary" onClick={() => setCancelling(true)}>
            Rút yêu cầu sửa
          </button>
        )}
      </div>
      {creating && (
        <RevisionForm
          assignmentId={assignmentId}
          initial={submission}
          close={() => {
            setCreating(false);
            refresh();
          }}
          saved={(row) => {
            changed(row);
            refresh();
            setCreating(false);
            setMessage('Đã gửi yêu cầu sửa bài và hạn sửa cho học viên.');
          }}
        />
      )}
      {cancelling && submission.revision_request_id && (
        <CancelCycle
          title="Rút yêu cầu sửa bài"
          path={
            '/submission-revision-requests/' + submission.revision_request_id + '/cancellations'
          }
          close={() => setCancelling(false)}
          saved={(row) => {
            changed(row as Revision);
            setCancelling(false);
            setMessage('Đã rút yêu cầu sửa bài. Bản nộp và điểm đã chấm vẫn được giữ.');
          }}
        />
      )}
    </div>
  );
}
function RevisionForm({
  assignmentId,
  initial,
  close,
  saved,
}: {
  assignmentId: string;
  initial: Submission;
  close: () => void;
  saved: (row: Revision) => void;
}) {
  const [instructions, setInstructions] = useState(''),
    [due, setDue] = useState(''),
    [version, setVersion] = useState(initial.version),
    [latest, setLatest] = useState<Submission>(),
    [conflict, setConflict] = useState(false),
    [dueError, setDueError] = useState('');
  const id = useId(),
    action = useAction();
  return (
    <Modal title="Yêu cầu sửa bài" close={close} busy={action.busy}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const time = vietnamDateTime(due + ':00');
          if (!Number.isFinite(time) || time <= Date.now()) {
            setDueError('Chọn hạn sửa sau thời điểm hiện tại.');
            document.getElementById(id + '-due')?.focus();
            return;
          }
          if (conflict) return;
          void action.run(async () => {
            try {
              saved(
                await action.send<Revision>(
                  '/submissions/' + initial.id + '/revision-requests',
                  {
                    method: 'POST',
                    body: {
                      version,
                      instructions: instructions.trim(),
                      due_at: new Date(time).toISOString(),
                    } satisfies Input<'/api/v1/submissions/{id}/revision-requests'>,
                  },
                  true,
                ),
              );
            } catch (error) {
              if (['VERSION_CONFLICT', 'REVISION_ALREADY_OPEN'].includes(errorCode(error))) {
                setConflict(true);
                setLatest((await getSubmission(assignmentId, timeoutSignal())) ?? undefined);
              }
              throw error;
            }
          });
        }}
      >
        <Field id={id + '-instructions'} label="Nội dung cần sửa">
          <textarea
            id={id + '-instructions'}
            required
            maxLength={5000}
            rows={4}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
            disabled={action.busy}
          />
        </Field>
        <Field id={id + '-due'} label="Hạn nộp bản sửa" help="Giờ Việt Nam." error={dueError}>
          <input
            id={id + '-due'}
            type="datetime-local"
            required
            value={due}
            onChange={(event) => {
              setDue(event.target.value);
              setDueError('');
            }}
            aria-invalid={Boolean(dueError)}
            aria-describedby={dueError ? id + '-due-error' : id + '-due-help'}
            disabled={action.busy}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        {conflict && (
          <div className="cycle-comparison">
            <p>Hướng dẫn bạn nhập được giữ lại.</p>
            {latest ? (
              <>
                <p>Điểm hiện tại: {latest.score ?? 'Chưa chấm'}/100</p>
                <p className="prose">{latest.feedback}</p>
                {latest.revision_request_id &&
                latest.revision_due_at &&
                Date.parse(latest.revision_due_at) > Date.now() ? (
                  <p>Bài nộp đã có yêu cầu sửa. Đóng hộp thoại để tải lại thông tin.</p>
                ) : (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      setVersion(latest.version);
                      setConflict(false);
                      action.clearError();
                    }}
                  >
                    Giữ hướng dẫn và dùng bản mới
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  void action.run(async () =>
                    setLatest((await getSubmission(assignmentId, timeoutSignal())) ?? undefined),
                  );
                }}
              >
                Tải lại bài nộp
              </button>
            )}
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Quay lại
          </button>
          <button
            className="button primary"
            disabled={action.busy || conflict || !instructions.trim()}
          >
            {action.busy ? 'Đang gửi…' : 'Gửi yêu cầu sửa bài'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function CancelCycle({
  title,
  path,
  close,
  saved,
}: {
  title: string;
  path: string;
  close: () => void;
  saved: (value: unknown) => void;
}) {
  const [reason, setReason] = useState(''),
    id = useId(),
    action = useAction();
  return (
    <Modal title={title} close={close} busy={action.busy}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () =>
            saved(
              await action.send(path, { method: 'POST', body: { reason: reason.trim() } }, true),
            ),
          );
        }}
      >
        <Field id={id} label="Lý do">
          <textarea
            id={id}
            rows={3}
            required
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={action.busy}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Giữ lại
          </button>
          <button className="button primary" disabled={action.busy || !reason.trim()}>
            {action.busy ? 'Đang lưu…' : title}
          </button>
        </div>
      </form>
    </Modal>
  );
}
