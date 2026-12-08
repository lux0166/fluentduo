import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  IconArrowLeft,
  IconBolt,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconCircle,
  IconDatabase,
  IconFileDescription,
  IconLoader2,
  IconMinus,
  IconPlayerPlay,
  IconPlus,
  IconRefresh,
  IconSettings,
  IconSparkles,
  IconStack2,
  IconTargetArrow,
  IconX,
} from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, request, useAction, useLoad } from '../api';
import type { Enrollment } from '../api';
import { Notice } from '../ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import {
  resolveDefaultExamLevelId,
  STUDIO_DEFAULT_GOAL,
  STUDIO_DEFAULT_LEVEL,
  STUDIO_GOAL_PRESETS,
  STUDIO_LEVEL_OPTIONS,
  STUDIO_PROGRESS_STAGES,
  STUDIO_SKILL_BAR_CLASSES,
} from './exam-studio-shared';
import { loadStudentPceRoadmap } from '../pce/pce-data';
import {
  clampExamDurationInput,
  computeExamSkillBlueprint,
  estimateExamDurationMinutes,
  resolveExamGenerationModeLabel,
  resolveExamSkillLabel,
  resolveExamSkillSectionLabel,
  resolveExamTrackLabel,
  SKILL_SECTION_ORDER,
  type ExamGenerationMode,
  type ExamHubResponse,
  type ExamPaperDetail,
  type ExamSkill,
} from './exams-utils';

const DEFAULT_GOAL = STUDIO_DEFAULT_GOAL;
const GOAL_PRESETS = STUDIO_GOAL_PRESETS;
const DEFAULT_LEVEL = STUDIO_DEFAULT_LEVEL;
const LEVEL_OPTIONS = STUDIO_LEVEL_OPTIONS;
const SKILL_BAR_CLASSES = STUDIO_SKILL_BAR_CLASSES;
const PROGRESS_STAGES = STUDIO_PROGRESS_STAGES;

type WizardStep = 1 | 2 | 3;

export function ExamGeneratorPage({ enrollment }: { enrollment: Enrollment }) {
  const navigate = useNavigate();
  const action = useAction();

  const hubLoad = useLoad(`exam-generator-hub:${enrollment.id}`, (signal) =>
    request<ExamHubResponse>(
      '/exams/student-hub?enrollment_id=' + encodeURIComponent(enrollment.id),
      { signal },
    ),
  );
  const roadmapLoad = useLoad(`exam-generator-roadmap:${enrollment.id}`, (signal) =>
    loadStudentPceRoadmap(signal, enrollment.id).catch(() => null),
  );

  const [goalId, setGoalId] = useState<string>('entry_assessment');
  const [levelId, setLevelId] = useState<string>('A2_B1');
  const levelTouchedRef = useRef(false);

  const roadmapFramework =
    roadmapLoad.result.state === 'ready' ? (roadmapLoad.result.data?.framework ?? null) : null;
  useEffect(() => {
    if (levelTouchedRef.current || !roadmapFramework) return;
    setLevelId(resolveDefaultExamLevelId(roadmapFramework.entry_cefr, roadmapFramework.target_cefr));
  }, [roadmapFramework]);
  const [selectedSkills, setSelectedSkills] = useState<ExamSkill[]>([
    'listening',
    'speaking',
    'reading',
    'writing',
  ]);
  const [questionCount, setQuestionCount] = useState<number>(16);
  const [topics, setTopics] = useState<string[]>(['Giao tiếp công việc', 'Đời sống hằng ngày']);
  const [addingTopic, setAddingTopic] = useState(false);
  const [topicDraft, setTopicDraft] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [generationMode, setGenerationMode] = useState<ExamGenerationMode>('retrieval_first');
  const [customDuration, setCustomDuration] = useState<number | null>(null);
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const [autoStartExam, setAutoStartExam] = useState(false);

  const [step, setStep] = useState<WizardStep>(1);
  const [progressPercent, setProgressPercent] = useState(0);
  const [generatedPaper, setGeneratedPaper] = useState<ExamPaperDetail | null>(null);
  const progressTimerRef = useRef<number | null>(null);

  const goal = useMemo(() => GOAL_PRESETS.find((g) => g.id === goalId) ?? DEFAULT_GOAL, [goalId]);
  const level = useMemo(
    () => LEVEL_OPTIONS.find((l) => l.id === levelId) ?? DEFAULT_LEVEL,
    [levelId],
  );

  const estimatedMinutes = useMemo(
    () => customDuration ?? estimateExamDurationMinutes(questionCount, selectedSkills),
    [customDuration, questionCount, selectedSkills],
  );

  const predictedBlueprint = useMemo(
    () => computeExamSkillBlueprint(questionCount, selectedSkills),
    [questionCount, selectedSkills],
  );

  const displayedBlueprint = useMemo(() => {
    if (step === 3 && generatedPaper && generatedPaper.questions.length > 0) {
      const total = generatedPaper.questions.length;
      const counts = new Map<ExamSkill, number>();
      for (const q of generatedPaper.questions) {
        counts.set(q.skill, (counts.get(q.skill) ?? 0) + 1);
      }
      return SKILL_SECTION_ORDER.filter((s) => (counts.get(s) ?? 0) > 0).map((skill) => {
        const count = counts.get(skill) ?? 0;
        return {
          skill,
          label: resolveExamSkillSectionLabel(skill),
          count,
          percent: Math.round((count / total) * 100),
        };
      });
    }
    return predictedBlueprint;
  }, [generatedPaper, predictedBlueprint, step]);

  useEffect(() => {
    return () => {
      if (progressTimerRef.current !== null) {
        window.clearInterval(progressTimerRef.current);
      }
    };
  }, []);

  function toggleSkill(skill: ExamSkill) {
    setSelectedSkills((prev) => {
      if (prev.includes(skill)) {
        if (prev.length <= 1) return prev;
        return prev.filter((s) => s !== skill);
      }
      return SKILL_SECTION_ORDER.filter((s) => s === skill || prev.includes(s));
    });
  }

  function adjustQuestionCount(delta: number) {
    setQuestionCount((prev) => Math.max(4, Math.min(40, prev + delta)));
  }

  function addTopic() {
    const clean = topicDraft.trim();
    if (!clean) {
      setAddingTopic(false);
      return;
    }
    setTopics((prev) => (prev.includes(clean) || prev.length >= 5 ? prev : [...prev, clean]));
    setTopicDraft('');
    setAddingTopic(false);
  }

  function removeTopic(item: string) {
    setTopics((prev) => prev.filter((t) => t !== item));
  }

  function startProgressTicker() {
    if (progressTimerRef.current !== null) {
      window.clearInterval(progressTimerRef.current);
    }
    setProgressPercent(18);
    progressTimerRef.current = window.setInterval(() => {
      setProgressPercent((prev) => {
        if (prev >= 90) return prev;
        const bump = prev < 45 ? 9 : prev < 72 ? 6 : 3;
        return Math.min(90, prev + bump);
      });
    }, 650);
  }

  function stopProgressTicker(finalValue: number) {
    if (progressTimerRef.current !== null) {
      window.clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    setProgressPercent(finalValue);
  }

  async function launchAttempt(paperId: string, mode: 'exam' | 'practice') {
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
  }

  function handleGenerate() {
    const effectiveDuration =
      durationDraft !== null
        ? clampExamDurationInput(durationDraft, 5, 120, estimatedMinutes)
        : estimatedMinutes;
    if (durationDraft !== null) {
      setCustomDuration(durationDraft.trim() ? effectiveDuration : null);
      setDurationDraft(null);
    }
    setStep(2);
    setGeneratedPaper(null);
    startProgressTicker();

    void action.run(async () => {
      try {
        const topicHint = topics.join(', ').slice(0, 120);
        const created = await action.send<ExamPaperDetail>('/exams/ai-generate', {
          method: 'POST',
          timeoutMs: AI_REQUEST_TIMEOUT_MS,
          body: {
            enrollment_id: enrollment.id,
            exam_track: goal.track,
            cefr_level: level.cefr,
            focus_skills: selectedSkills,
            duration_minutes: effectiveDuration,
            question_count: questionCount,
            objective: goal.objective,
            generation_mode: generationMode,
            ...(topicHint ? { topic_hint: topicHint } : {}),
          },
        });
        stopProgressTicker(100);
        setGeneratedPaper(created);
        setStep(3);
        if (autoStartExam) {
          await launchAttempt(created.id, 'exam');
        }
      } catch (err) {
        stopProgressTicker(0);
        setStep(1);
        throw err;
      }
    });
  }

  function handleStartGenerated(mode: 'exam' | 'practice') {
    if (!generatedPaper) return;
    void action.run(async () => {
      await launchAttempt(generatedPaper.id, mode);
    });
  }

  const backHref = `/student/de-thi?ho-so=${encodeURIComponent(enrollment.id)}`;
  const kgFocusTopics = hubLoad.result.state === 'ready' ? hubLoad.result.data.kg_focus_topics : [];
  const activeStageIdx =
    progressPercent >= 96
      ? 4
      : progressPercent >= 80
        ? 3
        : progressPercent >= 50
          ? 2
          : progressPercent >= 25
            ? 1
            : 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" className="mt-0.5 shrink-0 rounded-full">
            <Link to={backHref} aria-label="Quay về Thi & Luyện đề">
              <IconArrowLeft aria-hidden="true" />
            </Link>
          </Button>
          <div>
            <h1 className="m-0 text-2xl font-semibold tracking-tight text-foreground">
              Tạo đề thi
            </h1>
            <p className="m-0 mt-1 text-sm text-muted-foreground">
              Tạo đề đánh giá phù hợp với mục tiêu và trình độ của bạn, ưu tiên kho đề chuẩn hóa
              hoặc để AI biên soạn trực tiếp.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={`${backHref}&tab=bank`}>
              <IconDatabase data-icon="inline-start" aria-hidden="true" />
              Kho đề chuẩn hóa
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={`${backHref}&tab=history`}>Lịch sử thi thử</Link>
          </Button>
        </div>
      </div>

      {action.error && <Notice error>{action.error}</Notice>}

      <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Left column: Cấu hình đề thi */}
        <Card className="h-fit border-border bg-card shadow-xs">
          <CardHeader className="pb-2.5">
            <CardTitle className="text-base">Cấu hình đề thi</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="exam-gen-goal" className="text-xs font-semibold text-foreground">
                Mục tiêu
              </label>
              <NativeSelect
                id="exam-gen-goal"
                value={goalId}
                disabled={action.busy}
                onChange={(e) => setGoalId(e.target.value)}
              >
                {GOAL_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="exam-gen-level" className="text-xs font-semibold text-foreground">
                Cấp độ
              </label>
              <NativeSelect
                id="exam-gen-level"
                value={levelId}
                disabled={action.busy}
                onChange={(e) => {
                  levelTouchedRef.current = true;
                  setLevelId(e.target.value);
                }}
              >
                {LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-foreground">Kỹ năng</span>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
                {SKILL_SECTION_ORDER.map((skill) => {
                  const checked = selectedSkills.includes(skill);
                  const shortLabel =
                    skill === 'listening'
                      ? 'Nghe'
                      : skill === 'speaking'
                        ? 'Nói'
                        : skill === 'reading'
                          ? 'Đọc'
                          : 'Viết';
                  const checkboxId = `exam-gen-skill-${skill}`;
                  return (
                    <label
                      key={skill}
                      htmlFor={checkboxId}
                      className={cn(
                        'flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors',
                        checked
                          ? 'border-primary/40 bg-primary/5 text-foreground'
                          : 'border-border bg-background text-muted-foreground hover:bg-muted/50',
                      )}
                    >
                      <Checkbox
                        id={checkboxId}
                        aria-label={`Chọn kỹ năng ${shortLabel}`}
                        checked={checked}
                        disabled={action.busy}
                        onCheckedChange={() => toggleSkill(skill)}
                      />
                      <span>{shortLabel}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-foreground">Số lượng câu hỏi</span>
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center rounded-lg border border-input bg-background">
                  <button
                    type="button"
                    disabled={action.busy || questionCount <= 4}
                    onClick={() => adjustQuestionCount(-2)}
                    aria-label="Giảm số câu hỏi"
                    className="inline-flex size-11 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <IconMinus size={15} aria-hidden="true" />
                  </button>
                  <span className="min-w-12 text-center text-sm font-semibold text-foreground tabular-nums">
                    {questionCount}
                  </span>
                  <button
                    type="button"
                    disabled={action.busy || questionCount >= 40}
                    onClick={() => adjustQuestionCount(2)}
                    aria-label="Tăng số câu hỏi"
                    className="inline-flex size-11 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <IconPlus size={15} aria-hidden="true" />
                  </button>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  ≈ {Math.max(5, estimatedMinutes - 5)} – {estimatedMinutes + 10} phút
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[8, 16, 24, 40].map((presetCount) => (
                  <button
                    key={presetCount}
                    type="button"
                    disabled={action.busy}
                    onClick={() => {
                      setQuestionCount(presetCount);
                      setCustomDuration(null);
                      setDurationDraft(null);
                    }}
                    className={cn(
                      'inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3.5 text-xs font-medium transition-colors',
                      questionCount === presetCount
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted',
                    )}
                  >
                    {presetCount} câu
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-foreground">Bối cảnh / Chủ đề</span>
              <div className="flex flex-wrap gap-1.5">
                {topics.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    disabled={action.busy}
                    aria-label={`Xóa chủ đề ${topic}`}
                    onClick={() => removeTopic(topic)}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-muted/60 px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>{topic}</span>
                    <IconX size={13} className="text-muted-foreground" aria-hidden="true" />
                  </button>
                ))}
                {addingTopic ? (
                  <div className="flex w-full items-center gap-1.5 pt-1">
                    <Input
                      value={topicDraft}
                      onChange={(e) => setTopicDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addTopic();
                        }
                      }}
                      placeholder="VD: Phỏng vấn xin việc, du lịch..."
                      maxLength={50}
                      className="min-h-11 text-xs"
                    />
                    <Button type="button" size="sm" variant="outline" onClick={addTopic}>
                      Thêm
                    </Button>
                  </div>
                ) : (
                  topics.length < 5 && (
                    <button
                      type="button"
                      disabled={action.busy}
                      onClick={() => setAddingTopic(true)}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full border border-dashed border-border px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                    >
                      <IconPlus size={12} aria-hidden="true" />
                      <span>Thêm chủ đề</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Collapsible Tùy chọn nâng cao */}
            <div className="rounded-xl border border-border bg-muted/25">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold text-foreground"
              >
                <span className="inline-flex items-center gap-2">
                  <IconSettings size={15} className="text-muted-foreground" aria-hidden="true" />
                  <span>Tùy chọn nâng cao (Kho đề chuẩn hóa / AI)</span>
                </span>
                {advancedOpen ? (
                  <IconChevronUp size={15} className="text-muted-foreground" aria-hidden="true" />
                ) : (
                  <IconChevronDown size={15} className="text-muted-foreground" aria-hidden="true" />
                )}
              </button>

              {advancedOpen && (
                <div className="flex flex-col gap-3 border-t border-border/70 px-3 py-3 text-xs">
                  <div className="flex flex-col gap-1.5">
                    <span className="font-semibold text-foreground">Nguồn đề thi</span>
                    {(
                      [
                        {
                          value: 'retrieval_first',
                          title: 'Tự động (Kho đề chuẩn hóa + AI bổ sung)',
                          desc: 'Ưu tiên câu chuẩn từ kho đề chuẩn hóa, AI chỉ bù phần thiếu.',
                        },
                        {
                          value: 'retrieval_only',
                          title: 'Chỉ lấy từ ngân hàng đề chuẩn hóa',
                          desc: '100% câu hỏi từ kho đề chuẩn hóa, phản hồi cực nhanh.',
                        },
                        {
                          value: 'generate_only',
                          title: 'AI tạo mới hoàn toàn',
                          desc: 'Alex AI biên soạn mới theo đúng bối cảnh & chủ đề bạn nhập.',
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={action.busy}
                        onClick={() => setGenerationMode(opt.value)}
                        className={cn(
                          'flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors',
                          generationMode === opt.value
                            ? 'border-primary bg-primary/8 text-foreground'
                            : 'border-border bg-card text-muted-foreground hover:bg-muted/50',
                        )}
                      >
                        <span className="font-semibold text-foreground">{opt.title}</span>
                        <span className="text-[11px] text-muted-foreground">{opt.desc}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor="exam-gen-duration" className="font-semibold text-foreground">
                      Thời lượng bấm giờ (phút)
                    </label>
                    <Input
                      id="exam-gen-duration"
                      type="number"
                      min={5}
                      max={120}
                      value={durationDraft ?? String(estimatedMinutes)}
                      disabled={action.busy}
                      onChange={(e) => {
                        setDurationDraft(e.target.value);
                      }}
                      onBlur={() => {
                        if (durationDraft === null) return;
                        if (!durationDraft.trim()) {
                          setCustomDuration(null);
                        } else {
                          setCustomDuration(
                            clampExamDurationInput(durationDraft, 5, 120, estimatedMinutes),
                          );
                        }
                        setDurationDraft(null);
                      }}
                      className="min-h-11 text-xs"
                    />
                  </div>

                  <label
                    htmlFor="exam-gen-auto-start"
                    className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-foreground"
                  >
                    <Checkbox
                      id="exam-gen-auto-start"
                      aria-label="Vào phòng thi ngay sau khi tạo xong"
                      checked={autoStartExam}
                      disabled={action.busy}
                      onCheckedChange={(v) => setAutoStartExam(Boolean(v))}
                    />
                    <span>Vào phòng thi ngay sau khi tạo xong</span>
                  </label>
                </div>
              )}
            </div>

            <div className="sticky bottom-0 z-10 -mx-6 -mb-6 mt-1 border-t border-border/70 bg-card/95 px-6 py-3 backdrop-blur-xs">
              <Button
                type="button"
                size="lg"
                disabled={action.busy}
                onClick={handleGenerate}
                className="w-full"
              >
                <IconSparkles data-icon="inline-start" aria-hidden="true" />
                {action.busy ? 'Đang tạo đề thi…' : 'Tạo đề thi'}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Right column: 3-step stepper + Stage card + 2 summary cards */}
        <div className="flex flex-col gap-5">
          {/* 3-step horizontal stepper */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-5 py-3.5">
            {(
              [
                { num: 1 as const, label: 'Thiết lập đề thi' },
                { num: 2 as const, label: 'Tạo đề thi' },
                { num: 3 as const, label: 'Xem và sử dụng' },
              ] as const
            ).map((s, idx) => {
              const done = step > s.num || (step === 3 && s.num === 3);
              const active = step === s.num;
              return (
                <div key={s.num} className="flex flex-1 items-center gap-2.5">
                  <span
                    className={cn(
                      'inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors',
                      done || active
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {done && s.num < 3 ? <IconCheck size={14} stroke={2.5} /> : s.num}
                  </span>
                  <span
                    className={cn(
                      'text-xs font-semibold sm:text-sm',
                      done || active ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {s.label}
                  </span>
                  {idx < 2 && (
                    <div
                      className={cn(
                        'hidden h-0.5 flex-1 rounded-full sm:block',
                        step > s.num ? 'bg-primary' : 'bg-border',
                      )}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Main Stage Card */}
          {step === 1 && (
            <Card className="border-border bg-card shadow-xs">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-lg">Sẵn sàng tạo đề cá nhân hóa</CardTitle>
                  <Badge variant="secondary">
                    {generationMode === 'retrieval_only'
                      ? 'Kho đề chuẩn hóa'
                      : generationMode === 'generate_only'
                        ? 'AI biên soạn'
                        : 'Kho đề chuẩn hóa + AI'}
                  </Badge>
                </div>
                <CardDescription>
                  Chọn cấu hình bên trái rồi bấm <strong>Tạo đề thi</strong>. Hệ thống sẽ lấy câu
                  hỏi kiểm định từ kho đề chuẩn hóa (có audio nghe thật nếu chọn kỹ năng Nghe) và
                  dùng AI bù các kỹ năng còn thiếu theo hồ sơ năng lực của bạn.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {kgFocusTopics.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/45 px-3.5 py-2.5 text-xs">
                    <IconTargetArrow className="size-4 text-primary" aria-hidden="true" />
                    <span className="font-semibold text-foreground">
                      Alex tự động lồng ghép điểm yếu:
                    </span>
                    {kgFocusTopics.slice(0, 4).map((topic) => (
                      <Badge key={topic} variant="secondary">
                        {topic}
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-3">
                  {(
                    [
                      {
                        mode: 'retrieval_first' as const,
                        title: 'Kho đề chuẩn hóa + AI',
                        desc: 'Cân bằng nhất: có audio Nghe từ kho đề chuẩn hóa và câu Viết/Nói theo chủ đề.',
                      },
                      {
                        mode: 'retrieval_only' as const,
                        title: 'Chỉ kho đề chuẩn hóa',
                        desc: 'Tốc độ cao, 100% câu hỏi đã kiểm định trong kho đề chuẩn hóa.',
                      },
                      {
                        mode: 'generate_only' as const,
                        title: 'AI tạo mới 100%',
                        desc: 'Biên soạn câu hỏi mới bám sát chính xác chủ đề bạn vừa nhập.',
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.mode}
                      type="button"
                      onClick={() => setGenerationMode(item.mode)}
                      className={cn(
                        'flex cursor-pointer flex-col gap-1 rounded-xl border p-3.5 text-left transition-colors',
                        generationMode === item.mode
                          ? 'border-primary bg-primary/6'
                          : 'border-border bg-background hover:bg-muted/40',
                      )}
                    >
                      <span className="text-xs font-semibold text-foreground">{item.title}</span>
                      <span className="text-[11px] leading-relaxed text-muted-foreground">
                        {item.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {step === 2 && (
            <Card className="border-border bg-card shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="text-xl">Đang tạo đề thi...</CardTitle>
                <CardDescription>
                  Hệ thống đang phân tích yêu cầu và xây dựng bộ câu hỏi phù hợp.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex items-center gap-3">
                  <Progress value={progressPercent} className="h-2.5 flex-1" />
                  <span className="text-xs font-semibold text-foreground tabular-nums">
                    {progressPercent}%
                  </span>
                </div>

                <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm">
                  {PROGRESS_STAGES.map((st, idx) => {
                    const isDone = idx < activeStageIdx;
                    const isCurrent = idx === activeStageIdx;
                    const label =
                      st.id === 'content' && generationMode === 'retrieval_only'
                        ? 'Truy xuất bộ câu hỏi chuẩn hóa từ kho đề'
                        : st.id === 'content' && generationMode === 'generate_only'
                          ? 'AI đang biên soạn nội dung câu hỏi & rubric'
                          : st.label;
                    return (
                      <li
                        key={st.id}
                        className={cn(
                          'flex items-center gap-2.5',
                          isDone || isCurrent ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {isDone ? (
                          <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <IconCheck size={12} stroke={2.5} aria-hidden="true" />
                          </span>
                        ) : isCurrent ? (
                          <IconLoader2
                            size={18}
                            className="animate-spin text-primary"
                            aria-hidden="true"
                          />
                        ) : (
                          <IconCircle
                            size={18}
                            className="text-muted-foreground/45"
                            aria-hidden="true"
                          />
                        )}
                        <span className={cn(isCurrent && 'font-semibold')}>{label}</span>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          )}

          {step === 3 && generatedPaper && (
            <Card className="border-primary/35 bg-card shadow-xs">
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="default">
                    <IconCheck data-icon="inline-start" aria-hidden="true" />
                    Đã hoàn tất đề thi
                  </Badge>
                  <Badge variant="secondary">
                    {resolveExamTrackLabel(generatedPaper.exam_track)} · {generatedPaper.cefr_level}
                  </Badge>
                  {generatedPaper.learning_package && (
                    <Badge variant="outline">
                      {generatedPaper.learning_package.provenance === 'retrieved'
                        ? `Kho đề chuẩn hóa (${generatedPaper.learning_package.retrieved_count} câu)`
                        : generatedPaper.learning_package.provenance === 'hybrid'
                          ? `Kết hợp kho chuẩn (${generatedPaper.learning_package.retrieved_count}) + AI (${generatedPaper.learning_package.generated_count})`
                          : `AI biên soạn (${generatedPaper.learning_package.generated_count} câu)`}
                    </Badge>
                  )}
                </div>
                <CardTitle className="pt-1 text-xl">{generatedPaper.title}</CardTitle>
                {generatedPaper.summary && (
                  <CardDescription>{generatedPaper.summary}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {generatedPaper.learning_package?.validation.summary && (
                  <p className="m-0 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    {generatedPaper.learning_package.validation.summary}
                  </p>
                )}

                <div className="flex flex-col gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Xem trước nhanh ({generatedPaper.questions.length} câu ·{' '}
                    {generatedPaper.total_points} điểm)
                  </span>
                  <div className="flex flex-col gap-2">
                    {generatedPaper.questions.slice(0, 3).map((q, idx) => (
                      <div
                        key={q.id}
                        className="flex items-start justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-primary">Câu {idx + 1}: </span>
                          <span className="line-clamp-2 text-foreground">{q.prompt}</span>
                        </div>
                        <Badge variant="outline" className="shrink-0">
                          {resolveExamSkillLabel(q.skill)}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Button
                    type="button"
                    size="lg"
                    disabled={action.busy}
                    onClick={() => handleStartGenerated('exam')}
                  >
                    <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
                    Bắt đầu thi thử ngay
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={action.busy}
                    onClick={() => handleStartGenerated('practice')}
                  >
                    <IconBolt data-icon="inline-start" aria-hidden="true" />
                    Ôn luyện xem đáp án
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={action.busy}
                    onClick={() => {
                      setStep(1);
                      setGeneratedPaper(null);
                    }}
                  >
                    <IconRefresh data-icon="inline-start" aria-hidden="true" />
                    Tạo đề khác
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Bottom 2 summary cards */}
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-border bg-card shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <IconFileDescription size={18} className="text-primary" aria-hidden="true" />
                  <span>
                    Thông tin đề thi ({step === 3 && generatedPaper ? 'đã tạo' : 'dự kiến'})
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="m-0 grid grid-cols-[110px_minmax(0,1fr)] gap-y-2.5 text-xs">
                  <dt className="text-muted-foreground">Cấp độ</dt>
                  <dd className="m-0">
                    <Badge variant="secondary">
                      {step === 3 && generatedPaper ? generatedPaper.cefr_level : level.badge}
                    </Badge>
                  </dd>

                  <dt className="text-muted-foreground">Kỹ năng</dt>
                  <dd className="m-0 font-medium text-foreground">
                    {displayedBlueprint.map((b) => b.label).join(', ')}
                  </dd>

                  <dt className="text-muted-foreground">Số câu hỏi</dt>
                  <dd className="m-0 font-semibold text-foreground tabular-nums">
                    {step === 3 && generatedPaper
                      ? `${generatedPaper.questions.length} câu`
                      : `${questionCount} câu`}
                  </dd>

                  <dt className="text-muted-foreground">Thời gian</dt>
                  <dd className="m-0 font-medium text-foreground tabular-nums">
                    ≈{' '}
                    {step === 3 && generatedPaper
                      ? generatedPaper.duration_minutes
                      : estimatedMinutes}{' '}
                    phút
                  </dd>

                  <dt className="text-muted-foreground">Nguồn đề</dt>
                  <dd className="m-0 font-medium text-foreground">
                    {resolveExamGenerationModeLabel(generationMode)}
                  </dd>

                  <dt className="text-muted-foreground">Bối cảnh</dt>
                  <dd className="m-0 text-foreground">
                    {topics.length > 0 ? topics.join(', ') : goal.objective}
                  </dd>
                </dl>
              </CardContent>
            </Card>

            <Card className="border-border bg-card shadow-xs">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <IconStack2 size={18} className="text-primary" aria-hidden="true" />
                  <span>Cấu trúc đề thi</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {displayedBlueprint.map((row) => (
                  <div
                    key={row.skill}
                    className="grid grid-cols-[92px_56px_40px_1fr] items-center gap-2 text-xs"
                  >
                    <span className="truncate font-medium text-foreground">{row.label}</span>
                    <span className="text-right font-semibold text-foreground tabular-nums">
                      {row.count} câu
                    </span>
                    <span className="text-right text-muted-foreground tabular-nums">
                      {row.percent}%
                    </span>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          'h-full rounded-full transition-[width] duration-150 ease-out',
                          SKILL_BAR_CLASSES[row.skill],
                        )}
                        style={{ width: `${Math.max(8, row.percent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
