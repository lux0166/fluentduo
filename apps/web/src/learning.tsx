import { useState } from 'react';
import { useParams } from 'react-router';
import { getSubmission, request, timeoutSignal, useAction, useLoad } from './api';
import type { Assignment, Input, Output, Submission } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { ActivityGoals } from './activity-goals';
import { TeachingContext } from './teaching-context';
import { RevisionControls, SubmissionHistory } from './submission-history';
import { AiWritingReviewPanel } from './ai-assistant';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel, vietnamDateTime } from './dates';
import { focusField, serverFields } from './setup-forms';
import { Empty, Field, Heading, LoadState, Modal, Notice, TextLink } from './ui';

export { PlanContent } from './plan-content';

export function AssignForm({
  enrollmentId,
  lessonId,
  close,
  saved,
}: {
  enrollmentId: string;
  lessonId?: string;
  close: () => void;
  saved: (assignment: Assignment) => void;
}) {
  const action = useAction();
  const [dueError, setDueError] = useState('');
  return (
    <Modal title="Giao bài tập" close={close} busy={action.busy}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const due = vietnamDateTime(String(fields.get('due')) + ':00');
          if (!Number.isFinite(due) || due <= Date.now()) {
            setDueError('Hãy chọn hạn nộp sau thời điểm hiện tại.');
            return;
          }
          const skill = String(fields.get('focus_skill') ?? '').trim();
          const body: Input<'/api/v1/assignments'> = {
            enrollment_id: enrollmentId,
            ...(lessonId && { lesson_id: lessonId }),
            ...(skill && { focus_skill: skill as Skill }),
            title: String(fields.get('title')).trim(),
            instructions: String(fields.get('instructions')).trim(),
            due_at: new Date(due).toISOString(),
          };
          if (!body.title || !body.instructions) return;
          void action.run(async () => {
            const created = await action.send<Assignment>('/assignments', {
              method: 'POST',
              body,
            });
            saved(created);
          });
        }}
      >
        <Field id="task-title" label="Tên bài tập">
          <input id="task-title" name="title" required maxLength={250} />
        </Field>
        <Field id="task-instructions" label="Yêu cầu">
          <textarea
            id="task-instructions"
            name="instructions"
            rows={4}
            required
            maxLength={10000}
          />
        </Field>
        <Field id="task-focus-skill" label="Kỹ năng trọng tâm (không bắt buộc)">
          <select id="task-focus-skill" name="focus_skill" defaultValue="">
            <option value="">Không chọn (tự nhận theo mục tiêu nếu có)</option>
            {assessmentSkills.map((skill) => (
              <option key={skill} value={skill}>
                {skillNames[skill]}
              </option>
            ))}
          </select>
        </Field>
        <Field id="task-due" label="Hạn nộp" help="Giờ Việt Nam." error={dueError}>
          <input
            id="task-due"
            name="due"
            type="datetime-local"
            required
            aria-invalid={Boolean(dueError)}
            aria-describedby={dueError ? 'task-due-error' : 'task-due-help'}
            onChange={() => setDueError('')}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={close} disabled={action.busy}>
            Quay lại
          </button>
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang giao…' : 'Giao bài tập'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SubmissionForm({
  role,
  assignment,
  initial,
  initialCanReview = false,
}: {
  role: 'admin' | 'student' | 'teacher';
  assignment: Assignment;
  initial: Submission | null;
  initialCanReview?: boolean;
}) {
  const [submission, setSubmission] = useState(initial);
  const [answer, setAnswer] = useState(initial?.answer_text ?? '');
  const [answerUrl, setAnswerUrl] = useState(initial?.answer_url ?? '');
  const [answerUrlError, setAnswerUrlError] = useState('');
  const [score, setScore] = useState(initial?.score?.toString() ?? '');
  const [feedback, setFeedback] = useState(initial?.feedback ?? '');
  const [confirmation, setConfirmation] = useState('');
  const [deadlinePassed, setDeadlinePassed] = useState(false);
  const [reviewPermission, setReviewPermission] = useState(initialCanReview);
  const canReview = role === 'teacher' && reviewPermission;
  const action = useAction();
  const reviewed = Boolean(submission?.reviewed_at);
  const student = role === 'student';
  const revisionRequested = Boolean(submission?.revision_request_id);
  const pastDue =
    deadlinePassed || Date.parse(submission?.revision_due_at ?? assignment.due_at) <= Date.now();
  const editable = student && !pastDue && (!reviewed || revisionRequested);
  const supportsAiWritingReview = !assignment.focus_skill || assignment.focus_skill === 'writing';
  const answerUrlHelp =
    assignment.focus_skill === 'speaking'
      ? 'Tùy chọn: dán liên kết HTTPS tới bản ghi âm/video bài nói (Google Drive, Loom, Vocaroo…).'
      : assignment.focus_skill === 'listening'
        ? 'Tùy chọn: dán liên kết HTTPS tới ghi chú hoặc phiếu nghe của bạn.'
        : 'Tùy chọn: dán liên kết HTTPS tới tài liệu, bài viết hoặc bản ghi âm bổ sung.';
  const historyRevision =
    String(submission?.version ?? 0) + ':' + (submission?.revision_request_id ?? '');
  function refreshSubmission() {
    void getSubmission(assignment.id, timeoutSignal()).then(
      (latest) => {
        setAnswerUrl((previous) =>
          previous === (submission?.answer_url ?? '') ? (latest?.answer_url ?? '') : previous,
        );
        setScore((previous) =>
          previous === (submission?.score?.toString() ?? '')
            ? (latest?.score?.toString() ?? '')
            : previous,
        );
        setFeedback((previous) =>
          previous === (submission?.feedback ?? '') ? (latest?.feedback ?? '') : previous,
        );
        setSubmission(latest);
        setDeadlinePassed(false);
      },
      () => undefined,
    );
  }

  return (
    <>
      <section className="panel">
        <h2>{student ? 'Bài làm của bạn' : 'Bài nộp'}</h2>
        {confirmation && <Notice>{confirmation}</Notice>}
        {action.error && <Notice error>{action.error}</Notice>}
        {revisionRequested && (
          <div className="revision-summary">
            <h3>{pastDue ? 'Đã quá hạn sửa bài' : 'Yêu cầu sửa bài'}</h3>
            <p className="prose">{submission?.revision_instructions}</p>
            <p className="muted">
              Hạn sửa {fullDay(submission?.revision_due_at ?? '')} ·{' '}
              {timeLabel(submission?.revision_due_at ?? '')}
            </p>
          </div>
        )}
        {student && !editable && (
          <>
            {submission && !reviewed && !revisionRequested ? (
              <p className="muted">
                {pastDue
                  ? 'Đã hết hạn chỉnh sửa. Bài làm của bạn đã được nộp và đang chờ giáo viên chấm.'
                  : 'Bài làm đang chờ giáo viên chấm.'}
              </p>
            ) : (
              pastDue &&
              !reviewed &&
              !revisionRequested && <p className="muted">Bài tập đã quá hạn nộp.</p>
            )}
            {submission ? (
              <>
                <p className="prose">{submission.answer_text}</p>
                {submission.answer_url && /^https:\/\//i.test(submission.answer_url) && (
                  <p>
                    <a
                      className="text-link"
                      href={submission.answer_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Mở liên kết bản ghi âm (tab mới)
                    </a>
                  </p>
                )}
              </>
            ) : (
              <Empty>Bạn chưa nộp bài tập này.</Empty>
            )}
            {answer.trim() !== (submission?.answer_text ?? '') && answer.trim() && (
              <div className="cycle-comparison">
                <h3>Nội dung chưa gửi</h3>
                <p className="prose">{answer}</p>
                <p className="muted">Phần này chưa được lưu vào bài nộp.</p>
              </div>
            )}
          </>
        )}
        {(student || role === 'admin') && reviewed && (
          <div className="review-box">
            <h3>{revisionRequested ? 'Điểm và nhận xét trước khi sửa' : 'Điểm và nhận xét'}</h3>
            <strong>{submission?.score}/100</strong>
            <p className="prose">{submission?.feedback}</p>
          </div>
        )}
        {!student && !submission && <Empty>Học viên chưa nộp bài.</Empty>}
        {!student && submission && <p className="prose">{submission.answer_text}</p>}
        {submission?.answer_url && (
          <p data-testid="submission-answer-url-display">
            <a
              className="text-link"
              href={submission.answer_url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Mở liên kết bài làm
            </a>
          </p>
        )}
        {(editable || (!student && submission && canReview)) && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const trimmedUrl = answerUrl.trim();
              setAnswerUrlError('');
              void action.run(
                async () => {
                  if (student) {
                    const body: Input<'/api/v1/assignments/{id}/submission', 'put'> = {
                      answer_text: answer.trim(),
                      answer_url: trimmedUrl || null,
                      version: submission?.version ?? 0,
                    };
                    const savedSub = await action.send<Submission>(
                      '/assignments/' + assignment.id + '/submission',
                      {
                        method: 'PUT',
                        body,
                      },
                    );
                    setSubmission(savedSub);
                    setAnswerUrl((current) =>
                      current.trim() === trimmedUrl ? (savedSub.answer_url ?? '') : current,
                    );
                    setConfirmation(
                      'Đã nộp bài. Bạn sẽ thấy điểm và nhận xét tại đây sau khi giáo viên chấm.',
                    );
                  } else if (submission) {
                    const body: Input<'/api/v1/submissions/{id}/reviews'> = {
                      score: Number(score),
                      feedback: feedback.trim(),
                      version: submission.version,
                    };
                    setSubmission(
                      await action.send<Submission>('/submissions/' + submission.id + '/reviews', {
                        method: 'POST',
                        body,
                      }),
                    );
                    setConfirmation('Đã lưu điểm và gửi nhận xét cho học viên.');
                  }
                },
                (caught) => {
                  const code = errorCode(caught);
                  const urlError = serverFields(caught, {
                    answer_url:
                      'Nhập liên kết HTTPS hợp lệ và bỏ thông tin đăng nhập trong địa chỉ.',
                  }).answer_url;
                  if (urlError) {
                    setAnswerUrlError(urlError);
                    focusField('answer-', { url: urlError });
                    return '';
                  }
                  if (code === 'DEADLINE_PASSED' || code === 'REVISION_DEADLINE_PASSED')
                    setDeadlinePassed(true);
                  if (code === 'VERSION_CONFLICT' || code === 'SUBMISSION_ALREADY_REVIEWED') {
                    refreshSubmission();
                  }
                  return errorMessage(caught);
                },
              );
            }}
          >
            {student ? (
              <>
                <Field id="answer" label="Nội dung bài làm">
                  <textarea
                    id="answer"
                    rows={7}
                    required
                    maxLength={20000}
                    value={answer}
                    onChange={(event) => setAnswer(event.target.value)}
                  />
                </Field>
                <Field
                  id="answer-url"
                  label="Liên kết bài làm (không bắt buộc)"
                  help={answerUrlHelp}
                  error={answerUrlError}
                >
                  <input
                    id="answer-url"
                    type="url"
                    maxLength={2000}
                    placeholder="https://…"
                    value={answerUrl}
                    aria-invalid={Boolean(answerUrlError)}
                    onChange={(event) => {
                      setAnswerUrl(event.target.value);
                      if (answerUrlError) setAnswerUrlError('');
                    }}
                  />
                </Field>
              </>
            ) : (
              <>
                <Field id="score" label="Điểm (0–100)">
                  <input
                    id="score"
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    required
                    value={score}
                    onChange={(event) => setScore(event.target.value)}
                  />
                </Field>
                <Field id="feedback" label="Nhận xét">
                  <textarea
                    id="feedback"
                    rows={4}
                    required
                    maxLength={5000}
                    value={feedback}
                    onChange={(event) => setFeedback(event.target.value)}
                  />
                </Field>
              </>
            )}
            <div className="form-actions">
              <button
                className="button primary"
                disabled={
                  action.busy || (student ? !answer.trim() : !feedback.trim() || score === '')
                }
              >
                {action.busy
                  ? 'Đang gửi…'
                  : student
                    ? submission
                      ? revisionRequested
                        ? 'Nộp bản sửa'
                        : 'Cập nhật bài nộp'
                      : 'Nộp bài'
                    : 'Gửi nhận xét'}
              </button>
            </div>
          </form>
        )}
        {!student && reviewed && canReview && submission && (
          <RevisionControls
            submission={submission}
            assignmentId={assignment.id}
            changed={(row) => {
              setSubmission({
                ...submission,
                revision_request_id: row.status === 'cancelled' ? null : row.id,
                revision_instructions: row.status === 'cancelled' ? null : row.instructions,
                revision_due_at: row.status === 'cancelled' ? null : row.due_at,
              });
              setDeadlinePassed(false);
            }}
            refresh={refreshSubmission}
          />
        )}
      </section>
      {!student && submission && canReview && (
        <div className="section-gap">
          {supportsAiWritingReview ? (
            <AiWritingReviewPanel
              assignmentId={assignment.id}
              enrollmentId={assignment.enrollment_id}
              submission={submission}
              assignmentInstructions={assignment.instructions}
              canReview={canReview}
              onApplyDraftToForm={({ score: s, feedback: f }) => {
                setScore(String(s));
                setFeedback(f);
              }}
              onApproved={(updated) => {
                setSubmission(updated);
                setScore(updated.score?.toString() ?? '');
                setFeedback(updated.feedback ?? '');
                setConfirmation('Đã duyệt và lưu điểm từ gợi ý AI.');
              }}
            />
          ) : (
            <Notice>
              Trợ lý AI gợi ý chấm bài viết chỉ áp dụng cho bài tập kỹ năng Viết hoặc bài tập tổng
              hợp. Với bài tập kỹ năng{' '}
              {assignment.focus_skill ? skillNames[assignment.focus_skill] : ''}, vui lòng chấm điểm
              và nhận xét trực tiếp ở biểu mẫu phía trên.
            </Notice>
          )}
        </div>
      )}
      {submission && (
        <SubmissionHistory
          key={historyRevision}
          assignmentId={assignment.id}
          revision={historyRevision}
          permissions={setReviewPermission}
          alwaysShow={role === 'admin'}
        />
      )}
      <ActivityGoals
        kind="assignment"
        id={assignment.id}
        revision={submission?.version ?? 0}
        readOnly={role === 'admin'}
      />
      {role === 'teacher' && (
        <TeachingContext
          enrollmentId={assignment.enrollment_id}
          revision={submission?.version ?? 0}
        />
      )}
    </>
  );
}

export function AssignmentDetail({
  role,
  back,
}: {
  role: 'admin' | 'teacher' | 'student';
  back?: string | undefined;
}) {
  const id = useParams().id ?? '';
  const { result, reload } = useLoad(id + ':' + role, async (signal) => {
    const assignment = await request<Assignment>('/assignments/' + encodeURIComponent(id), {
      signal,
    });
    const hasSubmission = assignment.submission_state !== 'not_submitted';
    const [submission, canReview] = await Promise.all([
      hasSubmission ? getSubmission(id, signal) : Promise.resolve(null),
      hasSubmission && role === 'teacher'
        ? request<Output<'/api/v1/assignments/{id}/submission-attempts'>>(
            '/assignments/' + encodeURIComponent(id) + '/submission-attempts?limit=1',
            { signal },
          )
            .then((attempts) => attempts.can_review)
            .catch(() => false)
        : Promise.resolve(false),
    ]);
    return {
      assignment,
      submission,
      canReview,
    };
  });
  const backHref =
    back ??
    (role === 'teacher'
      ? result.state === 'ready'
        ? '/teacher/hoc-vien?ho-so=' + result.data.assignment.enrollment_id
        : '/teacher/bai-tap'
      : '/' + role);
  return (
    <>
      <TextLink direction="back" to={backHref}>
        {role === 'teacher' ? 'Về hồ sơ học viên' : 'Về bài tập'}
      </TextLink>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <Heading
            title={result.data.assignment.title}
            description={
              'Hạn nộp ' +
              fullDay(result.data.assignment.due_at) +
              ' · ' +
              timeLabel(result.data.assignment.due_at)
            }
          />
          <section className="panel instructions">
            <div className="panel-heading">
              <h2>Yêu cầu bài tập</h2>
              {result.data.assignment.focus_skill && (
                <span className="pill">
                  Kỹ năng: {skillNames[result.data.assignment.focus_skill]}
                </span>
              )}
            </div>
            <p className="prose">{result.data.assignment.instructions}</p>
          </section>
          <SubmissionForm
            key={id}
            role={role}
            assignment={result.data.assignment}
            initial={result.data.submission}
            initialCanReview={result.data.canReview}
          />
        </>
      )}
    </>
  );
}
