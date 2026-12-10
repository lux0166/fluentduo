import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  IconArrowLeft,
  IconCheck,
  IconEdit,
  IconExternalLink,
  IconPlayerSkipForward,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react';
import { AiWritingReviewPanel } from './ai-assistant';
import { request, safeHttpsUrl, useAction, useLoad } from './api';
import type { Input, Output, Submission, User } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { BUILT_IN_FEEDBACK_SNIPPETS } from './feedback-snippets-presets';
import { ReviewErrorTagsField } from './review-error-tags';
import { avatarTone, studentInitials } from './teacher-schedule-data';
import { useTeacherWorkspace } from './teacher-shell';
import { TeachingContext } from './teaching-context';
import { Empty, Field, Heading, LoadState, Modal, Notice } from './ui';

type GradingQueueOutput = Output<'/api/v1/teacher/grading-queue'>;
type GradingQueueItem = GradingQueueOutput['items'][number];
type FeedbackSnippetList = Output<'/api/v1/teacher/feedback-snippets'>;
type FeedbackSnippet = FeedbackSnippetList['items'][number];

function appendSnippetText(current: string, snippetBody: string): string {
  const trimmedSnippet = snippetBody.trim();
  if (!trimmedSnippet) return current;
  const trimmedCurrent = current.trimEnd();
  if (!trimmedCurrent) return trimmedSnippet;
  return `${trimmedCurrent}\n\n${trimmedSnippet}`;
}

function toSyntheticSubmission(item: GradingQueueItem): Submission {
  return {
    id: item.submission_id,
    assignment_id: item.assignment_id,
    student_id: item.student_id,
    answer_text: item.answer_text,
    answer_url: item.answer_url,
    submitted_at: item.submitted_at,
    attempt_no: item.attempt_no,
    revision_request_id: null,
    revision_instructions: null,
    revision_due_at: null,
    reviewer_id: null,
    reviewed_at: null,
    score: null,
    feedback: null,
    version: item.submission_version,
  };
}

function SnippetModal({
  initial,
  close,
  saved,
}: {
  initial: FeedbackSnippet | null;
  close: () => void;
  saved: (snippet: FeedbackSnippet, isEdit: boolean) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [skill, setSkill] = useState<'' | Skill>(initial?.skill ?? '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const action = useAction();

  return (
    <Modal
      title={initial ? 'Chỉnh sửa mẫu nhận xét' : 'Tạo mẫu nhận xét mới'}
      close={close}
      busy={action.busy}
      initialFocusId="snippet-title"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const trimmedTitle = title.trim();
          const trimmedBody = body.trim();
          const trimmedCategory = category.trim();
          if (!trimmedTitle || !trimmedBody) return;
          void action.run(async () => {
            if (initial) {
              const payload: Input<'/api/v1/teacher/feedback-snippets/{id}', 'patch'> = {
                title: trimmedTitle,
                body: trimmedBody,
                skill: skill || null,
                category: trimmedCategory || null,
                version: initial.version,
              };
              const updated = await action.send<FeedbackSnippet>(
                '/teacher/feedback-snippets/' + initial.id,
                { method: 'PATCH', body: payload },
              );
              saved(updated, true);
            } else {
              const payload: Input<'/api/v1/teacher/feedback-snippets', 'post'> = {
                title: trimmedTitle,
                body: trimmedBody,
                skill: skill || null,
                category: trimmedCategory || null,
              };
              const created = await action.send<FeedbackSnippet>('/teacher/feedback-snippets', {
                method: 'POST',
                body: payload,
              });
              saved(created, false);
            }
          });
        }}
      >
        <Field id="snippet-title" label="Tiêu đề mẫu">
          <input
            id="snippet-title"
            required
            maxLength={120}
            placeholder="Ví dụ: Clear topic sentences"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field id="snippet-body" label="Nội dung nhận xét (tiếng Anh)">
          <textarea
            id="snippet-body"
            rows={4}
            required
            maxLength={1500}
            placeholder="Write concise, actionable English feedback..."
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </Field>
        <div className="form-grid">
          <Field id="snippet-skill" label="Kỹ năng (không bắt buộc)">
            <select
              id="snippet-skill"
              value={skill}
              onChange={(event) => setSkill(event.target.value as '' | Skill)}
            >
              <option value="">Tất cả kỹ năng</option>
              {assessmentSkills.map((itemSkill) => (
                <option key={itemSkill} value={itemSkill}>
                  {skillNames[itemSkill]}
                </option>
              ))}
            </select>
          </Field>
          <Field id="snippet-category" label="Nhóm / Danh mục (không bắt buộc)">
            <input
              id="snippet-category"
              maxLength={60}
              placeholder="Ví dụ: Grammar, Cohesion"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            />
          </Field>
        </div>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={close} disabled={action.busy}>
            Hủy
          </button>
          <button
            type="submit"
            className="button primary"
            disabled={action.busy || !title.trim() || !body.trim()}
          >
            {action.busy ? 'Đang lưu…' : 'Lưu mẫu nhận xét'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TeacherGradingQueue({ user }: { user: User }) {
  const newTabHintId = useId();
  const [params] = useSearchParams();
  const rawSkill = params.get('ky-nang')?.trim() ?? '';
  const focusSkill = assessmentSkills.includes(rawSkill as Skill) ? (rawSkill as Skill) : '';
  const enrollmentId = params.get('ho-so')?.trim() ?? '';

  const queueQuery = useMemo(() => {
    const query = new URLSearchParams();
    if (focusSkill) query.set('focus_skill', focusSkill);
    if (enrollmentId) query.set('enrollment_id', enrollmentId);
    const qs = query.toString();
    return qs ? '?' + qs : '';
  }, [focusSkill, enrollmentId]);

  const workspace = useTeacherWorkspace();
  const reloadRosterRef = useRef(workspace.reloadEnrollments);
  reloadRosterRef.current = workspace.reloadEnrollments;

  const queueLoad = useLoad(
    `teacher-grading-queue:${user.id}:${focusSkill}:${enrollmentId}`,
    (signal) => request<GradingQueueOutput>('/teacher/grading-queue' + queueQuery, { signal }),
  );
  const snippetsLoad = useLoad(
    `teacher-feedback-snippets:${user.id}`,
    (signal) => request<FeedbackSnippetList>('/teacher/feedback-snippets', { signal }),
    { retainOnReload: true },
  );

  const [queueState, setQueueState] = useState<{
    items: GradingQueueItem[];
    totalPending: number;
    needsNextBatch: boolean;
  }>({ items: [], totalPending: 0, needsNextBatch: false });
  const [aiBusy, setAiBusy] = useState(false);
  const [contextExpanded, setContextExpanded] = useState(false);
  const [syncedLoadData, setSyncedLoadData] = useState<GradingQueueOutput | null>(null);
  const [score, setScore] = useState('');
  const [feedback, setFeedback] = useState('');
  const [errorTags, setErrorTags] = useState<string[]>([]);
  const [snippetFilter, setSnippetFilter] = useState<'all' | 'match'>('all');
  const [snippetModal, setSnippetModal] = useState<{
    open: boolean;
    editing: FeedbackSnippet | null;
  }>({
    open: false,
    editing: null,
  });
  const [notice, setNotice] = useState('');
  const [conflictNotice, setConflictNotice] = useState('');
  const [snippetNotice, setSnippetNotice] = useState('');

  const reviewAction = useAction();
  const clearReviewErrorRef = useRef(reviewAction.clearError);
  clearReviewErrorRef.current = reviewAction.clearError;
  const reloadQueueRef = useRef(queueLoad.reload);
  reloadQueueRef.current = queueLoad.reload;
  const snippetDeleteAction = useAction();
  const feedbackRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (queueLoad.result.state === 'ready' && queueLoad.result.data !== syncedLoadData) {
      setSyncedLoadData(queueLoad.result.data);
      setQueueState({
        items: queueLoad.result.data.items,
        totalPending: queueLoad.result.data.total_pending,
        needsNextBatch: false,
      });
      setAiBusy(false);
      setScore('');
      setFeedback('');
      setErrorTags([]);
      setConflictNotice('');
      clearReviewErrorRef.current();
    }
  }, [queueLoad.result, syncedLoadData]);

  useEffect(() => {
    if (!queueState.needsNextBatch) return;
    setQueueState((prev) => ({ ...prev, needsNextBatch: false }));
    reloadQueueRef.current();
  }, [queueState.needsNextBatch]);

  const queue = queueState.items;
  const totalPending = queueState.totalPending;
  const currentItem = queue[0] ?? null;
  const currentSubmissionIdRef = useRef<string | null>(null);
  currentSubmissionIdRef.current = currentItem?.submission_id ?? null;
  const currentSkill = currentItem?.focus_skill ?? null;
  const gradingBusy = reviewAction.busy || aiBusy;
  const canInsertSnippet = Boolean(currentItem && currentItem.can_review && !gradingBusy);
  const awaitingNextBatch = queue.length === 0 && (totalPending > 0 || queueState.needsNextBatch);

  const customSnippets = useMemo(() => {
    const items = snippetsLoad.result.state === 'ready' ? snippetsLoad.result.data.items : [];
    if (snippetFilter === 'all' || !currentSkill) return items;
    return items.filter((item) => item.skill === null || item.skill === currentSkill);
  }, [snippetsLoad.result, snippetFilter, currentSkill]);

  const builtInSnippets = useMemo(() => {
    if (snippetFilter === 'all' || !currentSkill) return BUILT_IN_FEEDBACK_SNIPPETS;
    return BUILT_IN_FEEDBACK_SNIPPETS.filter(
      (item) => item.skill === null || item.skill === currentSkill,
    );
  }, [snippetFilter, currentSkill]);

  const backHref = '/teacher/bai-tap' + (queueQuery ? queueQuery : '');
  const safeUrl = currentItem ? safeHttpsUrl(currentItem.answer_url) : null;
  const supportsAiWritingReview =
    Boolean(currentItem) && (!currentItem?.focus_skill || currentItem.focus_skill === 'writing');

  function advanceAfterReview(gradedSubmissionId: string, studentName: string) {
    const wasSelected = currentSubmissionIdRef.current === gradedSubmissionId;
    setQueueState((prev) => {
      const removed = prev.items.some((item) => item.submission_id === gradedSubmissionId);
      const nextItems = removed
        ? prev.items.filter((item) => item.submission_id !== gradedSubmissionId)
        : prev.items;
      const nextTotalPending = removed ? Math.max(0, prev.totalPending - 1) : prev.totalPending;
      return {
        items: nextItems,
        totalPending: nextTotalPending,
        needsNextBatch: prev.needsNextBatch || (nextItems.length === 0 && nextTotalPending > 0),
      };
    });
    if (wasSelected) {
      setScore('');
      setFeedback('');
      setErrorTags([]);
      setConflictNotice('');
      clearReviewErrorRef.current();
    }
    if (workspace.inShell) reloadRosterRef.current();
    setNotice(`Đã lưu điểm cho ${studentName}.`);
  }

  function insertSnippet(snippetBody: string) {
    if (!canInsertSnippet) return;
    setFeedback((prev) => appendSnippetText(prev, snippetBody));
    feedbackRef.current?.focus();
  }

  function skipCurrentItem() {
    if (gradingBusy || queue.length <= 1) return;
    setQueueState((prev) => {
      const first = prev.items[0];
      if (prev.items.length <= 1 || !first) return prev;
      return {
        ...prev,
        items: [...prev.items.slice(1), first],
      };
    });
    setAiBusy(false);
    setScore('');
    setFeedback('');
    setErrorTags([]);
    setConflictNotice('');
    clearReviewErrorRef.current();
    setNotice('');
  }

  function handleDeleteSnippet(snippet: FeedbackSnippet) {
    setSnippetNotice('');
    void snippetDeleteAction.run(async () => {
      await snippetDeleteAction.send<void>('/teacher/feedback-snippets/' + snippet.id, {
        method: 'DELETE',
        body: { version: snippet.version },
      });
      setSnippetNotice(`Đã xóa mẫu "${snippet.title}".`);
      snippetsLoad.reload();
    });
  }

  const snippetPanel = (
    <section className="panel" aria-label="Mẫu nhận xét nhanh">
      <div className="panel-heading">
        <div>
          <h2>Mẫu nhận xét nhanh</h2>
          <p className="muted">
            {currentItem
              ? 'Nhấn vào mẫu để chèn nhanh nhận xét tiếng Anh vào khung chấm.'
              : 'Quản lý mẫu nhận xét cá nhân. Chèn mẫu sẽ bật khi có bài nộp đang mở.'}
          </p>
        </div>
        <button
          type="button"
          className="button secondary shrink-0 whitespace-nowrap"
          onClick={() => setSnippetModal({ open: true, editing: null })}
        >
          <IconPlus size={16} aria-hidden="true" />
          <span>Tạo mẫu mới</span>
        </button>
      </div>

      <div className="snippet-filter-row" role="group" aria-label="Lọc mẫu nhận xét">
        <button
          type="button"
          className={'teacher-tab-btn' + (snippetFilter === 'all' ? ' is-active' : '')}
          aria-pressed={snippetFilter === 'all'}
          onClick={() => setSnippetFilter('all')}
        >
          Tất cả
        </button>
        {currentSkill && (
          <button
            type="button"
            className={'teacher-tab-btn' + (snippetFilter === 'match' ? ' is-active' : '')}
            aria-pressed={snippetFilter === 'match'}
            onClick={() => setSnippetFilter('match')}
          >
            Theo kỹ năng {skillNames[currentSkill]}
          </button>
        )}
      </div>

      {snippetNotice && <Notice>{snippetNotice}</Notice>}
      {snippetDeleteAction.error && <Notice error>{snippetDeleteAction.error}</Notice>}

      {snippetsLoad.result.state === 'error' ? (
        <LoadState message={snippetsLoad.result.message} retry={snippetsLoad.reload} />
      ) : (
        customSnippets.length > 0 && (
          <div className="snippet-group">
            <h3>Mẫu cá nhân ({customSnippets.length})</h3>
            <div className="snippet-list">
              {customSnippets.map((snippet) => (
                <div key={snippet.id} className="snippet-item-card">
                  <button
                    type="button"
                    className="snippet-apply-btn"
                    disabled={!canInsertSnippet}
                    onClick={() => insertSnippet(snippet.body)}
                  >
                    <strong>{snippet.title}</strong>
                    <span>
                      {snippet.skill ? skillNames[snippet.skill] : 'Chung'}
                      {snippet.category ? ` · ${snippet.category}` : ''}
                    </span>
                  </button>
                  <div className="snippet-item-actions">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Sửa mẫu ${snippet.title}`}
                      title="Chỉnh sửa mẫu"
                      onClick={() => setSnippetModal({ open: true, editing: snippet })}
                    >
                      <IconEdit size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Xóa mẫu ${snippet.title}`}
                      title="Xóa mẫu"
                      disabled={snippetDeleteAction.busy}
                      onClick={() => handleDeleteSnippet(snippet)}
                    >
                      <IconTrash size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      )}

      <div className="snippet-group">
        <h3>Mẫu gợi ý có sẵn</h3>
        <div className="snippet-chip-grid">
          {builtInSnippets.map((snippet) => (
            <button
              key={snippet.id}
              type="button"
              className="snippet-chip-btn"
              title={snippet.body}
              disabled={!canInsertSnippet}
              onClick={() => insertSnippet(snippet.body)}
            >
              <strong>{snippet.title}</strong>
              <span>
                {snippet.skill ? skillNames[snippet.skill] : 'Chung'} · {snippet.category}
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );

  return (
    <div className="teacher-grading-queue-page">
      <Heading
        title="Hàng đợi chấm liên tiếp"
        description="Chấm lần lượt các bài nộp đang chờ theo thứ tự nộp sớm nhất trước (FIFO)."
        aside={
          <div className="grading-queue-header-actions">
            {queueLoad.result.state === 'ready' && queue.length > 0 && (
              <span className="pill pending">Bài 1 / {queue.length}</span>
            )}
            <Link className="button secondary" to={backHref}>
              <IconArrowLeft size={16} aria-hidden="true" />
              <span>Về hộp thư bài tập</span>
            </Link>
          </div>
        }
      />

      {notice && <Notice>{notice}</Notice>}

      {queueLoad.result.state !== 'ready' ? (
        <LoadState
          {...(queueLoad.result.state === 'error' && {
            message: queueLoad.result.message,
            retry: queueLoad.reload,
          })}
        />
      ) : (
        <div className="grading-queue-grid">
          <div className="grading-queue-left">
            {!currentItem ? (
              <section className="panel">
                {awaitingNextBatch ? (
                  <LoadState />
                ) : (
                  <Empty
                    action={
                      <Link className="button primary" to={backHref}>
                        Về hộp thư bài tập
                      </Link>
                    }
                  >
                    Đã chấm xong tất cả bài nộp trong hàng đợi hiện tại.
                  </Empty>
                )}
              </section>
            ) : (
              <>
                <section className="panel" aria-label="Nội dung bài nộp">
                  <div className="panel-heading grading-queue-student-head">
                    <div className="grading-queue-student-meta">
                      <span
                        className={'teacher-avatar tone-' + avatarTone(currentItem.student_id)}
                        aria-hidden="true"
                      >
                        {studentInitials(currentItem.student_name)}
                      </span>
                      <div className="row-copy">
                        <strong>{currentItem.student_name}</strong>
                        <span>
                          {currentItem.course_title} · Nộp lúc {fullDay(currentItem.submitted_at)}{' '}
                          {timeLabel(currentItem.submitted_at)}
                        </span>
                      </div>
                    </div>
                    <div className="grading-queue-badges">
                      {currentItem.focus_skill && (
                        <span className="pill info">{skillNames[currentItem.focus_skill]}</span>
                      )}
                      {currentItem.attempt_no > 1 && (
                        <span className="pill pending">Lần nộp {currentItem.attempt_no}</span>
                      )}
                      <span className="pill">Còn {totalPending} bài chờ chấm</span>
                    </div>
                  </div>

                  <div className="grading-queue-assignment-copy">
                    <h2>{currentItem.title}</h2>
                    <p className="muted">Hạn nộp: {fullDay(currentItem.due_at)}</p>
                    <div className="grading-queue-block">
                      <h3>Yêu cầu bài tập</h3>
                      <p className="prose">{currentItem.instructions}</p>
                    </div>
                    <div className="grading-queue-block">
                      <h3>Bài làm của học viên</h3>
                      <p className="prose">{currentItem.answer_text}</p>
                      {safeUrl && (
                        <p>
                          <a
                            className="text-link"
                            href={safeUrl.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-describedby={newTabHintId}
                          >
                            Mở liên kết bài làm <IconExternalLink size={15} aria-hidden="true" />
                          </a>
                          <span id={newTabHintId} className="sr-only">
                            Mở trong tab mới
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                </section>

                <details
                  className="panel teaching-context-details section-gap"
                  onToggle={(event) => {
                    if (event.currentTarget.open) setContextExpanded(true);
                  }}
                >
                  <summary>Ngữ cảnh học tập của học viên</summary>
                  {contextExpanded && (
                    <TeachingContext
                      enrollmentId={currentItem.enrollment_id}
                      revision={currentItem.submission_version}
                      sections={['goal', 'plan', 'recent_lessons']}
                      title="Ngữ cảnh học tập"
                    />
                  )}
                </details>

                {supportsAiWritingReview && (
                  <div className="section-gap">
                    <AiWritingReviewPanel
                      key={currentItem.submission_id + ':' + currentItem.submission_version}
                      assignmentId={currentItem.assignment_id}
                      enrollmentId={currentItem.enrollment_id}
                      submission={toSyntheticSubmission(currentItem)}
                      assignmentInstructions={currentItem.instructions}
                      canReview={currentItem.can_review && !reviewAction.busy}
                      onApplyDraftToForm={({ score: draftScore, feedback: draftFeedback }) => {
                        if (gradingBusy) return;
                        setScore(String(draftScore));
                        setFeedback(draftFeedback);
                        feedbackRef.current?.focus();
                      }}
                      onBusyChange={setAiBusy}
                      onApproved={() =>
                        advanceAfterReview(currentItem.submission_id, currentItem.student_name)
                      }
                    />
                  </div>
                )}
              </>
            )}
          </div>

          <div className="grading-queue-right grading-queue-pane-sticky">
            {snippetPanel}

            {currentItem && (
              <section className="panel section-gap" aria-label="Chấm điểm & nhận xét">
                <h2>Chấm điểm &amp; nhận xét</h2>
                {conflictNotice && (
                  <div className="grading-queue-conflict">
                    <Notice error>{conflictNotice}</Notice>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => {
                        setSyncedLoadData(null);
                        queueLoad.reload();
                      }}
                    >
                      <IconRefresh size={16} aria-hidden="true" />
                      <span>Tải lại hàng đợi</span>
                    </button>
                  </div>
                )}
                {reviewAction.error && !conflictNotice && (
                  <Notice error>{reviewAction.error}</Notice>
                )}

                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!currentItem.can_review || gradingBusy) return;
                    setConflictNotice('');
                    setNotice('');
                    void reviewAction.run(
                      async () => {
                        const body: Input<'/api/v1/submissions/{id}/reviews'> = {
                          score: Number(score),
                          feedback: feedback.trim(),
                          version: currentItem.submission_version,
                          ...(errorTags.length > 0 && { error_tags: errorTags }),
                        };
                        await reviewAction.send<Submission>(
                          '/submissions/' + currentItem.submission_id + '/reviews',
                          { method: 'POST', body },
                        );
                        advanceAfterReview(currentItem.submission_id, currentItem.student_name);
                      },
                      (caught) => {
                        const code = errorCode(caught);
                        if (code === 'VERSION_CONFLICT' || code === 'SUBMISSION_ALREADY_REVIEWED') {
                          const msg =
                            code === 'SUBMISSION_ALREADY_REVIEWED'
                              ? 'Bài nộp này vừa được chấm trước đó. Hãy tải lại hàng đợi để tiếp tục.'
                              : errorMessage(caught);
                          setConflictNotice(msg);
                          return msg;
                        }
                        return errorMessage(caught);
                      },
                    );
                  }}
                >
                  <Field id="queue-score" label="Điểm (0–100)">
                    <input
                      id="queue-score"
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      required
                      disabled={!currentItem.can_review || gradingBusy}
                      value={score}
                      onChange={(event) => setScore(event.target.value)}
                    />
                  </Field>
                  <Field id="queue-feedback" label="Nhận xét">
                    <textarea
                      ref={feedbackRef}
                      id="queue-feedback"
                      rows={6}
                      required
                      maxLength={5000}
                      disabled={!currentItem.can_review || gradingBusy}
                      value={feedback}
                      onChange={(event) => setFeedback(event.target.value)}
                    />
                  </Field>
                  <ReviewErrorTagsField
                    inputId="queue-custom-error-tag"
                    value={errorTags}
                    onChange={setErrorTags}
                    disabled={!currentItem.can_review || gradingBusy}
                  />
                  {!currentItem.can_review && (
                    <Notice error>Bạn không còn quyền chấm bài cho hồ sơ này.</Notice>
                  )}
                  <div className="form-actions grading-queue-form-actions">
                    <button
                      type="button"
                      className="button secondary"
                      disabled={gradingBusy || queue.length <= 1}
                      onClick={skipCurrentItem}
                    >
                      <IconPlayerSkipForward size={16} aria-hidden="true" />
                      <span>Bỏ qua tạm thời</span>
                    </button>
                    <button
                      type="submit"
                      className="button primary"
                      disabled={
                        gradingBusy || !currentItem.can_review || score === '' || !feedback.trim()
                      }
                    >
                      <IconCheck size={16} aria-hidden="true" />
                      <span>{reviewAction.busy ? 'Đang lưu…' : 'Lưu & bài tiếp theo'}</span>
                    </button>
                  </div>
                </form>
              </section>
            )}
          </div>
        </div>
      )}

      {snippetModal.open && (
        <SnippetModal
          initial={snippetModal.editing}
          close={() => setSnippetModal({ open: false, editing: null })}
          saved={(savedSnippet, isEdit) => {
            setSnippetModal({ open: false, editing: null });
            setSnippetNotice(
              isEdit
                ? `Đã cập nhật mẫu "${savedSnippet.title}".`
                : `Đã tạo mẫu nhận xét "${savedSnippet.title}".`,
            );
            snippetsLoad.reload();
          }}
        />
      )}
    </div>
  );
}
