import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { IconBolt, IconRefresh, IconSparkles } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Enrollment, Input, Output } from './api';
import { skillNames } from './assessment-data';
import { errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { formatScaleSubtitle } from './rubric-catalog';
import { PracticeReadingWorkspace } from './practice-reading';
import { PracticeWritingWorkspace } from './practice-writing';
import { Empty, Field, Heading, LoadState, Notice } from './ui';
import './ai-assistant.css';
import './ai-practice.css';

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;
type SessionListResponse = Output<'/api/v1/ai-practice/sessions'>;
type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type CreateSessionBody = Input<'/api/v1/ai-practice/sessions'>;

type PracticeSkill = CreateSessionBody['skill'];
type PracticeMode = CreateSessionBody['mode'];
type DifficultyBand = NonNullable<CreateSessionBody['difficulty_band']>;
type WritingTaskType = NonNullable<CreateSessionBody['writing_task_type']>;

const MODE_LABELS: Record<PracticeMode, string> = {
  diagnostic_warmup: 'Khởi động chẩn đoán',
  error_drill: 'Sửa lỗi bài học',
  skill_practice: 'Luyện kỹ năng',
  goal_rehearsal: 'Ôn mục tiêu lộ trình',
};

const DIFFICULTY_LABELS: Record<DifficultyBand, string> = {
  foundation: 'Nền tảng',
  core: 'Trọng tâm',
  stretch: 'Mở rộng',
};

const SESSION_STATUS_LABELS: Record<PracticeSession['status'], string> = {
  queued: 'Đang tạo đề',
  ready: 'Sẵn sàng làm bài',
  in_progress: 'Đang làm bài',
  completed: 'Đã hoàn thành',
  failed: 'Lỗi tạo đề',
  expired: 'Hết hạn',
};

const WRITING_TASK_LABELS: Record<WritingTaskType, string> = {
  general_writing: 'Viết tổng quát',
  ielts_writing_task1: 'IELTS Writing Task 1',
  ielts_writing_task2: 'IELTS Writing Task 2',
};

function parseSkillParam(value: string | null): PracticeSkill {
  return value === 'writing' ? 'writing' : 'reading';
}

function isSessionPending(session: PracticeSession | undefined): boolean {
  if (!session) return false;
  if (session.status === 'queued') return true;
  return session.attempts.some((att) => att.status === 'queued' || att.status === 'running');
}

export function AiPracticeWorkspace({ enrollment }: { enrollment: Enrollment }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSessionId = searchParams.get('phien') ?? undefined;
  const focusGoalIdParam = searchParams.get('muc-tieu') ?? undefined;
  const sourceErrorIdParam = searchParams.get('loi') ?? undefined;
  const sourceTakeawayIdParam = searchParams.get('ghi-nho') ?? undefined;
  const initialSkillParam = searchParams.get('ky-nang');

  const [selectedSessionId, setSelectedSessionId] = useState<string | undefined>(initialSessionId);
  const [activeSession, setActiveSession] = useState<PracticeSession | undefined>();
  const [sessionLoadError, setSessionLoadError] = useState('');

  const [skill, setSkill] = useState<PracticeSkill>(() => parseSkillParam(initialSkillParam));
  const [mode, setMode] = useState<PracticeMode>(() =>
    focusGoalIdParam ? 'goal_rehearsal' : 'skill_practice',
  );
  const [difficulty, setDifficulty] = useState<DifficultyBand>('core');
  const [writingTaskType, setWritingTaskType] = useState<WritingTaskType>('general_writing');
  const [topicHint, setTopicHint] = useState('');
  const [attachedGoalId, setAttachedGoalId] = useState<string | undefined>(focusGoalIdParam);

  const createAction = useAction();

  useEffect(() => {
    setAttachedGoalId(focusGoalIdParam);
    if (focusGoalIdParam) {
      setMode('goal_rehearsal');
    }
    if (initialSkillParam) {
      setSkill(parseSkillParam(initialSkillParam));
    }
  }, [focusGoalIdParam, initialSkillParam]);

  useEffect(() => {
    if (initialSessionId && initialSessionId !== selectedSessionId) {
      setSelectedSessionId(initialSessionId);
    }
  }, [initialSessionId]);

  const { result, reload } = useLoad(`ai-practice:${enrollment.id}`, async (signal) => {
    const [recs, list] = await Promise.all([
      request<RecommendationsResponse>(
        `/ai-practice/recommendations?enrollment_id=${encodeURIComponent(enrollment.id)}`,
        { signal },
      ),
      request<SessionListResponse>(
        `/ai-practice/sessions?enrollment_id=${encodeURIComponent(enrollment.id)}&limit=10`,
        { signal },
      ),
    ]);
    return { recs, sessions: list.items };
  });

  // Sync default mode when onboarding/practice_access loads
  useEffect(() => {
    if (result.state !== 'ready') return;
    const access = result.data.recs.practice_access;
    if (access === 'diagnostic_warmup') {
      setMode('diagnostic_warmup');
    } else if (access === 'full' && mode === 'diagnostic_warmup') {
      setMode(attachedGoalId ? 'goal_rehearsal' : 'skill_practice');
    }
    if (
      result.data.recs.resolved_rubric.version === 'ielts-academic-v1' &&
      writingTaskType === 'general_writing'
    ) {
      setWritingTaskType('ielts_writing_task2');
    }
  }, [
    result.state === 'ready' ? result.data.recs.practice_access : '',
    result.state === 'ready' ? result.data.recs.resolved_rubric.version : '',
    attachedGoalId,
  ]);

  // Select first existing session only if none selected yet and URL didn't specify
  useEffect(() => {
    if (result.state !== 'ready') return;
    if (!selectedSessionId && result.data.sessions.length > 0 && !activeSession) {
      const first = result.data.sessions[0];
      if (first) {
        setSelectedSessionId(first.id);
        setActiveSession(first);
      }
    } else if (selectedSessionId && !activeSession) {
      const matched = result.data.sessions.find((item) => item.id === selectedSessionId);
      if (matched) {
        setActiveSession(matched);
      }
    }
  }, [result.state === 'ready' ? result.data.sessions : null, selectedSessionId]);

  // Fetch authoritative session detail whenever selectedSessionId changes
  useEffect(() => {
    if (!selectedSessionId) return;
    const controller = new AbortController();
    setSessionLoadError('');
    void request<PracticeSession>(`/ai-practice/sessions/${selectedSessionId}`, {
      signal: controller.signal,
    })
      .then((loaded) => {
        if (!controller.signal.aborted) {
          setActiveSession(loaded);
        }
      })
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setSessionLoadError(errorMessage(caught));
        }
      });
    return () => controller.abort();
  }, [selectedSessionId]);

  // Poll while session or an attempt is queued/running
  useEffect(() => {
    if (!activeSession || !isSessionPending(activeSession)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void request<PracticeSession>(`/ai-practice/sessions/${activeSession.id}`, {
        signal: controller.signal,
      })
        .then((updated) => {
          if (controller.signal.aborted) return;
          setActiveSession(updated);
          if (!isSessionPending(updated)) {
            reload();
          }
        })
        .catch(() => {
          // Keep UI resilient; manual refresh or next poll can recover
        });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    activeSession?.id,
    activeSession?.status,
    activeSession?.version,
    activeSession?.attempts.map((a) => `${a.id}:${a.status}`).join(','),
  ]);

  function selectSession(session: PracticeSession) {
    setSelectedSessionId(session.id);
    setActiveSession(session);
    const next = new URLSearchParams(searchParams);
    next.set('phien', session.id);
    setSearchParams(next, { replace: true });
  }

  function handleSessionUpdated(nextSession: PracticeSession) {
    setActiveSession(nextSession);
    if (!isSessionPending(nextSession)) {
      reload();
    }
  }

  function startSession(body: CreateSessionBody) {
    void createAction.run(
      async () => {
        const created = await createAction.send<PracticeSession>(
          '/ai-practice/sessions',
          {
            method: 'POST',
            body,
          },
          true,
        );
        selectSession(created);
        reload();
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleCustomSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (result.state !== 'ready') return;
    const recs = result.data.recs;
    const effectiveMode: PracticeMode =
      recs.practice_access === 'diagnostic_warmup' ? 'diagnostic_warmup' : mode;
    const body: CreateSessionBody = {
      enrollment_id: enrollment.id,
      skill,
      mode: effectiveMode,
      difficulty_band: difficulty,
      ...(skill === 'writing' ? { writing_task_type: writingTaskType } : {}),
      ...(effectiveMode !== 'diagnostic_warmup' && attachedGoalId
        ? { focus_goal_id: attachedGoalId }
        : {}),
      ...(effectiveMode !== 'diagnostic_warmup' && sourceErrorIdParam
        ? { source_lesson_error_id: sourceErrorIdParam }
        : {}),
      ...(effectiveMode !== 'diagnostic_warmup' && sourceTakeawayIdParam
        ? { source_takeaway_id: sourceTakeawayIdParam }
        : {}),
      ...(topicHint.trim() ? { topic_hint: topicHint.trim() } : {}),
    };
    startSession(body);
  }

  return (
    <div className="practice-shell">
      <Heading
        title="Tự luyện AI"
        description="Luyện tập Đọc và Viết có phản hồi theo thang đánh giá giữa các buổi học."
        aside={
          <button type="button" className="button secondary" onClick={reload}>
            <IconRefresh size={18} aria-hidden="true" />
            <span>Làm mới</span>
          </button>
        }
      />

      <div className="practice-disclaimer" role="note" aria-label="Lưu ý phạm vi tự luyện AI">
        <div>
          <strong>Đánh giá luyện tập AI · Không thay thế điểm chính thức</strong>
          <span>
            Kết quả và gợi ý tại đây chỉ phục vụ tự luyện giữa giờ. Đánh giá đầu vào, tái đánh giá
            và lộ trình chính thức luôn do giáo viên chấm và công bố.
          </span>
        </div>
        <span className="pill">Luyện Đọc &amp; Viết</span>
      </div>

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {!result.data.recs.ai_enabled && (
            <Notice error>
              Tính năng tạo phiên Tự luyện AI hiện đang tắt trên máy chủ (`AI_ENABLED=false`). Bạn
              vẫn có thể xem lại các phiên đã tạo trước đó.
            </Notice>
          )}

          {result.data.recs.practice_access === 'diagnostic_warmup' && (
            <section
              className="practice-warmup-banner"
              role="status"
              data-testid="practice-warmup-banner"
            >
              <strong>
                Khởi động chẩn đoán (không cá nhân hóa trước khi hoàn tất đánh giá đầu vào)
              </strong>
              <span>
                Hồ sơ học của bạn chưa hoàn tất bước đánh giá đầu vào và công bố lộ trình. Bạn có
                thể luyện các bài khởi động chung; phần phân tích điểm yếu và sửa lỗi cá nhân hóa sẽ
                mở ngay sau khi giáo viên công bố lộ trình.
              </span>
            </section>
          )}

          {result.data.recs.practice_access === 'closed' && (
            <Notice error>
              Hồ sơ học này đã kết thúc nên không thể mở phiên tự luyện mới. Bạn vẫn có thể xem lịch
              sử bài đã làm bên dưới.
            </Notice>
          )}

          <div className="practice-stats-strip">
            <div className="practice-stat-card">
              <span className="practice-stat-label">Lượt tạo hôm nay</span>
              <span className="practice-stat-value">
                {result.data.recs.daily_used} / {result.data.recs.daily_limit}
              </span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Thang đánh giá áp dụng</span>
              <span className="practice-stat-value">{result.data.recs.resolved_rubric.title}</span>
              <span className="muted" style={{ fontSize: 'var(--fd-text-xs)' }}>
                {formatScaleSubtitle(result.data.recs.resolved_rubric)}
              </span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Thẻ ôn tập đến hạn</span>
              <span className="practice-stat-value">{result.data.recs.due_review_count} thẻ</span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Nghe &amp; Nói AI</span>
              <span className="practice-stat-value">
                {result.data.recs.audio_mode === 'browser_only'
                  ? 'Chặng tiếp theo (trình duyệt)'
                  : 'Chặng tiếp theo (âm thanh AI)'}
              </span>
            </div>
          </div>

          {result.data.recs.practice_access !== 'diagnostic_warmup' &&
            result.data.recs.weakest_skills.length > 0 && (
              <section className="panel" aria-label="Kỹ năng nên ưu tiên">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">Gợi ý từ đánh giá gần nhất</p>
                    <h2>Kỹ năng nên ưu tiên</h2>
                  </div>
                </div>
                <div className="practice-weakness-grid">
                  {result.data.recs.weakest_skills.map((item) => (
                    <article key={item.skill} className="practice-weakness-card">
                      <div className="practice-weakness-top">
                        <strong>{skillNames[item.skill]}</strong>
                        {item.latest_score !== null && item.scale_max !== null && (
                          <span className="pill">
                            {item.latest_score}/{item.scale_max} {item.unit_label ?? ''}
                          </span>
                        )}
                      </div>
                      <p className="muted" style={{ margin: 0 }}>
                        {item.rationale}
                      </p>
                    </article>
                  ))}
                </div>
              </section>
            )}

          <section className="panel" aria-label="Gợi ý bài tự luyện">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Đề xuất nhanh</p>
                <h2>Bài luyện tập gợi ý</h2>
              </div>
              <span className={'ai-mode-pill ' + result.data.recs.execution_mode}>
                {result.data.recs.execution_mode === 'live'
                  ? 'AI trực tiếp'
                  : result.data.recs.execution_mode === 'fixture'
                    ? 'AI mô phỏng chuẩn'
                    : 'AI đang tắt'}
              </span>
            </div>

            {createAction.error && <Notice error>{createAction.error}</Notice>}

            {result.data.recs.recommendations.length === 0 ? (
              <Empty>Chưa có gợi ý bài tập mới cho hồ sơ này.</Empty>
            ) : (
              <div className="practice-rec-grid">
                {result.data.recs.recommendations.map((rec) => (
                  <article key={rec.recommendation_id} className="practice-rec-card">
                    <div>
                      <div className="practice-rec-badges" style={{ marginBottom: 8 }}>
                        <span className="pill">{skillNames[rec.skill]}</span>
                        <span className="pill pending">{MODE_LABELS[rec.mode]}</span>
                        <span className="pill">{DIFFICULTY_LABELS[rec.difficulty_band]}</span>
                      </div>
                      <h3 style={{ margin: '0 0 6px' }}>{rec.topic_title}</h3>
                      <p className="muted" style={{ margin: 0 }}>
                        {rec.rationale}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="button primary"
                      disabled={
                        !rec.runnable ||
                        !result.data.recs.ai_enabled ||
                        result.data.recs.practice_access === 'closed' ||
                        createAction.busy
                      }
                      onClick={() =>
                        startSession({
                          enrollment_id: enrollment.id,
                          skill: rec.skill,
                          mode: rec.mode,
                          difficulty_band: rec.difficulty_band,
                          ...(rec.writing_task_type
                            ? { writing_task_type: rec.writing_task_type }
                            : {}),
                          ...(rec.focus_goal_id ? { focus_goal_id: rec.focus_goal_id } : {}),
                          ...(rec.source_lesson_error_id
                            ? { source_lesson_error_id: rec.source_lesson_error_id }
                            : {}),
                          ...(rec.source_takeaway_id
                            ? { source_takeaway_id: rec.source_takeaway_id }
                            : {}),
                          topic_hint: rec.topic_title,
                        })
                      }
                    >
                      <IconBolt size={18} aria-hidden="true" />
                      <span>{createAction.busy ? 'Đang tạo…' : 'Bắt đầu bài này'}</span>
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="panel" aria-label="Tự chọn cấu hình phiên luyện tập">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Tùy chỉnh</p>
                <h2>Tạo phiên luyện tập theo nhu cầu</h2>
              </div>
            </div>

            {attachedGoalId && result.data.recs.practice_access !== 'diagnostic_warmup' && (
              <Notice>
                Đang gắn với mục tiêu từ lộ trình học của bạn.{' '}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setAttachedGoalId(undefined)}
                >
                  Bỏ gắn mục tiêu
                </button>
              </Notice>
            )}

            <form className="practice-creator-grid" onSubmit={handleCustomSubmit}>
              <Field id={`practice-skill-${enrollment.id}`} label="Kỹ năng">
                <select
                  id={`practice-skill-${enrollment.id}`}
                  value={skill}
                  onChange={(event) => setSkill(event.target.value as PracticeSkill)}
                >
                  <option value="reading">Đọc (Reading)</option>
                  <option value="writing">Viết (Writing)</option>
                </select>
              </Field>

              <Field id={`practice-mode-${enrollment.id}`} label="Chế độ luyện tập">
                <select
                  id={`practice-mode-${enrollment.id}`}
                  value={
                    result.data.recs.practice_access === 'diagnostic_warmup'
                      ? 'diagnostic_warmup'
                      : mode
                  }
                  disabled={result.data.recs.practice_access === 'diagnostic_warmup'}
                  onChange={(event) => setMode(event.target.value as PracticeMode)}
                >
                  {result.data.recs.practice_access === 'diagnostic_warmup' ? (
                    <option value="diagnostic_warmup">Khởi động chẩn đoán</option>
                  ) : (
                    <>
                      <option value="skill_practice">Luyện kỹ năng</option>
                      <option value="error_drill">Sửa lỗi bài học</option>
                      <option value="goal_rehearsal">Ôn mục tiêu lộ trình</option>
                    </>
                  )}
                </select>
              </Field>

              <Field id={`practice-diff-${enrollment.id}`} label="Độ khó">
                <select
                  id={`practice-diff-${enrollment.id}`}
                  value={difficulty}
                  onChange={(event) => setDifficulty(event.target.value as DifficultyBand)}
                >
                  <option value="foundation">Nền tảng</option>
                  <option value="core">Trọng tâm</option>
                  <option value="stretch">Mở rộng</option>
                </select>
              </Field>

              {skill === 'writing' && (
                <Field id={`practice-task-type-${enrollment.id}`} label="Dạng bài Viết">
                  <select
                    id={`practice-task-type-${enrollment.id}`}
                    value={writingTaskType}
                    onChange={(event) => setWritingTaskType(event.target.value as WritingTaskType)}
                  >
                    <option value="general_writing">{WRITING_TASK_LABELS.general_writing}</option>
                    <option value="ielts_writing_task1">
                      {WRITING_TASK_LABELS.ielts_writing_task1}
                    </option>
                    <option value="ielts_writing_task2">
                      {WRITING_TASK_LABELS.ielts_writing_task2}
                    </option>
                  </select>
                </Field>
              )}

              <Field id={`practice-topic-${enrollment.id}`} label="Chủ đề mong muốn (tùy chọn)">
                <input
                  id={`practice-topic-${enrollment.id}`}
                  type="text"
                  maxLength={200}
                  value={topicHint}
                  onChange={(event) => setTopicHint(event.target.value)}
                  placeholder="Ví dụ: Công việc từ xa, Giáo dục…"
                />
              </Field>

              <div className="form-actions">
                <button
                  type="submit"
                  className="button primary"
                  disabled={
                    !result.data.recs.ai_enabled ||
                    result.data.recs.practice_access === 'closed' ||
                    createAction.busy
                  }
                >
                  <IconSparkles size={18} aria-hidden="true" />
                  <span>{createAction.busy ? 'Đang tạo phiên…' : 'Tạo phiên luyện tập mới'}</span>
                </button>
              </div>
            </form>
          </section>

          <section className="panel" aria-label="Không gian làm bài tự luyện">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Phiên làm bài hiện tại</p>
                <h2>
                  {activeSession
                    ? `${skillNames[activeSession.skill]} · ${activeSession.topic_title}`
                    : 'Chưa chọn phiên luyện tập'}
                </h2>
              </div>
              {activeSession && (
                <div className="practice-badge-row">
                  <span className="pill">{MODE_LABELS[activeSession.mode]}</span>
                  <span
                    className={
                      'pill ' +
                      (activeSession.status === 'completed'
                        ? 'positive'
                        : activeSession.status === 'failed'
                          ? 'danger'
                          : 'pending')
                    }
                  >
                    {SESSION_STATUS_LABELS[activeSession.status]}
                  </span>
                </div>
              )}
            </div>

            {sessionLoadError && <Notice error>{sessionLoadError}</Notice>}

            {!activeSession ? (
              <Empty>Chọn một bài gợi ý hoặc tạo phiên mới ở phía trên để bắt đầu luyện tập.</Empty>
            ) : activeSession.status === 'queued' ? (
              <Notice>Hệ thống đang chuẩn bị nội dung bài tập cho phiên này…</Notice>
            ) : activeSession.status === 'failed' ? (
              <Notice error>
                Không thể khởi tạo phiên này
                {activeSession.error_code ? ` (${activeSession.error_code})` : ''}. Vui lòng thử tạo
                lại phiên khác.
              </Notice>
            ) : activeSession.skill === 'reading' ? (
              <PracticeReadingWorkspace
                session={activeSession}
                onSessionUpdated={handleSessionUpdated}
              />
            ) : activeSession.skill === 'writing' ? (
              <PracticeWritingWorkspace
                session={activeSession}
                onSessionUpdated={handleSessionUpdated}
              />
            ) : (
              <Notice>Kỹ năng này sẽ được mở ở bản cập nhật tiếp theo.</Notice>
            )}
          </section>

          <section className="panel" aria-label="Lịch sử phiên tự luyện">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Các phiên gần đây</p>
                <h2>Lịch sử tự luyện</h2>
              </div>
            </div>

            {result.data.sessions.length === 0 ? (
              <Empty>Bạn chưa có phiên tự luyện AI nào cho hồ sơ này.</Empty>
            ) : (
              <div className="practice-history-list">
                {result.data.sessions.map((item) => (
                  <div
                    key={item.id}
                    className={
                      'practice-history-row' + (activeSession?.id === item.id ? ' active' : '')
                    }
                  >
                    <div className="row-copy">
                      <strong>
                        {skillNames[item.skill]} · {item.topic_title}
                      </strong>
                      <span className="muted">
                        {MODE_LABELS[item.mode]} · {SESSION_STATUS_LABELS[item.status]} ·{' '}
                        {fullDay(item.created_at)} {timeLabel(item.created_at)} ·{' '}
                        {item.attempts.length}/3 lượt
                      </span>
                    </div>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => selectSession(item)}
                    >
                      {activeSession?.id === item.id ? 'Đang mở' : 'Mở phiên'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
