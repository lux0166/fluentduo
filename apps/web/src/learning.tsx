import { useState } from 'react';
import { useParams } from 'react-router';
import { getSubmission, request, useAction, useLoad } from './api';
import type { Assignment, Input, Plan, Submission } from './api';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { Empty, Field, Heading, LoadState, Notice, TextLink } from './ui';

const skills = { listening: 'Nghe', speaking: 'Nói', reading: 'Đọc', writing: 'Viết' };
const targetScoreFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const targetDateFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function PlanContent({ plan }: { plan: Plan }) {
  return (
    <section className="panel" aria-label="Nội dung lộ trình">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Mục tiêu học tập</p>
          <h2>{plan.goal}</h2>
          <p>Phiên bản {plan.revision}</p>
        </div>
        <span className={'pill ' + (plan.status === 'published' ? 'positive' : 'pending')}>
          {plan.status === 'published'
            ? 'Đã công bố'
            : plan.status === 'draft'
              ? 'Bản nháp'
              : 'Phiên bản trước'}
        </span>
      </div>
      <ol className="plan-list">
        {plan.items.map((item) => (
          <li className="list-row" key={item.id}>
            <span className="tile-icon">{item.sequence_no}</span>
            <div className="row-copy">
              <strong>{item.objective}</strong>
              <span>{skills[item.skill]}</span>
            </div>
            <div className="row-copy plan-target">
              {item.target_score !== null && (
                <span>Điểm mục tiêu {targetScoreFormat.format(item.target_score)}/100</span>
              )}
              {item.target_date && (
                <span>
                  Ngày dự kiến{' '}
                  {targetDateFormat.format(new Date(item.target_date + 'T00:00:00+07:00'))}
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SubmissionForm({
  role,
  assignment,
  initial,
}: {
  role: 'student' | 'teacher';
  assignment: Assignment;
  initial: Submission | null;
}) {
  const [submission, setSubmission] = useState(initial);
  const [answer, setAnswer] = useState(initial?.answer_text ?? '');
  const [score, setScore] = useState(initial?.score?.toString() ?? '');
  const [feedback, setFeedback] = useState(initial?.feedback ?? '');
  const [confirmation, setConfirmation] = useState('');
  const [pastDue, setPastDue] = useState(Date.parse(assignment.due_at) <= Date.now());
  const action = useAction();
  const reviewed = Boolean(submission?.reviewed_at);
  const student = role === 'student';

  return (
    <section className="panel">
      <h2>{student ? 'Bài làm của bạn' : 'Bài nộp'}</h2>
      {confirmation && <Notice>{confirmation}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}
      {student && (pastDue || reviewed) && (
        <>
          {pastDue && !reviewed && <p className="muted">Bài tập đã quá hạn nộp.</p>}
          {answer ? <p className="prose">{answer}</p> : <Empty>Bạn chưa nộp bài tập này.</Empty>}
        </>
      )}
      {student && reviewed && (
        <div className="review-box">
          <h3>Điểm và nhận xét</h3>
          <strong>{submission?.score}/100</strong>
          <p className="prose">{submission?.feedback}</p>
        </div>
      )}
      {!student && !submission && <Empty>Học viên chưa nộp bài.</Empty>}
      {!student && submission && <p className="prose">{submission.answer_text}</p>}
      {((student && !pastDue && !reviewed) || (!student && submission)) && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void action.run(
              async () => {
                if (student) {
                  const body: Input<'/api/v1/assignments/{id}/submission', 'put'> = {
                    answer_text: answer.trim(),
                    answer_url: submission?.answer_url ?? null,
                    version: submission?.version ?? 0,
                  };
                  setSubmission(
                    await action.send<Submission>('/assignments/' + assignment.id + '/submission', {
                      method: 'PUT',
                      body,
                    }),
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
                if (code === 'DEADLINE_PASSED') setPastDue(true);
                if (code === 'VERSION_CONFLICT' || code === 'SUBMISSION_ALREADY_REVIEWED') {
                  void getSubmission(assignment.id, new AbortController().signal).then(
                    setSubmission,
                    () => undefined,
                  );
                }
                return errorMessage(caught);
              },
            );
          }}
        >
          {student ? (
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
                    ? 'Cập nhật bài nộp'
                    : 'Nộp bài'
                  : 'Gửi nhận xét'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function AssignmentDetail({ role, back }: { role: 'teacher' | 'student'; back: string }) {
  const id = useParams().id ?? '';
  const { result, reload } = useLoad(id, async (signal) => {
    const assignment = await request<Assignment>('/assignments/' + id, { signal });
    return { assignment, submission: await getSubmission(id, signal) };
  });
  return (
    <>
      <TextLink to={back}>{role === 'teacher' ? 'Về hồ sơ học viên' : 'Về bài tập'}</TextLink>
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
            <h2>Yêu cầu bài tập</h2>
            <p className="prose">{result.data.assignment.instructions}</p>
          </section>
          <SubmissionForm
            key={id}
            role={role}
            assignment={result.data.assignment}
            initial={result.data.submission}
          />
        </>
      )}
    </>
  );
}
