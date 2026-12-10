import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { IconEdit, IconExternalLink, IconMessageChatbot, IconTrash } from '@tabler/icons-react';
import {
  getSubmission,
  isSessionLogoutInProgress,
  request,
  safeHttpsUrl,
  timeoutSignal,
  useAction,
  useLoad,
} from './api';
import type { Assignment, Input, Output, Submission } from './api';
import { useRealtimeStream } from './realtime';
import { LearnerDetailHeader } from './components/shell/learner-detail-header';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { ActivityGoals } from './activity-goals';
import { AttachmentList, StagedFilePicker, uploadAttachmentFile } from './assignment-attachments';
import { AssignmentState } from './assignment-state';
import { FeedbackSnippetPicker } from './lesson-notes';
import { appendFeedbackSnippet } from './progress-timeline-api';
import { SpeakingAudioRecorder } from './speaking-audio-recorder';
import { TeachingContext } from './teaching-context';
import { RevisionControls, SubmissionHistory } from './submission-history';
import { AiWritingReviewPanel } from './ai-assistant';
import { errorCode, errorMessage } from './copy';
import {
  dateKey,
  defaultFutureDueLocal,
  fullDay,
  getUserTimezone,
  localDateTimeInTimezone,
  timeLabel,
  timezoneDisplayLabel,
} from './dates';
import { LEARNER_SKILL_META, renderSkillIcon } from './learner-skill-meta';
import { focusField, serverFields } from './setup-forms';
import { Empty, Field, Heading, LoadState, Modal, Notice, TextLink } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

export { PlanContent } from './plan-content';

const COMMON_ERROR_TAGS = [
  'Thì động từ',
  'Mạo từ (a/an/the)',
  'Giới từ',
  'Cấu trúc câu',
  'Từ vựng',
  'Phát âm',
  'Mạch lạc & liên kết',
] as const;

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
  const viewerTimezone = getUserTimezone();
  const [defaultDue] = useState(() => defaultFutureDueLocal(3, 21, viewerTimezone));
  const [dueError, setDueError] = useState('');
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [createdAssignment, setCreatedAssignment] = useState<Assignment | null>(null);
  return (
    <Modal
      title="Giao bài tập"
      close={() => {
        if (createdAssignment) saved(createdAssignment);
        else close();
      }}
      busy={action.busy}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (createdAssignment) {
            void action.run(async () => {
              const remaining: File[] = [];
              let firstError: unknown = null;
              for (const file of stagedFiles) {
                try {
                  await uploadAttachmentFile(
                    `/assignments/${encodeURIComponent(createdAssignment.id)}/attachments`,
                    file,
                  );
                } catch (err) {
                  remaining.push(file);
                  firstError ??= err;
                }
              }
              setStagedFiles(remaining);
              if (firstError) throw firstError;
              saved(createdAssignment);
            });
            return;
          }
          const fields = new FormData(event.currentTarget);
          const due = localDateTimeInTimezone(String(fields.get('due') ?? ''), viewerTimezone);
          if (!Number.isFinite(due) || due <= Date.now()) {
            setDueError('Hãy chọn hạn nộp sau thời điểm hiện tại.');
            document.getElementById('task-due')?.focus();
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
            if (stagedFiles.length === 0) {
              saved(created);
              return;
            }
            const remaining: File[] = [];
            let firstError: unknown = null;
            for (const file of stagedFiles) {
              try {
                await uploadAttachmentFile(
                  `/assignments/${encodeURIComponent(created.id)}/attachments`,
                  file,
                );
              } catch (err) {
                remaining.push(file);
                firstError ??= err;
              }
            }
            setStagedFiles(remaining);
            if (firstError) {
              setCreatedAssignment(created);
              throw firstError;
            }
            saved(created);
          });
        }}
      >
        <Field id="task-title" label="Tên bài tập">
          <TextInput
            id="task-title"
            name="title"
            required
            maxLength={250}
            disabled={Boolean(createdAssignment)}
          />
        </Field>
        <Field id="task-instructions" label="Yêu cầu">
          <Textarea
            id="task-instructions"
            name="instructions"
            rows={4}
            required
            maxLength={10000}
            disabled={Boolean(createdAssignment)}
          />
        </Field>
        <Field id="task-focus-skill" label="Kỹ năng trọng tâm (không bắt buộc)">
          <NativeSelect
            id="task-focus-skill"
            name="focus_skill"
            defaultValue=""
            disabled={Boolean(createdAssignment)}
          >
            <option value="">Không chọn (tự nhận theo mục tiêu nếu có)</option>
            {assessmentSkills.map((skill) => (
              <option key={skill} value={skill}>
                {skillNames[skill]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          id="task-due"
          label="Hạn nộp"
          help={timezoneDisplayLabel(viewerTimezone)}
          error={dueError}
        >
          <TextInput
            id="task-due"
            name="due"
            type="datetime-local"
            defaultValue={defaultDue}
            required
            disabled={Boolean(createdAssignment)}
            aria-invalid={Boolean(dueError)}
            aria-describedby={dueError ? 'task-due-error' : 'task-due-help'}
            onChange={() => setDueError('')}
          />
        </Field>
        <StagedFilePicker
          files={stagedFiles}
          onChange={setStagedFiles}
          disabled={action.busy}
          label="Tài liệu / đề bài đính kèm (không bắt buộc)"
        />
        {createdAssignment && (
          <Notice>
            Bài tập đã được tạo. Bạn có thể bấm thử tải lại các tệp chưa xong hoặc đóng cửa sổ này.
          </Notice>
        )}
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (createdAssignment) saved(createdAssignment);
              else close();
            }}
            disabled={action.busy}
          >
            {createdAssignment ? 'Đóng' : 'Quay lại'}
          </Button>
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Đang giao…' : createdAssignment ? 'Thử tải lại tệp' : 'Giao bài tập'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function EditAssignmentModal({
  assignment,
  close,
  saved,
}: {
  assignment: Assignment;
  close: () => void;
  saved: (updated: Assignment) => void;
}) {
  const action = useAction();
  const viewerTimezone = getUserTimezone();
  const [title, setTitle] = useState(assignment.title);
  const [instructions, setInstructions] = useState(assignment.instructions);
  const [focusSkill, setFocusSkill] = useState<'' | Skill>(assignment.focus_skill ?? '');
  const [dueLocal, setDueLocal] = useState(
    `${dateKey(assignment.due_at)}T${timeLabel(assignment.due_at)}`,
  );
  const [dueError, setDueError] = useState('');

  return (
    <Modal title="Sửa / Gia hạn bài tập" close={close} busy={action.busy}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const due = localDateTimeInTimezone(dueLocal, viewerTimezone);
          if (!Number.isFinite(due) || due <= Date.now()) {
            setDueError('Hãy chọn hạn nộp sau thời điểm hiện tại.');
            document.getElementById('edit-task-due')?.focus();
            return;
          }
          const trimmedTitle = title.trim();
          const trimmedInstructions = instructions.trim();
          if (!trimmedTitle || !trimmedInstructions) return;
          const body: Input<'/api/v1/assignments/{id}', 'patch'> = {
            title: trimmedTitle,
            instructions: trimmedInstructions,
            due_at: new Date(due).toISOString(),
            focus_skill: focusSkill ? focusSkill : null,
            version: assignment.version,
          };
          void action.run(async () => {
            const updated = await action.send<Assignment>(
              `/assignments/${encodeURIComponent(assignment.id)}`,
              { method: 'PATCH', body },
            );
            saved(updated);
          });
        }}
      >
        <Field id="edit-task-title" label="Tên bài tập">
          <TextInput
            id="edit-task-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            maxLength={250}
          />
        </Field>
        <Field id="edit-task-instructions" label="Yêu cầu">
          <Textarea
            id="edit-task-instructions"
            rows={4}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
            required
            maxLength={10000}
          />
        </Field>
        <Field id="edit-task-skill" label="Kỹ năng trọng tâm">
          <NativeSelect
            id="edit-task-skill"
            value={focusSkill}
            onChange={(event) => setFocusSkill(event.target.value as '' | Skill)}
          >
            <option value="">Tổng hợp</option>
            {assessmentSkills.map((skill) => (
              <option key={skill} value={skill}>
                {skillNames[skill]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          id="edit-task-due"
          label="Hạn nộp mới"
          help={timezoneDisplayLabel(viewerTimezone)}
          error={dueError}
        >
          <TextInput
            id="edit-task-due"
            type="datetime-local"
            value={dueLocal}
            required
            aria-invalid={Boolean(dueError)}
            aria-describedby={dueError ? 'edit-task-due-error' : 'edit-task-due-help'}
            onChange={(event) => {
              setDueLocal(event.target.value);
              setDueError('');
            }}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={close} disabled={action.busy}>
            Hủy
          </Button>
          <Button type="submit" disabled={action.busy || !title.trim() || !instructions.trim()}>
            {action.busy ? 'Đang lưu…' : 'Lưu thay đổi'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteAssignmentModal({
  assignment,
  close,
  deleted,
}: {
  assignment: Assignment;
  close: () => void;
  deleted: () => void;
}) {
  const action = useAction();
  return (
    <Modal title="Thu hồi bài tập" close={close} busy={action.busy}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-foreground">
          Bạn có chắc muốn thu hồi bài tập <strong>{assignment.title}</strong>? Chỉ có thể thu hồi
          khi học viên chưa nộp bài; học viên sẽ nhận được thông báo.
        </p>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={close} disabled={action.busy}>
            Giữ lại
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={action.busy}
            onClick={() => {
              void action.run(async () => {
                await request(`/assignments/${encodeURIComponent(assignment.id)}`, {
                  method: 'DELETE',
                });
                deleted();
              });
            }}
          >
            {action.busy ? 'Đang thu hồi…' : 'Thu hồi bài tập'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function SubmissionForm({
  role,
  assignment,
  initial,
  initialCanReview = false,
  sectionFilter = 'all',
  onChanged,
}: {
  role: 'admin' | 'student' | 'teacher';
  assignment: Assignment;
  initial: Submission | null;
  initialCanReview?: boolean;
  sectionFilter?: 'all' | 'task' | 'history' | 'goals';
  onChanged?: () => void;
}) {
  const newTabHintId = useId();
  const [submission, setSubmission] = useState(initial);
  const [answer, setAnswer] = useState(initial?.answer_text ?? '');
  const [answerUrl, setAnswerUrl] = useState(initial?.answer_url ?? '');
  const [answerUrlError, setAnswerUrlError] = useState('');
  const [score, setScore] = useState(initial?.score?.toString() ?? '');
  const [feedback, setFeedback] = useState(initial?.feedback ?? '');
  const [errorTags, setErrorTags] = useState<string[]>([]);
  const [customErrorTag, setCustomErrorTag] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [deadlinePassed, setDeadlinePassed] = useState(false);
  const [reviewPermission, setReviewPermission] = useState(initialCanReview);
  const [stagedSubmissionFiles, setStagedSubmissionFiles] = useState<File[]>([]);
  const [uploadedAttachmentCount, setUploadedAttachmentCount] = useState(0);
  const [submissionStorageEnabled, setSubmissionStorageEnabled] = useState(true);
  const [attachmentsKey, setAttachmentsKey] = useState(0);

  useEffect(() => {
    setReviewPermission(initialCanReview);
  }, [initialCanReview]);

  useEffect(() => {
    if (!initial) return;
    setSubmission((prev) => {
      if (
        !prev ||
        initial.version > prev.version ||
        initial.reviewed_at !== prev.reviewed_at ||
        initial.revision_request_id !== prev.revision_request_id
      ) {
        return initial;
      }
      return prev;
    });
  }, [initial]);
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
  const answerLink = safeHttpsUrl(submission?.answer_url);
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
    <div className="flex flex-col gap-5">
      {(sectionFilter === 'all' || sectionFilter === 'task') && (
        <Card>
          <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {student ? 'Bài làm của bạn' : 'Bài nộp'}
            </h2>
            {confirmation && <Notice>{confirmation}</Notice>}
            {action.error && <Notice error>{action.error}</Notice>}
            {revisionRequested && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-status-warning-border bg-status-warning-bg p-4 text-sm">
                <h3 className="font-semibold text-foreground">
                  {pastDue ? 'Đã quá hạn sửa bài' : 'Yêu cầu sửa bài'}
                </h3>
                <p className="prose whitespace-pre-wrap text-foreground">
                  {submission?.revision_instructions}
                </p>
                <p className="text-xs text-muted-foreground">
                  Hạn sửa {fullDay(submission?.revision_due_at ?? '')} ·{' '}
                  {timeLabel(submission?.revision_due_at ?? '')}
                </p>
              </div>
            )}
            {student && !editable && (
              <div className="flex flex-col gap-3">
                {submission && !reviewed && !revisionRequested ? (
                  <p className="text-sm text-muted-foreground">
                    {pastDue
                      ? 'Đã hết hạn chỉnh sửa. Bài làm của bạn đã được nộp và đang chờ giáo viên chấm.'
                      : 'Bài làm đang chờ giáo viên chấm.'}
                  </p>
                ) : (
                  pastDue &&
                  !reviewed &&
                  !revisionRequested && (
                    <p className="text-sm text-muted-foreground">Bài tập đã quá hạn nộp.</p>
                  )
                )}
                {submission ? (
                  <p className="prose whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                    {submission.answer_text}
                  </p>
                ) : (
                  <Empty>Bạn chưa nộp bài tập này.</Empty>
                )}
                {answer.trim() !== (submission?.answer_text ?? '') && answer.trim() && (
                  <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-4 text-sm">
                    <h3 className="font-semibold text-foreground">Nội dung chưa gửi</h3>
                    <p className="prose whitespace-pre-wrap text-foreground">{answer}</p>
                    <p className="text-xs text-muted-foreground">
                      Phần này chưa được lưu vào bài nộp.
                    </p>
                  </div>
                )}
              </div>
            )}
            {(student || role === 'admin') && reviewed && (
              <div className="flex flex-col gap-2 review-box rounded-lg border border-border bg-muted/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    {revisionRequested ? 'Điểm và nhận xét trước khi sửa' : 'Điểm và nhận xét'}
                  </h3>
                  <strong className="text-lg font-bold tabular-nums text-foreground">
                    {submission?.score}/100
                  </strong>
                </div>
                <p className="prose whitespace-pre-wrap text-sm text-foreground">
                  {submission?.feedback}
                </p>
              </div>
            )}
            {!student && !submission && <Empty>Học viên chưa nộp bài.</Empty>}
            {!student && submission && (
              <p className="prose whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {submission.answer_text}
              </p>
            )}
            {(submission || (student && editable)) && (
              <AttachmentList
                kind="submission"
                assignmentId={assignment.id}
                canUpload={student && editable}
                refreshKey={attachmentsKey}
                onCountChange={setUploadedAttachmentCount}
                onStorageStatus={setSubmissionStorageEnabled}
                title="Tệp bài làm đính kèm"
              />
            )}
            {answerLink && (
              <p data-testid="submission-answer-url-display">
                <a
                  className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary underline underline-offset-4 hover:text-primary/80"
                  href={answerLink.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-describedby={newTabHintId}
                >
                  <span>Mở liên kết bài làm</span>
                  <IconExternalLink size={15} aria-hidden="true" />
                </a>
                <span id={newTabHintId} className="sr-only">
                  Mở trong tab mới
                </span>
              </p>
            )}
            {(editable || (!student && submission && canReview)) && (
              <form
                className="flex flex-col gap-4 border-t border-border pt-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const trimmedUrl = answerUrl.trim();
                  setAnswerUrlError('');
                  void action.run(
                    async () => {
                      if (student) {
                        if (stagedSubmissionFiles.length > 0) {
                          const remaining: File[] = [];
                          let uploadErr: unknown = null;
                          for (const file of stagedSubmissionFiles) {
                            try {
                              await uploadAttachmentFile(
                                `/assignments/${encodeURIComponent(assignment.id)}/submission/attachments`,
                                file,
                              );
                            } catch (err) {
                              remaining.push(file);
                              uploadErr ??= err;
                            }
                          }
                          setStagedSubmissionFiles(remaining);
                          setAttachmentsKey((k) => k + 1);
                          if (uploadErr) {
                            throw uploadErr;
                          }
                        }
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
                        onChanged?.();
                      } else if (submission) {
                        const body: Input<'/api/v1/submissions/{id}/reviews'> = {
                          score: Number(score),
                          feedback: feedback.trim(),
                          version: submission.version,
                          ...(errorTags.length > 0 && { error_tags: errorTags }),
                        };
                        setSubmission(
                          await action.send<Submission>(
                            '/submissions/' + submission.id + '/reviews',
                            {
                              method: 'POST',
                              body,
                            },
                          ),
                        );
                        setConfirmation('Đã lưu điểm và gửi nhận xét cho học viên.');
                        onChanged?.();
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
                    <Field
                      id="answer"
                      label={
                        uploadedAttachmentCount > 0 || stagedSubmissionFiles.length > 0
                          ? 'Nội dung bài làm (không bắt buộc khi đã đính kèm tệp)'
                          : 'Nội dung bài làm'
                      }
                    >
                      <Textarea
                        id="answer"
                        rows={7}
                        required={
                          uploadedAttachmentCount === 0 && stagedSubmissionFiles.length === 0
                        }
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
                      <TextInput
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
                    <SpeakingAudioRecorder
                      storageEnabled={submissionStorageEnabled}
                      disabled={action.busy || stagedSubmissionFiles.length >= 10}
                      onAttach={(recordedFile) => {
                        setStagedSubmissionFiles((prev) => [...prev, recordedFile].slice(0, 10));
                      }}
                    />
                    <StagedFilePicker
                      files={stagedSubmissionFiles}
                      onChange={setStagedSubmissionFiles}
                      disabled={action.busy}
                      storageEnabled={submissionStorageEnabled}
                      label="Đính kèm tệp bài làm (PDF, ảnh, Word, âm thanh - không bắt buộc)"
                    />
                  </>
                ) : (
                  <>
                    <div className="max-w-xs">
                      <Field id="score" label="Điểm (0–100)">
                        <TextInput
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
                    </div>
                    <FeedbackSnippetPicker
                      focusSkill={assignment.focus_skill}
                      disabled={action.busy}
                      onInsert={(body) =>
                        setFeedback((prev) => appendFeedbackSnippet(prev, body).slice(0, 5000))
                      }
                    />
                    <Field id="feedback" label="Nhận xét">
                      <Textarea
                        id="feedback"
                        rows={4}
                        required
                        maxLength={5000}
                        value={feedback}
                        onChange={(event) => setFeedback(event.target.value)}
                      />
                    </Field>
                    <div className="flex flex-col gap-2 rounded-lg border border-border/80 bg-muted/25 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          Nhãn lỗi cần khắc phục (không bắt buộc)
                        </span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {errorTags.length}/10 nhãn
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Các nhãn lỗi được gắn sẽ tự động tạo thẻ ôn tập cho học viên sau khi lưu
                        điểm.
                      </p>
                      <div
                        className="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label="Nhãn lỗi phổ biến"
                      >
                        {COMMON_ERROR_TAGS.map((tag) => {
                          const selected = errorTags.includes(tag);
                          return (
                            <Button
                              key={tag}
                              type="button"
                              size="sm"
                              variant={selected ? 'default' : 'outline'}
                              aria-pressed={selected}
                              disabled={action.busy || (!selected && errorTags.length >= 10)}
                              onClick={() =>
                                setErrorTags((prev) =>
                                  prev.includes(tag)
                                    ? prev.filter((item) => item !== tag)
                                    : prev.length < 10
                                      ? [...prev, tag]
                                      : prev,
                                )
                              }
                            >
                              {tag}
                            </Button>
                          );
                        })}
                      </div>
                      {errorTags.some(
                        (tag) => !(COMMON_ERROR_TAGS as readonly string[]).includes(tag),
                      ) && (
                        <div className="flex flex-wrap gap-1.5">
                          {errorTags
                            .filter(
                              (tag) => !(COMMON_ERROR_TAGS as readonly string[]).includes(tag),
                            )
                            .map((tag) => (
                              <Badge key={tag} variant="secondary" className="gap-1.5 pr-1">
                                <span>{tag}</span>
                                <button
                                  type="button"
                                  className="cursor-pointer rounded px-1 text-xs hover:bg-muted"
                                  aria-label={`Bỏ nhãn ${tag}`}
                                  disabled={action.busy}
                                  onClick={() =>
                                    setErrorTags((prev) => prev.filter((item) => item !== tag))
                                  }
                                >
                                  ×
                                </button>
                              </Badge>
                            ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <TextInput
                          id="custom-error-tag"
                          type="text"
                          value={customErrorTag}
                          maxLength={180}
                          disabled={action.busy || errorTags.length >= 10}
                          placeholder="Thêm nhãn lỗi cụ thể (vd: Dùng sai thì quá khứ đơn)…"
                          aria-label="Thêm nhãn lỗi cụ thể"
                          className="min-w-0 flex-1"
                          onChange={(event) => setCustomErrorTag(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key !== 'Enter') return;
                            event.preventDefault();
                            const trimmed = customErrorTag.trim();
                            if (!trimmed || errorTags.length >= 10) return;
                            if (
                              !errorTags.some(
                                (item) => item.toLowerCase() === trimmed.toLowerCase(),
                              )
                            ) {
                              setErrorTags((prev) => [...prev, trimmed].slice(0, 10));
                            }
                            setCustomErrorTag('');
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={action.busy || !customErrorTag.trim() || errorTags.length >= 10}
                          onClick={() => {
                            const trimmed = customErrorTag.trim();
                            if (!trimmed || errorTags.length >= 10) return;
                            if (
                              !errorTags.some(
                                (item) => item.toLowerCase() === trimmed.toLowerCase(),
                              )
                            ) {
                              setErrorTags((prev) => [...prev, trimmed].slice(0, 10));
                            }
                            setCustomErrorTag('');
                          }}
                        >
                          Thêm nhãn
                        </Button>
                      </div>
                    </div>
                  </>
                )}
                <div className="pt-1">
                  <Button
                    type="submit"
                    disabled={
                      action.busy ||
                      (student
                        ? !answer.trim() &&
                          uploadedAttachmentCount === 0 &&
                          stagedSubmissionFiles.length === 0
                        : !feedback.trim() || score === '')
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
                  </Button>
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
          </CardContent>
        </Card>
      )}
      {!student && submission && canReview && (
        <div>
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
      {submission && (sectionFilter === 'all' || sectionFilter === 'history') && (
        <SubmissionHistory
          key={historyRevision}
          assignmentId={assignment.id}
          revision={historyRevision}
          permissions={setReviewPermission}
          alwaysShow={role === 'admin'}
        />
      )}
      {(sectionFilter === 'all' || sectionFilter === 'goals') && (
        <ActivityGoals
          kind="assignment"
          id={assignment.id}
          revision={submission?.version ?? 0}
          readOnly={role === 'admin'}
        />
      )}
      {role === 'teacher' && (
        <TeachingContext
          enrollmentId={assignment.enrollment_id}
          revision={submission?.version ?? 0}
        />
      )}
    </div>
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
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'all' | 'task' | 'history' | 'goals'>('all');
  const [editingAssignment, setEditingAssignment] = useState(false);
  const [deletingAssignment, setDeletingAssignment] = useState(false);
  const [detailConfirmation, setDetailConfirmation] = useState('');
  useEffect(() => {
    setActiveTab('all');
    setDetailConfirmation('');
  }, [id]);

  const { result, reload } = useLoad(
    id + ':' + role,
    async (signal) => {
      const assignment = await request<Assignment>('/assignments/' + encodeURIComponent(id), {
        signal,
      });
      const hasSubmission = assignment.submission_state !== 'not_submitted';
      const [submission, canReview, siblings] = await Promise.all([
        hasSubmission ? getSubmission(id, signal) : Promise.resolve(null),
        hasSubmission && role === 'teacher'
          ? request<Output<'/api/v1/assignments/{id}/submission-attempts'>>(
              '/assignments/' + encodeURIComponent(id) + '/submission-attempts?limit=1',
              { signal },
            )
              .then((attempts) => attempts.can_review)
              .catch(() => false)
          : Promise.resolve(false),
        role === 'student'
          ? request<Output<'/api/v1/assignments'>>(
              '/assignments?enrollment_id=' +
                encodeURIComponent(assignment.enrollment_id) +
                '&limit=20',
              { signal },
            )
              .then((res) => (Array.isArray(res?.items) ? res.items : []))
              .catch(() => [])
          : Promise.resolve([] as Assignment[]),
      ]);
      return {
        assignment,
        submission,
        canReview,
        siblings,
      };
    },
    { retainOnReload: true },
  );
  const realtimeReloadTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (realtimeReloadTimerRef.current !== null) {
        window.clearTimeout(realtimeReloadTimerRef.current);
      }
    },
    [],
  );
  const handleAssignmentDetailNotification = useEffectEvent((payload: Record<string, unknown>) => {
    if (isSessionLogoutInProgress()) return;
    if (payload.entity_type !== 'assignment') return;
    const entityId = typeof payload.entity_id === 'string' ? payload.entity_id : '';
    if (entityId && entityId !== id) return;
    if (realtimeReloadTimerRef.current !== null) {
      window.clearTimeout(realtimeReloadTimerRef.current);
    }
    realtimeReloadTimerRef.current = window.setTimeout(() => {
      realtimeReloadTimerRef.current = null;
      if (!isSessionLogoutInProgress()) reload();
    }, 200);
  });
  useRealtimeStream(
    { 'notification.created': handleAssignmentDetailNotification },
    { enabled: Boolean(id) },
  );
  const backHref =
    back ??
    (role === 'teacher'
      ? result.state === 'ready'
        ? '/teacher/hoc-vien?ho-so=' + result.data.assignment.enrollment_id
        : '/teacher/bai-tap'
      : '/' + role);
  const switchOptions =
    result.state === 'ready' && role === 'student'
      ? (result.data.siblings.some((item) => item.id === result.data.assignment.id)
          ? result.data.siblings
          : [result.data.assignment, ...result.data.siblings]
        ).map((item) => ({
          id: item.id,
          label: item.title,
          to: '/student/bai-tap/' + encodeURIComponent(item.id),
        }))
      : [];
  const assignmentTabs = [
    { id: 'all', label: 'Tất cả' },
    { id: 'task', label: 'Đề bài & Thực hiện' },
    { id: 'history', label: 'Lịch sử nộp' },
    { id: 'goals', label: 'Mục tiêu' },
  ] as const;

  return (
    <div className="flex flex-col gap-5">
      {(role !== 'student' || result.state !== 'ready') && (
        <div>
          <TextLink direction="back" to={backHref}>
            {role === 'teacher' ? 'Về hồ sơ học viên' : 'Về bài tập'}
          </TextLink>
        </div>
      )}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="flex flex-col gap-5">
          {role === 'student' ? (
            <>
              <LearnerDetailHeader
                kindLabel="Bài tập 4 kỹ năng"
                title={result.data.assignment.title}
                subtitle={
                  'Hạn nộp ' +
                  fullDay(result.data.assignment.due_at) +
                  ' · ' +
                  timeLabel(result.data.assignment.due_at)
                }
                currentTitle={result.data.assignment.title}
                currentId={result.data.assignment.id}
                switchOptions={switchOptions}
                tabs={assignmentTabs}
                activeTab={activeTab}
                onTabChange={(next) => setActiveTab(next as 'all' | 'task' | 'history' | 'goals')}
                backTo={backHref}
                backLabel="Về bài tập"
                trailingAction={
                  result.data.assignment.focus_skill ? (
                    <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                      <Link
                        to={
                          '/student/tu-luyen?ho-so=' +
                          encodeURIComponent(result.data.assignment.enrollment_id) +
                          '&ky-nang=' +
                          encodeURIComponent(result.data.assignment.focus_skill)
                        }
                      >
                        <IconMessageChatbot data-icon="inline-start" aria-hidden="true" />
                        <span>Luyện {skillNames[result.data.assignment.focus_skill]} với AI</span>
                      </Link>
                    </Button>
                  ) : undefined
                }
              />

              {(activeTab === 'all' || activeTab === 'task') && (
                <Card className="rounded-3xl border-border/80 bg-card shadow-xs">
                  <CardContent className="flex flex-col gap-3 p-5 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-foreground">
                        Yêu cầu bài tập
                      </h2>
                      <div className="flex flex-wrap items-center gap-2">
                        {result.data.assignment.focus_skill && (
                          <Badge
                            variant="outline"
                            className={
                              LEARNER_SKILL_META[result.data.assignment.focus_skill].chipClass
                            }
                            icon={renderSkillIcon(result.data.assignment.focus_skill, 13)}
                          >
                            <span>Kỹ năng: {skillNames[result.data.assignment.focus_skill]}</span>
                          </Badge>
                        )}
                        <AssignmentState assignment={result.data.assignment} />
                      </div>
                    </div>
                    <p className="prose whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                      {result.data.assignment.instructions}
                    </p>
                    <AttachmentList
                      kind="assignment"
                      assignmentId={result.data.assignment.id}
                      canUpload={false}
                      title="Tài liệu / đề bài đính kèm"
                    />
                  </CardContent>
                </Card>
              )}
            </>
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
                aside={
                  role === 'teacher' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {result.data.assignment.submission_state !== 'reviewed' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setDetailConfirmation('');
                            setEditingAssignment(true);
                          }}
                        >
                          <IconEdit data-icon="inline-start" aria-hidden="true" />
                          <span>Sửa / Gia hạn</span>
                        </Button>
                      )}
                      {result.data.assignment.submission_state === 'not_submitted' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => {
                            setDetailConfirmation('');
                            setDeletingAssignment(true);
                          }}
                        >
                          <IconTrash data-icon="inline-start" aria-hidden="true" />
                          <span>Thu hồi bài tập</span>
                        </Button>
                      )}
                    </div>
                  ) : undefined
                }
              />
              {detailConfirmation && <Notice>{detailConfirmation}</Notice>}
              <Card>
                <CardContent className="flex flex-col gap-3 p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold tracking-tight text-foreground">
                      Yêu cầu bài tập
                    </h2>
                    {result.data.assignment.focus_skill && (
                      <Badge variant="outline" className="pill">
                        Kỹ năng: {skillNames[result.data.assignment.focus_skill]}
                      </Badge>
                    )}
                  </div>
                  <p className="prose whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                    {result.data.assignment.instructions}
                  </p>
                  <AttachmentList
                    kind="assignment"
                    assignmentId={result.data.assignment.id}
                    canUpload={
                      role === 'teacher' && result.data.assignment.submission_state !== 'reviewed'
                    }
                    locked={
                      role === 'teacher' && result.data.assignment.submission_state === 'reviewed'
                    }
                    lockedReason="Bài tập đã được chấm điểm nên không thể chỉnh sửa hoặc xóa tài liệu đính kèm."
                    title="Tài liệu / đề bài đính kèm"
                  />
                </CardContent>
              </Card>
            </>
          )}
          <SubmissionForm
            key={id}
            role={role}
            assignment={result.data.assignment}
            initial={result.data.submission}
            initialCanReview={result.data.canReview}
            sectionFilter={role === 'student' ? activeTab : 'all'}
            onChanged={reload}
          />
          {editingAssignment && (
            <EditAssignmentModal
              assignment={result.data.assignment}
              close={() => setEditingAssignment(false)}
              saved={() => {
                setEditingAssignment(false);
                setDetailConfirmation('Đã cập nhật thông tin và hạn nộp bài tập.');
                reload();
              }}
            />
          )}
          {deletingAssignment && (
            <DeleteAssignmentModal
              assignment={result.data.assignment}
              close={() => setDeletingAssignment(false)}
              deleted={() => {
                setDeletingAssignment(false);
                void navigate(backHref);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
