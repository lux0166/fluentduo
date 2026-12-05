import { useEffect, useRef, useState } from 'react';
import { FirstPurchaseEntry } from './first-purchase';
import { Link, Navigate, useNavigate } from 'react-router';
import { ApiError, useAction, useLoad } from './api';
import { errorMessage } from './copy';
import {
  firstConversationApi,
  firstConversationAssessmentApi,
  firstConversationAssessmentPath,
  isAssessmentSatisfied,
  loadFirstConversation,
  useAssessmentPolling,
  type AssessmentModeChoice,
  type ConversationCapacity,
  type FirstConversationSession,
  type FirstConversationUpdate,
  type QuickCheckUpdate,
} from './first-conversation-data';
import {
  CapacityFields,
  barrierLabels,
  ContextFields,
  conversationGoals,
  deadlineLabels,
  GoalFields,
  ScenarioFields,
} from './first-conversation-fields';
import { validatePolicySkipReason } from './pce/pce-data';
import { StudentRoadmapView } from './pce/student-roadmap-view';
import { PublicPage, PublicStatus } from './public-page';
import { useTrialOffer } from './trial-offer-cta';
import './first-conversation.css';
import './pce/pce.css';

type Command<T = FirstConversationUpdate> = T extends FirstConversationUpdate
  ? Omit<T, 'version'>
  : never;
type Draft = NonNullable<Extract<Command, { action: 'defer' }>['draft']>;
type Answer = Extract<Command, { action: 'answer' }>['answer'];
type Field = Answer['step'];

const chapters = ['Trò chuyện', 'Xác nhận', 'Đề xuất'];

function describeCapacity(capacity: ConversationCapacity | undefined) {
  if (!capacity || capacity.mode === 'unknown') return 'Chưa xác định';
  if (!capacity.days || !capacity.minutes) return 'Chưa có thời gian trong tuần này';
  return capacity.days + ' ngày mỗi tuần, ' + capacity.minutes + ' phút mỗi ngày';
}

function ConversationStep({
  session,
  busy,
  error,
  conflict,
  onCommand,
  onStartLearning,
  onReload,
  onRevokeConsent,
}: {
  session: FirstConversationSession;
  busy: boolean;
  error: string;
  conflict: boolean;
  onCommand: (command: Command) => void;
  onStartLearning: (path: string) => void;
  onReload: () => void;
  onRevokeConsent: () => void;
}) {
  const { step, answers, proposal, guidance } = session;
  const satisfied = isAssessmentSatisfied(session);
  const assessmentLabel =
    session.assessment_mode === 'policy_skip'
      ? 'Đề xuất theo hồ sơ miễn đánh giá đầu vào' +
        (session.policy_skip_reason ? ' · ' + session.policy_skip_reason : '')
      : proposal?.basis?.mode === 'deep_diagnostic_speaking'
        ? 'Đề xuất theo kết quả bài kiểm tra đầu vào và phần Nói'
        : proposal?.basis?.mode === 'deep_diagnostic'
          ? 'Đề xuất theo kết quả bài kiểm tra đầu vào (chưa có phần Nói)'
          : proposal?.basis?.mode === 'listening_speaking'
            ? 'Đề xuất theo kết quả Nghe và Nói'
            : proposal?.basis?.mode === 'listening'
              ? 'Đề xuất theo kết quả Nghe (Nói chưa đánh giá trong đề xuất này)'
              : 'Đề xuất sơ bộ theo quy tắc (Năng lực chưa đánh giá)';
  const hasNewEvidence =
    session.assessment_enabled &&
    session.assessment_revision > (proposal?.basis?.assessment_revision ?? 0);
  const [goal, setGoal] = useState(answers.goal);
  const [targetBand, setTargetBand] = useState(answers.target_band);
  const [note, setNote] = useState(answers.scenario ?? session.goal_hint ?? '');
  const [choice, setChoice] = useState(answers.scenario_choice);
  const [capacity, setCapacity] = useState(answers.capacity);
  const [deadline, setDeadline] = useState(answers.deadline);
  const [barrier, setBarrier] = useState(answers.barrier);
  const [editing, setEditing] = useState<Field | null>(null);
  const [assessmentMode, setAssessmentMode] = useState<AssessmentModeChoice>(
    session.assessment_mode ?? 'full',
  );
  const [skipReason, setSkipReason] = useState(session.policy_skip_reason ?? '');
  const [declaredCertificate, setDeclaredCertificate] = useState('');
  const [skipError, setSkipError] = useState('');
  const [pceRoadmapLoaded, setPceRoadmapLoaded] = useState(Boolean(session.stage1_framework_id));
  const { offer: trialOffer } = useTrialOffer(
    `proposal:${session.version}:${session.stage1_framework_id ?? 'none'}`,
    step === 'proposal' || step === 'completed',
  );
  const trialCtaPath = trialOffer
    ? '/student/khoa-hoc?hoc-thu=' + encodeURIComponent(trialOffer.course.id)
    : '/student/khoa-hoc';
  const trialCtaLabel = trialOffer
    ? `Nhận ${trialOffer.units} buổi học thử miễn phí`
    : 'Chọn gói học';
  const titleRef = useRef<HTMLHeadingElement>(null);
  const editorRef = useRef<HTMLFormElement>(null);
  const editTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  useEffect(() => {
    if (editing) {
      const editor = editorRef.current;
      (
        editor?.querySelector<HTMLElement>('input:checked') ??
        editor?.querySelector<HTMLElement>('input, select, textarea')
      )?.focus();
    } else {
      editTrigger.current?.focus();
      editTrigger.current = null;
    }
  }, [editing]);

  const currentGoal = conversationGoals[answers.goal ?? 'explore'];
  const chapter = step === 'portrait' ? 1 : step === 'proposal' || step === 'completed' ? 2 : 0;
  const hasPceRoadmap = chapter === 2 && (Boolean(session.stage1_framework_id) || pceRoadmapLoaded);
  const title = {
    goal: 'Bạn muốn làm được điều gì bằng tiếng Anh?',
    scenario: currentGoal.question,
    time: 'Bạn có thể dành bao nhiêu thời gian?',
    deadline: 'Khi nào bạn cần dùng tiếng Anh cho việc này?',
    barrier: 'Điều gì đang làm bạn khó nhất?',
    portrait: 'Mình đã hiểu đúng về bạn chưa?',
    proposal: 'Tuần đầu của bạn',
    completed: 'Tuần đầu của bạn',
  }[step];
  const questionNumber = ['goal', 'scenario', 'time', 'deadline', 'barrier'].indexOf(step) + 1;
  const field = editing ?? step;
  const draft: Draft | undefined =
    field === 'goal' && goal
      ? {
          step: field,
          goal,
          ...(goal === 'ielts' && targetBand !== undefined && { target_band: targetBand }),
        }
      : field === 'scenario'
        ? { step: field, scenario: note, ...(choice !== undefined && { scenario_choice: choice }) }
        : field === 'time' && capacity
          ? { step: field, capacity }
          : field === 'deadline' && deadline !== undefined
            ? { step: field, deadline }
            : field === 'barrier' && barrier !== undefined
              ? { step: field, barrier }
              : undefined;
  let answer: Answer | undefined;
  if (draft && draft.step !== 'time') answer = draft;
  if (draft?.step === 'time') {
    const value = draft.capacity;
    if (value.mode === 'unknown') answer = { step: 'time', capacity: value };
    else if (value.days !== null && value.minutes !== null) {
      answer = {
        step: 'time',
        capacity: { mode: 'known', days: value.days, minutes: value.minutes },
      };
    }
  }

  const fields =
    field === 'goal' ? (
      <GoalFields
        value={goal}
        onChange={setGoal}
        targetBand={targetBand}
        onBandChange={setTargetBand}
        busy={busy}
      />
    ) : field === 'scenario' ? (
      <ScenarioFields
        guidance={guidance}
        choice={choice}
        onChoice={setChoice}
        note={note}
        onNote={setNote}
        fromRegistration={Boolean(session.goal_hint)}
        busy={busy}
      />
    ) : field === 'time' ? (
      <CapacityFields value={capacity} onChange={setCapacity} busy={busy} />
    ) : field === 'deadline' ? (
      <ContextFields
        name="deadline"
        legend="Mốc cần dùng tiếng Anh"
        labels={deadlineLabels}
        value={deadline}
        onChange={setDeadline}
        busy={busy}
      />
    ) : field === 'barrier' ? (
      <ContextFields
        name="barrier"
        legend="Trở ngại khi dùng tiếng Anh"
        labels={barrierLabels}
        value={barrier}
        onChange={setBarrier}
        busy={busy}
      />
    ) : null;

  function startEditing(next: Field, trigger: HTMLButtonElement) {
    editTrigger.current = trigger;
    setGoal(answers.goal);
    setTargetBand(answers.target_band);
    setNote(answers.scenario ?? session.goal_hint ?? '');
    setChoice(answers.scenario_choice);
    setCapacity(answers.capacity);
    setDeadline(answers.deadline);
    setBarrier(answers.barrier);
    setEditing(next);
  }

  const portrait = [
    {
      field: 'goal',
      label: 'Mục tiêu',
      value:
        answers.goal === 'ielts' && answers.target_band !== undefined
          ? `${currentGoal.label} · Band ${answers.target_band.toFixed(1)}`
          : currentGoal.label,
    },
    {
      field: 'scenario',
      label: 'Tình huống muốn luyện',
      value:
        answers.scenario_choice === 'other'
          ? 'Tình huống khác'
          : (guidance?.scenarios.find((option) => option.id === answers.scenario_choice)?.label ??
            'Chưa chọn tình huống'),
      note: answers.scenario,
    },
    { field: 'time', label: 'Thời gian tự học', value: describeCapacity(answers.capacity) },
    {
      field: 'deadline',
      label: 'Mốc cần dùng',
      value: answers.deadline ? deadlineLabels[answers.deadline] : 'Chưa xác định',
    },
    {
      field: 'barrier',
      label: 'Trở ngại',
      value: answers.barrier ? barrierLabels[answers.barrier] : 'Chưa xác định',
    },
  ] as const;

  return (
    <PublicPage id="first-conversation" layout="first-conversation">
      <ol className="first-conversation-progress" aria-label="Tiến trình cuộc trò chuyện">
        {chapters.map((label, index) => (
          <li key={label} aria-current={chapter === index ? 'step' : undefined}>
            {label}
          </li>
        ))}
      </ol>
      <div
        className="first-conversation-content"
        data-pce-roadmap={hasPceRoadmap ? 'true' : undefined}
      >
        {questionNumber > 0 && (
          <p className="first-conversation-question-number">Câu {questionNumber} / 5</p>
        )}
        <h1 ref={titleRef} tabIndex={-1} className="public-title">
          {title}
        </h1>
        {chapter === 0 && (
          <form
            className="first-conversation-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (answer)
                onCommand({
                  action: 'answer',
                  answer,
                  ...(answer.step === 'time' && { include_context: true as const }),
                });
            }}
          >
            {step === 'goal' && (
              <p>
                Chọn một mục tiêu để nhận mẫu câu có thể dùng ngay. Câu trả lời được lưu riêng trong
                tài khoản của bạn.
              </p>
            )}
            {step === 'time' && <p>Chọn thời gian tự học trong tuần tới theo lịch của bạn.</p>}
            {step === 'deadline' && (
              <p>
                Nếu sắp có một việc cụ thể, FluentDuo sẽ ưu tiên bài tập giúp bạn chuẩn bị cho việc
                đó.
              </p>
            )}
            {step === 'barrier' && (
              <p>Chọn việc bạn thấy vướng nhất để bài tập đầu tiên có gợi ý phù hợp.</p>
            )}
            {fields}
            <div className="first-conversation-actions">
              <button
                type="submit"
                className="journey-button button-primary"
                disabled={busy || !answer}
              >
                {step === 'barrier' ? 'Xem tóm tắt' : 'Tiếp tục'} <span aria-hidden="true">→</span>
              </button>
              {(step === 'deadline' || step === 'barrier') && (
                <button
                  type="button"
                  className="link-button first-conversation-secondary"
                  disabled={busy}
                  onClick={() =>
                    onCommand({
                      action: 'skip_context',
                      ...(draft &&
                        (draft.step === 'deadline' || draft.step === 'barrier') && { draft }),
                    })
                  }
                >
                  Đến tóm tắt
                </button>
              )}
              {step !== 'goal' && (
                <button
                  type="button"
                  className="link-button first-conversation-secondary"
                  disabled={busy}
                  onClick={() => onCommand({ action: 'back', ...(draft && { draft }) })}
                >
                  Quay lại
                </button>
              )}
            </div>
          </form>
        )}
        {step === 'portrait' && (
          <>
            <dl className="first-conversation-portrait">
              {portrait.map((item) => (
                <div key={item.field}>
                  <dt>{item.label}</dt>
                  <dd>
                    <div className="first-conversation-portrait-value">
                      <span>{item.value}</span>
                      <button
                        type="button"
                        className="link-button"
                        aria-label={'Sửa ' + item.label.toLocaleLowerCase('vi')}
                        aria-expanded={editing === item.field}
                        disabled={busy || editing !== null}
                        onClick={(event) => startEditing(item.field, event.currentTarget)}
                      >
                        Sửa
                      </button>
                    </div>
                    {'note' in item && item.note && <p>{item.note}</p>}
                    {editing === item.field && (
                      <form
                        ref={editorRef}
                        className="first-conversation-form first-conversation-editor"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (answer) onCommand({ action: 'update_portrait', answer });
                        }}
                      >
                        {fields}
                        <div className="first-conversation-actions">
                          <button
                            type="submit"
                            className="journey-button button-primary"
                            disabled={busy || !answer}
                          >
                            Lưu thay đổi
                          </button>
                          <button
                            type="button"
                            className="link-button"
                            disabled={busy}
                            onClick={() => setEditing(null)}
                          >
                            Hủy
                          </button>
                        </div>
                      </form>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            {!editing && (
              <>
                {session.assessment_enabled && (
                  <fieldset
                    className="pce-mode-selector"
                    disabled={busy}
                    data-testid="pce-assessment-mode-selector"
                  >
                    <legend>Hình thức đánh giá</legend>
                    <div className="pce-mode-options">
                      <label className="pce-mode-option">
                        <input
                          type="radio"
                          name="pce_assessment_mode"
                          value="full"
                          checked={assessmentMode === 'full'}
                          onChange={() => {
                            setAssessmentMode('full');
                            setSkipError('');
                          }}
                        />
                        <span className="pce-mode-copy">
                          <span className="pce-mode-title">Full 7-Part</span>
                          <span className="pce-mode-meta">40 câu, ~25 phút</span>
                        </span>
                      </label>
                      <label className="pce-mode-option">
                        <input
                          type="radio"
                          name="pce_assessment_mode"
                          value="quick"
                          checked={assessmentMode === 'quick'}
                          onChange={() => {
                            setAssessmentMode('quick');
                            setSkipError('');
                          }}
                        />
                        <span className="pce-mode-copy">
                          <span className="pce-mode-title">Quick</span>
                          <span className="pce-mode-meta">4 câu, ~3 phút</span>
                        </span>
                      </label>
                      <label className="pce-mode-option">
                        <input
                          type="radio"
                          name="pce_assessment_mode"
                          value="policy_skip"
                          checked={assessmentMode === 'policy_skip'}
                          onChange={() => {
                            setAssessmentMode('policy_skip');
                            setSkipError('');
                          }}
                        />
                        <span className="pce-mode-copy">
                          <span className="pce-mode-title">Bỏ qua theo chính sách</span>
                          <span className="pce-mode-meta">Có chứng chỉ</span>
                        </span>
                      </label>
                    </div>
                    {assessmentMode === 'policy_skip' && (
                      <div className="pce-skip-panel">
                        <div className="first-conversation-field">
                          <label htmlFor="pce-skip-certificate">Chứng chỉ</label>
                          <input
                            id="pce-skip-certificate"
                            type="text"
                            maxLength={200}
                            value={declaredCertificate}
                            placeholder="IELTS 6.5, TOEIC 750"
                            onChange={(event) => setDeclaredCertificate(event.target.value)}
                          />
                        </div>
                        <div className="first-conversation-field">
                          <label htmlFor="pce-skip-reason">Lý do miễn *</label>
                          <input
                            id="pce-skip-reason"
                            type="text"
                            maxLength={500}
                            value={skipReason}
                            onChange={(event) => {
                              setSkipReason(event.target.value);
                              if (skipError) setSkipError('');
                            }}
                          />
                        </div>
                        {skipError && (
                          <p className="first-conversation-error" role="alert">
                            {skipError}
                          </p>
                        )}
                      </div>
                    )}
                  </fieldset>
                )}
                <div className="first-conversation-actions">
                  {session.assessment_enabled ? (
                    assessmentMode === 'policy_skip' ? (
                      <button
                        type="button"
                        className="journey-button button-primary"
                        disabled={busy}
                        onClick={() => {
                          const reasonErr = validatePolicySkipReason(skipReason);
                          if (reasonErr) {
                            setSkipError(reasonErr);
                            return;
                          }
                          setSkipError('');
                          onCommand({
                            action: 'select_assessment_mode',
                            mode: 'policy_skip',
                            skip_reason: skipReason.trim(),
                            ...(declaredCertificate.trim()
                              ? { declared_certificate: declaredCertificate.trim() }
                              : {}),
                          });
                        }}
                      >
                        Xác nhận miễn đánh giá <span aria-hidden="true">→</span>
                      </button>
                    ) : assessmentMode === (session.assessment_mode ?? 'full') ? (
                      <Link
                        className="journey-button button-primary"
                        to={firstConversationAssessmentPath}
                      >
                        Chọn đánh giá đầu vào <span aria-hidden="true">→</span>
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="journey-button button-primary"
                        disabled={busy}
                        onClick={() =>
                          onCommand({
                            action: 'select_assessment_mode',
                            mode: assessmentMode,
                          })
                        }
                      >
                        {assessmentMode === 'quick' ? 'Bắt đầu Quick' : 'Chọn đánh giá đầu vào'}{' '}
                        <span aria-hidden="true">→</span>
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="journey-button button-primary"
                      disabled={busy}
                      onClick={() => onCommand({ action: 'confirm' })}
                    >
                      Xem đề xuất của mình <span aria-hidden="true">→</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {chapter === 2 && (
          <>
            <p className="first-conversation-proposal-label">{assessmentLabel}</p>
            {hasNewEvidence && (
              <p role="status">
                Kết quả đánh giá đã thay đổi. Bạn có thể cập nhật đề xuất khi muốn.
              </p>
            )}
            {session.assessment_pending && !hasNewEvidence && (
              <p role="status">Đang xử lý phần Nói.</p>
            )}
            <StudentRoadmapView
              scopeKey={`${session.version}:${session.stage1_framework_id ?? 'stage1'}`}
              aiProfileSummary={session.ai_profile_summary}
              variant="proposal"
              onFrameworkChange={setPceRoadmapLoaded}
            />
            {proposal && !hasPceRoadmap && (
              <>
                <p>{proposal.reason}</p>
                <ol className="first-conversation-activities" aria-label="Hoạt động được đề xuất">
                  {proposal.activities.map((activity) => (
                    <li key={activity.title}>
                      <div>
                        <h2>{activity.title}</h2>
                        <span>
                          {activity.minutes === null ? 'Tùy chọn' : activity.minutes + ' phút'}
                        </span>
                      </div>
                      <p>{activity.instruction}</p>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <FirstPurchaseEntry scope="first-conversation-proposal" inline />
            <div className="first-conversation-actions first-conversation-proposal-footer">
              <div className="first-conversation-primary-slot">
                {session.assessment_enabled && !satisfied ? (
                  <Link
                    className="journey-button button-primary"
                    to={firstConversationAssessmentPath}
                  >
                    Làm bài đánh giá đầu vào <span aria-hidden="true">→</span>
                  </Link>
                ) : step === 'completed' ? (
                  <Link to={trialCtaPath} className="journey-button button-primary">
                    {trialCtaLabel} <span aria-hidden="true">→</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="journey-button button-primary"
                    disabled={busy}
                    onClick={() => onStartLearning(trialCtaPath)}
                  >
                    {trialCtaLabel} <span aria-hidden="true">→</span>
                  </button>
                )}
              </div>

              <div className="first-conversation-secondary-group">
                {session.assessment_enabled && session.assessment_revision > 0 && (
                  <>
                    <Link
                      className="journey-text-link first-conversation-secondary"
                      to={firstConversationAssessmentPath}
                    >
                      Xem kết quả đánh giá
                    </Link>
                    {hasNewEvidence && (
                      <button
                        type="button"
                        className="link-button first-conversation-secondary"
                        disabled={busy}
                        onClick={() => onCommand({ action: 'refresh_proposal' })}
                      >
                        Cập nhật đề xuất
                      </button>
                    )}
                  </>
                )}
                {session.assessment_enabled && !satisfied ? (
                  <button
                    type="button"
                    className="link-button first-conversation-secondary"
                    disabled={busy}
                    onClick={() => onCommand({ action: 'edit', target: 'portrait' })}
                  >
                    Điều chỉnh đề xuất
                  </button>
                ) : step === 'completed' ? (
                  <Link to="/student" className="journey-text-link first-conversation-secondary">
                    Vào không gian học
                  </Link>
                ) : (
                  <>
                    <button
                      type="button"
                      className="link-button first-conversation-secondary"
                      disabled={busy}
                      onClick={() => onCommand({ action: 'edit', target: 'portrait' })}
                    >
                      Điều chỉnh đề xuất
                    </button>
                    <button
                      type="button"
                      className="link-button first-conversation-secondary"
                      disabled={busy}
                      onClick={() => onCommand({ action: 'complete' })}
                    >
                      Vào không gian học
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
        )}
        {session.assessment_consent && (
          <button
            type="button"
            className="link-button quick-check-fit"
            disabled={busy}
            onClick={onRevokeConsent}
          >
            Rút lại đồng ý dùng bản ghi
          </button>
        )}
        {busy && <p role="status">Đang lưu…</p>}
        {error && (
          <div className="first-conversation-error" role="alert">
            <p>{error}</p>
            {conflict && (
              <button type="button" className="link-button" onClick={onReload}>
                Tải phiên bản mới
              </button>
            )}
          </div>
        )}
      </div>
    </PublicPage>
  );
}

export function FirstConversationPage({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { result, reload, refreshing } = useLoad(
    'first-conversation:' + userId,
    loadFirstConversation,
    { retainOnReload: true },
  );
  const action = useAction();
  const [conflict, setConflict] = useState(false);
  const pending =
    result.state === 'ready' && result.data.available && result.data.assessment_pending;
  useAssessmentPolling(pending, refreshing, reload);
  if (result.state === 'loading') return <PublicStatus title="Đang mở cuộc trò chuyện…" loading />;
  if (result.state === 'error') {
    return (
      <PublicStatus
        title="Chưa mở được cuộc trò chuyện"
        actions={
          <button type="button" className="journey-button button-primary" onClick={reload}>
            Thử lại
          </button>
        }
      >
        <p>{result.message}</p>
      </PublicStatus>
    );
  }
  if (result.data.available !== true) return <Navigate to="/student" replace />;
  const session = result.data;

  function submit(command: Command) {
    setConflict(false);
    const body: FirstConversationUpdate = { ...command, version: session.version };
    void action.run(
      async () => {
        await action.send<void>(firstConversationApi, { method: 'PATCH', body }, true);
        if (command.action === 'defer' || command.action === 'complete') {
          navigate('/student', { replace: true });
        } else if (command.action === 'select_assessment_mode' && command.mode !== 'policy_skip') {
          navigate(firstConversationAssessmentPath);
        } else {
          reload();
        }
      },
      (error) => {
        setConflict(error instanceof ApiError && error.code === 'VERSION_CONFLICT');
        return errorMessage(error);
      },
    );
  }

  function startLearning(path: string) {
    if (session.step === 'completed') {
      void navigate(path);
      return;
    }
    setConflict(false);
    const body: FirstConversationUpdate = { action: 'complete', version: session.version };
    void action.run(
      async () => {
        await action.send<void>(firstConversationApi, { method: 'PATCH', body }, true);
        void navigate(path, { replace: true });
      },
      (error) => {
        setConflict(error instanceof ApiError && error.code === 'VERSION_CONFLICT');
        return errorMessage(error);
      },
    );
  }

  return (
    <ConversationStep
      key={session.version}
      session={session}
      busy={action.busy}
      error={action.error}
      conflict={conflict}
      onCommand={submit}
      onStartLearning={startLearning}
      onRevokeConsent={() => {
        setConflict(false);
        const body: QuickCheckUpdate = { action: 'revoke_consent' };
        void action.run(async () => {
          await action.send<void>(firstConversationAssessmentApi, { method: 'PATCH', body }, true);
          reload();
        }, errorMessage);
      }}
      onReload={() => {
        action.clearError();
        setConflict(false);
        reload();
      }}
    />
  );
}
