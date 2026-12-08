import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  IconBolt,
  IconCheck,
  IconClock,
  IconFileCheck,
  IconPaperclip,
  IconPlayerPlay,
  IconRefresh,
  IconSparkles,
  IconTargetArrow,
} from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, request, useAction, useLoad } from '../api';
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
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import {
  BEAUTIFUL_SHADOW_LG,
  BEAUTIFUL_SHADOW_SM,
  resolveExamSkillLabel,
  resolveExamTrackLabel,
  type ExamHubResponse,
  type ExamPaperSummary,
  type ExamSkill,
  type ExamTrack,
} from './exams-utils';

type ExamHubTab = 'assigned' | 'ai' | 'bank' | 'history';
type CefrOption = 'A2' | 'B1' | 'B2' | 'C1';

function parseHubTab(raw: string | null): ExamHubTab {
  if (raw === 'ai' || raw === 'bank' || raw === 'history') return raw;
  return 'assigned';
}

function PaperCard({
  paper,
  busy,
  onStart,
}: {
  paper: ExamPaperSummary;
  busy: boolean;
  onStart: (paperId: string, mode: 'exam' | 'practice' | 'retry_wrong') => void;
}) {
  const canPractice = paper.source_type === 'bank' || paper.visibility === 'library';
  const latestResume =
    paper.latest_attempt_status === 'in_progress' ? paper.latest_attempt_id : null;
  const maxAttempts = paper.assignment?.max_attempts;
  const limitReached =
    !canPractice &&
    typeof maxAttempts === 'number' &&
    paper.attempts_count >= maxAttempts &&
    !latestResume;

  return (
    <Card className="justify-between">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{resolveExamTrackLabel(paper.exam_track)}</Badge>
          <Badge variant="outline">{paper.cefr_level}</Badge>
          <Badge variant="outline">
            <IconClock data-icon="inline-start" aria-hidden="true" />
            {paper.duration_minutes} phút · {paper.question_count} câu
          </Badge>
          {paper.attachment_count > 0 && (
            <Badge variant="outline">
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
                  ? `Kết hợp kho chuẩn (${paper.learning_package.retrieved_count}) + AI (${paper.learning_package.generated_count})`
                  : 'AI biên soạn'}
            </Badge>
          )}
          {paper.best_percent !== null && (
            <Badge variant={paper.best_percent >= paper.pass_percent ? 'default' : 'secondary'}>
              Cao nhất {paper.best_percent}%
            </Badge>
          )}
        </div>
        <CardTitle className="w-full pt-1">{paper.title}</CardTitle>
        {paper.summary && <CardDescription>{paper.summary}</CardDescription>}
      </CardHeader>

      <CardContent className="flex flex-col gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap gap-1.5">
          {paper.focus_skills.map((skill) => (
            <span
              key={skill}
              className="rounded-md bg-muted px-2 py-0.5 font-medium text-foreground"
            >
              {resolveExamSkillLabel(skill)}
            </span>
          ))}
        </div>
        {paper.learning_package?.validation.summary && (
          <p className="m-0 text-muted-foreground">{paper.learning_package.validation.summary}</p>
        )}
        {paper.assignment?.due_at && (
          <p className="m-0">
            Hạn nộp: <strong className="text-foreground">{fullDay(paper.assignment.due_at)}</strong>
            {typeof maxAttempts === 'number' && ` · Lượt ${paper.attempts_count}/${maxAttempts}`}
          </p>
        )}
        {paper.assignment?.note && <p className="m-0">Ghi chú: {paper.assignment.note}</p>}
      </CardContent>

      <CardFooter className="flex flex-wrap gap-2 border-t border-border/60 pt-4">
        {latestResume ? (
          <Button asChild size="sm">
            <Link to={`/student/de-thi/lam-bai/${latestResume}`}>
              <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
              Làm tiếp
            </Link>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            disabled={busy || limitReached}
            onClick={() => onStart(paper.id, 'exam')}
          >
            <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
            {limitReached ? 'Hết lượt thi' : canPractice ? 'Thi thử' : 'Bắt đầu làm'}
          </Button>
        )}
        {canPractice && !latestResume && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => onStart(paper.id, 'practice')}
          >
            <IconBolt data-icon="inline-start" aria-hidden="true" />
            Ôn luyện
          </Button>
        )}
        {paper.wrong_question_count > 0 && !latestResume && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => onStart(paper.id, 'retry_wrong')}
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
  const [params, setParams] = useSearchParams();
  const activeTab = parseHubTab(params.get('tab'));
  const [trackFilter, setTrackFilter] = useState<'all' | ExamTrack>('all');
  const [skillFilter, setSkillFilter] = useState<'all' | ExamSkill>('all');

  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiTrack, setAiTrack] = useState<ExamTrack>('ielts');
  const [aiCefr, setAiCefr] = useState<CefrOption>('B2');
  const [aiSkills, setAiSkills] = useState<ExamSkill[]>(['reading', 'writing']);
  const [aiDuration, setAiDuration] = useState('15');
  const [aiTopic, setAiTopic] = useState('');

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

  function setTab(nextTab: string) {
    const next = new URLSearchParams(params);
    next.set('tab', nextTab);
    setParams(next, { replace: true });
  }

  function handleStartPaper(paperId: string, mode: 'exam' | 'practice' | 'retry_wrong') {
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
      void navigate(`/student/de-thi/lam-bai/${started.attempt.id}`);
    });
  }

  function handleGenerateAiExam() {
    void action.run(async () => {
      const generated = await action.send<{ id: string }>('/exams/ai-generate', {
        method: 'POST',
        timeoutMs: AI_REQUEST_TIMEOUT_MS,
        body: {
          enrollment_id: enrollment.id,
          exam_track: aiTrack,
          cefr_level: aiCefr,
          focus_skills: aiSkills.length > 0 ? aiSkills : ['reading'],
          duration_minutes: Number(aiDuration) || 15,
          ...(aiTopic.trim() && { topic_hint: aiTopic.trim() }),
        },
      });
      const started = await action.send<{ attempt: { id: string } }>(
        `/exams/papers/${generated.id}/attempts`,
        {
          method: 'POST',
          body: {
            enrollment_id: enrollment.id,
            attempt_mode: 'exam',
          },
        },
      );
      setAiDialogOpen(false);
      void navigate(`/student/de-thi/lam-bai/${started.attempt.id}`);
    });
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
      void navigate(`/student/de-thi/lam-bai/${started.attempt.id}`);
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

  if (result.state === 'error') {
    return (
      <Notice error>
        {result.message}{' '}
        <Button type="button" variant="outline" size="sm" onClick={reload}>
          Thử lại
        </Button>
      </Notice>
    );
  }

  const data = result.data;
  const filteredBank = data.practice_bank.filter((paper) => {
    if (trackFilter !== 'all' && paper.exam_track !== trackFilter) return false;
    if (skillFilter !== 'all' && !paper.focus_skills.includes(skillFilter)) return false;
    return true;
  });

  const actionErrorText = action.error || undefined;

  return (
    <div className="flex flex-col gap-6">
      <Heading
        title="Thi & Luyện đề"
        description="Kiểm tra theo lộ trình giảng viên, đề AI bám điểm yếu và kho luyện đề có giải thích."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild>
              <Link to={`/student/de-thi/tao-de?ho-so=${encodeURIComponent(enrollment.id)}`}>
                <IconSparkles data-icon="inline-start" aria-hidden="true" />
                Tạo đề thi mới
              </Link>
            </Button>
            <Button type="button" variant="secondary" onClick={() => setCatDialogOpen(true)}>
              <IconTargetArrow data-icon="inline-start" aria-hidden="true" />
              Kiểm tra thích ứng
            </Button>
            <Button type="button" variant="outline" onClick={() => setAiDialogOpen(true)}>
              Tạo nhanh
            </Button>
          </div>
        }
      />

      {actionErrorText && <Notice error>{actionErrorText}</Notice>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className={cn('rounded-xl border border-border bg-card p-4', BEAUTIFUL_SHADOW_SM)}>
          <p className="m-0 text-xs font-medium text-muted-foreground">Bài được giao</p>
          <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
            {data.summary.pending_assigned}
          </p>
        </div>
        <div className={cn('rounded-xl border border-border bg-card p-4', BEAUTIFUL_SHADOW_SM)}>
          <p className="m-0 text-xs font-medium text-muted-foreground">Điểm trung bình</p>
          <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
            {data.summary.avg_percent !== null ? `${data.summary.avg_percent}%` : '—'}
          </p>
        </div>
        <div className={cn('rounded-xl border border-border bg-card p-4', BEAUTIFUL_SHADOW_SM)}>
          <p className="m-0 text-xs font-medium text-muted-foreground">Lượt đã hoàn thành</p>
          <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
            {data.summary.completed_count}
          </p>
        </div>
        <div className={cn('rounded-xl border border-border bg-card p-4', BEAUTIFUL_SHADOW_SM)}>
          <p className="m-0 text-xs font-medium text-muted-foreground">Câu sai cần ôn</p>
          <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
            {data.summary.wrong_questions_total}
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setTab} className="gap-4">
        <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="assigned">Giảng viên giao ({data.assigned_exams.length})</TabsTrigger>
          <TabsTrigger value="ai">AI ra đề ({data.ai_exams.length})</TabsTrigger>
          <TabsTrigger value="bank">Kho luyện đề ({data.practice_bank.length})</TabsTrigger>
          <TabsTrigger value="history">Lịch sử ({data.recent_attempts.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="assigned">
          {data.assigned_exams.length === 0 ? (
            <Empty>
              Giảng viên chưa giao bài kiểm tra nào cho hồ sơ này. Bạn có thể chọn đề ở Kho luyện đề
              hoặc bấm AI ra đề kiểm tra.
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {data.assigned_exams.map((paper) => (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  busy={action.busy}
                  onStart={handleStartPaper}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="ai" className="flex flex-col gap-4">
          {data.kg_focus_topics.length > 0 && (
            <div
              className={cn(
                'flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/50 px-4 py-3 text-xs',
                BEAUTIFUL_SHADOW_SM,
              )}
            >
              <IconTargetArrow className="size-4 text-primary" aria-hidden="true" />
              <span className="font-semibold text-foreground">Trọng tâm Knowledge Graph:</span>
              {data.kg_focus_topics.map((topic) => (
                <Badge key={topic} variant="secondary">
                  {topic}
                </Badge>
              ))}
            </div>
          )}

          {data.ai_exams.length === 0 ? (
            <Empty
              action={
                <Button asChild>
                  <Link to={`/student/de-thi/tao-de?ho-so=${encodeURIComponent(enrollment.id)}`}>
                    <IconSparkles data-icon="inline-start" aria-hidden="true" />
                    Tạo đề thi đầu tiên (Kho đề / AI)
                  </Link>
                </Button>
              }
            >
              Chưa có đề kiểm tra AI nào. Hệ thống sẽ tạo đề bám sát kỹ năng yếu và bấm giờ nộp bài
              tự động.
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {data.ai_exams.map((paper) => (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  busy={action.busy}
                  onStart={handleStartPaper}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="bank" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ToggleGroup
              type="single"
              value={trackFilter}
              onValueChange={(val) => {
                if (val) setTrackFilter(val as 'all' | ExamTrack);
              }}
              aria-label="Lọc theo kỳ thi"
            >
              <ToggleGroupItem value="all">Tất cả</ToggleGroupItem>
              <ToggleGroupItem value="ielts">IELTS</ToggleGroupItem>
              <ToggleGroupItem value="toeic">TOEIC</ToggleGroupItem>
              <ToggleGroupItem value="general">Giao tiếp</ToggleGroupItem>
              <ToggleGroupItem value="cefr">CEFR</ToggleGroupItem>
            </ToggleGroup>

            <ToggleGroup
              type="single"
              value={skillFilter}
              onValueChange={(val) => {
                if (val) setSkillFilter(val as 'all' | ExamSkill);
              }}
              aria-label="Lọc theo kỹ năng"
            >
              <ToggleGroupItem value="all">Mọi kỹ năng</ToggleGroupItem>
              <ToggleGroupItem value="listening">Nghe</ToggleGroupItem>
              <ToggleGroupItem value="reading">Đọc &amp; Từ vựng</ToggleGroupItem>
              <ToggleGroupItem value="writing">Viết</ToggleGroupItem>
              <ToggleGroupItem value="speaking">Nói</ToggleGroupItem>
            </ToggleGroup>
          </div>

          {filteredBank.length === 0 ? (
            <Empty>Không có đề luyện phù hợp bộ lọc đang chọn.</Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredBank.map((paper) => (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  busy={action.busy}
                  onStart={handleStartPaper}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="history">
          {data.recent_attempts.length === 0 ? (
            <Empty>Bạn chưa có lượt làm bài kiểm tra hoặc luyện đề nào.</Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {data.recent_attempts.map((attempt) => (
                <div
                  key={attempt.id}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4',
                    BEAUTIFUL_SHADOW_SM,
                  )}
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <IconFileCheck className="size-4 text-primary" aria-hidden="true" />
                      <strong className="text-sm text-foreground">{attempt.paper_title}</strong>
                      <Badge variant="outline">
                        {attempt.attempt_mode === 'practice'
                          ? 'Ôn luyện'
                          : attempt.attempt_mode === 'retry_wrong'
                            ? 'Ôn câu sai'
                            : 'Thi bấm giờ'}
                      </Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {fullDay(attempt.started_at)} ·{' '}
                      {attempt.status === 'in_progress'
                        ? 'Đang làm dở'
                        : attempt.needs_teacher_review
                          ? `Điểm tự động ${attempt.auto_score}/${attempt.max_score} · Chờ chấm tự luận`
                          : `${attempt.total_score}/${attempt.max_score} điểm (${attempt.percent_score}%)`}
                    </span>
                  </div>
                  <Button
                    asChild
                    variant={attempt.status === 'in_progress' ? 'default' : 'outline'}
                    size="sm"
                  >
                    <Link to={`/student/de-thi/lam-bai/${attempt.id}`}>
                      {attempt.status === 'in_progress' ? 'Làm tiếp' : 'Xem chi tiết'}
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={aiDialogOpen} onOpenChange={setAiDialogOpen}>
        <DialogContent workspaceShell="learner" className={cn('sm:max-w-lg', BEAUTIFUL_SHADOW_LG)}>
          <DialogHeader>
            <DialogTitle>AI ra đề kiểm tra cá nhân hóa</DialogTitle>
            <DialogDescription>
              Đề thi bấm giờ được tạo theo trình độ và các điểm yếu từ Knowledge Graph của bạn.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <Field id="ai-exam-track" label="Mục tiêu đề">
              <ToggleGroup
                type="single"
                value={aiTrack}
                onValueChange={(val) => {
                  if (val) setAiTrack(val as ExamTrack);
                }}
              >
                <ToggleGroupItem value="ielts">IELTS</ToggleGroupItem>
                <ToggleGroupItem value="toeic">TOEIC</ToggleGroupItem>
                <ToggleGroupItem value="cefr">CEFR</ToggleGroupItem>
                <ToggleGroupItem value="general">Giao tiếp</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field id="ai-exam-cefr" label="Trình độ">
              <ToggleGroup
                type="single"
                value={aiCefr}
                onValueChange={(val) => {
                  if (val) setAiCefr(val as CefrOption);
                }}
              >
                <ToggleGroupItem value="A2">A2</ToggleGroupItem>
                <ToggleGroupItem value="B1">B1</ToggleGroupItem>
                <ToggleGroupItem value="B2">B2</ToggleGroupItem>
                <ToggleGroupItem value="C1">C1</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field
              id="ai-exam-skills"
              label="Kỹ năng trọng tâm (ưu tiên truy xuất kho đề chuẩn hóa)"
            >
              <ToggleGroup
                type="multiple"
                value={aiSkills}
                onValueChange={(vals) => {
                  if (vals.length > 0) setAiSkills(vals as ExamSkill[]);
                }}
              >
                <ToggleGroupItem value="listening">Nghe</ToggleGroupItem>
                <ToggleGroupItem value="reading">Đọc</ToggleGroupItem>
                <ToggleGroupItem value="writing">Viết</ToggleGroupItem>
                <ToggleGroupItem value="speaking">Nói</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field id="ai-exam-duration" label="Thời lượng làm bài">
              <ToggleGroup
                type="single"
                value={aiDuration}
                onValueChange={(val) => {
                  if (val) setAiDuration(val);
                }}
              >
                <ToggleGroupItem value="10">10 phút</ToggleGroupItem>
                <ToggleGroupItem value="15">15 phút</ToggleGroupItem>
                <ToggleGroupItem value="20">20 phút</ToggleGroupItem>
                <ToggleGroupItem value="30">30 phút</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field id="ai-exam-topic" label="Chủ đề muốn tập trung (tùy chọn)">
              <Input
                id="ai-exam-topic"
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder="VD: Thuyết trình sản phẩm, viết email từ chối khéo..."
                maxLength={120}
              />
            </Field>

            {data.kg_focus_topics.length > 0 && (
              <p className="m-0 flex items-center gap-1.5 text-xs text-muted-foreground">
                <IconCheck className="size-4 text-primary" aria-hidden="true" />
                Tự động lồng ghép điểm yếu: {data.kg_focus_topics.slice(0, 2).join(', ')}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => setAiDialogOpen(false)}
            >
              Hủy
            </Button>
            <Button type="button" disabled={action.busy} onClick={handleGenerateAiExam}>
              <IconSparkles data-icon="inline-start" aria-hidden="true" />
              {action.busy ? 'Đang tạo đề…' : 'Tạo đề & Bắt đầu thi'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={catDialogOpen} onOpenChange={handleCatDialogOpenChange}>
        <DialogContent workspaceShell="learner" className={cn('sm:max-w-md', BEAUTIFUL_SHADOW_LG)}>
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
