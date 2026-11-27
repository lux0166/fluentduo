import { useEffect, useId, useRef } from 'react';
import { ApiError, collectPages, getSubmission, request, safeHttpsUrl, useLoad } from './api';
import type { Assignment, Enrollment, Lesson, Output, Plan, Submission } from './api';
import { AssessmentResult } from './competency-profile';
import { latestAssessment, loadAssessments } from './assessment-data';
import { fullDay, timeRange } from './dates';
import { PlanContent } from './learning';
import { LessonNotes } from './lesson-notes';
import { LessonFeedback } from './lesson-feedback';
import { resolveRubricMetadata } from './rubric-catalog';
import { StageProgress } from './stage-progress';
import { Empty, LoadState } from './ui';
import { Card, CardContent } from '@/components/ui/card';

async function loadResource(enrollment: Enrollment, type: string, id: string, signal: AbortSignal) {
  if (type === 'learning_plan') {
    const [plans, assessments] = await Promise.all([
      collectPages<Plan>(
        '/enrollments/' + encodeURIComponent(enrollment.id) + '/learning-plans',
        {},
        signal,
      ),
      loadAssessments(enrollment.id, signal).catch((caught) => {
        if (signal.aborted) throw caught;
        return [];
      }),
    ]);
    const plan = plans.find((row) => row.id === id);
    if (!plan) throw new ApiError('NOT_FOUND', 404);
    const latestPublished = latestAssessment(
      assessments.filter((row) => row.status === 'published'),
    );
    const rubric = latestPublished
      ? resolveRubricMetadata(latestPublished.rubric_version, undefined, latestPublished.rubric)
      : undefined;
    return { type: 'plan' as const, plan, rubric };
  }
  if (type === 'assessment') {
    const assessment = await request<Output<'/api/v1/assessments/{id}'>>(
      '/assessments/' + encodeURIComponent(id),
      { signal },
    );
    if (assessment.enrollment_id !== enrollment.id) throw new ApiError('NOT_FOUND', 404);
    const rows = await loadAssessments(enrollment.id, signal);
    return {
      type: 'assessment' as const,
      assessment,
      replaced: rows.some(
        (row) => row.status === 'published' && row.supersedes_id === assessment.id,
      ),
    };
  }
  if (type === 'lesson') {
    const lesson = await request<Lesson>('/lessons/' + encodeURIComponent(id), { signal });
    if (lesson.enrollment_id !== enrollment.id) throw new ApiError('NOT_FOUND', 404);
    return { type: 'lesson' as const, lesson };
  }
  let assignment: Assignment | undefined;
  let submission: Submission | null = null;
  if (type === 'assignment') {
    assignment = await request<Assignment>('/assignments/' + encodeURIComponent(id), { signal });
    if (assignment.enrollment_id !== enrollment.id) throw new ApiError('NOT_FOUND', 404);
    submission =
      assignment.submission_state === 'not_submitted'
        ? null
        : await getSubmission(assignment.id, signal);
  } else if (type === 'submission') {
    // The API exposes submissions by assignment, not by submission ID.
    const assignments = await collectPages<Assignment>(
      '/assignments',
      { enrollment_id: enrollment.id },
      signal,
    );
    const found = await findAssignmentBySubmission(
      assignments.filter((row) => row.submission_state !== 'not_submitted'),
      id,
      signal,
    );
    if (found) {
      assignment = found.assignment;
      submission = found.submission;
    }
  }
  if (!assignment) throw new ApiError('NOT_FOUND', 404);
  return { type: 'assignment' as const, assignment, submission };
}

async function findAssignmentBySubmission(
  assignments: readonly Assignment[],
  submissionId: string,
  signal: AbortSignal,
): Promise<{ assignment: Assignment; submission: Submission } | undefined> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  let match: { assignment: Assignment; submission: Submission } | undefined;
  const BATCH_SIZE = 6;
  try {
    for (let index = 0; index < assignments.length && !match; index += BATCH_SIZE) {
      const chunk = assignments.slice(index, index + BATCH_SIZE);
      await Promise.all(
        chunk.map(async (row) => {
          if (match || controller.signal.aborted) return;
          try {
            const candidate = await getSubmission(row.id, controller.signal);
            if (candidate?.id === submissionId && !match) {
              match = { assignment: row, submission: candidate };
              controller.abort();
            }
          } catch (error) {
            if (
              match &&
              !signal.aborted &&
              error instanceof DOMException &&
              error.name === 'AbortError'
            ) {
              return;
            }
            throw error;
          }
        }),
      );
    }
    return match;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
export function HistoryResource({
  enrollment,
  type,
  id,
  canReadFeedback = false,
}: {
  enrollment: Enrollment;
  type: string;
  id: string;
  canReadFeedback?: boolean;
}) {
  const newTabHintId = useId();
  const returnFocus = useRef(false);
  const { result, reload } = useLoad(enrollment.id + ':' + type + ':' + id, (signal) =>
    loadResource(enrollment, type, id, signal),
  );
  useEffect(() => {
    if (returnFocus.current && result.state !== 'loading') {
      document
        .querySelector<HTMLButtonElement>('.learning-history .modal button[aria-label="Đóng"]')
        ?.focus();
      returnFocus.current = false;
    }
  }, [result.state]);
  if (result.state !== 'ready')
    return (
      <LoadState
        {...(result.state === 'error' && {
          message: result.message,
          retry: () => {
            returnFocus.current = true;
            reload();
          },
        })}
      />
    );
  const data = result.data;
  if (data.type === 'plan')
    return data.plan.status === 'draft' ? (
      <PlanContent plan={data.plan} rubric={data.rubric} />
    ) : (
      <StageProgress plan={data.plan} rubric={data.rubric} />
    );
  if (data.type === 'assessment')
    return <AssessmentResult assessment={data.assessment} replaced={data.replaced} />;
  if (data.type === 'lesson')
    return (
      <>
        <p>
          {fullDay(data.lesson.starts_at)} · {timeRange(data.lesson.starts_at, data.lesson.ends_at)}
        </p>
        <LessonNotes
          lessonId={data.lesson.id}
          canEdit={false}
          revision={0}
          hasNotes={data.lesson.has_notes}
        />
        {canReadFeedback && (
          <LessonFeedback key={data.lesson.id} lesson={data.lesson} canSubmit={false} />
        )}
      </>
    );
  return (
    <Card aria-label="Bài tập và bài nộp">
      <CardContent className="flex flex-col gap-3 p-5">
        <h2 className="text-base font-semibold text-foreground">{data.assignment.title}</h2>
        <p className="text-xs text-muted-foreground">Hạn nộp {fullDay(data.assignment.due_at)}</p>
        <p className="prose">{data.assignment.instructions}</p>
        <h3 className="text-sm font-semibold text-foreground">Bài nộp</h3>
        {data.submission ? (
          <>
            <p className="prose">{data.submission.answer_text}</p>
            {(() => {
              const answerLink = safeHttpsUrl(data.submission.answer_url);
              return (
                answerLink && (
                  <>
                    <a
                      className="text-link"
                      href={answerLink.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                    >
                      Mở liên kết bài nộp ({answerLink.host})
                    </a>
                    <span id={newTabHintId} className="sr-only">
                      Mở trong tab mới
                    </span>
                  </>
                )
              );
            })()}
            {data.submission.reviewed_at ? (
              <>
                <h3 className="text-sm font-semibold text-foreground">Điểm và nhận xét</h3>
                <p className="font-medium tabular-nums">{data.submission.score}/100</p>
                <p className="prose">{data.submission.feedback}</p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Chưa chấm bài.</p>
            )}
          </>
        ) : (
          <Empty>Học viên chưa nộp bài.</Empty>
        )}
      </CardContent>
    </Card>
  );
}
