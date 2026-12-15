import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  IconAdjustmentsHorizontal,
  IconBolt,
  IconFlame,
  IconMessageChatbot,
  IconRefresh,
  IconSettings,
  IconTargetArrow,
} from '@tabler/icons-react';
import { ApiError, collectPages, listPath, request, useAction, useLoad } from './api';
import { useAiConsent } from './ai-consent';
import { usePageCursor } from './cursor-history';
import type { Enrollment, Input, Output, Plan } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import { errorCode, errorMessage } from './copy';
import { fullDay, timeLabel } from './dates';
import { LEARNER_SKILL_META, renderSkillIcon } from './learner-skill-meta';
import { formatScaleSubtitle } from './rubric-catalog';
import type { PlanGoalOption } from './practice-card-editor';
import { PracticeProgressChart } from './practice-progress-chart';
import { PracticeReviewDeck } from './practice-review-deck';
import { Empty, Field, LoadState, Notice, PageControls } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { parsePracticeDeepLinks } from './practice-conversation-utils';
import { cn } from '@/lib/utils';
import './ai-assistant.css';
import './ai-practice.css';

const PracticeListeningWorkspace = lazy(() =>
  import('./practice-listening').then((m) => ({ default: m.PracticeListeningWorkspace })),
);
const PracticeReadingWorkspace = lazy(() =>
  import('./practice-reading').then((m) => ({ default: m.PracticeReadingWorkspace })),
);
const PracticeSpeakingWorkspace = lazy(() =>
  import('./practice-speaking').then((m) => ({ default: m.PracticeSpeakingWorkspace })),
);
const PracticeWritingWorkspace = lazy(() =>
  import('./practice-writing').then((m) => ({ default: m.PracticeWritingWorkspace })),
);
const PracticeConversationWorkspace = lazy(() =>
  import('./practice-conversation').then((m) => ({
    default: m.PracticeConversationWorkspace,
  })),
);
const SentenceDrillStudio = lazy(() =>
  import('./sentence-drill-studio').then((m) => ({
    default: m.SentenceDrillStudio,
  })),
);
const PhraseStudio = lazy(() =>
  import('./phrase-studio').then((m) => ({
    default: m.PhraseStudio,
  })),
);
const VideoShadowingStudio = lazy(() =>
  import('./video-shadowing-studio').then((m) => ({
    default: m.VideoShadowingStudio,
  })),
);

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;
type StudySummaryResponse = Output<'/api/v1/ai-practice/study-summary'>;
type SessionListResponse = Output<'/api/v1/ai-practice/sessions'>;
type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type CreateSessionBody = Input<'/api/v1/ai-practice/sessions'>;
type PracticeFocusTab = 'all' | 'luyen-bai' | 'so-tu' | 'tien-bo';

const STUDY_WEEK_DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;
const PRACTICE_SKILLS: readonly PracticeSkill[] = ['listening', 'speaking', 'reading', 'writing'];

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

export const aiPracticeDescription = 'Tự luyện Nghe, Nói, Đọc, Viết cùng AI.';

export function AiPracticeWorkspace({ enrollment }: { enrollment: Enrollment }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSessionId = searchParams.get('phien') ?? undefined;
  const focusGoalIdParam = searchParams.get('muc-tieu') ?? undefined;
  const sourceErrorIdParam =
    searchParams.get('loi') ?? searchParams.get('loi-buoi-hoc') ?? undefined;
  const sourceTakeawayIdParam = searchParams.get('ghi-nho') ?? undefined;
  const initialSkillParam = searchParams.get('ky-nang');
  const deepLinks = parsePracticeDeepLinks(searchParams);
  const sentenceDrillDeepLink =
    searchParams.get('che-do') === 'luyen-cau' || searchParams.get('muc') === 'luyen-cau';
  const phraseStudioDeepLink =
    searchParams.get('che-do') === 'cum-tu' || searchParams.get('muc') === 'cum-tu';
  const videoDrillDeepLink =
    searchParams.get('che-do') === 'video' || searchParams.get('muc') === 'video';
  const initialPhraseModuleKey = searchParams.get('module') ?? undefined;
  const initialVideoClipKey = searchParams.get('clip') ?? undefined;
  const [workspaceTab, setWorkspaceTab] = useState<
    'practice' | 'sentence-drills' | 'phrases' | 'video-drills' | 'conversation'
  >(
    phraseStudioDeepLink
      ? 'phrases'
      : videoDrillDeepLink
        ? 'video-drills'
        : sentenceDrillDeepLink
          ? 'sentence-drills'
          : deepLinks.activeTab,
  );
  const focusTabParam = searchParams.get('muc');
  const effectiveFocusParam = focusTabParam ?? (deepLinks.focusReviewDeck ? 'so-tu' : null);
  const dueOnlyParam = searchParams.get('den-han') === '1';

  const [focusTab, setFocusTab] = useState<PracticeFocusTab>(() =>
    parseFocusTab(effectiveFocusParam),
  );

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
  const [topicHint, setTopicHint] = useState(deepLinks.topicHint);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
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
    if (phraseStudioDeepLink) {
      setWorkspaceTab('phrases');
    } else if (videoDrillDeepLink) {
      setWorkspaceTab('video-drills');
    } else if (sentenceDrillDeepLink) {
      setWorkspaceTab('sentence-drills');
    } else if (deepLinks.activeTab === 'conversation') {
      setWorkspaceTab('conversation');
    }
    if (deepLinks.topicHint) {
      setTopicHint(deepLinks.topicHint);
    }
    if (deepLinks.focusReviewDeck) {
      window.setTimeout(() => {
        document.getElementById('practice-review-deck')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    }
  }, [
    phraseStudioDeepLink,
    videoDrillDeepLink,
    sentenceDrillDeepLink,
    deepLinks.activeTab,
    deepLinks.topicHint,
    deepLinks.focusReviewDeck,
  ]);

  useEffect(() => {
    setFocusTab(parseFocusTab(effectiveFocusParam));
  }, [effectiveFocusParam]);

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

  function selectSkill(nextSkill: PracticeSkill) {
    setSkill(nextSkill);
    const next = new URLSearchParams(searchParams);
    next.set('ky-nang', nextSkill);
    if (nextSkill !== skill) {
      selectedSessionRef.current = undefined;
      setSelectedSessionId(undefined);
      snapshotRef.current = undefined;
      setSessionSnapshot(undefined);
      setSessionLoadError('');
      next.delete('phien');
    }
    setSearchParams(next, { replace: true });
  }

  const prevInitialSessionIdRef = useRef(initialSessionId);

  useEffect(() => {
    const prevInitialSessionId = prevInitialSessionIdRef.current;
    prevInitialSessionIdRef.current = initialSessionId;

    if (initialSessionId && initialSessionId !== selectedSessionId) {
      chooseSession(initialSessionId);
      return;
    }

    if (
      (prevInitialSessionId && !initialSessionId) ||
      (activeSession &&
        initialSkillParam &&
        activeSession.skill !== parseSkillParam(initialSkillParam))
    ) {
      selectedSessionRef.current = undefined;
      setSelectedSessionId(undefined);
      snapshotRef.current = undefined;
      setSessionSnapshot(undefined);
      setSessionLoadError('');
    }
  }, [initialSessionId, initialSkillParam, activeSession, selectedSessionId]);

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
      const requestedSkill = initialSkillParam ? parseSkillParam(initialSkillParam) : null;
      const first = requestedSkill
        ? history.result.data.items.find((item) => item.skill === requestedSkill)
        : history.result.data.items[0];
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
  }, [
    history.result.state === 'ready' ? history.result.data.items : null,
    initialSkillParam,
    selectedSessionId,
  ]);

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
    setSkill(session.skill);
    setSessionRevision((revision) => revision + 1);
    const next = new URLSearchParams(searchParams);
    next.set('phien', session.id);
    next.set('ky-nang', session.skill);
    if (!showPracticeSection) {
      setFocusTab('luyen-bai');
      next.set('muc', 'luyen-bai');
    }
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
  const skillRecommendations =
    result.state === 'ready'
      ? result.data.recs.recommendations.filter((rec) => rec.skill === skill)
      : [];
  const skillWeakest =
    result.state === 'ready'
      ? result.data.recs.weakest_skills.filter((item) => item.skill === skill)
      : [];
  const hasRecommendationsSection =
    result.state === 'ready' &&
    !creationUnavailable &&
    (skillRecommendations.length > 0 ||
      (result.data.recs.practice_access !== 'diagnostic_warmup' && skillWeakest.length > 0));
  const advancedOpen =
    showAdvancedOptions ||
    Boolean(attachedGoalId) ||
    (result.state === 'ready' && result.data.recs.practice_access === 'diagnostic_warmup');

  const showPracticeSection = focusTab === 'all' || focusTab === 'luyen-bai';
  const showDeckSection = focusTab === 'so-tu';
  const showProgressSection = focusTab === 'all' || focusTab === 'tien-bo';
  const summaryData = summaryLoad.result.state === 'ready' ? summaryLoad.result.data : null;

  return (
    <div className="flex flex-col gap-5 practice-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          Tự luyện AI
        </h1>
        {result.state === 'ready' && (
          <div className="flex items-center gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="rounded-full"
                  aria-label="Cài đặt Tự luyện AI"
                  title="Cài đặt Tự luyện AI"
                  data-testid="ai-practice-settings-btn"
                >
                  <IconSettings aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                workspaceShell="learner"
                align="end"
                sideOffset={8}
                className="w-80 max-w-[92vw] p-4"
              >
                <div className="flex flex-col gap-3.5 text-sm">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                    <strong className="text-sm font-semibold text-foreground">
                      Cài đặt Tự luyện AI
                    </strong>
                    <Link
                      to="/student/ho-so"
                      className="inline-flex min-h-11 items-center text-xs font-semibold text-primary hover:underline"
                    >
                      Cài đặt tài khoản
                    </Link>
                  </div>

                  {consentState ? (
                    <section
                      className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/35 p-3"
                      aria-label="Quyền riêng tư và đồng thuận AI"
                      data-testid="ai-consent-card"
                    >
                      <strong className="text-xs font-semibold text-foreground">
                        {consentState.allowed
                          ? 'Quyền đồng thuận AI: Đang bật'
                          : 'Quyền đồng thuận AI: Đang tắt'}
                      </strong>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        {consentState.allowed
                          ? 'AI hỗ trợ tạo bài tự luyện và gợi ý giảng dạy (dữ liệu định danh được ẩn).'
                          : 'Bật quyền dùng AI để tạo bài mới và gợi ý theo mục tiêu.'}
                      </span>
                      {consentAction.error && <Notice error>{consentAction.error}</Notice>}
                      <Button
                        type="button"
                        variant={
                          consentState.allowed || creationUnavailable ? 'outline' : 'default'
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
                      </Button>
                    </section>
                  ) : (
                    <LoadState
                      {...(consent.result.state === 'error' && {
                        message: 'Chưa tải được quyền đồng thuận AI.',
                        retry: consent.reload,
                      })}
                    />
                  )}

                  <dl className="grid grid-cols-1 gap-2 border-t border-border pt-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Lượt tạo hôm nay</dt>
                      <dd className="font-semibold text-foreground tabular-nums">
                        {result.data.recs.daily_used} / {result.data.recs.daily_limit}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Thang đánh giá</dt>
                      <dd className="text-right font-semibold text-foreground">
                        {formatScaleSubtitle(result.data.recs.resolved_rubric)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">Chế độ Nghe &amp; Nói</dt>
                      <dd className="text-right font-semibold text-foreground">
                        {result.data.recs.audio_mode === 'browser_only'
                          ? 'Trình duyệt (3/4 tiêu chí Nói)'
                          : 'Âm thanh máy chủ (4/4 tiêu chí)'}
                      </dd>
                    </div>
                  </dl>

                  <p className="border-t border-border pt-2.5 text-xs leading-relaxed text-muted-foreground">
                    Kết quả AI chỉ dùng để tự luyện bổ sung; đánh giá và lộ trình chính thức luôn do
                    giáo viên công bố.
                  </p>
                </div>
              </PopoverContent>
            </Popover>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="rounded-full"
              aria-label="Làm mới"
              title="Làm mới"
              onClick={() => {
                reload();
                consent.reload();
                setSessionRevision((revision) => revision + 1);
              }}
            >
              <IconRefresh aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {creationBlock && (
            <div
              className="rounded-2xl border border-status-warning-border bg-status-warning-bg/70 px-4 py-3 text-sm font-medium text-status-warning-fg"
              role="status"
            >
              {creationBlock}
            </div>
          )}

          {consentState && !consentState.allowed && !creationUnavailable && (
            <div className="flex flex-col gap-2">
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-warning-border bg-status-warning-bg/70 px-4 py-2.5 text-sm text-status-warning-fg"
                role="status"
                data-testid="ai-consent-off-banner"
              >
                <span>
                  Quyền đồng thuận AI đang tắt. Bạn vẫn ôn thẻ bình thường, hoặc bật lại AI để tạo
                  bài mới.
                </span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!consentState.can_update || consentAction.busy}
                  onClick={() => toggleConsent(true, consentState.version)}
                >
                  {consentAction.busy ? 'Đang cập nhật…' : 'Bật lại đồng thuận AI'}
                </Button>
              </div>
              {consentAction.error && <Notice error>{consentAction.error}</Notice>}
            </div>
          )}

          {showReviewLinks && (
            <nav className="flex flex-wrap gap-2" aria-label="Xem lại bài tự luyện">
              <Button asChild>
                <Link to={'/student/on-tap?ho-so=' + encodeURIComponent(enrollment.id)}>
                  Ôn thẻ
                </Link>
              </Button>
              <Button asChild variant="outline">
                <a href="#practice-history" onClick={() => selectFocusTab('all')}>
                  Lịch sử tự luyện
                </a>
              </Button>
            </nav>
          )}

          {result.data.recs.practice_access === 'diagnostic_warmup' && (
            <section
              className="rounded-2xl border border-status-warning-border bg-status-warning-bg/70 px-4 py-3 text-sm text-status-warning-fg"
              role="status"
              data-testid="practice-warmup-banner"
            >
              <strong className="block font-semibold">
                Bài luyện khởi động (trước khi kiểm tra đầu vào)
              </strong>
              <span className="mt-1 block text-xs leading-relaxed">
                Bạn có thể luyện bài khởi động chung; gợi ý theo điểm yếu sẽ mở sau khi giáo viên
                công bố lộ trình.
              </span>
            </section>
          )}

          <Tabs
            value={workspaceTab}
            onValueChange={(next) => {
              if (
                next === 'practice' ||
                next === 'sentence-drills' ||
                next === 'phrases' ||
                next === 'video-drills' ||
                next === 'conversation'
              ) {
                setWorkspaceTab(next);
              }
            }}
            className="gap-4"
          >
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <TabsList
                  aria-label="Chế độ Tự luyện AI"
                  className="h-auto w-full max-w-full flex-wrap rounded-2xl sm:w-fit sm:rounded-full"
                >
                  <TabsTrigger
                    value="practice"
                    className="min-h-11 min-w-0 flex-1 whitespace-normal text-center sm:flex-initial sm:whitespace-nowrap"
                  >
                    Luyện {skillNames[skill]}
                  </TabsTrigger>
                  <TabsTrigger
                    value="sentence-drills"
                    data-testid="ai-practice-tab-sentence-drills"
                    className="min-h-11 min-w-0 flex-1 whitespace-normal text-center sm:flex-initial sm:whitespace-nowrap"
                  >
                    Luyện câu 5 phút
                  </TabsTrigger>
                  <TabsTrigger
                    value="phrases"
                    data-testid="ai-practice-tab-phrases"
                    className="min-h-11 min-w-0 flex-1 whitespace-normal text-center sm:flex-initial sm:whitespace-nowrap"
                  >
                    Cụm từ thực chiến
                  </TabsTrigger>
                  <TabsTrigger
                    value="video-drills"
                    data-testid="ai-practice-tab-video-drills"
                    className="min-h-11 min-w-0 flex-1 whitespace-normal text-center sm:flex-initial sm:whitespace-nowrap"
                  >
                    Video &amp; Nói đuổi
                  </TabsTrigger>
                  <TabsTrigger
                    value="conversation"
                    className="min-h-11 min-w-0 flex-1 whitespace-normal text-center sm:flex-initial sm:whitespace-nowrap"
                  >
                    Nói 1-1 với AI
                  </TabsTrigger>
                </TabsList>

                {workspaceTab === 'practice' && (
                  <div
                    role="group"
                    aria-label="Chọn kỹ năng tự luyện"
                    data-testid="practice-skill-selector"
                    className="grid w-full grid-cols-4 gap-1 rounded-full border border-border/75 bg-muted/85 p-1 sm:inline-flex sm:w-fit sm:flex-wrap sm:items-center"
                  >
                    {PRACTICE_SKILLS.map((item) => {
                      const selected = skill === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => selectSkill(item)}
                          className={cn(
                            'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:px-3.5',
                            selected
                              ? 'border-border/80 bg-card text-foreground shadow-xs'
                              : 'border-transparent bg-transparent text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <span className="hidden sm:inline-flex" aria-hidden="true">
                            {renderSkillIcon(item, 14)}
                          </span>
                          <span>{skillNames[item]}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {workspaceTab === 'practice' && (
                <nav
                  className="practice-focus-tabs fleet-segmented"
                  aria-label="Chọn khu vực tự luyện"
                >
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
                      className="fleet-segmented-btn inline-flex items-center gap-1.5"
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
              )}
            </div>
            <TabsContent value="sentence-drills" className="mt-0">
              <Suspense fallback={<LoadState />}>
                <SentenceDrillStudio
                  enrollmentId={enrollment.id}
                  canSaveVocab={enrollment.status === 'active'}
                  onCardSaved={handleCardSaved}
                />
              </Suspense>
            </TabsContent>

            <TabsContent value="phrases" className="mt-0">
              <Suspense fallback={<LoadState />}>
                <PhraseStudio
                  enrollmentId={enrollment.id}
                  canSaveVocab={enrollment.status === 'active'}
                  onCardSaved={handleCardSaved}
                  initialModuleKey={initialPhraseModuleKey}
                />
              </Suspense>
            </TabsContent>

            <TabsContent value="video-drills" className="mt-0">
              <Suspense fallback={<LoadState />}>
                <VideoShadowingStudio
                  enrollmentId={enrollment.id}
                  canSaveVocab={enrollment.status === 'active'}
                  onCardSaved={handleCardSaved}
                  initialVideoKey={initialVideoClipKey}
                />
              </Suspense>
            </TabsContent>

            <TabsContent value="conversation" className="mt-0">
              <Suspense fallback={<LoadState />}>
                <PracticeConversationWorkspace
                  enrollmentId={enrollment.id}
                  aiEnabled={result.data.recs.ai_enabled}
                  aiConsentAllowed={result.data.recs.ai_consent_allowed}
                  audioMode={result.data.recs.audio_mode}
                  initialTopicHint={deepLinks.topicHint}
                  onCompleted={() => {
                    recommendations.reload();
                    setDeckRevision((rev) => rev + 1);
                  }}
                />
              </Suspense>
            </TabsContent>

            <TabsContent value="practice" className="mt-0 flex flex-col gap-5">
              <div className="practice-tab-panel" hidden={!showPracticeSection}>
                {(activeSession || sessionLoadError || showReviewLinks) && (
                  <section
                    aria-label="Không gian làm bài tự luyện"
                    className={cn(
                      'flex flex-col gap-4',
                      (!activeSession ||
                        activeSession.status === 'queued' ||
                        activeSession.status === 'failed' ||
                        activeSession.status === 'expired') &&
                        'fleet-canvas-card',
                    )}
                  >
                    {(!activeSession ||
                      activeSession.status === 'queued' ||
                      activeSession.status === 'failed' ||
                      activeSession.status === 'expired') && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {activeSession && (
                            <Badge
                              variant="outline"
                              className={LEARNER_SKILL_META[activeSession.skill].chipClass}
                              icon={renderSkillIcon(activeSession.skill, 13)}
                            >
                              <span>{skillNames[activeSession.skill]}</span>
                            </Badge>
                          )}
                          <h2 className="text-base font-semibold tracking-tight text-foreground">
                            {activeSession ? activeSession.topic_title : 'Chưa chọn bài tự luyện'}
                          </h2>
                        </div>
                        {activeSession && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline">{MODE_LABELS[activeSession.mode]}</Badge>
                            <Badge
                              variant={
                                activeSession.status === 'failed' ? 'destructive' : 'warning'
                              }
                            >
                              {SESSION_STATUS_LABELS[activeSession.status]}
                            </Badge>
                          </div>
                        )}
                      </div>
                    )}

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
                        {history.result.state === 'ready' && history.result.data.items.length > 0
                          ? 'Chọn một bài trong lịch sử để mở lại.'
                          : 'Chưa có bài tự luyện để mở.'}
                      </Empty>
                    ) : activeSession.status === 'queued' ? (
                      <Notice>Hệ thống đang chuẩn bị nội dung bài tập cho phiên này…</Notice>
                    ) : activeSession.status === 'failed' ? (
                      <Notice error>
                        Không thể khởi tạo phiên này
                        {activeSession.error_code ? ` (${activeSession.error_code})` : ''}. Vui lòng
                        thử tạo lại phiên khác.
                      </Notice>
                    ) : activeSession.status === 'expired' ? (
                      <Notice>
                        Phiên tự luyện này đã hết hạn (sau 7 ngày không hoàn tất). Hãy chọn một bài
                        gợi ý hoặc tạo phiên mới để tiếp tục.
                      </Notice>
                    ) : (
                      <Suspense fallback={<LoadState />}>
                        {activeSession.skill === 'listening' ? (
                          <PracticeListeningWorkspace
                            key={activeSession.id}
                            session={activeSession}
                            audioMode={result.data.recs.audio_mode}
                            isVisible={showPracticeSection}
                            onSessionUpdated={handleSessionUpdated}
                            canSaveVocab={enrollment.status === 'active'}
                            planGoals={planGoals}
                            onCardSaved={handleCardSaved}
                          />
                        ) : activeSession.skill === 'speaking' ? (
                          <PracticeSpeakingWorkspace
                            key={activeSession.id}
                            session={activeSession}
                            audioMode={result.data.recs.audio_mode}
                            supportedAudioMimes={result.data.recs.supported_audio_mimes}
                            attemptAudioReplays={speakingReplays[activeSession.id] ?? {}}
                            isVisible={showPracticeSection}
                            onAttemptAudioSaved={handleSpeakingAudioSaved}
                            onSessionUpdated={handleSessionUpdated}
                          />
                        ) : activeSession.skill === 'reading' ? (
                          <PracticeReadingWorkspace
                            key={activeSession.id}
                            session={activeSession}
                            onSessionUpdated={handleSessionUpdated}
                            canSaveVocab={enrollment.status === 'active'}
                            planGoals={planGoals}
                            onCardSaved={handleCardSaved}
                          />
                        ) : (
                          <PracticeWritingWorkspace
                            key={activeSession.id}
                            session={activeSession}
                            onSessionUpdated={handleSessionUpdated}
                          />
                        )}
                      </Suspense>
                    )}
                  </section>
                )}

                <div
                  className={cn(
                    !activeSession && !creationUnavailable && hasRecommendationsSection
                      ? 'learner-fleet-canvas-grid'
                      : 'flex flex-col gap-5',
                  )}
                >
                  <Card
                    hidden={creationUnavailable}
                    role="region"
                    aria-label="Tự chọn cấu hình phiên luyện tập"
                    className={cn(
                      'rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none',
                      !activeSession && hasRecommendationsSection && 'learner-canvas-span-5',
                    )}
                  >
                    <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={cn(
                              'flex size-7 shrink-0 items-center justify-center rounded-xl border',
                              LEARNER_SKILL_META[skill].chipClass,
                            )}
                          >
                            {renderSkillIcon(skill, 15)}
                          </span>
                          <h2 className="text-base font-semibold tracking-tight text-foreground">
                            Luyện {skillNames[skill]}
                          </h2>
                        </div>
                        {(result.data.recs.execution_mode === 'live' ||
                          !result.data.recs.ai_enabled ||
                          result.data.recs.execution_mode === 'disabled') && (
                          <Badge
                            variant={
                              result.data.recs.execution_mode === 'live' ? 'success' : 'secondary'
                            }
                          >
                            {result.data.recs.execution_mode === 'live'
                              ? 'AI trực tiếp'
                              : 'AI đang tắt'}
                          </Badge>
                        )}
                      </div>

                      {createAction.error && <Notice error>{createAction.error}</Notice>}

                      {attachedGoalId &&
                        result.data.recs.practice_access !== 'diagnostic_warmup' && (
                          <Notice>
                            Đang gắn với mục tiêu từ lộ trình học của bạn.{' '}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setAttachedGoalId(undefined)}
                            >
                              Bỏ gắn mục tiêu
                            </Button>
                          </Notice>
                        )}

                      <form className="flex flex-col gap-3" onSubmit={handleCustomSubmit}>
                        <div
                          className={cn(
                            'flex flex-col gap-2.5',
                            (!hasRecommendationsSection || Boolean(activeSession)) &&
                              'sm:flex-row sm:items-center',
                          )}
                        >
                          <div
                            className={cn(
                              'min-w-0 w-full',
                              (!hasRecommendationsSection || Boolean(activeSession)) && 'sm:flex-1',
                            )}
                          >
                            <label htmlFor={`practice-topic-${enrollment.id}`} className="sr-only">
                              Chủ đề mong muốn (tùy chọn)
                            </label>
                            <TextInput
                              id={`practice-topic-${enrollment.id}`}
                              type="text"
                              maxLength={200}
                              value={topicHint}
                              onChange={(event) => setTopicHint(event.target.value)}
                              placeholder={`Nhập chủ đề ${skillNames[skill].toLowerCase()} muốn luyện (tùy chọn)…`}
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              aria-expanded={advancedOpen}
                              onClick={() => setShowAdvancedOptions((prev) => !prev)}
                            >
                              <IconAdjustmentsHorizontal
                                data-icon="inline-start"
                                aria-hidden="true"
                              />
                              <span>Tùy chỉnh</span>
                            </Button>
                            <Button
                              type="submit"
                              disabled={
                                !result.data.recs.ai_enabled ||
                                !consentState?.allowed ||
                                result.data.recs.practice_access === 'closed' ||
                                createAction.busy
                              }
                            >
                              <IconMessageChatbot data-icon="inline-start" aria-hidden="true" />
                              <span>
                                {createAction.busy ? 'Đang tạo phiên…' : 'Tạo phiên luyện tập mới'}
                              </span>
                            </Button>
                          </div>
                        </div>

                        {advancedOpen && (
                          <div
                            className={cn(
                              'grid grid-cols-1 gap-3 border-t border-border/70 pt-3',
                              !activeSession && hasRecommendationsSection
                                ? 'xl:grid-cols-2'
                                : 'sm:grid-cols-3',
                            )}
                          >
                            <Field id={`practice-mode-${enrollment.id}`} label="Chế độ luyện tập">
                              <NativeSelect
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
                              </NativeSelect>
                            </Field>

                            <Field id={`practice-diff-${enrollment.id}`} label="Độ khó">
                              <NativeSelect
                                id={`practice-diff-${enrollment.id}`}
                                value={difficulty}
                                onChange={(event) =>
                                  setDifficulty(event.target.value as DifficultyBand)
                                }
                              >
                                <option value="foundation">Nền tảng</option>
                                <option value="core">Trọng tâm</option>
                                <option value="stretch">Mở rộng</option>
                              </NativeSelect>
                            </Field>

                            {skill === 'writing' && (
                              <Field
                                id={`practice-task-type-${enrollment.id}`}
                                label="Dạng bài Viết"
                              >
                                <NativeSelect
                                  id={`practice-task-type-${enrollment.id}`}
                                  value={writingTaskType}
                                  onChange={(event) =>
                                    setWritingTaskType(event.target.value as WritingTaskType)
                                  }
                                >
                                  {result.data.recs.resolved_rubric.version ===
                                  'ielts-academic-v1' ? (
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
                                </NativeSelect>
                              </Field>
                            )}

                            {skill === 'speaking' && (
                              <Field
                                id={`practice-speaking-part-${enrollment.id}`}
                                label="Dạng bài Nói"
                              >
                                <NativeSelect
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
                                </NativeSelect>
                              </Field>
                            )}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span role="note" data-testid="ai-safety-note">
                            Không nhập mật khẩu, số CMND/CCCD, số thẻ ngân hàng hoặc thông tin nhạy
                            cảm vào bài luyện AI.
                          </span>
                        </div>
                      </form>
                    </CardContent>
                  </Card>

                  {hasRecommendationsSection && (
                    <Card
                      role="region"
                      aria-label="Gợi ý bài tự luyện"
                      className={cn(
                        'rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none',
                        !activeSession && !creationUnavailable && 'learner-canvas-span-7',
                      )}
                    >
                      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="text-base font-semibold tracking-tight text-foreground">
                            Gợi ý theo mục tiêu
                          </h2>
                          {result.data.recs.practice_access !== 'diagnostic_warmup' &&
                            skillWeakest.length > 0 && (
                              <div
                                className="flex flex-wrap items-center gap-1.5"
                                aria-label="Kỹ năng nên ưu tiên"
                              >
                                <span className="text-xs font-medium text-muted-foreground">
                                  Ưu tiên:
                                </span>
                                {skillWeakest.map((item) => {
                                  const meta = LEARNER_SKILL_META[item.skill];
                                  return (
                                    <Badge
                                      key={item.skill}
                                      variant="outline"
                                      className={meta.chipClass}
                                      icon={renderSkillIcon(item.skill, 13)}
                                    >
                                      <span>
                                        {skillNames[item.skill]}
                                        {item.latest_score !== null && item.scale_max !== null
                                          ? ` ${item.latest_score}/${item.scale_max}`
                                          : ''}
                                      </span>
                                    </Badge>
                                  );
                                })}
                              </div>
                            )}
                        </div>

                        {skillRecommendations.length > 0 ? (
                          <div
                            className={cn(
                              'grid grid-cols-1 gap-3',
                              skillRecommendations.length > 1 && 'xl:grid-cols-2',
                            )}
                          >
                            {skillRecommendations.map((rec) => {
                              const meta = LEARNER_SKILL_META[rec.skill];
                              return (
                                <article
                                  key={rec.recommendation_id}
                                  className="flex flex-col justify-between gap-3 rounded-2xl border border-border/80 bg-[color:var(--learner-panel-bg)] p-4"
                                >
                                  <div className="flex flex-col gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Badge
                                        variant="outline"
                                        className={meta.chipClass}
                                        icon={renderSkillIcon(rec.skill, 13)}
                                      >
                                        <span>{skillNames[rec.skill]}</span>
                                      </Badge>
                                      <Badge variant="warning">{MODE_LABELS[rec.mode]}</Badge>
                                      <Badge variant="secondary">
                                        {DIFFICULTY_LABELS[rec.difficulty_band]}
                                      </Badge>
                                    </div>
                                    <h3 className="text-sm font-semibold text-foreground">
                                      {rec.topic_title}
                                    </h3>
                                    <p className="text-xs leading-relaxed text-muted-foreground">
                                      {rec.rationale}
                                    </p>
                                  </div>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    className="self-start"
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
                                        ...(rec.focus_goal_id
                                          ? { focus_goal_id: rec.focus_goal_id }
                                          : {}),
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
                                    <IconBolt data-icon="inline-start" aria-hidden="true" />
                                    <span>
                                      {createAction.busy ? 'Đang tạo…' : 'Bắt đầu bài này'}
                                    </span>
                                  </Button>
                                </article>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                            Chưa có bài gợi ý riêng cho kỹ năng {skillNames[skill]}. Hãy nhập chủ đề
                            để AI tạo bài ngay.
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>

              {summaryData && summaryData.streak && summaryData.weekly_goal && (
                <div className="study-loop-wrap" data-testid="practice-study-summary">
                  <div className="study-loop-strip">
                    <div className="study-loop-metric">
                      <span className="study-loop-metric-label">
                        <IconFlame size={16} aria-hidden="true" />
                        <span>Chuỗi học tập</span>
                      </span>
                      <strong className="tabular-nums">
                        {summaryData.streak.current_streak_days} ngày liên tiếp
                      </strong>
                      {(summaryData.streak.studied_today ||
                        summaryData.streak.current_streak_days > 0) && (
                        <span className="text-xs text-muted-foreground">
                          {summaryData.streak.studied_today
                            ? 'Hôm nay đã học'
                            : 'Ôn hôm nay để giữ chuỗi'}
                        </span>
                      )}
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
                  {summaryData.roadmap?.focus_goal && (
                    <div className="study-roadmap-focus">
                      <div className="study-roadmap-head">
                        <Badge variant="outline">
                          Trọng tâm {skillNames[summaryData.roadmap.focus_goal.skill]}
                        </Badge>
                        <span className="muted">
                          {summaryData.roadmap.completed_goals}/{summaryData.roadmap.total_goals}{' '}
                          mục tiêu lộ trình ({summaryData.roadmap.completion_percent}%)
                        </span>
                      </div>
                      <p className="muted" style={{ margin: '4px 0 0' }}>
                        {summaryData.roadmap.focus_goal.objective}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {showDeckSection && (
                <PracticeReviewDeck
                  key={`${enrollment.id}:${deckRevision}`}
                  enrollmentId={enrollment.id}
                  initialSkill={deepLinks.reviewSkill}
                  initialDueOnly={dueOnlyParam}
                  initialGoalId={focusGoalIdParam ?? ''}
                  initialViewMode={focusTab === 'so-tu' ? 'list' : 'focus'}
                  planGoals={planGoals}
                  canMutate={enrollment.status === 'active'}
                  onReviewed={handleLearningMutated}
                />
              )}

              {showProgressSection && (
                <>
                  {summaryData?.skill_progress ? (
                    <PracticeProgressChart skills={summaryData.skill_progress} />
                  ) : summaryLoad.result.state === 'error' ? (
                    <Card
                      className="practice-jump-target rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none"
                      id="practice-progress"
                      tabIndex={-1}
                      aria-label="Tiến bộ tự luyện 4 kỹ năng"
                    >
                      <CardContent className="flex flex-col gap-3 p-5 sm:p-6">
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                          Tiến bộ 4 kỹ năng
                        </h2>
                        <LoadState
                          message={summaryLoad.result.message}
                          retry={summaryLoad.reload}
                        />
                      </CardContent>
                    </Card>
                  ) : null}

                  <Card
                    className="practice-jump-target rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none"
                    id="practice-history"
                    role="region"
                    tabIndex={-1}
                    aria-label="Lịch sử phiên tự luyện"
                  >
                    <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                          Lịch sử tự luyện
                        </h2>

                        <div className="grid grid-cols-2 gap-2 sm:w-auto sm:min-w-[300px]">
                          <div>
                            <label htmlFor="practice-history-skill" className="sr-only">
                              Kỹ năng của phiên
                            </label>
                            <NativeSelect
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
                            </NativeSelect>
                          </div>
                          <div>
                            <label htmlFor="practice-history-status" className="sr-only">
                              Trạng thái phiên
                            </label>
                            <NativeSelect
                              id="practice-history-status"
                              value={historyStatus}
                              onChange={(event) => {
                                setHistoryStatus(
                                  event.target.value as PracticeSession['status'] | '',
                                );
                                historyPages.reset();
                              }}
                            >
                              <option value="">Tất cả trạng thái</option>
                              {Object.entries(SESSION_STATUS_LABELS).map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </NativeSelect>
                          </div>
                        </div>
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
                        <div className="flex flex-col gap-2.5">
                          {history.result.data.items.map((item) => {
                            const meta = LEARNER_SKILL_META[item.skill];
                            const isOpen = activeSession?.id === item.id;
                            return (
                              <div
                                key={item.id}
                                className={cn(
                                  'practice-history-row flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition-colors',
                                  isOpen
                                    ? 'border-foreground/25 bg-muted/70 shadow-xs'
                                    : 'border-border/80 bg-card hover:bg-muted/35',
                                )}
                              >
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge
                                      variant="outline"
                                      className={meta.chipClass}
                                      icon={renderSkillIcon(item.skill, 13)}
                                    >
                                      <span>{skillNames[item.skill]}</span>
                                    </Badge>
                                    <strong className="text-sm font-semibold text-foreground">
                                      {item.topic_title}
                                    </strong>
                                    <Badge variant="secondary">
                                      {SESSION_STATUS_LABELS[item.status]}
                                    </Badge>
                                  </div>
                                  <span className="text-xs text-muted-foreground tabular-nums">
                                    {MODE_LABELS[item.mode]}, {fullDay(item.created_at)}{' '}
                                    {timeLabel(item.created_at)} ({item.attempts.length} lượt đã
                                    làm)
                                  </span>
                                </div>
                                <Button
                                  type="button"
                                  variant={isOpen ? 'default' : 'outline'}
                                  onClick={() => selectSession(item)}
                                >
                                  {isOpen ? 'Đang mở' : 'Mở phiên'}
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <PageControls
                        label="Trang lịch sử tự luyện"
                        previous={historyPages.previous}
                        next={
                          nextSessionCursor ? () => historyPages.next(nextSessionCursor) : undefined
                        }
                      />
                    </CardContent>
                  </Card>
                </>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
