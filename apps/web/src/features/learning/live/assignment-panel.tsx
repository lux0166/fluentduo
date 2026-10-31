import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { getApi, ApiError, errorText } from '@/lib/http/client';
import { ActionForm, intValue, TextField, textValue } from '@/components/live/action-form';
import { list, localTime, number, record, string } from './live-model';
import { useLiveData } from '@/lib/http/use-api-data';
import { SubmissionObservationForm } from './submission-observation-form';
import type { Criterion } from './live-model';

interface Assignment {
  id: string;
  title: string;
  instructions: string;
  due: string;
}
interface Submission {
  id: string;
  version: number;
  answer: string;
  reviewed: boolean;
  score: number | null;
  feedback: string | null;
}
const parseAssignments = (input: unknown): Assignment[] =>
  list(record(input)['items']).map((input) => {
    const r = record(input);
    return {
      id: string(r['id']),
      title: string(r['title']),
      instructions: string(r['instructions']),
      due: string(r['due_at']),
    };
  });
function parseSubmission(input: unknown): Submission {
  const r = record(input);
  return {
    id: string(r['id']),
    version: number(r['version']),
    answer: string(r['answer_text']),
    reviewed: r['reviewed_at'] !== null,
    score: r['score'] === null ? null : number(r['score']),
    feedback: r['feedback'] === null ? null : string(r['feedback']),
  };
}
export function AssignmentPanel({
  enrollmentId,
  mentor,
  revision,
  onDone,
  criteria,
  canSubmit,
}: {
  enrollmentId: string;
  mentor: boolean;
  revision: number;
  onDone: () => void;
  criteria: readonly Criterion[];
  canSubmit: boolean;
}) {
  const assignments = useLiveData(
    `/assignments?enrollment_id=${enrollmentId}&limit=100`,
    parseAssignments,
    revision,
    true,
  );
  return (
    <div className="flex flex-col gap-3">
      {assignments.loading && <p role="status">Đang tải bài tập…</p>}
      {assignments.error && <p role="alert">{assignments.error}</p>}
      {assignments.data?.length === 0 && <p>Chưa có bài tập được giao.</p>}
      {assignments.data?.map((assignment) => (
        <AssignmentWork
          key={assignment.id}
          assignment={assignment}
          mentor={mentor}
          onDone={onDone}
          criteria={criteria}
          canSubmit={canSubmit}
          enrollmentId={enrollmentId}
        />
      ))}
    </div>
  );
}
function AssignmentWork({
  assignment,
  mentor,
  onDone,
  criteria,
  enrollmentId,
  canSubmit,
}: {
  assignment: Assignment;
  mentor: boolean;
  onDone: () => void;
  criteria: readonly Criterion[];
  enrollmentId: string;
  canSubmit: boolean;
}) {
  const answerId = useId();
  const [opened, setOpened] = useState(false),
    [loading, setLoading] = useState(false),
    [submission, setSubmission] = useState<Submission | null>(null),
    [error, setError] = useState('');
  async function open() {
    setLoading(true);
    setError('');
    try {
      setSubmission(parseSubmission(await getApi(`/assignments/${assignment.id}/submission`)));
      setOpened(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        setSubmission(null);
        setOpened(true);
      } else setError(errorText(error));
    } finally {
      setLoading(false);
    }
  }
  return (
    <article
      id={`assignment-${assignment.id}`}
      tabIndex={-1}
      data-assignment-id={assignment.id}
      className="flex scroll-mt-4 flex-col gap-3 rounded-xl border p-4"
    >
      <h3 className="font-semibold">{assignment.title}</h3>
      <p className="whitespace-pre-wrap">{assignment.instructions}</p>
      <p className="text-sm text-muted-foreground">Hạn nộp: {localTime(assignment.due)}</p>
      {!opened && (
        <Button
          variant="outline"
          className="self-start"
          disabled={loading}
          onClick={() => {
            void open();
          }}
        >
          {loading ? 'Đang mở…' : 'Mở bài nộp'}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {opened && (
        <>
          {mentor ? (
            <>
              {submission ? (
                <>
                  <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{submission.answer}</p>
                  <ActionForm
                    label="Lưu đánh giá bài nộp"
                    onSuccess={onDone}
                    action={async (form, send) => {
                      const result = await send('POST', `/submissions/${submission.id}/reviews`, {
                        score: intValue(form, 'score', 0, 100),
                        feedback: textValue(form, 'feedback'),
                        version: submission.version,
                      });
                      setSubmission(parseSubmission(result));
                    }}
                  >
                    <TextField
                      name="score"
                      label="Điểm bài nộp (0–100)"
                      type="number"
                      value={submission.score === null ? undefined : String(submission.score)}
                    />
                    <TextField
                      name="feedback"
                      label="Nhận xét bài nộp"
                      value={submission.feedback ?? undefined}
                      maxLength={5000}
                    />
                  </ActionForm>
                </>
              ) : (
                <p>Học viên chưa nộp bài.</p>
              )}
            </>
          ) : canSubmit ? (
            <ActionForm
              label={submission ? 'Lưu bài nộp' : 'Nộp bài'}
              disabled={submission?.reviewed ?? false}
              onSuccess={onDone}
              action={async (form, send) => {
                const result = await send('PUT', `/assignments/${assignment.id}/submission`, {
                  answer_text: textValue(form, 'answer_text'),
                  answer_url: null,
                  version: submission?.version ?? 0,
                });
                setSubmission(parseSubmission(result));
              }}
            >
              <div className="flex flex-col gap-1.5 text-sm font-medium">
                <label htmlFor={answerId}>Nội dung bài làm</label>
                <textarea
                  id={answerId}
                  name="answer_text"
                  defaultValue={submission?.answer}
                  required
                  maxLength={20000}
                  rows={5}
                  className="w-full rounded-lg border border-input bg-background p-3 text-base font-normal"
                />
              </div>
              {submission?.reviewed && <p>Bài đã được đánh giá nên không sửa nội dung.</p>}
            </ActionForm>
          ) : submission ? (
            <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{submission.answer}</p>
          ) : (
            <p>Học viên chưa nộp bài.</p>
          )}
          {submission?.reviewed && (
            <p role="status">
              Điểm: {submission.score} · {submission.feedback}
            </p>
          )}
          {mentor && submission?.reviewed && criteria.length > 0 && (
            <SubmissionObservationForm
              enrollmentId={enrollmentId}
              submissionId={submission.id}
              sourceVersion={submission.version}
              criteria={criteria}
              onDone={onDone}
            />
          )}
        </>
      )}
    </article>
  );
}
