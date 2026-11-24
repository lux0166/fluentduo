import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  IconBolt,
  IconFlame,
  IconRefresh,
  IconSparkles,
  IconTargetArrow,
} from '@tabler/icons-react';
import { ApiError, collectPages, listPath, request, useAction, useLoad } from './api';
import { useAiConsent } from './ai-consent';
import { usePageCursor } from './cursor-history';
import type { Enrollment, Input, Output, Plan } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { formatScaleSubtitle } from './rubric-catalog';
import type { PlanGoalOption } from './practice-card-editor';
import { PracticeListeningWorkspace } from './practice-listening';
import { PracticeProgressChart } from './practice-progress-chart';
import { PracticeReadingWorkspace } from './practice-reading';
import { PracticeReviewDeck } from './practice-review-deck';
import { PracticeSpeakingWorkspace } from './practice-speaking';
import { PracticeWritingWorkspace } from './practice-writing';
import { Empty, Field, Heading, LoadState, Notice, PageControls } from './ui';
import './ai-assistant.css';
import './ai-practice.css';

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;
type StudySummaryResponse = Output<'/api/v1/ai-practice/study-summary'>;
type SessionListResponse = Output<'/api/v1/ai-practice/sessions'>;
type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type CreateSessionBody = Input<'/api/v1/ai-practice/sessions'>;
type PracticeFocusTab = 'all' | 'luyen-bai' | 'so-tu' | 'tien-bo';

const STUDY_WEEK_DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

function parseFocusTab(value: string | null): PracticeFocusTab {
  if (value === 'luyen-bai' || value === 'so-tu' || value === 'tien-bo') {
    return value;
  }
  return 'all';
}

type PracticeSkill = CreateSessionBody['skill'];
type PracticeMode = CreateSessionBody['mode'];
type DifficultyBand = NonNullable<CreateSessionBody['difficulty_band']>;
type WritingTaskType = NonNullable<CreateSessionBody['writing_task_type']>;
type SpeakingPartKind = NonNullable<CreateSessionBody['speaking_part_kind']>;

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

const SPEAKING_PART_LABELS: Record<SpeakingPartKind, string> = {
  part1_interview: 'Part 1: Phỏng vấn phản xạ',
  part2_cue_card: 'Part 2: Trình bày theo thẻ gợi ý (Cue Card)',
  part3_discussion: 'Part 3: Thảo luận mở rộng',
  roleplay_scenario: 'Tình huống giao tiếp thực tế',
};

function parseSkillParam(value: string | null): PracticeSkill {
  if (value === 'writing' || value === 'listening' || value === 'speaking') {
    return value;
  }
  return 'reading';
}

function isSessionPending(session: PracticeSession | undefined): boolean {
  if (!session) return false;
  if (session.status === 'queued') return true;
  return session.attempts.some((att) => att.status === 'queued' || att.status === 'running');
}

export const aiPracticeDescription =
  'Luyện nghe, nói, đọc và viết với phản hồi theo thang đánh giá và thẻ ôn tập Leitner.';

export function AiPracticeWorkspace({ enrollment }: { enrollment: Enrollment }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSessionId = searchParams.get('phien') ?? undefined;
  const focusGoalIdParam = searchParams.get('muc-tieu') ?? undefined;
  const sourceErrorIdParam =
    searchParams.get('loi') ?? searchParams.get('loi-buoi-hoc') ?? undefined;
  const sourceTakeawayIdParam = searchParams.get('ghi-nho') ?? undefined;
  const initialSkillParam = searchParams.get('ky-nang');
  const focusTabParam = searchParams.get('muc');
  const dueOnlyParam = searchParams.get('den-han') === '1';

  const [focusTab, setFocusTab] = useState<PracticeFocusTab>(() => parseFocusTab(focusTabParam));

  const [selectedSessionId, setSelectedSessionId] = useState<string | undefined>(initialSessionId);
  const [sessionSnapshot, setSessionSnapshot] = useState<PracticeSession | undefined>();
  const selectedSessionRef = useRef(initialSessionId);
  const snapshotRef = useRef<PracticeSession | undefined>(undefined);
  const activeSession = sessionSnapshot?.id === selectedSessionId ? sessionSnapshot : undefined;
  const [sessionLoadError, setSessionLoadError] = useState('');
  const [sessionRevision, setSessionRevision] = useState(0);
  const [deckRevision, setDeckRevision] = useState(0);

  const [skill, setSkill] = useState<PracticeSkill>(() => parseSkillParam(initialSkillParam));
  const [mode, setMode] = useState<PracticeMode>(() =>
    focusGoalIdParam ? 'goal_rehearsal' : sourceErrorIdParam ? 'error_drill' : 'skill_practice',
  );
  const [difficulty, setDifficulty] = useState<DifficultyBand>('core');
  const [writingTaskType, setWritingTaskType] = useState<WritingTaskType>('general_writing');
  const [speakingPartKind, setSpeakingPartKind] = useState<SpeakingPartKind>('part2_cue_card');
  const [topicHint, setTopicHint] = useState('');
  const [attachedGoalId, setAttachedGoalId] = useState<string | undefined>(focusGoalIdParam);
  const [speakingReplays, setSpeakingReplays] = useState<
    Record<string, Record<number, { url: string; filename: string }>>
  >({});
  const speakingReplayUrlsRef = useRef<string[]>([]);

  const [historySkill, setHistorySkill] = useState<PracticeSkill | ''>('');
  const [historyStatus, setHistoryStatus] = useState<PracticeSession['status'] | ''>('');
  const historyPages = usePageCursor();

  const createAction = useAction();
  const consentAction = useAction();
  const consent = useAiConsent(enrollment.id);
  const consentState = consent.result.state === 'ready' ? consent.result.data : undefined;

  function chooseSession(sessionId: string) {
    selectedSessionRef.current = sessionId;
    setSelectedSessionId(sessionId);
  }

  function retainSnapshot(candidate: PracticeSession) {
    const previous = snapshotRef.current;
    if (previous?.id === candidate.id && previous.version > candidate.version) return previous;
    snapshotRef.current = candidate;
    setSessionSnapshot(candidate);
    return candidate;
  }

  useEffect(() => {
    return () => {
      for (const url of speakingReplayUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      speakingReplayUrlsRef.current = [];
    };
  }, []);

  function handleSpeakingAudioSaved(
    sessionId: string,
    attemptNumber: number,
    audio: { url: string; filename: string },
  ) {
    speakingReplayUrlsRef.current.push(audio.url);
    setSpeakingReplays((prev) => {
      const existing = prev[sessionId]?.[attemptNumber];
      if (existing && existing.url !== audio.url) {
        URL.revokeObjectURL(existing.url);
        speakingReplayUrlsRef.current = speakingReplayUrlsRef.current.filter(
          (item) => item !== existing.url,
        );
      }
      return {
        ...prev,
        [sessionId]: {
          ...(prev[sessionId] ?? {}),
          [attemptNumber]: audio,
        },
      };
    });
  }

  useEffect(() => {
    setAttachedGoalId(focusGoalIdParam);
    if (focusGoalIdParam) {
      setMode('goal_rehearsal');
    } else if (sourceErrorIdParam) {
      setMode('error_drill');
    }
    if (initialSkillParam) {
      setSkill(parseSkillParam(initialSkillParam));
    }
  }, [focusGoalIdParam, sourceErrorIdParam, initialSkillParam]);

  useEffect(() => {
    setFocusTab(parseFocusTab(focusTabParam));
  }, [focusTabParam]);

  function selectFocusTab(nextTab: PracticeFocusTab) {
    setFocusTab(nextTab);
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'all') {
      next.delete('muc');
    } else {
      next.set('muc', nextTab);
    }
    setSearchParams(next, { replace: true });
  }

  useEffect(() => {
    if (initialSessionId && initialSessionId !== selectedSessionId) {
      chooseSession(initialSessionId);
    }
  }, [initialSessionId]);

  const recommendations = useLoad(
    `ai-practice:${enrollment.id}`,
    async (signal) => {
      const recs = await request<RecommendationsResponse>(
        '/ai-practice/recommendations?enrollment_id=' + encodeURIComponent(enrollment.id),
        { signal },
      );
      return { recs };
    },
    { retainOnReload: true },
  );
  const { result } = recommendations;
  const summaryLoad = useLoad(
    `ai-practice-summary:${enrollment.id}`,
    async (signal) => {
      try {
        return await request<StudySummaryResponse>(
          '/ai-practice/study-summary?enrollment_id=' + encodeURIComponent(enrollment.id),
          { signal },
        );
      } catch (caught) {
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 403)) {
          return null;
        }
        throw caught;
      }
    },
    { retainOnReload: true },
  );
  const plansLoad = useLoad(`ai-practice-plans:${enrollment.id}`, async (signal) => {
    try {
      return await collectPages<Plan>(
        `/enrollments/${encodeURIComponent(enrollment.id)}/learning-plans`,
        { status: 'published' },
        signal,
      );
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 403)) {
        return [];
      }
      throw caught;
    }
  });
  const planGoals: PlanGoalOption[] =
    plansLoad.result.state === 'ready'
      ? plansLoad.result.data.flatMap((plan) =>
          plan.items.map((item) => ({
            id: item.id,
            sequence_no: item.sequence_no,
            skill: item.skill,
            objective: item.objective,
          })),
        )
      : [];
  const historyPath = listPath('/ai-practice/sessions', {
    enrollment_id: enrollment.id,
    limit: '10',
    skill: historySkill || undefined,
    status: historyStatus || undefined,
    cursor: historyPages.cursor,
  });
  const history = useLoad(historyPath, (signal) =>
    request<SessionListResponse>(historyPath, { signal }),
  );
  const nextSessionCursor =
    history.result.state === 'ready' ? history.result.data.next_cursor : null;
  function reload() {
    recommendations.reload();
    history.reload();
    summaryLoad.reload();
    plansLoad.reload();
  }
  function handleLearningMutated() {
    recommendations.reload();
    summaryLoad.reload();
  }
  function handleCardSaved() {
    setDeckRevision((revision) => revision + 1);
    handleLearningMutated();
  }

  const reloadOverview = useEffectEvent(reload);

  const resolvedRubricVersion =
    result.state === 'ready' ? result.data.recs.resolved_rubric.version : '';

  useEffect(() => {
    if (result.state !== 'ready') return;
    const access = result.data.recs.practice_access;
    if (access === 'diagnostic_warmup') {
      setMode('diagnostic_warmup');
    } else if (access === 'full' && mode === 'diagnostic_warmup') {
      setMode(
        attachedGoalId ? 'goal_rehearsal' : sourceErrorIdParam ? 'error_drill' : 'skill_practice',
      );
    }
  }, [
    result.state === 'ready' ? result.data.recs.practice_access : '',
    attachedGoalId,
    sourceErrorIdParam,
  ]);

  useEffect(() => {
    if (!resolvedRubricVersion) return;
    if (resolvedRubricVersion === 'ielts-academic-v1') {
      setWritingTaskType((prev) => (prev === 'general_writing' ? 'ielts_writing_task2' : prev));
      setSpeakingPartKind((prev) => (prev === 'roleplay_scenario' ? 'part2_cue_card' : prev));
    } else if (resolvedRubricVersion === 'general-comm-v1') {
      setWritingTaskType('general_writing');
      setSpeakingPartKind((prev) => (prev === 'part2_cue_card' ? 'roleplay_scenario' : prev));
    }
  }, [resolvedRubricVersion]);

  useEffect(() => {
    if (history.result.state !== 'ready') return;
    if (!selectedSessionId && history.result.data.items.length > 0 && !activeSession) {
      const first = history.result.data.items[0];
      if (first) {
        chooseSession(first.id);
        retainSnapshot(first);
      }
    } else if (selectedSessionId && !activeSession) {
      const matched = history.result.data.items.find((item) => item.id === selectedSessionId);
      if (matched) {
        retainSnapshot(matched);
      }
    }
  }, [history.result.state === 'ready' ? history.result.data.items : null, selectedSessionId]);

  useEffect(() => {
    if (!selectedSessionId) return;
    const path = `/ai-practice/sessions/${encodeURIComponent(selectedSessionId)}`;
    const controller = new AbortController();
    let timer: number | undefined;
    let retryDelay = 500;
    setSessionLoadError('');

    async function readSession() {
      try {
        const fresh = await request<PracticeSession>(path, { signal: controller.signal });
        if (controller.signal.aborted || selectedSessionRef.current !== selectedSessionId) return;
        const previous = snapshotRef.current;
        const wasPending = previous?.id === selectedSessionId && isSessionPending(previous);
        const retained = retainSnapshot(fresh);
        setSessionLoadError('');
        retryDelay = 500;
        if (isSessionPending(retained)) timer = window.setTimeout(readSession, 500);
        else if (wasPending) {
          reloadOverview();
          setDeckRevision((revision) => revision + 1);
        }
      } catch (caught) {
        if (controller.signal.aborted || selectedSessionRef.current !== selectedSessionId) return;
        setSessionLoadError(errorMessage(caught));
        if (!(caught instanceof ApiError) || caught.status === 429 || caught.status >= 500) {
          timer = window.setTimeout(readSession, retryDelay);
          retryDelay = Math.min(retryDelay * 2, 5_000);
        }
      }
    }

    void readSession();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [selectedSessionId, sessionRevision]);

  function selectSession(session: PracticeSession) {
    chooseSession(session.id);
    if (snapshotRef.current?.id !== session.id) retainSnapshot(session);
    setSessionRevision((revision) => revision + 1);
    const next = new URLSearchParams(searchParams);
    next.set('phien', session.id);
    setSearchParams(next, { replace: true });
  }

  function handleSessionUpdated(nextSession: PracticeSession) {
    if (selectedSessionRef.current !== nextSession.id) return;
    if (isSessionPending(retainSnapshot(nextSession))) {
      setSessionRevision((revision) => revision + 1);
    } else {
      reload();
      setDeckRevision((revision) => revision + 1);
    }
  }

  function toggleConsent(nextAllowed: boolean, currentVersion: number) {
    void consentAction.run(
      async () => {
        await consentAction.send(
          `/enrollments/${encodeURIComponent(enrollment.id)}/ai-consent`,
          {
            method: 'PUT',
            body: { allowed: nextAllowed, version: currentVersion },
          },
          true,
        );
        consent.reload();
        reload();
      },
      (caught) => {
        if (errorCode(caught) === 'VERSION_CONFLICT') {
          consent.reload();
          reload();
        }
        return errorMessage(caught);
      },
    );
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
      ...(skill === 'speaking' ? { speaking_part_kind: speakingPartKind } : {}),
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

  let creationBlock: string | undefined;
  if (result.state === 'ready') {
    const { practice_access, ai_enabled, daily_limit, daily_used } = result.data.recs;
    if (practice_access === 'closed') {
      creationBlock =
        enrollment.status === 'paused'
          ? 'Hồ sơ đang tạm dừng. Bạn vẫn có thể xem bài đã làm và ôn thẻ.'
          : 'Hồ sơ đã kết thúc. Bạn vẫn có thể xem bài đã làm và ôn thẻ.';
    } else if (!ai_enabled) {
      creationBlock =
        'Hiện chưa thể tạo bài tự luyện AI mới. Bạn vẫn có thể xem bài đã làm và ôn thẻ.';
    } else if (daily_used >= daily_limit) {
      creationBlock =
        'Bạn đã dùng hết lượt tạo bài hôm nay. Bạn vẫn có thể xem bài đã làm và ôn thẻ.';
    }
  }
  const creationUnavailable = Boolean(creationBlock);
  const showReviewLinks =
    result.state === 'ready' && (creationUnavailable || !consentState?.allowed);

  const showPracticeSection = focusTab === 'all' || focusTab === 'luyen-bai';
  const showDeckSection = focusTab === 'all' || focusTab === 'so-tu';
  const showProgressSection = focusTab === 'all' || focusTab === 'tien-bo';
  const summaryData = summaryLoad.result.state === 'ready' ? summaryLoad.result.data : null;

  return (
    <div className="practice-shell">
      <Heading
        title="Tự luyện AI"
        description={aiPracticeDescription}
        aside={
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              reload();
              consent.reload();
              setSessionRevision((revision) => revision + 1);
            }}
          >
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
      </div>

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {creationBlock && (
            <p className="practice-disclaimer" role="status">
              {creationBlock}
            </p>
          )}
          {showReviewLinks && (
            <nav className="form-actions" aria-label="Xem lại bài tự luyện">
              <a
                href="#practice-review-deck"
                className="button primary"
                onClick={() => selectFocusTab('all')}
              >
                Ôn thẻ
              </a>
              <a
                href="#practice-history"
                className="button secondary"
                onClick={() => selectFocusTab('all')}
              >
                Lịch sử tự luyện
              </a>
            </nav>
          )}

          {consentState ? (
            <section
              className="practice-disclaimer"
              aria-label="Quyền riêng tư và đồng thuận AI"
              data-testid="ai-consent-card"
            >
              <div>
                <strong>
                  {consentState.allowed
                    ? 'Quyền đồng thuận AI: Đang bật'
                    : 'Quyền đồng thuận AI: Đang tắt'}
                </strong>
                <span>
                  {consentState.allowed
                    ? 'AI hỗ trợ bài tự luyện và gợi ý giảng dạy cho giáo viên trên hồ sơ này. Thông tin nhận dạng cá nhân được ẩn.'
                    : creationUnavailable
                      ? 'Bạn có thể xem bài đã làm và ôn thẻ mà không cần bật quyền dùng AI.'
                      : 'Bật quyền dùng AI để tạo bài mới và cho phép gợi ý giảng dạy cho giáo viên.'}
                </span>
                {consentAction.error && <Notice error>{consentAction.error}</Notice>}
              </div>
              <button
                type="button"
                className={
                  consentState.allowed || creationUnavailable
                    ? 'button secondary'
                    : 'button primary'
                }
                data-testid="ai-consent-toggle-btn"
                disabled={!consentState.can_update || consentAction.busy}
                onClick={() => toggleConsent(!consentState.allowed, consentState.version)}
              >
                {consentAction.busy
                  ? 'Đang cập nhật…'
                  : consentState.allowed
                    ? 'Tắt đồng thuận AI'
                    : 'Bật lại đồng thuận AI'}
              </button>
            </section>
          ) : (
            <LoadState
              {...(consent.result.state === 'error' && {
                message: 'Chưa tải được quyền đồng thuận AI.',
                retry: consent.reload,
              })}
            />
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

          <div className="practice-stats-strip">
            <div className="practice-stat-card">
              <span className="practice-stat-label">Lượt tạo hôm nay</span>
              <span className="practice-stat-value">
                {result.data.recs.daily_used} / {result.data.recs.daily_limit}
              </span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Thang đánh giá áp dụng</span>
              <span className="practice-stat-value">
                {formatScaleSubtitle(result.data.recs.resolved_rubric)}
              </span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Thẻ ôn tập đến hạn</span>
              <span className="practice-stat-value">{result.data.recs.due_review_count} thẻ</span>
            </div>
            <div className="practice-stat-card">
              <span className="practice-stat-label">Chế độ Nghe &amp; Nói</span>
              <span className="practice-stat-value">
                {result.data.recs.audio_mode === 'browser_only'
                  ? 'Trình duyệt (3/4 tiêu chí Nói)'
                  : 'Âm thanh máy chủ (4/4 tiêu chí)'}
              </span>
            </div>
          </div>

          {summaryData && (
            <div className="study-loop-wrap" data-testid="practice-study-summary">
              <div className="study-loop-strip">
                <div className="study-loop-metric">
                  <span className="study-loop-metric-label">
                    <IconFlame size={16} aria-hidden="true" />
                    <span>Chuỗi học tập</span>
                  </span>
                  <strong>
                    {summaryData.streak.current_streak_days} ngày liên tiếp
                    {summaryData.streak.studied_today
                      ? ' · Hôm nay đã học'
                      : summaryData.streak.current_streak_days > 0
                        ? ' · Ôn hôm nay để giữ chuỗi'
                        : ''}
                  </strong>
                </div>

                <div className="study-loop-metric">
                  <span className="study-loop-metric-label">
                    <IconTargetArrow size={16} aria-hidden="true" />
                    <span>
                      Mục tiêu tuần: {summaryData.weekly_goal.active_days}/
                      {summaryData.weekly_goal.target_days} ngày
                      {summaryData.weekly_goal.goal_met ? ' (Đã đạt)' : ''}
                    </span>
                  </span>
                  <div className="weekly-dots" aria-label="Tiến độ học từ Thứ Hai đến Chủ Nhật">
                    {summaryData.weekly_goal.days.map((day, idx) => (
                      <span
                        key={day.date}
                        className={
                          'weekly-dot' +
                          (day.active ? ' active' : '') +
                          (day.is_today ? ' today' : '') +
                          (day.is_future ? ' future' : '')
                        }
                        title={`${STUDY_WEEK_DAY_LABELS[idx] ?? ''} (${day.date}): ${day.activity_count} hoạt động`}
                      >
                        {STUDY_WEEK_DAY_LABELS[idx]}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              {summaryData.roadmap.focus_goal && (
                <div className="study-roadmap-focus">
                  <div className="study-roadmap-head">
                    <span className="pill">
                      Trọng tâm {skillNames[summaryData.roadmap.focus_goal.skill]}
                    </span>
                    <span className="muted">
                      {summaryData.roadmap.completed_goals}/{summaryData.roadmap.total_goals} mục
                      tiêu lộ trình ({summaryData.roadmap.completion_percent}%)
                    </span>
                  </div>
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    {summaryData.roadmap.focus_goal.objective}
                  </p>
                </div>
              )}
            </div>
          )}

          <nav className="practice-focus-tabs" aria-label="Chọn khu vực tự luyện">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'luyen-bai', label: 'Luyện bài' },
                { id: 'so-tu', label: 'Sổ từ' },
                { id: 'tien-bo', label: 'Tiến bộ' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={'button ' + (focusTab === tab.id ? 'primary' : 'secondary')}
                aria-pressed={focusTab === tab.id}
                onClick={() => selectFocusTab(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.id === 'so-tu' && result.data.recs.due_review_count > 0 && (
                  <span className="tab-count" aria-hidden="true">
                    {result.data.recs.due_review_count}
                  </span>
                )}
              </button>
            ))}
          </nav>

          {showPracticeSection && (
            <>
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

              <section
                className="panel"
                hidden={creationUnavailable}
                aria-label="Gợi ý bài tự luyện"
              >
                <div className="panel-heading">
                  <h2>Bài luyện tập gợi ý</h2>
                  <span className={'ai-mode-pill ' + result.data.recs.execution_mode}>
                    {result.data.recs.execution_mode === 'live'
                      ? 'AI trực tiếp'
                      : result.data.recs.execution_mode === 'fixture'
                        ? 'AI mô phỏng'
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
                            !consentState?.allowed ||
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
                              ...(rec.speaking_part_kind
                                ? { speaking_part_kind: rec.speaking_part_kind }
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

              <section
                className="panel"
                hidden={creationUnavailable}
                aria-label="Tự chọn cấu hình phiên luyện tập"
              >
                <div className="panel-heading">
                  <h2>Tạo bài tự luyện</h2>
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
                      <option value="listening">Nghe (Listening)</option>
                      <option value="speaking">Nói (Speaking)</option>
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
                        onChange={(event) =>
                          setWritingTaskType(event.target.value as WritingTaskType)
                        }
                      >
                        {result.data.recs.resolved_rubric.version === 'ielts-academic-v1' ? (
                          <>
                            <option value="ielts_writing_task1">
                              {WRITING_TASK_LABELS.ielts_writing_task1}
                            </option>
                            <option value="ielts_writing_task2">
                              {WRITING_TASK_LABELS.ielts_writing_task2}
                            </option>
                          </>
                        ) : (
                          <option value="general_writing">
                            {WRITING_TASK_LABELS.general_writing}
                          </option>
                        )}
                      </select>
                    </Field>
                  )}

                  {skill === 'speaking' && (
                    <Field id={`practice-speaking-part-${enrollment.id}`} label="Dạng bài Nói">
                      <select
                        id={`practice-speaking-part-${enrollment.id}`}
                        value={speakingPartKind}
                        onChange={(event) =>
                          setSpeakingPartKind(event.target.value as SpeakingPartKind)
                        }
                      >
                        <option value="part1_interview">
                          {SPEAKING_PART_LABELS.part1_interview}
                        </option>
                        <option value="part2_cue_card">
                          {SPEAKING_PART_LABELS.part2_cue_card}
                        </option>
                        <option value="part3_discussion">
                          {SPEAKING_PART_LABELS.part3_discussion}
                        </option>
                        <option value="roleplay_scenario">
                          {SPEAKING_PART_LABELS.roleplay_scenario}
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
                        !consentState?.allowed ||
                        result.data.recs.practice_access === 'closed' ||
                        createAction.busy
                      }
                    >
                      <IconSparkles size={18} aria-hidden="true" />
                      <span>
                        {createAction.busy ? 'Đang tạo phiên…' : 'Tạo phiên luyện tập mới'}
                      </span>
                    </button>
                  </div>
                </form>
              </section>

              <section className="panel" aria-label="Không gian làm bài tự luyện">
                <div className="panel-heading">
                  <h2>
                    {activeSession
                      ? `${skillNames[activeSession.skill]} · ${activeSession.topic_title}`
                      : 'Chưa chọn bài tự luyện'}
                  </h2>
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

                {!activeSession && showReviewLinks && history.result.state !== 'ready' ? (
                  <LoadState
                    {...(history.result.state === 'error' && {
                      message: 'Chưa tải được lịch sử tự luyện.',
                      retry: history.reload,
                    })}
                  />
                ) : !activeSession ? (
                  <Empty>
                    {showReviewLinks
                      ? history.result.state === 'ready' && history.result.data.items.length > 0
                        ? 'Chọn một bài trong lịch sử để mở lại.'
                        : 'Chưa có bài tự luyện để mở.'
                      : 'Chọn bài gợi ý hoặc tạo bài mới để bắt đầu.'}
                  </Empty>
                ) : activeSession.status === 'queued' ? (
                  <Notice>Hệ thống đang chuẩn bị nội dung bài tập cho phiên này…</Notice>
                ) : activeSession.status === 'failed' ? (
                  <Notice error>
                    Không thể khởi tạo phiên này
                    {activeSession.error_code ? ` (${activeSession.error_code})` : ''}. Vui lòng thử
                    tạo lại phiên khác.
                  </Notice>
                ) : activeSession.status === 'expired' ? (
                  <Notice>
                    Phiên tự luyện này đã hết hạn (sau 7 ngày không hoàn tất). Hãy chọn một bài gợi
                    ý hoặc tạo phiên mới để tiếp tục.
                  </Notice>
                ) : activeSession.skill === 'listening' ? (
                  <PracticeListeningWorkspace
                    key={activeSession.id}
                    session={activeSession}
                    audioMode={result.data.recs.audio_mode}
                    onSessionUpdated={handleSessionUpdated}
                  />
                ) : activeSession.skill === 'speaking' ? (
                  <PracticeSpeakingWorkspace
                    key={activeSession.id}
                    session={activeSession}
                    audioMode={result.data.recs.audio_mode}
                    supportedAudioMimes={result.data.recs.supported_audio_mimes}
                    attemptAudioReplays={speakingReplays[activeSession.id] ?? {}}
                    onAttemptAudioSaved={handleSpeakingAudioSaved}
                    onSessionUpdated={handleSessionUpdated}
                  />
                ) : activeSession.skill === 'reading' ? (
                  <PracticeReadingWorkspace
                    session={activeSession}
                    onSessionUpdated={handleSessionUpdated}
                    canSaveVocab={enrollment.status === 'active'}
                    onCardSaved={handleCardSaved}
                  />
                ) : (
                  <PracticeWritingWorkspace
                    session={activeSession}
                    onSessionUpdated={handleSessionUpdated}
                  />
                )}
              </section>
            </>
          )}

          {showDeckSection && (
            <PracticeReviewDeck
              key={`${enrollment.id}:${deckRevision}`}
              enrollmentId={enrollment.id}
              initialDueOnly={dueOnlyParam}
              initialGoalId={focusGoalIdParam ?? ''}
              planGoals={planGoals}
              canMutate={enrollment.status === 'active'}
              onReviewed={handleLearningMutated}
            />
          )}

          {showProgressSection && (
            <>
              {summaryData ? (
                <PracticeProgressChart skills={summaryData.skill_progress} />
              ) : summaryLoad.result.state === 'error' ? (
                <section
                  className="panel practice-jump-target"
                  id="practice-progress"
                  tabIndex={-1}
                  aria-label="Tiến bộ tự luyện 4 kỹ năng"
                >
                  <div className="panel-heading">
                    <h2>Tiến bộ 4 kỹ năng</h2>
                  </div>
                  <LoadState message={summaryLoad.result.message} retry={summaryLoad.reload} />
                </section>
              ) : null}

              <section
                className="panel practice-jump-target"
                id="practice-history"
                tabIndex={-1}
                aria-label="Lịch sử phiên tự luyện"
              >
                <div className="panel-heading">
                  <h2>Lịch sử tự luyện</h2>
                </div>

                <div className="form-grid">
                  <Field id="practice-history-skill" label="Kỹ năng của phiên">
                    <select
                      id="practice-history-skill"
                      value={historySkill}
                      onChange={(event) => {
                        setHistorySkill(event.target.value as PracticeSkill | '');
                        historyPages.reset();
                      }}
                    >
                      <option value="">Tất cả kỹ năng</option>
                      {assessmentSkills.map((value) => (
                        <option key={value} value={value}>
                          {skillNames[value]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field id="practice-history-status" label="Trạng thái phiên">
                    <select
                      id="practice-history-status"
                      value={historyStatus}
                      onChange={(event) => {
                        setHistoryStatus(event.target.value as PracticeSession['status'] | '');
                        historyPages.reset();
                      }}
                    >
                      <option value="">Tất cả trạng thái</option>
                      {Object.entries(SESSION_STATUS_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                {history.result.state !== 'ready' ? (
                  <LoadState
                    {...(history.result.state === 'error' && {
                      message: history.result.message,
                      retry: history.reload,
                    })}
                  />
                ) : history.result.data.items.length === 0 ? (
                  <Empty>
                    {historySkill || historyStatus
                      ? 'Không có phiên khớp với bộ lọc.'
                      : 'Bạn chưa có phiên tự luyện AI nào cho hồ sơ này.'}
                  </Empty>
                ) : (
                  <div className="practice-history-list">
                    {history.result.data.items.map((item) => (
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
                            {item.attempts.length} lượt đã làm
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
                <PageControls
                  label="Trang lịch sử tự luyện"
                  previous={historyPages.previous}
                  next={nextSessionCursor ? () => historyPages.next(nextSessionCursor) : undefined}
                />
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
