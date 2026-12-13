import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { IconAlertTriangle, IconMessageChatbot } from '@tabler/icons-react';
import { ApiError, request, useAction, useLoad } from './api';
import type { Assignment, Plan, Submission } from './api';
import { useAiConsent } from './ai-consent';
import { errorCode, errorMessage } from './copy';
import {
  defaultFutureDueLocal,
  fullDay,
  getUserTimezone,
  localDateTimeInTimezone,
  timeLabel,
  timezoneDisplayLabel,
} from './dates';
import { formatRubricTitle, resolveRubricMetadata, useRubrics } from './rubric-catalog';
import { Field, LoadState, Modal, Notice } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import './ai-assistant.css';

type Skill = 'listening' | 'speaking' | 'reading' | 'writing';
type WritingTaskType = 'general_writing' | 'ielts_writing_task1' | 'ielts_writing_task2';
type AiTaskKind = 'assignment_suggestion' | 'plan_adaptation_suggestion' | 'writing_review';
type AiJobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'stale' | 'cancelled';
type AiDecisionKind = 'accepted' | 'accepted_with_edits' | 'rejected';
type AiExecutionMode = 'fixture' | 'live' | 'disabled';

interface AiUsage {
  input_tokens: number;
  output_tokens: number;
  latency_ms: number;
}

interface AiCriterionScore {
  criterion_code: string;
  title: string;
  score: number;
  rationale: string;
  evidence_quote: string;
}

interface AiWritingReviewOutput {
  task_kind: 'writing_review';
  rubric_version: string;
  writing_task_type: WritingTaskType;
  scale_min: number;
  scale_max: number;
  step: number;
  unit_label: string;
  band_score: number | null;
  assignment_score_percent: number;
  suggested_score: number;
  scale_note: string;
  criterion_scores: AiCriterionScore[];
  strengths: string[];
  improvements: string[];
  suggested_feedback: string;
  usage: AiUsage;
}

interface AiAssignmentSuggestionOutput {
  task_kind: 'assignment_suggestion';
  title: string;
  instructions: string;
  skill: Skill;
  writing_task_type: WritingTaskType | null;
  suggested_due_days: number;
  linked_goal_item_ids: string[];
  rationale: string;
  usage: AiUsage;
}

interface AiGoalRequirement {
  min_evidence_count: number;
  required_attainment: 'with_support' | 'independent';
}

interface AiPlanAdaptationItem {
  source_item_id: string | null;
  skill: Skill;
  objective: string;
  target_score: number | null;
  target_date: string | null;
  goal_requirement: AiGoalRequirement | null;
  change_reason: string;
}

interface AiPlanAdaptationSuggestionOutput {
  task_kind: 'plan_adaptation_suggestion';
  base_plan_id: string;
  goal: string;
  summary_rationale: string;
  items: AiPlanAdaptationItem[];
  usage: AiUsage;
}

type AiJobOutputPayload =
  AiWritingReviewOutput | AiAssignmentSuggestionOutput | AiPlanAdaptationSuggestionOutput;

interface SanitizedPlanSnapshotItem {
  item_id: string;
  skill: Skill;
  objective: string;
  target_score: number | null;
  target_date: string | null;
  stage_status: 'not_started' | 'in_progress' | 'completed';
  goal_requirement: AiGoalRequirement | null;
}

interface SanitizedAiContext {
  schema_version: 1;
  task_kind: AiTaskKind;
  enrollment_id: string;
  scope_label: string;
  rubric_version: string;
  plan_snapshot: {
    plan_id: string;
    revision: number;
    version: number;
    goal: string;
    items: SanitizedPlanSnapshotItem[];
  } | null;
  assignment: {
    id: string;
    title: string;
    instructions: string;
    writing_task_type: WritingTaskType | null;
    chart_context: string | null;
  } | null;
  submission: {
    id: string;
    version: number;
    attempt_no: number;
    answer_text: string;
    answer_truncated: boolean;
    original_char_count: number;
    mentor_id: string;
  } | null;
}

interface AiDecision {
  id: string;
  job_id: string;
  decided_by: string;
  decision: AiDecisionKind;
  target_entity_type: string | null;
  target_entity_id: string | null;
  reason: string;
  created_at: string;
}

interface AiJob {
  id: string;
  enrollment_id: string;
  requested_by: string;
  task_kind: AiTaskKind;
  context_hash: string;
  status: AiJobStatus;
  provider: string;
  model: string;
  input_payload: SanitizedAiContext;
  output_payload: AiJobOutputPayload | null;
  error_code: string | null;
  error_message: string | null;
  attempt_count: number;
  started_at: string | null;
  finished_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  decision: AiDecision | null;
}

interface AiJobListResponse {
  items: AiJob[];
  next_cursor: string | null;
  ai_enabled: boolean;
  execution_mode: AiExecutionMode;
  provider: string;
  model: string;
  daily_limit: number;
  used_today: number;
}

interface AiDecisionResponse {
  job: AiJob;
  decision: AiDecision;
  target_entity_type: string | null;
  target_entity_id: string | null;
  created_assignment: Assignment | null;
  created_plan: Plan | null;
  reviewed_submission: Submission | null;
}

const SKILL_LABELS: Record<Skill, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};

const DECISION_LABELS: Record<AiDecisionKind, string> = {
  accepted: 'Đã phê duyệt nguyên bản',
  accepted_with_edits: 'Đã chỉnh sửa và phê duyệt',
  rejected: 'Đã từ chối',
};

const AI_ERRORS: Record<string, string> = {
  AI_DISABLED:
    'Trợ lý AI hiện đang tạm tắt. Giáo viên vẫn thao tác giao bài, sửa lộ trình và chấm bài thủ công bình thường.',
  AI_CONSENT_REQUIRED:
    'Học viên đang tắt quyền đồng thuận sử dụng AI cho hồ sơ này. Giáo viên vẫn có thể giao bài, sửa lộ trình và chấm bài thủ công bình thường.',
  AI_QUOTA_EXCEEDED:
    'Bạn đã dùng hết lượt gợi ý AI trong ngày hôm nay. Vui lòng thử lại vào ngày mai hoặc thao tác thủ công.',
  AI_JOB_ALREADY_ACTIVE:
    'Đang có một yêu cầu AI giống hệt đang xử lý cho nội dung này. Vui lòng đợi hoàn tất.',
  AI_JOB_NOT_READY: 'Gợi ý AI chưa sẵn sàng để phê duyệt.',
  AI_DECISION_ALREADY_RECORDED: 'Gợi ý AI này đã được giáo viên quyết định trước đó.',
  INSUFFICIENT_TASK_CONTEXT:
    'Vui lòng nhập mô tả biểu đồ / bảng số liệu (chart context) cho bài Task 1 để AI không tự bịa số liệu.',
  STALE_AI_SOURCE:
    'Dữ liệu bài nộp, lộ trình hoặc giáo viên hướng dẫn đã thay đổi nên gợi ý AI này đã cũ (stale). Hãy tạo gợi ý mới.',
  AI_PROVIDER_TIMEOUT:
    'Dịch vụ AI phản hồi quá thời gian cho phép. Bạn có thể thử lại hoặc chấm thủ công.',
  AI_INVALID_OUTPUT:
    'Phản hồi AI không đạt kiểm tra cấu trúc hoặc trích dẫn nguyên văn nên đã bị chặn.',
  AI_PROVIDER_ERROR: 'Dịch vụ AI tạm thời gặp lỗi kết nối. Bạn vẫn có thể thao tác thủ công.',
  SUBMISSION_REQUIRED: 'Học viên chưa nộp bài nên chưa thể tạo gợi ý chấm bài.',
  SUBMISSION_ALREADY_REVIEWED: 'Bài nộp này đã được chấm điểm trước đó.',
  GOAL_NOT_CURRENT: 'Một hoặc nhiều mục tiêu đã chọn không còn thuộc lộ trình đang áp dụng.',
  INVALID_DEADLINE: 'Hãy chọn hạn nộp sau thời điểm hiện tại.',
  PLAN_NOT_CURRENT: 'Cần có một lộ trình đang áp dụng để tạo gợi ý AI.',
};

function aiErrorMessage(caught: unknown): string {
  const code = errorCode(caught);
  if (AI_ERRORS[code]) return AI_ERRORS[code];
  if (caught instanceof ApiError && caught.status === 503) {
    return AI_ERRORS.AI_DISABLED ?? 'Trợ lý AI hiện đang tạm tắt.';
  }
  return errorMessage(caught);
}

function looksLikeChartTask(text: string): boolean {
  return /\b(?:bar\s+chart|line\s+graph|pie\s+chart|flow\s*chart|chart|graph|table|diagram|map)\b|biểu\s*đồ|đồ\s*thị|bảng\s*số\s*liệu|sơ\s*đồ/iu.test(
    text,
  );
}

function AiModeHeader({
  title,
  mode,
  enabled,
  usedToday,
  dailyLimit,
}: {
  title: string;
  mode: AiExecutionMode;
  enabled: boolean;
  usedToday: number;
  dailyLimit: number;
}) {
  const effectiveMode: AiExecutionMode = !enabled ? 'disabled' : mode;
  const label =
    effectiveMode === 'fixture'
      ? 'Chế độ mô phỏng kiểm thử'
      : effectiveMode === 'live'
        ? 'Dịch vụ AI trực tiếp'
        : 'AI đang tạm tắt';

  return (
    <div className="ai-panel-header">
      <div className="flex flex-col gap-0.5">
        <h3 className="flex items-center gap-1.5 text-base font-semibold tracking-tight text-foreground">
          <IconMessageChatbot size={18} className="shrink-0" aria-hidden="true" />
          <span>{title}</span>
        </h3>
        <p className="muted">
          Giáo viên luôn xem xét, chỉnh sửa và quyết định cuối cùng.
          {effectiveMode !== 'disabled' && ` · Đã dùng ${usedToday}/${dailyLimit} lượt hôm nay`}
        </p>
      </div>
      <div className="ai-panel-badges">
        <span className={`ai-mode-pill ${effectiveMode}`}>{label}</span>
      </div>
    </div>
  );
}

function AiPrivacyBanner({ mode, enabled }: { mode: AiExecutionMode; enabled: boolean }) {
  if (!enabled || mode === 'disabled') {
    return <Notice>{AI_ERRORS.AI_DISABLED}</Notice>;
  }
  return (
    <p className="ai-privacy-note">
      Bảo mật dữ liệu: chỉ gửi nội dung học tập đã tối giản (mục tiêu, lộ trình, bài nộp). Không bao
      giờ gửi email, thông tin liên hệ, học phí hay giao dịch thanh toán.
    </p>
  );
}

function TeacherConsentStatus({ consent }: { consent: ReturnType<typeof useAiConsent> }) {
  const { result, reload } = consent;
  if (result.state === 'loading') return <p role="status">Đang kiểm tra quyền đồng thuận AI…</p>;
  if (result.state === 'error') {
    return <LoadState message="Chưa xác minh được quyền đồng thuận AI." retry={reload} />;
  }
  return result.data.allowed ? null : (
    <div className="ai-privacy-note">
      <p>Quyền đồng thuận AI đang tắt trên hồ sơ này. Bạn vẫn có thể tiếp tục xử lý thủ công.</p>
      <Button type="button" variant="outline" onClick={reload}>
        Kiểm tra lại quyền đồng thuận
      </Button>
    </div>
  );
}

function RejectReasonModal({
  open,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState('');
  const fieldId = useId();
  useEffect(() => {
    if (!open) {
      setReason('');
      setFieldError('');
    }
  }, [open]);
  if (!open) return null;
  return (
    <Modal title="Từ chối gợi ý AI" close={onClose} busy={busy} initialFocusId={fieldId}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = reason.trim();
          if (!trimmed) {
            setFieldError('Vui lòng nhập lý do từ chối gợi ý AI.');
            return;
          }
          onConfirm(trimmed);
        }}
      >
        <Field
          id={fieldId}
          label="Lý do từ chối"
          help="Ghi nhận để lưu lịch sử quyết định (bắt buộc, tối đa 2.000 ký tự)."
          error={fieldError}
        >
          <Textarea
            id={fieldId}
            rows={3}
            maxLength={2000}
            required
            value={reason}
            aria-invalid={Boolean(fieldError)}
            onChange={(event) => {
              setReason(event.target.value);
              setFieldError('');
            }}
          />
        </Field>
        {error && <Notice error>{error}</Notice>}
        <div className="form-actions flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Quay lại
          </Button>
          <Button type="submit" variant="destructive" disabled={busy}>
            {busy ? 'Đang lưu…' : 'Xác nhận từ chối'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function pickActiveJob(scopedPolledJob: AiJob | null, latestFromLoad: AiJob | null): AiJob | null {
  if (!scopedPolledJob) return latestFromLoad;
  if (
    latestFromLoad &&
    latestFromLoad.id === scopedPolledJob.id &&
    latestFromLoad.version > scopedPolledJob.version
  ) {
    return latestFromLoad;
  }
  return scopedPolledJob;
}

function useActiveAiJobPoller(activeJob: AiJob | null, onUpdate: (job: AiJob) => void) {
  const [pollError, setPollError] = useState('');
  const [pollNonce, setPollNonce] = useState(0);
  const emitUpdate = useEffectEvent(onUpdate);
  const jobId = activeJob?.id ?? '';
  const jobStatus = activeJob?.status ?? '';
  const jobVersion = activeJob?.version ?? 0;
  const shouldPoll = Boolean(jobId) && (jobStatus === 'queued' || jobStatus === 'running');

  useEffect(() => {
    if (!shouldPoll) {
      setPollError('');
      return;
    }
    const controller = new AbortController();
    let timer: number | undefined;
    let failures = 0;

    function schedule(delayMs: number) {
      timer = window.setTimeout(() => {
        void request<AiJob>(`/ai-jobs/${encodeURIComponent(jobId)}`, {
          signal: controller.signal,
        }).then(
          (fresh) => {
            if (controller.signal.aborted) return;
            failures = 0;
            setPollError('');
            emitUpdate(fresh);
            if (
              (fresh.status === 'queued' || fresh.status === 'running') &&
              fresh.version === jobVersion
            ) {
              schedule(450);
            }
          },
          (caught) => {
            if (controller.signal.aborted) return;
            failures += 1;
            if (failures <= 3) {
              schedule(500 * failures);
            } else {
              setPollError('Không thể kiểm tra tiến độ gợi ý AI. ' + errorMessage(caught));
            }
          },
        );
      }, delayMs);
    }

    schedule(350);
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [shouldPoll, jobId, jobStatus, jobVersion, pollNonce]);

  return {
    pollError,
    retryPoll: () => {
      setPollError('');
      setPollNonce((n) => n + 1);
    },
  };
}

export interface AiWritingReviewPanelProps {
  assignmentId: string;
  enrollmentId: string;
  submission: Submission;
  assignmentInstructions?: string | undefined;
  canReview?: boolean | undefined;
  onApplyDraftToForm?: ((draft: { score: number; feedback: string }) => void) | undefined;
  onApproved?: ((updated: Submission) => void) | undefined;
  onBusyChange?: ((busy: boolean) => void) | undefined;
}

export function AiWritingReviewPanel({
  assignmentId,
  enrollmentId,
  submission,
  assignmentInstructions = '',
  canReview = true,
  onApplyDraftToForm,
  onApproved,
  onBusyChange,
}: AiWritingReviewPanelProps) {
  const consent = useAiConsent(enrollmentId);
  const { result, reload } = useLoad(`ai:writing:${assignmentId}:${submission.version}`, (signal) =>
    request<AiJobListResponse>(
      `/ai-jobs?assignment_id=${encodeURIComponent(assignmentId)}&task_kind=writing_review&limit=5`,
      { signal },
    ),
  );
  const action = useAction();
  const onBusyChangeRef = useRef(onBusyChange);
  onBusyChangeRef.current = onBusyChange;

  useEffect(() => {
    onBusyChangeRef.current?.(action.busy);
  }, [action.busy]);

  useEffect(() => {
    return () => {
      onBusyChangeRef.current?.(false);
    };
  }, []);
  const [polledJob, setPolledJob] = useState<AiJob | null>(null);
  const [rubricVersion, setRubricVersion] = useState<'general-comm-v1' | 'ielts-academic-v1'>(
    'general-comm-v1',
  );
  const [writingTaskType, setWritingTaskType] = useState<WritingTaskType>('general_writing');
  const [chartContext, setChartContext] = useState('');
  const [guidance, setGuidance] = useState('');
  const [editedScore, setEditedScore] = useState('');
  const [editedFeedback, setEditedFeedback] = useState('');
  const [syncedJobId, setSyncedJobId] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [staleAlert, setStaleAlert] = useState(false);
  const [confirmation, setConfirmation] = useState('');

  const latestFromLoad = result.state === 'ready' ? (result.data.items[0] ?? null) : null;
  const scopedLatestFromLoad =
    latestFromLoad?.input_payload.submission?.version === submission.version
      ? latestFromLoad
      : null;
  const scopedPolledJob =
    polledJob && polledJob.input_payload.submission?.version === submission.version
      ? polledJob
      : null;
  const activeJob = pickActiveJob(scopedPolledJob, scopedLatestFromLoad);

  const { pollError, retryPoll } = useActiveAiJobPoller(activeJob, (fresh) => {
    setPolledJob(fresh);
  });

  const output =
    activeJob?.status === 'succeeded' && activeJob.output_payload?.task_kind === 'writing_review'
      ? activeJob.output_payload
      : null;

  useEffect(() => {
    if (activeJob && output && activeJob.id !== syncedJobId) {
      setEditedScore(String(output.suggested_score));
      setEditedFeedback(output.suggested_feedback);
      setSyncedJobId(activeJob.id);
    }
  }, [activeJob, output, syncedJobId]);

  const needsChart =
    writingTaskType === 'ielts_writing_task1' || looksLikeChartTask(assignmentInstructions);
  const reviewed = Boolean(submission.reviewed_at);

  function generateReview() {
    setConfirmation('');
    setStaleAlert(false);
    void action.run(async () => {
      const body = {
        task_kind: 'writing_review' as const,
        assignment_id: assignmentId,
        submission_id: submission.id,
        rubric_version: rubricVersion,
        writing_task_type: writingTaskType,
        ...(chartContext.trim() ? { chart_context: chartContext.trim() } : {}),
        ...(guidance.trim() ? { teacher_guidance: guidance.trim() } : {}),
      };
      const created = await action.send<AiJob>('/ai-jobs', { method: 'POST', body }, true);
      setPolledJob(created);
      setSyncedJobId('');
      reload();
    }, aiErrorMessage);
  }

  function submitDecision(decision: AiDecisionKind, reason = '') {
    if (!activeJob || !output) return;
    setConfirmation('');
    void action.run(
      async () => {
        const numericScore = Number(editedScore);
        const trimmedFeedback = editedFeedback.trim();
        const isEdited =
          decision !== 'rejected' &&
          (Math.abs(numericScore - output.suggested_score) > 0.001 ||
            trimmedFeedback !== output.suggested_feedback.trim());
        const resolvedDecision: AiDecisionKind =
          decision === 'rejected' ? 'rejected' : isEdited ? 'accepted_with_edits' : 'accepted';

        const body =
          resolvedDecision === 'rejected'
            ? { decision: 'rejected' as const, reason }
            : resolvedDecision === 'accepted_with_edits'
              ? {
                  decision: 'accepted_with_edits' as const,
                  reason,
                  writing_review_edits: {
                    score: numericScore,
                    feedback: trimmedFeedback,
                  },
                }
              : { decision: 'accepted' as const, reason };

        const res = await action.send<AiDecisionResponse>(
          `/ai-jobs/${encodeURIComponent(activeJob.id)}/decisions`,
          { method: 'POST', body },
          true,
        );
        setPolledJob(res.job);
        setRejecting(false);
        if (resolvedDecision === 'rejected') {
          setConfirmation('Đã từ chối gợi ý AI và lưu lý do.');
        } else {
          setConfirmation('Đã phê duyệt gợi ý AI và lưu điểm bài nộp.');
          if (res.reviewed_submission) {
            onApproved?.(res.reviewed_submission);
          }
        }
        reload();
      },
      (caught) => {
        if (errorCode(caught) === 'STALE_AI_SOURCE') {
          setStaleAlert(true);
          reload();
        }
        return aiErrorMessage(caught);
      },
    );
  }

  return (
    <Card aria-label="Trợ lý AI gợi ý chấm bài viết">
      <CardContent className="flex flex-col gap-4 ai-assistant-panel p-5 sm:p-6">
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            <AiModeHeader
              title="Trợ lý AI gợi ý chấm bài viết"
              mode={result.data.execution_mode}
              enabled={result.data.ai_enabled}
              usedToday={result.data.used_today}
              dailyLimit={result.data.daily_limit}
            />
            <AiPrivacyBanner mode={result.data.execution_mode} enabled={result.data.ai_enabled} />
            {result.data.ai_enabled && <TeacherConsentStatus consent={consent} />}

            {confirmation && <Notice>{confirmation}</Notice>}
            {action.error && <Notice error>{action.error}</Notice>}
            {pollError && <LoadState message={pollError} retry={retryPoll} />}

            {(staleAlert || activeJob?.status === 'stale') && (
              <div className="ai-stale-banner" role="alert">
                <strong className="inline-flex items-center gap-1.5">
                  <IconAlertTriangle size={17} className="shrink-0" aria-hidden="true" />
                  <span>Gợi ý AI đã cũ (Stale)</span>
                </strong>
                <span>
                  {activeJob?.error_message ||
                    'Bài nộp hoặc thông tin giáo viên hướng dẫn đã thay đổi. Hãy tạo gợi ý mới để tránh chấm nhầm phiên bản cũ.'}
                </span>
              </div>
            )}

            {activeJob?.status === 'failed' && (
              <Notice error>
                {activeJob.error_code && AI_ERRORS[activeJob.error_code]
                  ? AI_ERRORS[activeJob.error_code]
                  : activeJob.error_message ||
                    'Gợi ý AI thất bại. Giáo viên vẫn chấm thủ công bình thường.'}
              </Notice>
            )}

            {result.data.ai_enabled && result.data.execution_mode !== 'disabled' && canReview && (
              <>
                {reviewed ? (
                  <p className="muted">
                    Bài nộp hiện tại đã có điểm ({submission.score}/100). Chỉ tạo gợi ý AI mới khi
                    học viên nộp bản sửa chưa chấm.
                  </p>
                ) : (
                  <div className="form-grid">
                    <Field id="ai-writing-rubric" label="Thang chấm điểm">
                      <NativeSelect
                        id="ai-writing-rubric"
                        value={rubricVersion}
                        disabled={action.busy}
                        onChange={(event) => {
                          const next = event.target.value as
                            'general-comm-v1' | 'ielts-academic-v1';
                          setRubricVersion(next);
                          if (next === 'general-comm-v1') {
                            setWritingTaskType('general_writing');
                          } else {
                            setWritingTaskType(
                              looksLikeChartTask(assignmentInstructions)
                                ? 'ielts_writing_task1'
                                : 'ielts_writing_task2',
                            );
                          }
                        }}
                      >
                        <option value="general-comm-v1">
                          {formatRubricTitle({
                            version: 'general-comm-v1',
                            title: 'Giao tiếp tổng quát v1',
                          })}{' '}
                          (0–100 điểm)
                        </option>
                        <option value="ielts-academic-v1">IELTS Academic v1 (Band 0–9)</option>
                      </NativeSelect>
                    </Field>
                    <Field id="ai-writing-task-type" label="Dạng bài viết">
                      <NativeSelect
                        id="ai-writing-task-type"
                        value={writingTaskType}
                        disabled={action.busy}
                        onChange={(event) => {
                          const next = event.target.value as WritingTaskType;
                          setWritingTaskType(next);
                          setRubricVersion(
                            next === 'general_writing' ? 'general-comm-v1' : 'ielts-academic-v1',
                          );
                        }}
                      >
                        <option value="general_writing">Bài viết giao tiếp tổng quát</option>
                        <option value="ielts_writing_task1">
                          IELTS Writing Task 1 (Biểu đồ/Bảng/Sơ đồ)
                        </option>
                        <option value="ielts_writing_task2">IELTS Writing Task 2 (Bài luận)</option>
                      </NativeSelect>
                    </Field>
                  </div>
                )}

                {!reviewed && needsChart && (
                  <Field
                    id="ai-chart-context"
                    label="Mô tả biểu đồ / bảng số liệu (chart context)"
                    help="Bắt buộc với IELTS Writing Task 1 hoặc bài phân tích biểu đồ để AI đối chiếu số liệu thật."
                  >
                    <Textarea
                      id="ai-chart-context"
                      rows={3}
                      maxLength={4000}
                      placeholder="Ví dụ: Biểu đồ cột so sánh tỷ lệ sử dụng năng lượng tái tạo giai đoạn 2010–2020..."
                      value={chartContext}
                      disabled={action.busy}
                      onChange={(event) => setChartContext(event.target.value)}
                    />
                  </Field>
                )}

                {!reviewed && (
                  <>
                    <Field
                      id="ai-writing-guidance"
                      label="Lưu ý cho AI (không bắt buộc)"
                      help="Ví dụ: Chú trọng kiểm tra cấu trúc câu phức và từ nối đoạn văn."
                    >
                      <TextInput
                        id="ai-writing-guidance"
                        maxLength={1000}
                        value={guidance}
                        disabled={action.busy}
                        onChange={(event) => setGuidance(event.target.value)}
                      />
                    </Field>
                    <div className="form-actions">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          action.busy ||
                          consent.result.state !== 'ready' ||
                          !consent.result.data.allowed ||
                          activeJob?.status === 'queued' ||
                          activeJob?.status === 'running'
                        }
                        onClick={generateReview}
                      >
                        {activeJob?.status === 'queued' || activeJob?.status === 'running'
                          ? 'AI đang phân tích…'
                          : activeJob
                            ? 'Tạo gợi ý chấm bài mới'
                            : 'Tạo gợi ý chấm bài AI'}
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}

            {output && (
              <>
                <div className="ai-score-summary">
                  <div className="ai-score-highlight">
                    {output.band_score !== null ? (
                      <>
                        <strong>Band {output.band_score}/9</strong>
                        <span className="pill pending">
                          Quy đổi tạm tính: {output.assignment_score_percent}/100
                        </span>
                      </>
                    ) : (
                      <strong>Điểm đề xuất: {output.suggested_score}/100</strong>
                    )}
                  </div>
                  <span className="muted">{output.scale_note}</span>
                </div>

                <ul className="ai-criteria-list" aria-label="Chi tiết tiêu chí đánh giá AI">
                  {output.criterion_scores.map((criterion) => (
                    <li key={criterion.criterion_code} className="ai-criterion-card">
                      <div className="ai-criterion-top">
                        <strong>{criterion.title}</strong>
                        <span className="pill positive">
                          {criterion.score} {output.unit_label}
                        </span>
                      </div>
                      <p>{criterion.rationale}</p>
                      <blockquote className="ai-quote">
                        <span className="ai-quote-label">Trích dẫn nguyên văn từ bài làm</span>“
                        {criterion.evidence_quote}”
                      </blockquote>
                    </li>
                  ))}
                </ul>

                <div className="ai-points-grid">
                  <div className="ai-points-card">
                    <strong>Điểm mạnh</strong>
                    <ul>
                      {output.strengths.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="ai-points-card">
                    <strong>Cần cải thiện</strong>
                    <ul>
                      {output.improvements.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {activeJob?.decision ? (
                  <div className="ai-decision-meta">
                    <span className="pill positive">
                      {DECISION_LABELS[activeJob.decision.decision]}
                    </span>
                    <span>
                      Quyết định lúc {fullDay(activeJob.decision.created_at)} ·{' '}
                      {timeLabel(activeJob.decision.created_at)}
                      {activeJob.decision.reason ? ` · Lý do: ${activeJob.decision.reason}` : ''}
                    </span>
                  </div>
                ) : (
                  !reviewed &&
                  canReview &&
                  activeJob?.status === 'succeeded' && (
                    <>
                      <div className="form-grid">
                        <Field id="ai-edit-score" label="Điểm cuối trước khi duyệt (0–100)">
                          <TextInput
                            id="ai-edit-score"
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            value={editedScore}
                            disabled={action.busy}
                            onChange={(event) => setEditedScore(event.target.value)}
                          />
                        </Field>
                      </div>
                      <Field id="ai-edit-feedback" label="Nhận xét trước khi duyệt">
                        <Textarea
                          id="ai-edit-feedback"
                          rows={4}
                          maxLength={5000}
                          value={editedFeedback}
                          disabled={action.busy}
                          onChange={(event) => setEditedFeedback(event.target.value)}
                        />
                      </Field>
                      <div className="form-actions flex flex-wrap gap-2">
                        {onApplyDraftToForm && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={action.busy || !editedFeedback.trim() || editedScore === ''}
                            onClick={() => {
                              onApplyDraftToForm({
                                score: Number(editedScore),
                                feedback: editedFeedback.trim(),
                              });
                              setConfirmation(
                                'Đã đưa bản nháp AI vào biểu mẫu chấm bài để chỉnh tiếp.',
                              );
                            }}
                          >
                            Đưa vào biểu mẫu chấm bài
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          disabled={action.busy}
                          onClick={() => {
                            action.clearError();
                            setRejecting(true);
                          }}
                        >
                          Từ chối gợi ý
                        </Button>
                        <Button
                          type="button"
                          disabled={
                            action.busy ||
                            !editedFeedback.trim() ||
                            editedScore === '' ||
                            !Number.isFinite(Number(editedScore)) ||
                            Number(editedScore) < 0 ||
                            Number(editedScore) > 100
                          }
                          onClick={() => submitDecision('accepted')}
                        >
                          {action.busy ? 'Đang lưu…' : 'Phê duyệt & Lưu điểm'}
                        </Button>
                      </div>
                    </>
                  )
                )}
              </>
            )}
          </>
        )}

        <RejectReasonModal
          open={rejecting}
          busy={action.busy}
          error={action.error}
          onClose={() => setRejecting(false)}
          onConfirm={(reason) => submitDecision('rejected', reason)}
        />
      </CardContent>
    </Card>
  );
}

export interface AiAssignmentSuggestionPanelProps {
  enrollmentId: string;
  onCreated?: ((assignment: Assignment) => void) | undefined;
}

export function AiAssignmentSuggestionPanel({
  enrollmentId,
  onCreated,
}: AiAssignmentSuggestionPanelProps) {
  const consent = useAiConsent(enrollmentId);
  const { result, reload } = useLoad(`ai:assignment:${enrollmentId}`, (signal) =>
    request<AiJobListResponse>(
      `/ai-jobs?enrollment_id=${encodeURIComponent(enrollmentId)}&task_kind=assignment_suggestion&limit=5`,
      { signal },
    ),
  );
  const action = useAction();
  const viewerTimezone = getUserTimezone();
  const [polledJob, setPolledJob] = useState<AiJob | null>(null);
  const [focusSkill, setFocusSkill] = useState<'all' | Skill>('all');
  const [guidance, setGuidance] = useState('');
  const [editedTitle, setEditedTitle] = useState('');
  const [editedInstructions, setEditedInstructions] = useState('');
  const [editedDue, setEditedDue] = useState('');
  const [selectedGoals, setSelectedGoals] = useState<string[]>([]);
  const [syncedJobId, setSyncedJobId] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [staleAlert, setStaleAlert] = useState(false);
  const [confirmation, setConfirmation] = useState('');

  const latestFromLoad = result.state === 'ready' ? (result.data.items[0] ?? null) : null;
  const scopedPolledJob = polledJob && polledJob.enrollment_id === enrollmentId ? polledJob : null;
  const activeJob = pickActiveJob(scopedPolledJob, latestFromLoad);

  const { pollError, retryPoll } = useActiveAiJobPoller(activeJob, (fresh) => {
    setPolledJob(fresh);
  });

  const output =
    activeJob?.status === 'succeeded' &&
    activeJob.output_payload?.task_kind === 'assignment_suggestion'
      ? activeJob.output_payload
      : null;

  useEffect(() => {
    if (activeJob && output && activeJob.id !== syncedJobId) {
      setEditedTitle(output.title);
      setEditedInstructions(output.instructions);
      setEditedDue(defaultFutureDueLocal(output.suggested_due_days, 21, viewerTimezone));
      setSelectedGoals(output.linked_goal_item_ids);
      setSyncedJobId(activeJob.id);
    }
  }, [activeJob, output, syncedJobId, viewerTimezone]);

  const planItems = activeJob?.input_payload.plan_snapshot?.items ?? [];

  function generateSuggestion() {
    setConfirmation('');
    setStaleAlert(false);
    void action.run(async () => {
      const body = {
        task_kind: 'assignment_suggestion' as const,
        enrollment_id: enrollmentId,
        ...(focusSkill !== 'all' ? { focus_skill: focusSkill } : {}),
        ...(guidance.trim() ? { teacher_guidance: guidance.trim() } : {}),
      };
      const created = await action.send<AiJob>('/ai-jobs', { method: 'POST', body }, true);
      setPolledJob(created);
      setSyncedJobId('');
      reload();
    }, aiErrorMessage);
  }

  function submitDecision(decision: AiDecisionKind, reason = '') {
    if (!activeJob || !output) return;
    setConfirmation('');
    void action.run(
      async () => {
        if (decision === 'rejected') {
          const res = await action.send<AiDecisionResponse>(
            `/ai-jobs/${encodeURIComponent(activeJob.id)}/decisions`,
            { method: 'POST', body: { decision: 'rejected', reason } },
            true,
          );
          setPolledJob(res.job);
          setRejecting(false);
          setConfirmation('Đã từ chối gợi ý bài tập AI.');
          reload();
          return;
        }

        const dueMs = localDateTimeInTimezone(editedDue, viewerTimezone);
        if (!Number.isFinite(dueMs) || dueMs <= Date.now()) {
          throw new ApiError('INVALID_DEADLINE', 422);
        }
        const dueIso = new Date(dueMs).toISOString();
        const goalsChanged =
          selectedGoals.length !== output.linked_goal_item_ids.length ||
          selectedGoals.some((itemId) => !output.linked_goal_item_ids.includes(itemId));
        const isEdited =
          editedTitle.trim() !== output.title.trim() ||
          editedInstructions.trim() !== output.instructions.trim() ||
          goalsChanged;

        const body = isEdited
          ? {
              decision: 'accepted_with_edits' as const,
              reason,
              assignment_edits: {
                title: editedTitle.trim(),
                instructions: editedInstructions.trim(),
                due_at: dueIso,
                linked_goal_item_ids: selectedGoals,
              },
            }
          : {
              decision: 'accepted' as const,
              reason,
              due_at: dueIso,
            };

        const res = await action.send<AiDecisionResponse>(
          `/ai-jobs/${encodeURIComponent(activeJob.id)}/decisions`,
          { method: 'POST', body },
          true,
        );
        setPolledJob(res.job);
        setConfirmation('Đã phê duyệt và giao bài tập cho học viên.');
        if (res.created_assignment) {
          onCreated?.(res.created_assignment);
        }
        reload();
      },
      (caught) => {
        if (errorCode(caught) === 'STALE_AI_SOURCE') {
          setStaleAlert(true);
          reload();
        }
        return aiErrorMessage(caught);
      },
    );
  }

  return (
    <Card aria-label="Trợ lý AI gợi ý bài tập">
      <CardContent className="flex flex-col gap-4 ai-assistant-panel p-5 sm:p-6">
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            <AiModeHeader
              title="Trợ lý AI gợi ý bài tập"
              mode={result.data.execution_mode}
              enabled={result.data.ai_enabled}
              usedToday={result.data.used_today}
              dailyLimit={result.data.daily_limit}
            />
            <AiPrivacyBanner mode={result.data.execution_mode} enabled={result.data.ai_enabled} />
            {result.data.ai_enabled && <TeacherConsentStatus consent={consent} />}

            {confirmation && <Notice>{confirmation}</Notice>}
            {action.error && <Notice error>{action.error}</Notice>}
            {pollError && <LoadState message={pollError} retry={retryPoll} />}

            {(staleAlert || activeJob?.status === 'stale') && (
              <div className="ai-stale-banner" role="alert">
                <strong className="inline-flex items-center gap-1.5">
                  <IconAlertTriangle size={17} className="shrink-0" aria-hidden="true" />
                  <span>Gợi ý AI đã cũ (Stale)</span>
                </strong>
                <span>
                  Lộ trình hoặc thông tin hồ sơ đã thay đổi sau khi tạo gợi ý. Hãy tạo gợi ý bài tập
                  mới.
                </span>
              </div>
            )}

            {activeJob?.status === 'failed' && (
              <Notice error>
                {activeJob.error_code && AI_ERRORS[activeJob.error_code]
                  ? AI_ERRORS[activeJob.error_code]
                  : activeJob.error_message ||
                    'Không tạo được gợi ý AI. Bạn vẫn có thể giao bài thủ công.'}
              </Notice>
            )}

            {result.data.ai_enabled && result.data.execution_mode !== 'disabled' && (
              <>
                <div className="form-grid">
                  <Field id="ai-assign-skill" label="Kỹ năng trọng tâm">
                    <NativeSelect
                      id="ai-assign-skill"
                      value={focusSkill}
                      disabled={action.busy}
                      onChange={(event) => setFocusSkill(event.target.value as 'all' | Skill)}
                    >
                      <option value="all">Tự động theo mục tiêu lộ trình</option>
                      <option value="listening">Nghe (Listening)</option>
                      <option value="speaking">Nói (Speaking)</option>
                      <option value="reading">Đọc (Reading)</option>
                      <option value="writing">Viết (Writing)</option>
                    </NativeSelect>
                  </Field>
                  <Field id="ai-assign-guidance" label="Định hướng giáo viên (không bắt buộc)">
                    <TextInput
                      id="ai-assign-guidance"
                      maxLength={1000}
                      placeholder="Ví dụ: Tập trung vào bài viết nêu quan điểm kèm ví dụ"
                      value={guidance}
                      disabled={action.busy}
                      onChange={(event) => setGuidance(event.target.value)}
                    />
                  </Field>
                </div>
                <div className="form-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      action.busy ||
                      consent.result.state !== 'ready' ||
                      !consent.result.data.allowed ||
                      activeJob?.status === 'queued' ||
                      activeJob?.status === 'running'
                    }
                    onClick={generateSuggestion}
                  >
                    {activeJob?.status === 'queued' || activeJob?.status === 'running'
                      ? 'Đang tạo gợi ý…'
                      : 'Gợi ý bài tập bằng AI'}
                  </Button>
                </div>
              </>
            )}

            {output && (
              <>
                <div className="ai-privacy-note">
                  <strong>Lý do gợi ý ({SKILL_LABELS[output.skill]}):</strong> {output.rationale}
                </div>

                <Field id="ai-assign-title" label="Tên bài tập (có thể sửa trước khi giao)">
                  <TextInput
                    id="ai-assign-title"
                    maxLength={250}
                    value={editedTitle}
                    disabled={action.busy || Boolean(activeJob?.decision)}
                    onChange={(event) => setEditedTitle(event.target.value)}
                  />
                </Field>
                <Field id="ai-assign-instructions" label="Yêu cầu bài tập">
                  <Textarea
                    id="ai-assign-instructions"
                    rows={4}
                    maxLength={10000}
                    value={editedInstructions}
                    disabled={action.busy || Boolean(activeJob?.decision)}
                    onChange={(event) => setEditedInstructions(event.target.value)}
                  />
                </Field>
                <Field
                  id="ai-assign-due"
                  label="Hạn nộp"
                  help={timezoneDisplayLabel(viewerTimezone)}
                >
                  <TextInput
                    id="ai-assign-due"
                    type="datetime-local"
                    value={editedDue}
                    aria-describedby="ai-assign-due-help"
                    disabled={action.busy || Boolean(activeJob?.decision)}
                    onChange={(event) => setEditedDue(event.target.value)}
                  />
                </Field>

                {planItems.length > 0 && (
                  <fieldset className="ai-goal-checklist">
                    <legend>Mục tiêu lộ trình liên kết</legend>
                    {planItems.map((item) => {
                      const checked = selectedGoals.includes(item.item_id);
                      return (
                        <label key={item.item_id} className="ai-goal-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={action.busy || Boolean(activeJob?.decision)}
                            onChange={(event) => {
                              if (event.target.checked) {
                                setSelectedGoals((prev) =>
                                  prev.includes(item.item_id) ? prev : [...prev, item.item_id],
                                );
                              } else {
                                setSelectedGoals((prev) =>
                                  prev.filter((id) => id !== item.item_id),
                                );
                              }
                            }}
                          />
                          <span>
                            <strong>[{SKILL_LABELS[item.skill]}]</strong> {item.objective}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                )}

                {activeJob?.decision ? (
                  <div className="ai-decision-meta">
                    <span className="pill positive">
                      {DECISION_LABELS[activeJob.decision.decision]}
                    </span>
                    <span>
                      Quyết định lúc {fullDay(activeJob.decision.created_at)} ·{' '}
                      {timeLabel(activeJob.decision.created_at)}
                      {activeJob.decision.reason ? ` · Lý do: ${activeJob.decision.reason}` : ''}
                    </span>
                  </div>
                ) : (
                  activeJob?.status === 'succeeded' && (
                    <div className="form-actions flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={action.busy}
                        onClick={() => {
                          action.clearError();
                          setRejecting(true);
                        }}
                      >
                        Từ chối gợi ý
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          action.busy ||
                          !editedTitle.trim() ||
                          !editedInstructions.trim() ||
                          !editedDue
                        }
                        onClick={() => submitDecision('accepted')}
                      >
                        {action.busy ? 'Đang giao…' : 'Phê duyệt & Giao bài tập'}
                      </Button>
                    </div>
                  )
                )}
              </>
            )}
          </>
        )}

        <RejectReasonModal
          open={rejecting}
          busy={action.busy}
          error={action.error}
          onClose={() => setRejecting(false)}
          onConfirm={(reason) => submitDecision('rejected', reason)}
        />
      </CardContent>
    </Card>
  );
}

export interface AiPlanSuggestionPanelProps {
  enrollmentId: string;
  planId?: string | undefined;
  onDraftCreated?: ((plan: Plan, confirmation?: string) => void) | undefined;
}

export function AiPlanSuggestionPanel({
  enrollmentId,
  planId,
  onDraftCreated,
}: AiPlanSuggestionPanelProps) {
  const consent = useAiConsent(enrollmentId);
  const rubricsLoad = useRubrics(true);
  const rubrics = rubricsLoad.result.state === 'ready' ? rubricsLoad.result.data : undefined;
  const { result, reload } = useLoad(`ai:plan:${enrollmentId}:${planId ?? ''}`, (signal) =>
    request<AiJobListResponse>(
      `/ai-jobs?enrollment_id=${encodeURIComponent(enrollmentId)}&task_kind=plan_adaptation_suggestion&limit=5`,
      { signal },
    ),
  );
  const action = useAction();
  const [polledJob, setPolledJob] = useState<AiJob | null>(null);
  const [guidance, setGuidance] = useState('');
  const [editedGoal, setEditedGoal] = useState('');
  const [editedItems, setEditedItems] = useState<AiPlanAdaptationItem[]>([]);
  const [syncedJobId, setSyncedJobId] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [staleAlert, setStaleAlert] = useState(false);
  const [confirmation, setConfirmation] = useState('');

  const latestFromLoad = result.state === 'ready' ? (result.data.items[0] ?? null) : null;
  const scopedPolledJob =
    polledJob &&
    polledJob.enrollment_id === enrollmentId &&
    (!planId || polledJob.input_payload.plan_snapshot?.plan_id === planId)
      ? polledJob
      : null;
  const activeJob = pickActiveJob(scopedPolledJob, latestFromLoad);

  const { pollError, retryPoll } = useActiveAiJobPoller(activeJob, (fresh) => {
    setPolledJob(fresh);
  });

  const output =
    activeJob?.status === 'succeeded' &&
    activeJob.output_payload?.task_kind === 'plan_adaptation_suggestion'
      ? activeJob.output_payload
      : null;

  useEffect(() => {
    if (activeJob && output && activeJob.id !== syncedJobId) {
      setEditedGoal(output.goal);
      setEditedItems(output.items.map((item) => ({ ...item })));
      setSyncedJobId(activeJob.id);
    }
  }, [activeJob, output, syncedJobId]);

  function generatePlanSuggestion() {
    setConfirmation('');
    setStaleAlert(false);
    void action.run(async () => {
      const body = {
        task_kind: 'plan_adaptation_suggestion' as const,
        enrollment_id: enrollmentId,
        ...(planId ? { plan_id: planId } : {}),
        ...(guidance.trim() ? { teacher_guidance: guidance.trim() } : {}),
      };
      const created = await action.send<AiJob>('/ai-jobs', { method: 'POST', body }, true);
      setPolledJob(created);
      setSyncedJobId('');
      reload();
    }, aiErrorMessage);
  }

  function updateItem(index: number, patch: Partial<AiPlanAdaptationItem>) {
    setEditedItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  }

  function submitDecision(decision: AiDecisionKind, reason = '') {
    if (!activeJob || !output) return;
    setConfirmation('');
    void action.run(
      async () => {
        if (decision === 'rejected') {
          const res = await action.send<AiDecisionResponse>(
            `/ai-jobs/${encodeURIComponent(activeJob.id)}/decisions`,
            { method: 'POST', body: { decision: 'rejected', reason } },
            true,
          );
          setPolledJob(res.job);
          setRejecting(false);
          setConfirmation('Đã từ chối gợi ý điều chỉnh lộ trình.');
          reload();
          return;
        }

        const isEdited =
          editedGoal.trim() !== output.goal.trim() ||
          JSON.stringify(editedItems) !== JSON.stringify(output.items);

        const body = isEdited
          ? {
              decision: 'accepted_with_edits' as const,
              reason,
              plan_edits: {
                goal: editedGoal.trim(),
                items: editedItems.map((item) => ({
                  source_item_id: item.source_item_id,
                  skill: item.skill,
                  objective: item.objective.trim(),
                  target_score: item.target_score,
                  target_date: item.target_date,
                  goal_requirement: item.goal_requirement,
                })),
              },
            }
          : { decision: 'accepted' as const, reason };

        const res = await action.send<AiDecisionResponse>(
          `/ai-jobs/${encodeURIComponent(activeJob.id)}/decisions`,
          { method: 'POST', body },
          true,
        );
        setPolledJob(res.job);
        const msg =
          'Đã tạo bản nháp lộ trình mới từ gợi ý AI. Học viên chưa thấy cho đến khi bạn công bố.';
        setConfirmation(msg);
        if (res.created_plan) {
          onDraftCreated?.(res.created_plan, msg);
        }
        reload();
      },
      (caught) => {
        if (errorCode(caught) === 'STALE_AI_SOURCE') {
          setStaleAlert(true);
          reload();
        }
        return aiErrorMessage(caught);
      },
    );
  }

  return (
    <Card aria-label="Trợ lý AI gợi ý điều chỉnh lộ trình">
      <CardContent className="flex flex-col gap-4 ai-assistant-panel p-5 sm:p-6">
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            <AiModeHeader
              title="Trợ lý AI gợi ý điều chỉnh lộ trình"
              mode={result.data.execution_mode}
              enabled={result.data.ai_enabled}
              usedToday={result.data.used_today}
              dailyLimit={result.data.daily_limit}
            />
            <AiPrivacyBanner mode={result.data.execution_mode} enabled={result.data.ai_enabled} />
            {result.data.ai_enabled && <TeacherConsentStatus consent={consent} />}

            {confirmation && <Notice>{confirmation}</Notice>}
            {action.error && <Notice error>{action.error}</Notice>}
            {pollError && <LoadState message={pollError} retry={retryPoll} />}

            {(staleAlert || activeJob?.status === 'stale') && (
              <div className="ai-stale-banner" role="alert">
                <strong className="inline-flex items-center gap-1.5">
                  <IconAlertTriangle size={17} className="shrink-0" aria-hidden="true" />
                  <span>Gợi ý AI đã cũ (Stale)</span>
                </strong>
                <span>
                  Lộ trình đang áp dụng đã thay đổi sau khi AI phân tích. Hãy tạo gợi ý mới để giữ
                  liên kết mục tiêu chính xác.
                </span>
              </div>
            )}

            {activeJob?.status === 'failed' && (
              <Notice error>
                {activeJob.error_code && AI_ERRORS[activeJob.error_code]
                  ? AI_ERRORS[activeJob.error_code]
                  : activeJob.error_message || 'Không tạo được gợi ý điều chỉnh lộ trình.'}
              </Notice>
            )}

            {result.data.ai_enabled && result.data.execution_mode !== 'disabled' && (
              <>
                <Field id="ai-plan-guidance" label="Định hướng điều chỉnh (không bắt buộc)">
                  <TextInput
                    id="ai-plan-guidance"
                    maxLength={1000}
                    placeholder="Ví dụ: Giảm tải mục tiêu nói và bổ sung thời gian luyện viết"
                    value={guidance}
                    disabled={action.busy}
                    onChange={(event) => setGuidance(event.target.value)}
                  />
                </Field>
                <div className="form-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      action.busy ||
                      consent.result.state !== 'ready' ||
                      !consent.result.data.allowed ||
                      activeJob?.status === 'queued' ||
                      activeJob?.status === 'running'
                    }
                    onClick={generatePlanSuggestion}
                  >
                    {activeJob?.status === 'queued' || activeJob?.status === 'running'
                      ? 'Đang phân tích lộ trình…'
                      : 'Gợi ý điều chỉnh lộ trình AI'}
                  </Button>
                </div>
              </>
            )}

            {output && (
              <>
                <div className="ai-privacy-note">
                  <strong>An toàn công bố:</strong> Phê duyệt gợi ý này chỉ tạo{' '}
                  <strong>bản nháp (draft)</strong> lộ trình mới — KHÔNG tự động công bố cho học
                  viên.
                  <br />
                  <span>{output.summary_rationale}</span>
                </div>

                <Field id="ai-plan-goal" label="Mục tiêu tổng thể lộ trình (có thể chỉnh sửa)">
                  <Textarea
                    id="ai-plan-goal"
                    rows={2}
                    maxLength={5000}
                    value={editedGoal}
                    disabled={action.busy || Boolean(activeJob?.decision)}
                    onChange={(event) => setEditedGoal(event.target.value)}
                  />
                </Field>

                <div className="ai-criteria-list">
                  {editedItems.map((item, idx) => (
                    <div key={idx} className="ai-plan-item-card">
                      <div className="ai-plan-item-header">
                        <strong>
                          Chặng {idx + 1} · {SKILL_LABELS[item.skill]}
                        </strong>
                        <span className="pill">
                          {item.source_item_id ? 'Kế thừa mục tiêu trước' : 'Mục tiêu mới'}
                        </span>
                      </div>
                      <p className="muted">{item.change_reason}</p>
                      <Field id={`ai-plan-item-obj-${idx}`} label="Mục tiêu chặng">
                        <TextInput
                          id={`ai-plan-item-obj-${idx}`}
                          maxLength={2000}
                          value={item.objective}
                          disabled={action.busy || Boolean(activeJob?.decision)}
                          onChange={(event) => updateItem(idx, { objective: event.target.value })}
                        />
                      </Field>
                      <div className="form-grid">
                        {(() => {
                          const itemRubric = resolveRubricMetadata(
                            activeJob?.input_payload.rubric_version ?? 'internal-v1',
                            rubrics,
                          );
                          return (
                            <Field id={`ai-plan-item-score-${idx}`} label="Điểm mục tiêu">
                              <TextInput
                                id={`ai-plan-item-score-${idx}`}
                                type="number"
                                min={itemRubric.scale_min}
                                max={itemRubric.scale_max}
                                step={itemRubric.step}
                                value={item.target_score ?? ''}
                                disabled={action.busy || Boolean(activeJob?.decision)}
                                onChange={(event) =>
                                  updateItem(idx, {
                                    target_score:
                                      event.target.value === '' ? null : Number(event.target.value),
                                  })
                                }
                              />
                            </Field>
                          );
                        })()}
                        <Field id={`ai-plan-item-date-${idx}`} label="Ngày dự kiến">
                          <TextInput
                            id={`ai-plan-item-date-${idx}`}
                            type="date"
                            value={item.target_date ?? ''}
                            disabled={action.busy || Boolean(activeJob?.decision)}
                            onChange={(event) =>
                              updateItem(idx, {
                                target_date: event.target.value || null,
                              })
                            }
                          />
                        </Field>
                      </div>
                      {item.goal_requirement && (
                        <p className="muted">
                          Ngưỡng hoàn thành: tối thiểu {item.goal_requirement.min_evidence_count}{' '}
                          bằng chứng (
                          {item.goal_requirement.required_attainment === 'independent'
                            ? 'Độc lập'
                            : 'Có hỗ trợ'}
                          ).
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {activeJob?.decision ? (
                  <div className="ai-decision-meta">
                    <span className="pill positive">
                      {DECISION_LABELS[activeJob.decision.decision]}
                    </span>
                    <span>
                      Quyết định lúc {fullDay(activeJob.decision.created_at)} ·{' '}
                      {timeLabel(activeJob.decision.created_at)}
                      {activeJob.decision.reason ? ` · Lý do: ${activeJob.decision.reason}` : ''}
                    </span>
                  </div>
                ) : (
                  activeJob?.status === 'succeeded' && (
                    <div className="form-actions flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={action.busy}
                        onClick={() => {
                          action.clearError();
                          setRejecting(true);
                        }}
                      >
                        Từ chối gợi ý
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          action.busy ||
                          !editedGoal.trim() ||
                          editedItems.some((item) => !item.objective.trim())
                        }
                        onClick={() => submitDecision('accepted')}
                      >
                        {action.busy ? 'Đang tạo bản nháp…' : 'Tạo bản nháp từ gợi ý AI'}
                      </Button>
                    </div>
                  )
                )}
              </>
            )}
          </>
        )}

        <RejectReasonModal
          open={rejecting}
          busy={action.busy}
          error={action.error}
          onClose={() => setRejecting(false)}
          onConfirm={(reason) => submitDecision('rejected', reason)}
        />
      </CardContent>
    </Card>
  );
}
