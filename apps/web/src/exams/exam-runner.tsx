import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  IconArrowLeft,
  IconArrowRight,
  IconClock,
  IconDownload,
  IconExternalLink,
  IconFlag,
  IconPaperclip,
  IconRefresh,
  IconSend,
} from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, request, useAction, useLoad } from '../api';
import { formatFileSize } from '../assignment-attachments';
import { LoadState, Notice } from '../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  BEAUTIFUL_SHADOW_LG,
  BEAUTIFUL_SHADOW_MD,
  BEAUTIFUL_SHADOW_SM,
  classifyExamAttachmentKind,
  computeAttemptProgress,
  formatCountdownSeconds,
  getRemainingSeconds,
  resolveExamSkillLabel,
  resolveGlobalPaperAttachments,
  resolveQuestionAttachments,
  resolveQuestionStatus,
  resolveQuestionTypeLabel,
  type ExamAttachment,
  type ExamAttemptRunnerData,
  type ExamQuestion,
} from './exams-utils';

function ExamAttachmentsPanel({ attachments }: { attachments: readonly ExamAttachment[] }) {
  const newTabHintId = useId();
  if (attachments.length === 0) return null;
  return (
    <Card className={cn('border-border bg-card', BEAUTIFUL_SHADOW_SM)}>
      <span id={newTabHintId} className="sr-only">
        Mở trong thẻ mới
      </span>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <IconPaperclip size={16} aria-hidden="true" className="text-muted-foreground" />
          <span>Tài liệu đính kèm ({attachments.length})</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {attachments.map((att) => {
          const kind = classifyExamAttachmentKind(att.mime_type);
          return (
            <div
              key={att.id}
              className="flex flex-col gap-2.5 rounded-xl border border-border/80 bg-muted/25 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {att.file_name}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {formatFileSize(att.size_bytes)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={att.content_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                    >
                      <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                      Mở xem
                    </a>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <a href={att.download_url} download={att.file_name}>
                      <IconDownload data-icon="inline-start" aria-hidden="true" />
                      Tải xuống
                    </a>
                  </Button>
                </div>
              </div>
              {kind === 'audio' && (
                <audio controls preload="metadata" src={att.content_url} className="w-full" />
              )}
              {kind === 'image' && (
                <img
                  src={att.content_url}
                  alt={att.file_name}
                  className="max-h-80 w-auto rounded-lg border border-border object-contain"
                />
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function QuestionAttachmentsBlock({ attachments }: { attachments: readonly ExamAttachment[] }) {
  const newTabHintId = useId();
  if (attachments.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5">
      <span id={newTabHintId} className="sr-only">
        Mở trong thẻ mới
      </span>
      {attachments.map((att) => {
        const kind = classifyExamAttachmentKind(att.mime_type);
        return (
          <div
            key={att.id}
            className="flex flex-col gap-2 rounded-xl border border-border/80 bg-muted/25 p-3"
          >
            {kind === 'audio' && (
              <audio controls preload="metadata" src={att.content_url} className="w-full" />
            )}
            {kind === 'image' && (
              <>
                <img
                  src={att.content_url}
                  alt={att.file_name}
                  className="max-h-96 w-auto rounded-lg border border-border object-contain"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted-foreground">{att.file_name}</span>
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={att.content_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                    >
                      <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                      Mở ảnh lớn
                    </a>
                  </Button>
                </div>
              </>
            )}
            {kind !== 'audio' && kind !== 'image' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {att.file_name}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {formatFileSize(att.size_bytes)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={att.content_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                    >
                      <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                      Mở xem
                    </a>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <a href={att.download_url} download={att.file_name}>
                      <IconDownload data-icon="inline-start" aria-hidden="true" />
                      Tải xuống
                    </a>
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ExamRunner() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const action = useAction();

  const { result, reload } = useLoad(`exam-runner:${attemptId ?? ''}`, (signal) =>
    request<ExamAttemptRunnerData>(`/exams/attempts/${attemptId ?? ''}`, { signal }),
  );

  const [overrideData, setOverrideData] = useState<ExamAttemptRunnerData | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flagged, setFlagged] = useState<Set<string>>(() => new Set());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoSubmittedRef = useRef(false);
  const initializedRef = useRef<string | null>(null);

  useEffect(() => {
    setOverrideData(null);
  }, [attemptId]);

  const runnerData = overrideData ?? (result.state === 'ready' ? result.data : null);

  useEffect(() => {
    if (!runnerData) return;
    if (initializedRef.current !== runnerData.attempt.id) {
      initializedRef.current = runnerData.attempt.id;
      setAnswers(runnerData.attempt.answers ?? {});
      setCurrentIndex(0);
      autoSubmittedRef.current = false;
    }
  }, [runnerData]);

  useEffect(() => {
    if (
      !runnerData ||
      runnerData.attempt.status !== 'in_progress' ||
      !runnerData.attempt.expires_at
    ) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runnerData]);

  const remainingSeconds = runnerData?.attempt.expires_at
    ? getRemainingSeconds(runnerData.attempt.expires_at, nowMs)
    : null;

  useEffect(() => {
    if (
      !runnerData ||
      runnerData.attempt.status !== 'in_progress' ||
      remainingSeconds !== 0 ||
      autoSubmittedRef.current ||
      action.busy
    ) {
      return;
    }
    autoSubmittedRef.current = true;
    void action.run(async () => {
      const submitted = await action.send<ExamAttemptRunnerData>(
        `/exams/attempts/${runnerData.attempt.id}/submit`,
        {
          method: 'POST',
          timeoutMs: AI_REQUEST_TIMEOUT_MS,
          body: { answers },
        },
      );
      setOverrideData(submitted);
    });
  }, [action, answers, remainingSeconds, runnerData]);

  if (!runnerData) {
    return (
      <LoadState
        {...(result.state === 'error' && {
          message: result.message,
          retry: reload,
        })}
      />
    );
  }

  const { attempt, paper, questions, attachments = [] } = runnerData;
  const activeQuestion: ExamQuestion | undefined = questions[currentIndex];
  const globalPaperAttachments = resolveGlobalPaperAttachments(questions, attachments);
  const progress = computeAttemptProgress(
    questions.map((q) => q.id),
    answers,
  );
  const details = attempt.grading_details ?? {};
  const isFinished =
    attempt.status === 'submitted' || attempt.status === 'graded' || attempt.status === 'expired';

  const wrongQuestionsCount = questions.filter((q) => {
    const d = details[q.id];
    return d && d.is_correct === false && d.needs_manual === false;
  }).length;

  function setAnswer(questionId: string, val: string) {
    setAnswers((prev) => ({ ...prev, [questionId]: val }));
  }

  function toggleFlag(questionId: string) {
    setFlagged((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  }

  function handleSubmit() {
    void action.run(async () => {
      const submitted = await action.send<ExamAttemptRunnerData>(
        `/exams/attempts/${attempt.id}/submit`,
        {
          method: 'POST',
          timeoutMs: AI_REQUEST_TIMEOUT_MS,
          body: { answers },
        },
      );
      setOverrideData(submitted);
    });
  }

  function handleRetryWrong() {
    void action.run(async () => {
      const started = await action.send<ExamAttemptRunnerData>(
        `/exams/papers/${paper.id}/attempts`,
        {
          method: 'POST',
          body: {
            enrollment_id: attempt.enrollment_id,
            attempt_mode: 'retry_wrong',
          },
        },
      );
      void navigate(`/student/de-thi/lam-bai/${started.attempt.id}`);
    });
  }

  const errorBanner = action.error || undefined;

  if (isFinished) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-3">
          <Button asChild variant="outline" size="sm">
            <Link to={`/student/de-thi?ho-so=${encodeURIComponent(attempt.enrollment_id)}`}>
              <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
              Về danh sách đề
            </Link>
          </Button>
          <Badge variant="outline">
            {attempt.attempt_mode === 'practice'
              ? 'Ôn luyện'
              : attempt.attempt_mode === 'retry_wrong'
                ? 'Ôn câu sai'
                : 'Thi bấm giờ'}
          </Badge>
        </div>

        <Card className={cn('border-border bg-card', BEAUTIFUL_SHADOW_LG)}>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-xl">{paper.title}</CardTitle>
                  {paper.learning_package && (
                    <Badge
                      variant={
                        paper.learning_package.provenance === 'retrieved' ? 'default' : 'secondary'
                      }
                    >
                      {paper.learning_package.provenance === 'retrieved'
                        ? 'Kho R2 chuẩn hóa'
                        : paper.learning_package.provenance === 'hybrid'
                          ? `Kết hợp R2 (${paper.learning_package.retrieved_count}) + AI (${paper.learning_package.generated_count})`
                          : 'AI biên soạn'}
                    </Badge>
                  )}
                </div>
                {paper.learning_package?.validation.summary && (
                  <p className="m-0 text-xs text-muted-foreground">
                    {paper.learning_package.validation.summary}
                  </p>
                )}
                <p className="m-0 text-sm text-muted-foreground">
                  {attempt.needs_teacher_review
                    ? 'Phần trắc nghiệm đã tự động chấm. Phần tự luận đang chờ giảng viên chấm điểm.'
                    : attempt.passed
                      ? `Đạt yêu cầu (≥ ${paper.pass_percent}%).`
                      : `Chưa đạt ngưỡng ${paper.pass_percent}% — bạn có thể ôn lại các câu sai ngay.`}
                </p>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-extrabold text-foreground tabular-nums">
                  {attempt.percent_score}%
                </span>
                <span className="text-sm text-muted-foreground">
                  ({attempt.total_score}/{attempt.max_score} điểm)
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {wrongQuestionsCount > 0 && (
              <Button type="button" disabled={action.busy} onClick={handleRetryWrong}>
                <IconRefresh data-icon="inline-start" aria-hidden="true" />
                Ôn lại {wrongQuestionsCount} câu sai
              </Button>
            )}
            <Button asChild variant="outline">
              <Link
                to={`/student/de-thi?ho-so=${encodeURIComponent(attempt.enrollment_id)}&tab=bank`}
              >
                Chọn đề khác
              </Link>
            </Button>
          </CardContent>
        </Card>

        {attempt.teacher_feedback && (
          <Alert>
            <AlertTitle>Nhận xét của giảng viên</AlertTitle>
            <AlertDescription>{attempt.teacher_feedback}</AlertDescription>
          </Alert>
        )}

        <ExamAttachmentsPanel attachments={globalPaperAttachments} />

        <div className="flex flex-col gap-4">
          {questions.map((q, idx) => {
            const d = details[q.id];
            const userAnswer = answers[q.id] ?? '';
            const qAttachments = resolveQuestionAttachments(q, attachments);
            return (
              <Card key={q.id} className={BEAUTIFUL_SHADOW_SM}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">Câu {idx + 1}</Badge>
                      <Badge variant="outline">{resolveExamSkillLabel(q.skill)}</Badge>
                    </div>
                    <Badge
                      variant={
                        d?.needs_manual ? 'outline' : d?.is_correct ? 'default' : 'destructive'
                      }
                    >
                      {d?.needs_manual
                        ? `Chờ chấm (/${q.points}đ)`
                        : `${d?.awarded_points ?? 0}/${q.points} điểm`}
                    </Badge>
                  </div>
                  <CardTitle className="whitespace-pre-line pt-2 text-base">{q.prompt}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 text-sm">
                  <QuestionAttachmentsBlock attachments={qAttachments} />
                  {q.passage && (
                    <div className="whitespace-pre-wrap rounded-lg bg-muted/60 p-3 text-muted-foreground">
                      {q.passage}
                    </div>
                  )}
                  <p className="m-0">
                    <span className="text-muted-foreground">Câu trả lời của bạn: </span>
                    <strong className="text-foreground">{userAnswer || '(Để trống)'}</strong>
                  </p>
                  {q.correct_answer && (
                    <p className="m-0">
                      <span className="text-muted-foreground">Đáp án chuẩn: </span>
                      <strong className="text-primary">{q.correct_answer}</strong>
                    </p>
                  )}
                  {q.explanation && (
                    <Alert>
                      <AlertTitle>Giải thích</AlertTitle>
                      <AlertDescription>{q.explanation}</AlertDescription>
                    </Alert>
                  )}
                  {q.transcript && (
                    <Alert>
                      <AlertTitle>Transcript bài nghe</AlertTitle>
                      <AlertDescription className="whitespace-pre-wrap">
                        {q.transcript}
                      </AlertDescription>
                    </Alert>
                  )}
                  {q.rubric && q.rubric.criteria.length > 0 && (
                    <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
                      <p className="m-0 mb-1.5 font-semibold text-foreground">
                        Tiêu chí chấm điểm (Rubric)
                      </p>
                      <ul className="m-0 flex flex-col gap-1 pl-4 text-muted-foreground">
                        {q.rubric.criteria.map((c) => (
                          <li key={c.code}>
                            <strong className="text-foreground">{c.title}</strong> ({c.max_points}
                            đ): {c.description}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {q.rubric?.sample_answer && (
                    <Alert>
                      <AlertTitle>Bài mẫu tham khảo (Rubric)</AlertTitle>
                      <AlertDescription className="whitespace-pre-wrap">
                        {q.rubric.sample_answer}
                      </AlertDescription>
                    </Alert>
                  )}
                  {d?.comment && (
                    <Alert>
                      <AlertTitle>Đánh giá câu tự luận</AlertTitle>
                      <AlertDescription>{d.comment}</AlertDescription>
                    </Alert>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        className={cn(
          'sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 backdrop-blur-sm',
          BEAUTIFUL_SHADOW_SM,
        )}
      >
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="sm">
            <Link to={`/student/de-thi?ho-so=${encodeURIComponent(attempt.enrollment_id)}`}>
              <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
              Thoát
            </Link>
          </Button>
          <div>
            <p className="m-0 text-sm font-semibold text-foreground">{paper.title}</p>
            <p className="m-0 text-xs text-muted-foreground">
              Đã trả lời {progress.answeredCount}/{progress.totalCount} câu ({progress.percent}%)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {remainingSeconds !== null && (
            <Badge variant={remainingSeconds <= 120 ? 'destructive' : 'secondary'}>
              <IconClock data-icon="inline-start" aria-hidden="true" />
              {formatCountdownSeconds(remainingSeconds)}
            </Badge>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" size="sm" disabled={action.busy}>
                <IconSend data-icon="inline-start" aria-hidden="true" />
                Nộp bài
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent workspaceShell="learner">
              <AlertDialogHeader>
                <AlertDialogTitle>Xác nhận nộp bài?</AlertDialogTitle>
                <AlertDialogDescription>
                  Bạn đã trả lời {progress.answeredCount}/{progress.totalCount} câu. Sau khi nộp
                  bài, hệ thống sẽ chấm điểm và hiển thị giải thích chi tiết.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Làm tiếp</AlertDialogCancel>
                <AlertDialogAction onClick={handleSubmit}>Nộp bài ngay</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        <Progress value={progress.percent} className="h-1.5" />
      </div>

      {errorBanner && <Notice error>{errorBanner}</Notice>}

      <ExamAttachmentsPanel attachments={globalPaperAttachments} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_240px]">
        {activeQuestion && (
          <Card className={cn('border-border bg-card', BEAUTIFUL_SHADOW_MD)}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">
                    Câu {currentIndex + 1} / {questions.length}
                  </Badge>
                  <Badge variant="outline">{resolveExamSkillLabel(activeQuestion.skill)}</Badge>
                  <Badge variant="outline">
                    {resolveQuestionTypeLabel(activeQuestion.question_type)} ·{' '}
                    {activeQuestion.points}đ
                  </Badge>
                </div>
                <Button
                  type="button"
                  variant={flagged.has(activeQuestion.id) ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => toggleFlag(activeQuestion.id)}
                >
                  <IconFlag data-icon="inline-start" aria-hidden="true" />
                  {flagged.has(activeQuestion.id) ? 'Đã đánh dấu' : 'Đánh dấu'}
                </Button>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <QuestionAttachmentsBlock
                attachments={resolveQuestionAttachments(activeQuestion, attachments)}
              />

              {activeQuestion.passage && (
                <div className="whitespace-pre-wrap rounded-lg border border-border bg-muted/50 p-4 text-sm leading-relaxed text-foreground">
                  {activeQuestion.passage}
                </div>
              )}

              <p className="m-0 whitespace-pre-line text-base font-semibold leading-snug text-foreground">
                {activeQuestion.prompt}
              </p>

              {(activeQuestion.question_type === 'mcq' ||
                activeQuestion.question_type === 'true_false') && (
                <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Chọn đáp án">
                  {activeQuestion.options.map((opt) => {
                    const selected =
                      (answers[activeQuestion.id] ?? '').toLowerCase() === opt.key.toLowerCase();
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setAnswer(activeQuestion.id, opt.key)}
                        className={cn(
                          'flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-left text-sm transition-colors',
                          BEAUTIFUL_SHADOW_SM,
                          selected
                            ? 'border-primary bg-primary/8 font-semibold text-foreground'
                            : 'border-border text-foreground hover:bg-muted/60',
                        )}
                      >
                        <span className="flex items-center gap-3">
                          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background text-xs font-bold uppercase">
                            {opt.key === 'true' ? 'Đ' : opt.key === 'false' ? 'S' : opt.key}
                          </span>
                          <span>{opt.text}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeQuestion.question_type === 'short_answer' && (
                <Input
                  value={answers[activeQuestion.id] ?? ''}
                  onChange={(e) => setAnswer(activeQuestion.id, e.target.value)}
                  placeholder="Nhập từ hoặc cụm từ đáp án…"
                />
              )}

              {activeQuestion.question_type === 'essay' && (
                <div className="flex flex-col gap-2">
                  <Textarea
                    rows={7}
                    value={answers[activeQuestion.id] ?? ''}
                    onChange={(e) => setAnswer(activeQuestion.id, e.target.value)}
                    placeholder="Viết câu trả lời của bạn tại đây…"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      Số từ:{' '}
                      {
                        (answers[activeQuestion.id] ?? '').trim().split(/\s+/).filter(Boolean)
                          .length
                      }
                    </span>
                    {activeQuestion.rubric?.min_words && (
                      <span>
                        Mục tiêu: {activeQuestion.rubric.min_words}
                        {activeQuestion.rubric.max_words
                          ? `–${activeQuestion.rubric.max_words}`
                          : '+'}{' '}
                        từ
                      </span>
                    )}
                  </div>
                  {activeQuestion.rubric && activeQuestion.rubric.criteria.length > 0 && (
                    <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
                      <p className="m-0 mb-1.5 font-semibold text-foreground">
                        Tiêu chí chấm điểm (Rubric)
                      </p>
                      <ul className="m-0 flex flex-col gap-1 pl-4 text-muted-foreground">
                        {activeQuestion.rubric.criteria.map((c) => (
                          <li key={c.code}>
                            <strong className="text-foreground">{c.title}</strong> ({c.max_points}
                            đ): {c.description}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </CardContent>

            <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((idx) => Math.max(0, idx - 1))}
                >
                  <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
                  Câu trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentIndex >= questions.length - 1}
                  onClick={() => setCurrentIndex((idx) => Math.min(questions.length - 1, idx + 1))}
                >
                  Câu tiếp
                  <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                </Button>
              </div>
            </CardFooter>
          </Card>
        )}

        <aside className="flex flex-col gap-3">
          <div className={cn('rounded-xl border border-border bg-card p-4', BEAUTIFUL_SHADOW_SM)}>
            <p className="m-0 mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Danh sách câu hỏi
            </p>
            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const status = resolveQuestionStatus({
                  questionId: q.id,
                  answers,
                  flagged,
                  details,
                });
                const active = idx === currentIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`Câu ${idx + 1}`}
                    className={cn(
                      'inline-flex size-10 cursor-pointer items-center justify-center rounded-lg border text-xs font-bold transition-colors',
                      active && 'ring-2 ring-ring',
                      status === 'correct' && 'border-primary bg-primary text-primary-foreground',
                      status === 'wrong' &&
                        'border-destructive bg-destructive text-destructive-foreground',
                      status === 'answered' && 'border-primary/60 bg-primary/15 text-foreground',
                      status === 'flagged' && 'border-ring bg-secondary text-secondary-foreground',
                      status === 'unanswered' &&
                        'border-border bg-background text-muted-foreground',
                    )}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
