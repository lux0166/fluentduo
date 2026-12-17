import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  IconArrowRight,
  IconBolt,
  IconClock,
  IconPaperclip,
  IconPlayerPlay,
  IconRefresh,
  IconSparkles,
  IconTargetArrow,
} from '@tabler/icons-react';
import { request, useAction, useLoad } from '../api';
import type { Enrollment } from '../api';
import { fullDay } from '../dates';
import { Empty, Field, Heading, Notice } from '../ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import {
  EXAM_DIFFICULTY_TIER_OPTIONS,
  EXAM_SHORTCUT_SKILL_ORDER,
  EXAM_SKILL_SHORT_LABELS,
  buildExamAttemptLaunchUrl,
  canPracticeExamPaper,
  collectAvailableExamTaskTypes,
  computeExamSkillKpis,
  countExamAttemptsByStatus,
  derivePaperSkillShortcuts,
  filterExamAttemptsByStatus,
  filterExamPapers,
  formatExamPaperDisplay,
  formatExamSkillListShort,
  getResumableExamAttempts,
  resolveDefaultExamHubTab,
  resolveExamAttemptModeLabel,
  resolveExamAttemptModeMeta,
  resolveExamAttemptResultSummary,
  resolveExamAttemptSkills,
  resolveExamTrackLabel,
  type ExamAttempt,
  type ExamDifficultyTier,
  type ExamHistoryStatusFilter,
  type ExamHubResponse,
  type ExamHubTab,
  type ExamLaunchMode,
  type ExamPaperSummary,
  type ExamSkill,
  type ExamTaskTypeId,
  type ExamTrack,
} from './exams-utils';

interface ModePickerState {
  paper: ExamPaperSummary;
  focusSkill: ExamSkill | null;
  mode: ExamLaunchMode;
}

function isExamLimitReached(paper: ExamPaperSummary): boolean {
  const maxAttempts = paper.assignment?.max_attempts;
  const latestResume =
    paper.latest_attempt_status === 'in_progress' ? paper.latest_attempt_id : null;
  return (
    paper.visibility === 'assigned' &&
    typeof maxAttempts === 'number' &&
    paper.attempts_count >= maxAttempts &&
    !latestResume
  );
}

function PaperCard({
  paper,
  enrollmentId,
  returnTo,
  recentAttempts,
  busy,
  onOpenModePicker,
  onRetryWrong,
}: {
  paper: ExamPaperSummary;
  enrollmentId: string;
  returnTo: string;
  recentAttempts: readonly ExamAttempt[];
  busy: boolean;
  onOpenModePicker: (
    paper: ExamPaperSummary,
    focusSkill: ExamSkill | null,
    defaultMode: ExamLaunchMode,
  ) => void;
  onRetryWrong: (paperId: string) => void;
}) {
  const display = formatExamPaperDisplay(paper.title, paper.summary);
  const canPractice = canPracticeExamPaper(paper);
  const latestResume =
    paper.latest_attempt_status === 'in_progress' ? paper.latest_attempt_id : null;
  const maxAttempts = paper.assignment?.max_attempts;
  const examLimitReached = isExamLimitReached(paper);
  const fullyBlocked = examLimitReached && !canPractice;
  const shortcuts = derivePaperSkillShortcuts(paper, recentAttempts);

  return (
    <Card className="justify-between">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{resolveExamTrackLabel(paper.exam_track)}</Badge>
          <Badge variant="outline">{paper.cefr_level}</Badge>
          <Badge variant="outline" className="tabular-nums">
            <IconClock data-icon="inline-start" aria-hidden="true" />
            {paper.duration_minutes} phút · {paper.question_count} câu
          </Badge>
          {paper.attachment_count > 0 && (
            <Badge variant="outline" className="tabular-nums">
              <IconPaperclip data-icon="inline-start" aria-hidden="true" />
              {paper.attachment_count} tài liệu
            </Badge>
          )}
          {paper.learning_package && (
            <Badge
              variant={paper.learning_package.provenance === 'retrieved' ? 'default' : 'secondary'}
            >
              {paper.learning_package.provenance === 'retrieved'
                ? 'Kho đề chuẩn hóa'
                : paper.learning_package.provenance === 'hybrid'
                  ? `Kho chuẩn (${paper.learning_package.retrieved_count}) + AI (${paper.learning_package.generated_count})`
                  : 'AI biên soạn'}
            </Badge>
          )}
          {paper.best_percent !== null && (
            <Badge
              variant={paper.best_percent >= paper.pass_percent ? 'success' : 'secondary'}
              className="tabular-nums"
            >
              Cao nhất {paper.best_percent}%
            </Badge>
          )}
        </div>
        <CardTitle className="w-full pt-1">{display.title}</CardTitle>
        {display.summary && <CardDescription>{display.summary}</CardDescription>}
      </CardHeader>

      <CardContent className="flex flex-col gap-3 text-xs text-muted-foreground">
        {shortcuts.length > 0 && (
          <div
            role="group"
            aria-label={`Kỹ năng trong ${display.title}`}
            data-testid="exam-card-skill-shortcuts"
            className="grid grid-cols-2 gap-2"
          >
            {shortcuts.map((shortcut) => {
              if (latestResume) {
                return (
                  <Link
                    key={shortcut.skill}
                    to={buildExamAttemptLaunchUrl(latestResume, shortcut.skill, enrollmentId)}
                    state={{ returnTo }}
                    data-testid={`exam-skill-shortcut-${shortcut.code.toLowerCase()}`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-between gap-2 rounded-xl border border-border bg-muted/35 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <span className="truncate">{shortcut.chipLabel}</span>
                    <span
                      className={cn(
                        'shrink-0 font-semibold tabular-nums',
                        shortcut.bestPercent !== null ? 'text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {shortcut.scoreDisplay}
                    </span>
                  </Link>
                );
              }

              return (
                <button
                  key={shortcut.skill}
                  type="button"
                  disabled={busy || fullyBlocked}
                  data-testid={`exam-skill-shortcut-${shortcut.code.toLowerCase()}`}
                  onClick={() =>
                    onOpenModePicker(paper, shortcut.skill, canPractice ? 'practice' : 'exam')
                  }
                  className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-muted/35 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="truncate">{shortcut.chipLabel}</span>
                  <span
                    className={cn(
                      'shrink-0 font-semibold tabular-nums',
                      shortcut.bestPercent !== null ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {shortcut.scoreDisplay}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {paper.learning_package?.validation.summary && (
          <p className="m-0 text-muted-foreground">{paper.learning_package.validation.summary}</p>
        )}
        {paper.assignment?.due_at && (
          <p className="m-0 tabular-nums">
            Hạn nộp: <strong className="text-foreground">{fullDay(paper.assignment.due_at)}</strong>
            {typeof maxAttempts === 'number' && ` · Lượt ${paper.attempts_count}/${maxAttempts}`}
          </p>
        )}
        {paper.assignment?.note && <p className="m-0">Ghi chú: {paper.assignment.note}</p>}
      </CardContent>

      <CardFooter className="flex flex-wrap gap-2 border-t border-border/60 pt-4">
        {latestResume ? (
          <Button asChild size="sm">
            <Link
              to={buildExamAttemptLaunchUrl(latestResume, null, enrollmentId)}
              state={{ returnTo }}
            >
              <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
              Tiếp tục
            </Link>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={busy || fullyBlocked}
            onClick={() => onOpenModePicker(paper, null, examLimitReached ? 'practice' : 'exam')}
          >
            <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
            {fullyBlocked ? 'Hết lượt thi' : 'Làm đề'}
          </Button>
        )}
        {canPractice && !latestResume && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => onOpenModePicker(paper, null, 'practice')}
          >
            <IconBolt data-icon="inline-start" aria-hidden="true" />
            Luyện tập
          </Button>
        )}
        {paper.wrong_question_count > 0 && !latestResume && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => onRetryWrong(paper.id)}
          >
            <IconRefresh data-icon="inline-start" aria-hidden="true" />
            Ôn {paper.wrong_question_count} câu sai
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

export function StudentExamsHub({ enrollment }: { enrollment: Enrollment }) {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;
  const [params, setParams] = useSearchParams();
  const explicitTabParam = params.get('tab');
  const [trackFilter, setTrackFilter] = useState<'all' | ExamTrack>('all');
  const [skillFilter, setSkillFilter] = useState<'all' | ExamSkill>('all');
  const [difficultyTier, setDifficultyTier] = useState<ExamDifficultyTier>('all');
  const [taskTypeFilter, setTaskTypeFilter] = useState<'all' | ExamTaskTypeId>('all');
  const [historyFilter, setHistoryFilter] = useState<ExamHistoryStatusFilter>('all');
  const [modePicker, setModePicker] = useState<ModePickerState | null>(null);

  const [catDialogOpen, setCatDialogOpen] = useState(() => params.get('cat') === '1');
  const [catTrack, setCatTrack] = useState<ExamTrack>('ielts');
  const [catSkills, setCatSkills] = useState<Array<'listening' | 'reading'>>([
    'listening',
    'reading',
  ]);

  useEffect(() => {
    if (params.get('cat') === '1') {
      setCatDialogOpen(true);
      const next = new URLSearchParams(params);
      next.delete('cat');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  function handleCatDialogOpenChange(open: boolean) {
    setCatDialogOpen(open);
    if (!open && params.has('cat')) {
      const next = new URLSearchParams(params);
      next.delete('cat');
      setParams(next, { replace: true });
    }
  }

  const action = useAction();
  const { result, reload } = useLoad(`student-exams-hub:${enrollment.id}`, (signal) =>
    request<ExamHubResponse>(
      '/exams/student-hub?enrollment_id=' + encodeURIComponent(enrollment.id),
      {
        signal,
      },
    ),
  );

  const data = result.state === 'ready' ? result.data : null;
  const activeTab: ExamHubTab = resolveDefaultExamHubTab(
    explicitTabParam,
    data
      ? {
          assigned: data.assigned_exams.length,
          bank: data.practice_bank.length,
          ai: data.ai_exams.length,
        }
      : null,
  );

  const papersById = useMemo(() => {
    const map = new Map<string, ExamPaperSummary>();
    if (!data) return map;
    for (const paper of [...data.assigned_exams, ...data.ai_exams, ...data.practice_bank]) {
      map.set(paper.id, paper);
    }
    return map;
  }, [data]);

  function setTab(nextTab: string) {
    const next = new URLSearchParams(params);
    next.set('tab', nextTab);
    setParams(next, { replace: true });
  }

  function handleStartPaper(
    paperId: string,
    mode: 'exam' | 'practice' | 'retry_wrong',
    focusSkill?: ExamSkill | null,
  ) {
    void action.run(async () => {
      const started = await action.send<{ attempt: { id: string } }>(
        `/exams/papers/${paperId}/attempts`,
        {
          method: 'POST',
          body: {
            enrollment_id: enrollment.id,
            attempt_mode: mode,
          },
        },
      );
      setModePicker(null);
      void navigate(buildExamAttemptLaunchUrl(started.attempt.id, focusSkill, enrollment.id), {
        state: { returnTo },
      });
    });
  }

  function handleOpenModePicker(
    paper: ExamPaperSummary,
    focusSkill: ExamSkill | null,
    defaultMode: ExamLaunchMode,
  ) {
    const practiceAllowed = canPracticeExamPaper(paper);
    const examBlocked = isExamLimitReached(paper);
    const resolvedMode: ExamLaunchMode =
      defaultMode === 'practice' && !practiceAllowed
        ? 'exam'
        : defaultMode === 'exam' && examBlocked && practiceAllowed
          ? 'practice'
          : defaultMode;
    setModePicker({ paper, focusSkill, mode: resolvedMode });
  }

  function handleStartAdaptiveCat() {
    void action.run(async () => {
      const started = await action.send<{ attempt: { id: string } }>('/exams/adaptive/start', {
        method: 'POST',
        body: {
          enrollment_id: enrollment.id,
          exam_track: catTrack,
          focus_skills: catSkills.length > 0 ? catSkills : ['reading'],
        },
      });
      setCatDialogOpen(false);
      void navigate(buildExamAttemptLaunchUrl(started.attempt.id, null, enrollment.id), {
        state: { returnTo },
      });
    });
  }

  if (result.state === 'loading') {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-12 w-64" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (result.state === 'error' || !data) {
    return (
      <Notice error>
        {result.state === 'error' ? result.message : 'Không tải được dữ liệu đề thi.'}{' '}
        <Button type="button" variant="outline" size="sm" onClick={reload}>
          Thử lại
        </Button>
      </Notice>
    );
  }

  const allPapers = [...data.assigned_exams, ...data.ai_exams, ...data.practice_bank];
  const skillKpis = computeExamSkillKpis(allPapers, data.recent_attempts, skillFilter);
  const availableTaskTypes = collectAvailableExamTaskTypes(data.practice_bank, skillFilter);
  const activeTaskTypeFilter: 'all' | ExamTaskTypeId =
    taskTypeFilter !== 'all' && availableTaskTypes.some((item) => item.id === taskTypeFilter)
      ? taskTypeFilter
      : 'all';

  const filteredAssigned =
    skillFilter === 'all'
      ? data.assigned_exams
      : data.assigned_exams.filter((paper) => paper.focus_skills.includes(skillFilter));
  const filteredAi =
    skillFilter === 'all'
      ? data.ai_exams
      : data.ai_exams.filter((paper) => paper.focus_skills.includes(skillFilter));
  const filteredBank = filterExamPapers({
    papers: data.practice_bank,
    trackFilter,
    skillFilter,
    difficultyTier,
    taskType: activeTaskTypeFilter,
  });

  function selectTopSkill(nextSkill: 'all' | ExamSkill) {
    setSkillFilter(nextSkill);
    setTaskTypeFilter('all');
  }

  const resumableAttempts = getResumableExamAttempts(data.recent_attempts, 3);
  const attemptCounts = countExamAttemptsByStatus(data.recent_attempts);
  const filteredAttempts = filterExamAttemptsByStatus(data.recent_attempts, historyFilter);
  const actionErrorText = action.error || undefined;

  const pickerDisplay = modePicker
    ? formatExamPaperDisplay(modePicker.paper.title, modePicker.paper.summary)
    : null;
  const pickerShortcuts = modePicker
    ? derivePaperSkillShortcuts(modePicker.paper, data.recent_attempts)
    : [];
  const pickerPracticeAllowed = modePicker ? canPracticeExamPaper(modePicker.paper) : false;
  const pickerExamBlocked = modePicker ? isExamLimitReached(modePicker.paper) : false;
  const examModeMeta = resolveExamAttemptModeMeta('exam');
  const practiceModeMeta = resolveExamAttemptModeMeta('practice');

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Heading
        title="Thi & Luyện đề"
        description="Chọn đề giảng viên giao hoặc tạo đề thi bấm giờ."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild className="min-h-11">
              <Link
                to={`/student/de-thi/tao-de?ho-so=${encodeURIComponent(enrollment.id)}`}
                state={{ returnTo }}
              >
                <IconSparkles data-icon="inline-start" aria-hidden="true" />
                Tạo đề thi
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => setCatDialogOpen(true)}
            >
              <IconTargetArrow data-icon="inline-start" aria-hidden="true" />
              Kiểm tra thích ứng
            </Button>
          </div>
        }
      />

      {actionErrorText && <Notice error>{actionErrorText}</Notice>}

      {resumableAttempts.length > 0 && (
        <section
          aria-label="Bài đang làm"
          data-testid="exams-in-progress-strip"
          className="flex flex-col gap-3 rounded-xl border border-status-warning-border bg-card p-4 shadow-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="m-0 text-sm font-semibold text-foreground">Bài đang làm</h2>
              <Badge variant="warning" className="tabular-nums">
                {resumableAttempts.length}
              </Badge>
            </div>
          </div>
          <ol className="m-0 flex list-none flex-col divide-y divide-border/70 p-0">
            {resumableAttempts.map((attempt) => {
              const title = formatExamPaperDisplay(attempt.paper_title).title;
              const skills = resolveExamAttemptSkills(attempt, papersById);
              return (
                <li
                  key={attempt.id}
                  className="flex min-w-0 flex-col gap-2.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="break-words text-sm font-semibold text-foreground">
                        {title}
                      </strong>
                      <Badge variant="outline">
                        {resolveExamAttemptModeLabel(attempt.attempt_mode)}
                      </Badge>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {fullDay(attempt.started_at)}
                      {skills.length > 0 ? ` · ${formatExamSkillListShort(skills)}` : ''}
                    </span>
                  </div>
                  <Button asChild size="sm" className="min-h-11 w-full shrink-0 sm:w-auto">
                    <Link
                      to={buildExamAttemptLaunchUrl(attempt.id, null, enrollment.id)}
                      state={{ returnTo }}
                    >
                      <span>Tiếp tục</span>
                      <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                    </Link>
                  </Button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <div className="flex flex-col gap-3">
        <div
          role="group"
          aria-label="Chọn kỹ năng luyện đề"
          data-testid="exams-skill-switcher"
          className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-border bg-muted/50 p-1.5 sm:w-fit"
        >
          {(
            [
              { id: 'all' as const, label: 'Tất cả' },
              ...EXAM_SHORTCUT_SKILL_ORDER.map((skill) => ({
                id: skill,
                label: EXAM_SKILL_SHORT_LABELS[skill],
              })),
            ] as const
          ).map((item) => {
            const active = skillFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                data-testid={`exams-skill-switch-${item.id}`}
                onClick={() => selectTopSkill(item.id)}
                className={cn(
                  'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'border-border bg-card text-foreground shadow-2xs'
                    : 'border-transparent bg-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="exams-skill-kpi-strip">
          <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <p className="m-0 text-xs font-medium text-muted-foreground">Đề có sẵn</p>
            <p
              className="mt-1 text-2xl font-semibold text-foreground tabular-nums"
              data-testid="exams-kpi-available"
            >
              {skillKpis.availableCount}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <p className="m-0 text-xs font-medium text-muted-foreground">Đã làm</p>
            <p
              className="mt-1 text-2xl font-semibold text-foreground tabular-nums"
              data-testid="exams-kpi-completed"
            >
              {skillKpis.completedCount}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <p className="m-0 text-xs font-medium text-muted-foreground">Điểm gần nhất</p>
            <p
              className="mt-1 text-2xl font-semibold text-foreground tabular-nums"
              data-testid="exams-kpi-latest"
            >
              {skillKpis.latestPercent !== null ? `${skillKpis.latestPercent}%` : 'Chưa có'}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <p className="m-0 text-xs font-medium text-muted-foreground">Điểm cao nhất</p>
            <p
              className="mt-1 text-2xl font-semibold text-foreground tabular-nums"
              data-testid="exams-kpi-best"
            >
              {skillKpis.bestPercent !== null ? `${skillKpis.bestPercent}%` : 'Chưa có'}
            </p>
          </div>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setTab} className="gap-4">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 rounded-2xl p-1 sm:inline-flex sm:w-fit sm:rounded-full">
          <TabsTrigger value="assigned" className="min-h-11 w-full px-2.5 sm:w-auto sm:px-3.5">
            Giảng viên giao ({data.assigned_exams.length})
          </TabsTrigger>
          <TabsTrigger value="ai" className="min-h-11 w-full px-2.5 sm:w-auto sm:px-3.5">
            AI ra đề ({data.ai_exams.length})
          </TabsTrigger>
          <TabsTrigger value="bank" className="min-h-11 w-full px-2.5 sm:w-auto sm:px-3.5">
            Kho luyện đề ({data.practice_bank.length})
          </TabsTrigger>
          <TabsTrigger value="history" className="min-h-11 w-full px-2.5 sm:w-auto sm:px-3.5">
            Lịch sử làm bài ({data.recent_attempts.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="assigned">
          {filteredAssigned.length === 0 ? (
            <Empty>
              {data.assigned_exams.length === 0
                ? 'Giảng viên chưa giao bài kiểm tra nào cho hồ sơ này. Bạn có thể chọn đề ở Kho luyện đề hoặc bấm Tạo đề thi.'
                : 'Không có đề giảng viên giao cho kỹ năng đang chọn.'}
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredAssigned.map((paper) => (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  enrollmentId={enrollment.id}
                  returnTo={returnTo}
                  recentAttempts={data.recent_attempts}
                  busy={action.busy}
                  onOpenModePicker={handleOpenModePicker}
                  onRetryWrong={(id) => handleStartPaper(id, 'retry_wrong')}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="ai" className="flex flex-col gap-4">
          {data.kg_focus_topics.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/50 px-4 py-3 text-xs shadow-xs">
              <IconTargetArrow className="size-4 text-primary" aria-hidden="true" />
              <span className="font-semibold text-foreground">Trọng tâm cần cải thiện:</span>
              {data.kg_focus_topics.map((topic) => (
                <Badge key={topic} variant="secondary">
                  {topic}
                </Badge>
              ))}
            </div>
          )}

          {filteredAi.length === 0 ? (
            <Empty
              action={
                <Button asChild>
                  <Link
                    to={`/student/de-thi/tao-de?ho-so=${encodeURIComponent(enrollment.id)}`}
                    state={{ returnTo }}
                  >
                    <IconSparkles data-icon="inline-start" aria-hidden="true" />
                    Tạo đề thi đầu tiên
                  </Link>
                </Button>
              }
            >
              {data.ai_exams.length === 0
                ? 'Chưa có đề kiểm tra AI nào. Hệ thống sẽ tạo đề bám sát kỹ năng yếu và bấm giờ nộp bài tự động.'
                : 'Không có đề AI nào khớp kỹ năng đang chọn.'}
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredAi.map((paper) => (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  enrollmentId={enrollment.id}
                  returnTo={returnTo}
                  recentAttempts={data.recent_attempts}
                  busy={action.busy}
                  onOpenModePicker={handleOpenModePicker}
                  onRetryWrong={(id) => handleStartPaper(id, 'retry_wrong')}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="bank" className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <ToggleGroup
                type="single"
                value={trackFilter}
                onValueChange={(val) => {
                  if (val) setTrackFilter(val as 'all' | ExamTrack);
                }}
                aria-label="Lọc theo kỳ thi"
                className="flex-wrap"
              >
                <ToggleGroupItem value="all" className="min-h-11">
                  Tất cả
                </ToggleGroupItem>
                <ToggleGroupItem value="ielts" className="min-h-11">
                  IELTS
                </ToggleGroupItem>
                <ToggleGroupItem value="toeic" className="min-h-11">
                  TOEIC
                </ToggleGroupItem>
                <ToggleGroupItem value="general" className="min-h-11">
                  Giao tiếp
                </ToggleGroupItem>
                <ToggleGroupItem value="cefr" className="min-h-11">
                  CEFR
                </ToggleGroupItem>
              </ToggleGroup>

              <div
                role="group"
                aria-label="Lọc theo mức độ"
                data-testid="exams-difficulty-filter"
                className="flex flex-wrap items-center gap-1.5"
              >
                {EXAM_DIFFICULTY_TIER_OPTIONS.map((tier) => {
                  const active = difficultyTier === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`exams-difficulty-tier-${tier.id}`}
                      onClick={() => setDifficultyTier(tier.id)}
                      className={cn(
                        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-foreground hover:bg-muted',
                      )}
                    >
                      {tier.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {availableTaskTypes.length > 0 && (
              <div
                role="group"
                aria-label="Lọc theo dạng bài"
                data-testid="exams-task-type-chips"
                className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3"
              >
                <button
                  type="button"
                  aria-pressed={activeTaskTypeFilter === 'all'}
                  data-testid="exams-task-type-all"
                  onClick={() => setTaskTypeFilter('all')}
                  className={cn(
                    'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                    activeTaskTypeFilter === 'all'
                      ? 'border-foreground/30 bg-secondary text-secondary-foreground font-semibold'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  Tất cả dạng bài
                </button>
                {availableTaskTypes.map((chip) => {
                  const active = activeTaskTypeFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`exams-task-type-${chip.id}`}
                      onClick={() => setTaskTypeFilter(active ? 'all' : chip.id)}
                      className={cn(
                        'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        active
                          ? 'border-primary bg-primary text-primary-foreground font-semibold'
                          : 'border-border bg-background text-foreground hover:bg-muted',
                      )}
                    >
                      <span>{chip.label}</span>
                      <span className="tabular-nums opacity-75">({chip.count})</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {filteredBank.length === 0 ? (
            <Empty
              action={
                (trackFilter !== 'all' ||
                  skillFilter !== 'all' ||
                  difficultyTier !== 'all' ||
                  activeTaskTypeFilter !== 'all') && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setTrackFilter('all');
                      setSkillFilter('all');
                      setDifficultyTier('all');
                      setTaskTypeFilter('all');
                    }}
                  >
                    Đặt lại bộ lọc
                  </Button>
                )
              }
            >
              Không có đề luyện phù hợp bộ lọc đang chọn.
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredBank.map((paper) => (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  enrollmentId={enrollment.id}
                  returnTo={returnTo}
                  recentAttempts={data.recent_attempts}
                  busy={action.busy}
                  onOpenModePicker={handleOpenModePicker}
                  onRetryWrong={(id) => handleStartPaper(id, 'retry_wrong')}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="history">
          <div data-testid="exams-attempt-history" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="Lọc trạng thái bài làm"
                className="flex flex-wrap items-center gap-2"
              >
                {(
                  [
                    ['all', `Tất cả (${attemptCounts.all})`, 'exams-history-filter-all'],
                    [
                      'submitted',
                      `Đã nộp (${attemptCounts.submitted})`,
                      'exams-history-filter-submitted',
                    ],
                    [
                      'in_progress',
                      `Đang làm (${attemptCounts.inProgress})`,
                      'exams-history-filter-in-progress',
                    ],
                  ] as const
                ).map(([filterKey, label, testId]) => {
                  const active = historyFilter === filterKey;
                  return (
                    <button
                      key={filterKey}
                      type="button"
                      aria-pressed={active}
                      data-testid={testId}
                      onClick={() => setHistoryFilter(filterKey)}
                      className={cn(
                        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-foreground hover:bg-muted',
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {data.recent_attempts.length === 0 ? (
              <Empty>Bạn chưa có lượt làm bài kiểm tra hoặc luyện đề nào.</Empty>
            ) : filteredAttempts.length === 0 ? (
              <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border bg-muted/25 p-5">
                <p className="m-0 text-sm text-muted-foreground">
                  Không có lượt làm bài nào thuộc trạng thái đang chọn.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setHistoryFilter('all')}
                >
                  Xem tất cả
                </Button>
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl border border-border bg-card shadow-xs md:block">
                  <Table aria-label="Lịch sử làm bài">
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Bài làm</TableHead>
                        <TableHead>Kỹ năng</TableHead>
                        <TableHead>Chế độ</TableHead>
                        <TableHead>Thời gian</TableHead>
                        <TableHead>Kết quả</TableHead>
                        <TableHead className="text-right">
                          <span className="sr-only">Thao tác</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAttempts.map((attempt) => {
                        const title = formatExamPaperDisplay(attempt.paper_title).title;
                        const skills = resolveExamAttemptSkills(attempt, papersById);
                        const resultSummary = resolveExamAttemptResultSummary(attempt);
                        const isResume = attempt.status === 'in_progress';
                        return (
                          <TableRow key={attempt.id} data-testid="exams-history-row">
                            <TableCell className="max-w-xs">
                              <div className="flex flex-col gap-0.5">
                                <span className="font-semibold text-foreground">{title}</span>
                                <span className="text-xs text-muted-foreground">
                                  {resolveExamTrackLabel(attempt.exam_track)} · {attempt.cefr_level}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell className="text-xs text-foreground">
                              {formatExamSkillListShort(skills)}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  attempt.attempt_mode === 'exam' ||
                                  attempt.attempt_mode === 'adaptive'
                                    ? 'secondary'
                                    : 'outline'
                                }
                              >
                                {resolveExamAttemptModeLabel(attempt.attempt_mode)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground tabular-nums">
                              <div className="flex flex-col gap-0.5">
                                <span className="text-foreground">
                                  {fullDay(attempt.started_at)}
                                </span>
                                <span>{attempt.duration_minutes} phút</span>
                              </div>
                            </TableCell>
                            <TableCell className="tabular-nums">
                              <div className="flex flex-col items-start gap-1">
                                <Badge variant={resultSummary.badgeVariant}>
                                  {resultSummary.label}
                                </Badge>
                                {resultSummary.detail && (
                                  <span className="text-xs text-muted-foreground">
                                    {resultSummary.detail}
                                  </span>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button asChild variant={isResume ? 'default' : 'outline'} size="sm">
                                <Link
                                  to={buildExamAttemptLaunchUrl(attempt.id, null, enrollment.id)}
                                  state={{ returnTo }}
                                >
                                  {isResume ? 'Tiếp tục' : 'Xem lại'}
                                </Link>
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                <ol className="m-0 flex list-none flex-col gap-3 p-0 md:hidden">
                  {filteredAttempts.map((attempt) => {
                    const title = formatExamPaperDisplay(attempt.paper_title).title;
                    const skills = resolveExamAttemptSkills(attempt, papersById);
                    const resultSummary = resolveExamAttemptResultSummary(attempt);
                    const isResume = attempt.status === 'in_progress';
                    return (
                      <li
                        key={attempt.id}
                        data-testid="exams-history-mobile-card"
                        className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <strong className="break-words text-sm font-semibold text-foreground">
                              {title}
                            </strong>
                            <span className="text-xs text-muted-foreground">
                              {resolveExamTrackLabel(attempt.exam_track)} · {attempt.cefr_level}
                            </span>
                          </div>
                          <Badge variant={resultSummary.badgeVariant} className="shrink-0">
                            {resultSummary.label}
                          </Badge>
                        </div>

                        <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                          <div className="flex flex-col gap-0.5">
                            <dt className="text-muted-foreground">Kỹ năng</dt>
                            <dd className="m-0 font-medium text-foreground">
                              {formatExamSkillListShort(skills)}
                            </dd>
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <dt className="text-muted-foreground">Chế độ</dt>
                            <dd className="m-0 font-medium text-foreground">
                              {resolveExamAttemptModeLabel(attempt.attempt_mode)}
                            </dd>
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <dt className="text-muted-foreground">Thời gian</dt>
                            <dd className="m-0 font-medium text-foreground tabular-nums">
                              {fullDay(attempt.started_at)}
                            </dd>
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <dt className="text-muted-foreground">Kết quả</dt>
                            <dd className="m-0 font-medium text-foreground tabular-nums">
                              {resultSummary.detail ?? resultSummary.label}
                            </dd>
                          </div>
                        </dl>

                        <Button
                          asChild
                          variant={isResume ? 'default' : 'outline'}
                          size="sm"
                          className="w-full"
                        >
                          <Link
                            to={buildExamAttemptLaunchUrl(attempt.id, null, enrollment.id)}
                            state={{ returnTo }}
                          >
                            {isResume ? 'Tiếp tục' : 'Xem lại'}
                          </Link>
                        </Button>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </div>
        </TabsContent>
      </Tabs>

      <Dialog
        open={Boolean(modePicker)}
        onOpenChange={(open) => {
          if (!open && !action.busy) setModePicker(null);
        }}
      >
        <DialogContent
          workspaceShell="learner"
          data-testid="exam-mode-selector-dialog"
          className="sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>Chọn chế độ làm bài</DialogTitle>
            {modePicker && pickerDisplay && (
              <DialogDescription className="tabular-nums">
                {pickerDisplay.title} ({modePicker.paper.question_count} câu,{' '}
                {modePicker.paper.duration_minutes} phút)
              </DialogDescription>
            )}
          </DialogHeader>

          {modePicker && (
            <div className="flex flex-col gap-4">
              {actionErrorText && <Notice error>{actionErrorText}</Notice>}
              {pickerShortcuts.length > 1 && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold text-foreground">Bắt đầu từ kỹ năng</span>
                  <div
                    role="group"
                    aria-label="Chọn phạm vi bắt đầu"
                    className="flex flex-wrap gap-2"
                  >
                    <button
                      type="button"
                      aria-pressed={modePicker.focusSkill === null}
                      onClick={() =>
                        setModePicker((prev) => (prev ? { ...prev, focusSkill: null } : null))
                      }
                      className={cn(
                        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        modePicker.focusSkill === null
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-foreground hover:bg-muted',
                      )}
                    >
                      Toàn bộ đề
                    </button>
                    {pickerShortcuts.map((shortcut) => {
                      const selected = modePicker.focusSkill === shortcut.skill;
                      return (
                        <button
                          key={shortcut.skill}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setModePicker((prev) =>
                              prev ? { ...prev, focusSkill: shortcut.skill } : null,
                            )
                          }
                          className={cn(
                            'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                            selected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-card text-foreground hover:bg-muted',
                          )}
                        >
                          {shortcut.chipLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div role="group" aria-label="Chế độ làm bài" className="grid gap-2.5">
                <button
                  type="button"
                  disabled={pickerExamBlocked}
                  aria-pressed={modePicker.mode === 'exam'}
                  data-testid="exam-mode-option-exam"
                  onClick={() => setModePicker((prev) => (prev ? { ...prev, mode: 'exam' } : null))}
                  className={cn(
                    'flex min-h-11 cursor-pointer flex-col gap-1 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                    modePicker.mode === 'exam'
                      ? 'border-primary bg-learner-teal-soft/50'
                      : 'border-border bg-card hover:bg-muted/50',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {examModeMeta.label}
                    </span>
                    <Badge variant="secondary" className="tabular-nums">
                      {modePicker.paper.is_timed
                        ? `Bấm giờ ${modePicker.paper.duration_minutes} phút`
                        : 'Không bấm giờ'}
                    </Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {pickerExamBlocked
                      ? 'Đã hết lượt thi thử cho đề giảng viên giao.'
                      : examModeMeta.shortDescription}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!pickerPracticeAllowed}
                  aria-pressed={modePicker.mode === 'practice'}
                  data-testid="exam-mode-option-practice"
                  onClick={() =>
                    setModePicker((prev) => (prev ? { ...prev, mode: 'practice' } : null))
                  }
                  className={cn(
                    'flex min-h-11 cursor-pointer flex-col gap-1 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                    modePicker.mode === 'practice'
                      ? 'border-primary bg-learner-teal-soft/50'
                      : 'border-border bg-card hover:bg-muted/50',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      {practiceModeMeta.label}
                    </span>
                    <Badge variant="outline">Tự do tốc độ</Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {!pickerPracticeAllowed
                      ? 'Hoàn thành 1 lượt thi thử trước khi mở chế độ luyện tập.'
                      : practiceModeMeta.shortDescription}
                  </span>
                </button>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => setModePicker(null)}
            >
              Hủy
            </Button>
            {modePicker && (
              <Button
                type="button"
                disabled={
                  action.busy ||
                  (modePicker.mode === 'exam' && pickerExamBlocked) ||
                  (modePicker.mode === 'practice' && !pickerPracticeAllowed)
                }
                data-testid="exam-mode-confirm-btn"
                onClick={() =>
                  handleStartPaper(modePicker.paper.id, modePicker.mode, modePicker.focusSkill)
                }
              >
                <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
                {action.busy
                  ? 'Đang khởi tạo…'
                  : modePicker.mode === 'exam'
                    ? 'Bắt đầu Thi thử'
                    : 'Bắt đầu Luyện tập'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={catDialogOpen} onOpenChange={handleCatDialogOpenChange}>
        <DialogContent workspaceShell="learner" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Kiểm tra thích ứng</DialogTitle>
            <DialogDescription>
              Độ khó từng câu hỏi tự động điều chỉnh từ A2 đến C2 theo câu trả lời thực tế của bạn
              (6–16 câu, chấm chuẩn tự động trên Kho đề chuẩn hóa).
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <Field id="cat-track" label="Khung đề ưu tiên">
              <ToggleGroup
                type="single"
                value={catTrack}
                onValueChange={(val) => {
                  if (val) setCatTrack(val as ExamTrack);
                }}
              >
                <ToggleGroupItem value="ielts">IELTS</ToggleGroupItem>
                <ToggleGroupItem value="toeic">TOEIC</ToggleGroupItem>
                <ToggleGroupItem value="cefr">CEFR</ToggleGroupItem>
                <ToggleGroupItem value="general">Tổng hợp</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field id="cat-skills" label="Kỹ năng kiểm tra (trắc nghiệm chuẩn hóa)">
              <ToggleGroup
                type="multiple"
                value={catSkills}
                onValueChange={(vals) => {
                  if (vals.length > 0) setCatSkills(vals as Array<'listening' | 'reading'>);
                }}
              >
                <ToggleGroupItem value="listening">Nghe hiểu</ToggleGroupItem>
                <ToggleGroupItem value="reading">Đọc hiểu</ToggleGroupItem>
              </ToggleGroup>
            </Field>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => handleCatDialogOpenChange(false)}
            >
              Hủy
            </Button>
            <Button type="button" disabled={action.busy} onClick={handleStartAdaptiveCat}>
              <IconTargetArrow data-icon="inline-start" aria-hidden="true" />
              {action.busy ? 'Đang khởi tạo…' : 'Bắt đầu kiểm tra thích ứng'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
