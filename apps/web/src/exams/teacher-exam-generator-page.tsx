import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconCheck,
  IconDeviceFloppy,
  IconHeadphones,
  IconMinus,
  IconPlus,
  IconSend,
  IconSparkles,
  IconTargetArrow,
  IconTrash,
  IconWorldUpload,
  IconX,
} from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, request, useAction } from '../api';
import type { User } from '../api';
import { errorMessage } from '../copy';
import { getUserTimezone, localDateTimeInTimezone, timezoneDisplayLabel } from '../dates';
import { resolveStudentName } from '../teacher-schedule-data';
import { useTeacherWorkspace } from '../teacher-shell';
import { Field, Notice } from '../ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  ExamStudioBlueprintCard,
  ExamStudioProgressCard,
  STUDIO_DEFAULT_GOAL,
  STUDIO_DEFAULT_LEVEL,
  STUDIO_GOAL_PRESETS,
  STUDIO_LEVEL_OPTIONS,
} from './exam-studio-shared';
import {
  BEAUTIFUL_SHADOW_SM,
  clampExamDurationInput,
  computeExamSkillBlueprint,
  createEmptyTeacherQuestion,
  estimateExamDurationMinutes,
  examQuestionToStudioDraft,
  extractTeacherKgWeakTopics,
  resolveExamSkillLabel,
  resolveExamSkillSectionLabel,
  resolveQuestionTypeLabel,
  serializeTeacherStudioQuestions,
  SKILL_SECTION_ORDER,
  validateTeacherExamForm,
  type EnrollmentKnowledgeGraph,
  type ExamAttachment,
  type ExamCefrLevel,
  type ExamGenerationMode,
  type ExamPaperDetail,
  type ExamQuestionType,
  type ExamSkill,
  type ExamTrack,
  type TeacherDraftQuestion,
} from './exams-utils';

type StudioStep = 1 | 2 | 3;

export function TeacherExamGeneratorPage({ user }: { user: User }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editPaperId = params.get('paperId')?.trim() || null;
  const workspace = useTeacherWorkspace();
  const action = useAction();
  const viewerTimezone = getUserTimezone();

  const activeEnrollments = useMemo(
    () =>
      workspace.enrollments.filter(
        (row) => row.status !== 'closed' && row.student_id !== user.id && row.mentor_id === user.id,
      ),
    [workspace.enrollments, user.id],
  );

  // Step 1 Setup State
  const [targetEnrollmentId, setTargetEnrollmentId] = useState<string>('');
  const [kgWeakTopics, setKgWeakTopics] = useState<string[]>([]);
  const [kgLoading, setKgLoading] = useState<boolean>(false);
  const [goalId, setGoalId] = useState<string>(STUDIO_DEFAULT_GOAL.id);
  const [levelId, setLevelId] = useState<string>(STUDIO_DEFAULT_LEVEL.id);
  const [selectedSkills, setSelectedSkills] = useState<ExamSkill[]>([
    'listening',
    'reading',
    'writing',
  ]);
  const [questionCount, setQuestionCount] = useState<number>(12);
  const [topics, setTopics] = useState<string[]>(['Giao tiếp công việc']);
  const [topicDraft, setTopicDraft] = useState('');
  const [generationMode, setGenerationMode] = useState<ExamGenerationMode>('retrieval_first');
  const [customDuration, setCustomDuration] = useState<number | null>(null);
  const [durationDraft, setDurationDraft] = useState<string | null>(null);

  // Step 2 / 3 Workbench State
  const [step, setStep] = useState<StudioStep>(editPaperId ? 3 : 1);
  const [loadingExisting, setLoadingExisting] = useState<boolean>(Boolean(editPaperId));
  const [loadError, setLoadError] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const progressTimerRef = useRef<number | null>(null);

  const [paperId, setPaperId] = useState<string | null>(editPaperId);
  const [paperVersion, setPaperVersion] = useState<number>(1);
  const [paperStatus, setPaperStatus] = useState<'draft' | 'published' | 'archived'>('draft');
  const [paperTitle, setPaperTitle] = useState('');
  const [paperSummary, setPaperSummary] = useState('');
  const [paperTrack, setPaperTrack] = useState<ExamTrack>('ielts');
  const [paperCefr, setPaperCefr] = useState<ExamCefrLevel>('B2');
  const [paperDuration, setPaperDuration] = useState<number>(20);
  const [paperDurationDraft, setPaperDurationDraft] = useState<string | null>(null);
  const [paperPassPercent, setPaperPassPercent] = useState<number>(70);
  const [paperPassPercentDraft, setPaperPassPercentDraft] = useState<string | null>(null);
  const [questions, setQuestions] = useState<TeacherDraftQuestion[]>([]);
  const [attachments, setAttachments] = useState<ExamAttachment[]>([]);
  const [validationError, setValidationError] = useState('');
  const [noticeText, setNoticeText] = useState('');

  // Publish & Assign Modal State
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedEnrollmentIds, setSelectedEnrollmentIds] = useState<string[]>([]);
  const [assignVisibility, setAssignVisibility] = useState<'assigned' | 'library'>('assigned');
  const [assignDueAt, setAssignDueAt] = useState('');
  const [assignDueError, setAssignDueError] = useState('');
  const [assignMaxAttempts, setAssignMaxAttempts] = useState(2);
  const [assignNote, setAssignNote] = useState('');

  const goal = useMemo(
    () => STUDIO_GOAL_PRESETS.find((g) => g.id === goalId) ?? STUDIO_DEFAULT_GOAL,
    [goalId],
  );
  const level = useMemo(
    () => STUDIO_LEVEL_OPTIONS.find((l) => l.id === levelId) ?? STUDIO_DEFAULT_LEVEL,
    [levelId],
  );
  const estimatedMinutes = useMemo(
    () => customDuration ?? estimateExamDurationMinutes(questionCount, selectedSkills),
    [customDuration, questionCount, selectedSkills],
  );

  const blueprint = useMemo(() => {
    if (step === 3 && questions.length > 0) {
      const total = questions.length;
      const counts = new Map<ExamSkill, number>();
      for (const q of questions) {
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
    return computeExamSkillBlueprint(questionCount, selectedSkills);
  }, [step, questions, questionCount, selectedSkills]);

  function hydratePaperIntoWorkbench(detail: ExamPaperDetail) {
    setPaperId(detail.id);
    setPaperVersion(detail.version);
    setPaperStatus(detail.status);
    setPaperTitle(detail.title);
    setPaperSummary(detail.summary);
    setPaperTrack(detail.exam_track);
    setPaperCefr(detail.cefr_level);
    setPaperDuration(detail.duration_minutes);
    setPaperDurationDraft(null);
    setPaperPassPercent(detail.pass_percent);
    setPaperPassPercentDraft(null);
    setQuestions(detail.questions.map(examQuestionToStudioDraft));
    setAttachments(detail.attachments);
    setStep(3);
  }

  useEffect(() => {
    return () => {
      if (progressTimerRef.current !== null) {
        window.clearInterval(progressTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!editPaperId) {
      setLoadingExisting(false);
      return;
    }
    let cancelled = false;
    setLoadingExisting(true);
    setLoadError('');
    void request<ExamPaperDetail>(`/exams/papers/${encodeURIComponent(editPaperId)}`)
      .then((detail) => {
        if (!cancelled) {
          hydratePaperIntoWorkbench(detail);
          setLoadingExisting(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(errorMessage(err));
          setLoadingExisting(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [editPaperId]);

  useEffect(() => {
    if (!targetEnrollmentId) {
      setKgWeakTopics([]);
      setKgLoading(false);
      return;
    }
    const controller = new AbortController();
    setKgLoading(true);
    setKgWeakTopics([]);
    void request<EnrollmentKnowledgeGraph>(
      `/enrollments/${encodeURIComponent(targetEnrollmentId)}/knowledge-graph`,
      { signal: controller.signal },
    )
      .then((graph) => {
        if (!controller.signal.aborted) {
          setKgWeakTopics(extractTeacherKgWeakTopics(graph, 4));
          setKgLoading(false);
        }
      })
      .catch(() => {
        // Gracefully silent when Knowledge Graph is unavailable so exam setup is never blocked.
        if (!controller.signal.aborted) {
          setKgWeakTopics([]);
          setKgLoading(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [targetEnrollmentId]);

  function toggleSkill(skill: ExamSkill) {
    setSelectedSkills((prev) => {
      if (prev.includes(skill)) {
        if (prev.length <= 1) return prev;
        return prev.filter((s) => s !== skill);
      }
      return SKILL_SECTION_ORDER.filter((s) => s === skill || prev.includes(s));
    });
  }

  function addTopic() {
    const clean = topicDraft.trim();
    if (!clean) return;
    setTopics((prev) => (prev.includes(clean) || prev.length >= 5 ? prev : [...prev, clean]));
    setTopicDraft('');
  }

  function startProgressTicker() {
    if (progressTimerRef.current !== null) {
      window.clearInterval(progressTimerRef.current);
    }
    setProgressPercent(18);
    progressTimerRef.current = window.setInterval(() => {
      setProgressPercent((prev) => (prev >= 90 ? prev : Math.min(90, prev + 8)));
    }, 600);
  }

  function stopProgressTicker(finalVal: number) {
    if (progressTimerRef.current !== null) {
      window.clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    setProgressPercent(finalVal);
  }

  function handleGenerateDraft() {
    const effectiveDuration =
      durationDraft !== null
        ? clampExamDurationInput(durationDraft, 5, 180, estimatedMinutes)
        : estimatedMinutes;
    if (durationDraft !== null) {
      setCustomDuration(durationDraft.trim() ? effectiveDuration : null);
      setDurationDraft(null);
    }
    setNoticeText('');
    setValidationError('');
    setStep(2);
    startProgressTicker();

    void action.run(async () => {
      try {
        const created = await action.send<ExamPaperDetail>('/exams/teacher/ai-generate', {
          method: 'POST',
          timeoutMs: AI_REQUEST_TIMEOUT_MS,
          body: {
            ...(targetEnrollmentId ? { target_enrollment_id: targetEnrollmentId } : {}),
            exam_track: goal.track,
            cefr_level: level.cefr,
            focus_skills: selectedSkills,
            duration_minutes: effectiveDuration,
            question_count: questionCount,
            objective: goal.objective,
            ...(topics.length > 0 ? { topic_hint: topics.join(', ').slice(0, 120) } : {}),
            generation_mode: generationMode,
          },
        });
        stopProgressTicker(100);
        hydratePaperIntoWorkbench(created);
        setNoticeText(
          'Đã tạo bản nháp từ kho đề chuẩn hóa & AI. Thầy/cô có thể chỉnh sửa trực tiếp từng câu hỏi rồi lưu hoặc giao học viên.',
        );
      } catch (err) {
        stopProgressTicker(0);
        setStep(1);
        throw err;
      }
    });
  }

  function updateQuestion(index: number, patch: Partial<TeacherDraftQuestion>) {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }

  function moveQuestion(index: number, delta: -1 | 1) {
    setQuestions((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const current = copy[index];
      const swap = copy[target];
      if (!current || !swap) return prev;
      copy[index] = swap;
      copy[target] = current;
      return copy;
    });
  }

  function removeQuestion(index: number) {
    setQuestions((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }

  function addQuestion(type: ExamQuestionType) {
    setQuestions((prev) => [...prev, createEmptyTeacherQuestion(type)]);
  }

  async function savePaperChanges(options: {
    status: 'draft' | 'published';
    visibility?: 'assigned' | 'library';
  }): Promise<ExamPaperDetail | null> {
    const resolvedDuration =
      paperDurationDraft !== null
        ? clampExamDurationInput(paperDurationDraft, 5, 180, paperDuration)
        : paperDuration;
    const resolvedPassPercent =
      paperPassPercentDraft !== null
        ? clampExamDurationInput(paperPassPercentDraft, 1, 100, paperPassPercent)
        : paperPassPercent;
    if (paperDurationDraft !== null) {
      setPaperDuration(resolvedDuration);
      setPaperDurationDraft(null);
    }
    if (paperPassPercentDraft !== null) {
      setPaperPassPercent(resolvedPassPercent);
      setPaperPassPercentDraft(null);
    }
    const err = validateTeacherExamForm({
      title: paperTitle,
      durationMinutes: resolvedDuration,
      questions,
    });
    if (err) {
      setValidationError(err);
      return null;
    }
    setValidationError('');
    const serialized = serializeTeacherStudioQuestions(questions);
    if (!paperId) {
      const created = await action.send<ExamPaperDetail>('/exams/teacher/papers', {
        method: 'POST',
        body: {
          title: paperTitle.trim(),
          summary: paperSummary.trim(),
          exam_track: paperTrack,
          cefr_level: paperCefr,
          duration_minutes: resolvedDuration,
          pass_percent: resolvedPassPercent,
          is_timed: true,
          visibility: options.visibility ?? 'assigned',
          status: options.status,
          questions: serialized,
        },
      });
      hydratePaperIntoWorkbench(created);
      return created;
    }
    const updated = await action.send<ExamPaperDetail>(
      `/exams/teacher/papers/${encodeURIComponent(paperId)}`,
      {
        method: 'PATCH',
        body: {
          version: paperVersion,
          title: paperTitle.trim(),
          summary: paperSummary.trim(),
          exam_track: paperTrack,
          cefr_level: paperCefr,
          duration_minutes: resolvedDuration,
          pass_percent: resolvedPassPercent,
          is_timed: true,
          ...(options.visibility ? { visibility: options.visibility } : {}),
          status: options.status,
          questions: serialized,
        },
      },
    );
    hydratePaperIntoWorkbench(updated);
    return updated;
  }

  function handleSaveDraft() {
    setNoticeText('');
    void action.run(async () => {
      const saved = await savePaperChanges({ status: 'draft' });
      if (saved) {
        setNoticeText('Đã lưu bản nháp thành công (mọi tài liệu âm thanh đính kèm được bảo toàn).');
      }
    });
  }

  function handlePublishLibrary() {
    setNoticeText('');
    void action.run(async () => {
      const saved = await savePaperChanges({ status: 'published', visibility: 'library' });
      if (saved) {
        setNoticeText('Đã xuất bản đề thi lên Kho luyện đề chung.');
      }
    });
  }

  function openPublishAssignModal() {
    const err = validateTeacherExamForm({
      title: paperTitle,
      durationMinutes: paperDuration,
      questions,
    });
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError('');
    setAssignDueError('');
    if (selectedEnrollmentIds.length === 0) {
      const initial = targetEnrollmentId || activeEnrollments[0]?.id || '';
      setSelectedEnrollmentIds(initial ? [initial] : []);
    }
    setAssignModalOpen(true);
  }

  function toggleEnrollment(enrollmentId: string) {
    setSelectedEnrollmentIds((prev) =>
      prev.includes(enrollmentId)
        ? prev.filter((id) => id !== enrollmentId)
        : prev.length < 30
          ? [...prev, enrollmentId]
          : prev,
    );
  }

  function handleConfirmPublishAndAssign() {
    if (selectedEnrollmentIds.length === 0) return;
    let dueIso: string | null = null;
    if (assignDueAt.trim()) {
      const dueMs = localDateTimeInTimezone(assignDueAt, viewerTimezone);
      if (!Number.isFinite(dueMs) || dueMs <= Date.now()) {
        setAssignDueError('Hãy chọn hạn nộp sau thời điểm hiện tại.');
        document.getElementById('assign-due-at')?.focus();
        return;
      }
      dueIso = new Date(dueMs).toISOString();
    }
    setAssignDueError('');
    setNoticeText('');
    void action.run(async () => {
      const saved = await savePaperChanges({
        status: paperStatus === 'published' ? 'published' : 'draft',
      });
      if (!saved) return;
      const res = await action.send<{
        paper?: { version: number; status: 'draft' | 'published' | 'archived' };
        assignments: Array<{ id: string }>;
      }>(`/exams/teacher/papers/${encodeURIComponent(saved.id)}/publish-and-assign`, {
        method: 'POST',
        body: {
          visibility: assignVisibility,
          enrollment_ids: selectedEnrollmentIds,
          due_at: dueIso,
          max_attempts: assignMaxAttempts,
          note: assignNote.trim(),
        },
      });
      setAssignModalOpen(false);
      if (res.paper?.version) {
        setPaperVersion(res.paper.version);
      }
      setPaperStatus(res.paper?.status ?? 'published');
      setNoticeText(`Đã xuất bản đề và giao cho ${res.assignments.length} học viên.`);
    });
  }

  const attachmentsById = useMemo(
    () => new Map(attachments.map((att) => [att.id, att])),
    [attachments],
  );

  if (loadingExisting) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Button asChild variant="ghost" size="sm" className="w-fit px-0">
            <Link to="/teacher/de-thi">
              <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
              Quay lại Kho đề kiểm tra
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="m-0 text-xl font-bold tracking-tight text-foreground">
              Studio Tạo đề Giảng viên (Kho đề / AI)
            </h1>
            {step === 3 && (
              <Badge variant={paperStatus === 'published' ? 'default' : 'secondary'}>
                {paperStatus === 'published' ? 'Đã xuất bản' : 'Bản nháp'}
              </Badge>
            )}
          </div>
          <p className="m-0 text-sm text-muted-foreground">
            Rút câu hỏi chuẩn hóa từ Kho đề chuẩn hóa kết hợp AI biên soạn, chỉnh sửa từng câu và
            giao hàng loạt cho học viên.
          </p>
        </div>
        {step === 3 && !editPaperId && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setPaperId(null);
              setPaperVersion(1);
              setPaperStatus('draft');
              setSelectedEnrollmentIds([]);
              setStep(1);
            }}
          >
            <IconSparkles data-icon="inline-start" aria-hidden="true" />
            Tạo bộ đề mới
          </Button>
        )}
      </div>

      {loadError && <Notice error>{loadError}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}
      {validationError && <Notice error>{validationError}</Notice>}
      {noticeText && <Notice>{noticeText}</Notice>}

      <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-4 lg:sticky lg:top-20">
          <ExamStudioBlueprintCard
            track={step === 3 ? paperTrack : goal.track}
            cefrBadge={step === 3 ? paperCefr : level.badge}
            questionCount={step === 3 ? questions.length : questionCount}
            estimatedMinutes={step === 3 ? paperDuration : estimatedMinutes}
            generationMode={generationMode}
            blueprint={blueprint}
            subtitle={
              step === 3
                ? 'Cấu trúc thực tế của bản đề đang chỉnh sửa'
                : 'Cấu trúc phân bổ dự kiến theo kỹ năng'
            }
          />
          {step === 3 && (
            <Card className={cn('border-border bg-card', BEAUTIFUL_SHADOW_SM)}>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Thống kê nhanh</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 text-xs text-muted-foreground">
                <div className="flex justify-between">
                  <span>Tổng số câu</span>
                  <strong className="text-foreground tabular-nums">{questions.length}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Tổng điểm</span>
                  <strong className="text-foreground tabular-nums">
                    {questions.reduce((acc, q) => acc + (Number(q.points) || 0), 0)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Tệp đính kèm</span>
                  <strong className="text-foreground tabular-nums">{attachments.length}</strong>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => void navigate('/teacher/de-thi')}
                >
                  Xem danh sách đề đã lưu
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-5">
          {step === 1 && (
            <Card className={cn('border-border bg-card', BEAUTIFUL_SHADOW_SM)}>
              <CardHeader>
                <CardTitle>Bước 1 · Thiết lập cấu hình đề thi</CardTitle>
                <CardDescription>
                  Chọn khung thi, trình độ, kỹ năng và (tùy chọn) học viên mục tiêu để bám sát điểm
                  yếu từ Bản đồ kỹ năng.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                <Field
                  id="studio-target-student"
                  label="Học viên mục tiêu (tùy chọn — lấy điểm yếu Bản đồ kỹ năng)"
                >
                  <NativeSelect
                    id="studio-target-student"
                    value={targetEnrollmentId}
                    onChange={(e) => {
                      setTargetEnrollmentId(e.target.value);
                      setSelectedEnrollmentIds([]);
                    }}
                  >
                    <option value="">Không gắn học viên cụ thể (đề dùng chung)</option>
                    {activeEnrollments.map((enr) => (
                      <option key={enr.id} value={enr.id}>
                        {resolveStudentName(
                          enr.student_id,
                          workspace.studentNames,
                          enr.student_display_name,
                        )}{' '}
                        · {enr.course_title_snapshot}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>

                {targetEnrollmentId && kgLoading && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/45 px-3.5 py-2.5 text-xs text-muted-foreground"
                    data-testid="teacher-studio-kg-loading"
                  >
                    <Skeleton className="size-4 rounded-full" />
                    <Skeleton className="h-4 w-56" />
                    <span className="sr-only">Đang tải điểm yếu Bản đồ kỹ năng…</span>
                  </div>
                )}

                {targetEnrollmentId && !kgLoading && kgWeakTopics.length > 0 && (
                  <div
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/45 px-3.5 py-2.5 text-xs"
                    data-testid="teacher-studio-kg-weak-topics"
                  >
                    <IconTargetArrow className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="font-semibold text-foreground">
                      Alex tự động lồng ghép điểm yếu Bản đồ kỹ năng:
                    </span>
                    {kgWeakTopics.slice(0, 4).map((topic) => (
                      <Badge key={topic} variant="secondary" title={topic} className="max-w-full">
                        <span className="truncate">{topic}</span>
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="studio-goal" label="Mục tiêu / Khung đề">
                    <NativeSelect
                      id="studio-goal"
                      value={goalId}
                      onChange={(e) => setGoalId(e.target.value)}
                    >
                      {STUDIO_GOAL_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>

                  <Field id="studio-level" label="Trình độ CEFR">
                    <NativeSelect
                      id="studio-level"
                      value={levelId}
                      onChange={(e) => setLevelId(e.target.value)}
                    >
                      {STUDIO_LEVEL_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-foreground">Kỹ năng trong đề</span>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {SKILL_SECTION_ORDER.map((skill) => {
                      const checked = selectedSkills.includes(skill);
                      return (
                        <label
                          key={skill}
                          className={cn(
                            'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors',
                            checked
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border bg-card text-muted-foreground',
                          )}
                        >
                          <Checkbox checked={checked} onCheckedChange={() => toggleSkill(skill)} />
                          <span>{resolveExamSkillLabel(skill)}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-foreground">
                      Số lượng câu hỏi (4–40)
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="Giảm 2 câu"
                        onClick={() => setQuestionCount((n) => Math.max(4, n - 2))}
                      >
                        <IconMinus aria-hidden="true" />
                      </Button>
                      <span className="min-w-14 text-center text-base font-bold text-foreground tabular-nums">
                        {questionCount} câu
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="Tăng 2 câu"
                        onClick={() => setQuestionCount((n) => Math.min(40, n + 2))}
                      >
                        <IconPlus aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  <Field id="studio-duration" label="Thời gian làm bài (phút)">
                    <Input
                      id="studio-duration"
                      type="number"
                      min={5}
                      max={180}
                      value={durationDraft ?? String(estimatedMinutes)}
                      onChange={(e) => {
                        setDurationDraft(e.target.value);
                      }}
                      onBlur={() => {
                        if (durationDraft === null) return;
                        if (!durationDraft.trim()) {
                          setCustomDuration(null);
                        } else {
                          setCustomDuration(
                            clampExamDurationInput(durationDraft, 5, 180, estimatedMinutes),
                          );
                        }
                        setDurationDraft(null);
                      }}
                    />
                  </Field>
                </div>

                <Field id="studio-gen-mode" label="Chiến lược tạo câu hỏi">
                  <NativeSelect
                    id="studio-gen-mode"
                    value={generationMode}
                    onChange={(e) => setGenerationMode(e.target.value as ExamGenerationMode)}
                  >
                    <option value="retrieval_first">Ưu tiên Kho đề chuẩn hóa + AI bổ sung</option>
                    <option value="retrieval_only">
                      Chỉ rút từ Kho đề chuẩn hóa (không gọi AI)
                    </option>
                    <option value="generate_only">AI biên soạn mới hoàn toàn</option>
                  </NativeSelect>
                </Field>

                <div className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-foreground">Chủ đề ưu tiên</span>
                  <div className="flex flex-wrap gap-2">
                    {topics.map((item) => (
                      <Badge key={item} variant="secondary" className="gap-1.5 py-1">
                        <span>{item}</span>
                        <button
                          type="button"
                          aria-label={`Xóa chủ đề ${item}`}
                          className="cursor-pointer border-0 bg-transparent p-0 text-muted-foreground hover:text-foreground"
                          onClick={() => setTopics((prev) => prev.filter((t) => t !== item))}
                        >
                          <IconX size={13} aria-hidden="true" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Thêm chủ đề (VD: Travel, Academic Writing)…"
                      value={topicDraft}
                      onChange={(e) => setTopicDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addTopic();
                        }
                      }}
                    />
                    <Button type="button" variant="outline" onClick={addTopic}>
                      <IconPlus data-icon="inline-start" aria-hidden="true" />
                      Thêm
                    </Button>
                  </div>
                </div>

                <div className="flex justify-end border-t border-border pt-4">
                  <Button type="button" disabled={action.busy} onClick={handleGenerateDraft}>
                    <IconSparkles data-icon="inline-start" aria-hidden="true" />
                    Tạo bản nháp đề (Kho đề / AI)
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {step === 2 && (
            <ExamStudioProgressCard
              progressPercent={progressPercent}
              title="Đang tạo bản nháp đề kiểm tra…"
              description="Hệ thống đang chọn câu hỏi chuẩn từ Kho đề chuẩn hóa, bổ sung câu hỏi theo mục tiêu và bảo toàn tệp âm thanh."
            />
          )}

          {step === 3 && (
            <div className="flex flex-col gap-5">
              <Card className={cn('border-border bg-card', BEAUTIFUL_SHADOW_SM)}>
                <CardHeader>
                  <CardTitle>Thông tin đề kiểm tra</CardTitle>
                  <CardDescription>
                    Chỉnh sửa tiêu đề, mô tả, khung thi và thời lượng trước khi lưu hoặc giao học
                    viên.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <Field id="wb-title" label="Tiêu đề đề thi">
                    <Input
                      id="wb-title"
                      value={paperTitle}
                      onChange={(e) => setPaperTitle(e.target.value)}
                      placeholder="Nhập tiêu đề đề thi…"
                    />
                  </Field>
                  <Field id="wb-summary" label="Mô tả ngắn">
                    <Textarea
                      id="wb-summary"
                      rows={2}
                      value={paperSummary}
                      onChange={(e) => setPaperSummary(e.target.value)}
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field id="wb-track" label="Khung đề">
                      <NativeSelect
                        id="wb-track"
                        value={paperTrack}
                        onChange={(e) => setPaperTrack(e.target.value as ExamTrack)}
                      >
                        <option value="ielts">IELTS</option>
                        <option value="toeic">TOEIC</option>
                        <option value="cefr">CEFR</option>
                        <option value="general">Tổng hợp</option>
                      </NativeSelect>
                    </Field>
                    <Field id="wb-cefr" label="CEFR">
                      <NativeSelect
                        id="wb-cefr"
                        value={paperCefr}
                        onChange={(e) => setPaperCefr(e.target.value as ExamCefrLevel)}
                      >
                        <option value="A1">A1</option>
                        <option value="A2">A2</option>
                        <option value="B1">B1</option>
                        <option value="B2">B2</option>
                        <option value="C1">C1</option>
                        <option value="C2">C2</option>
                      </NativeSelect>
                    </Field>
                    <Field id="wb-duration" label="Thời gian (phút)">
                      <Input
                        id="wb-duration"
                        type="number"
                        min={5}
                        max={180}
                        value={paperDurationDraft ?? String(paperDuration)}
                        onChange={(e) => setPaperDurationDraft(e.target.value)}
                        onBlur={() => {
                          if (paperDurationDraft === null) return;
                          setPaperDuration(
                            clampExamDurationInput(paperDurationDraft, 5, 180, paperDuration),
                          );
                          setPaperDurationDraft(null);
                        }}
                      />
                    </Field>
                    <Field id="wb-pass" label="Điểm đạt (%)">
                      <Input
                        id="wb-pass"
                        type="number"
                        min={1}
                        max={100}
                        value={paperPassPercentDraft ?? String(paperPassPercent)}
                        onChange={(e) => setPaperPassPercentDraft(e.target.value)}
                        onBlur={() => {
                          if (paperPassPercentDraft === null) return;
                          setPaperPassPercent(
                            clampExamDurationInput(paperPassPercentDraft, 1, 100, paperPassPercent),
                          );
                          setPaperPassPercentDraft(null);
                        }}
                      />
                    </Field>
                  </div>
                </CardContent>
              </Card>

              <div className="flex flex-col gap-4">
                {questions.map((q, index) => {
                  const audioAtt = q.audio_attachment_id
                    ? attachmentsById.get(q.audio_attachment_id)
                    : undefined;
                  return (
                    <Card
                      key={q.id ?? `draft-q-${index}`}
                      className={cn('border-border bg-card', BEAUTIFUL_SHADOW_SM)}
                    >
                      <CardHeader className="pb-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="default">Câu {index + 1}</Badge>
                            <Badge variant="outline">
                              {resolveQuestionTypeLabel(q.question_type)}
                            </Badge>
                            {q.provenance && (
                              <Badge variant="secondary">
                                {q.provenance === 'retrieved'
                                  ? 'Kho đề chuẩn hóa'
                                  : q.provenance === 'generated'
                                    ? 'AI tạo'
                                    : 'Giảng viên'}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Di chuyển câu lên"
                              disabled={index === 0}
                              onClick={() => moveQuestion(index, -1)}
                            >
                              <IconArrowUp aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Di chuyển câu xuống"
                              disabled={index === questions.length - 1}
                              onClick={() => moveQuestion(index, 1)}
                            >
                              <IconArrowDown aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Xóa câu hỏi"
                              disabled={questions.length <= 1}
                              onClick={() => removeQuestion(index)}
                            >
                              <IconTrash aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-3">
                        <div className="grid gap-3 sm:grid-cols-3">
                          <Field id={`q-skill-${index}`} label="Kỹ năng">
                            <NativeSelect
                              id={`q-skill-${index}`}
                              value={q.skill}
                              onChange={(e) =>
                                updateQuestion(index, { skill: e.target.value as ExamSkill })
                              }
                            >
                              <option value="reading">Đọc & Từ vựng</option>
                              <option value="listening">Nghe</option>
                              <option value="writing">Viết</option>
                              <option value="speaking">Nói</option>
                            </NativeSelect>
                          </Field>
                          <Field id={`q-type-${index}`} label="Loại câu hỏi">
                            <NativeSelect
                              id={`q-type-${index}`}
                              value={q.question_type}
                              onChange={(e) => {
                                const nextType = e.target.value as ExamQuestionType;
                                updateQuestion(index, {
                                  question_type: nextType,
                                  options:
                                    nextType === 'true_false'
                                      ? [
                                          { key: 'true', text: 'Đúng (True)' },
                                          { key: 'false', text: 'Sai (False)' },
                                        ]
                                      : nextType === 'mcq' && q.options.length < 2
                                        ? [
                                            { key: 'A', text: '' },
                                            { key: 'B', text: '' },
                                            { key: 'C', text: '' },
                                            { key: 'D', text: '' },
                                          ]
                                        : nextType === 'mcq'
                                          ? q.options
                                          : [],
                                  correct_answer:
                                    nextType === 'true_false'
                                      ? 'true'
                                      : nextType === 'mcq'
                                        ? (q.options[0]?.key ?? 'A')
                                        : nextType === 'essay'
                                          ? ''
                                          : q.correct_answer,
                                });
                              }}
                            >
                              <option value="mcq">Trắc nghiệm (MCQ)</option>
                              <option value="true_false">Đúng / Sai</option>
                              <option value="short_answer">Điền từ ngắn</option>
                              <option value="essay">Tự luận (Viết / Nói)</option>
                            </NativeSelect>
                          </Field>
                          <Field id={`q-points-${index}`} label="Điểm tối đa">
                            <Input
                              id={`q-points-${index}`}
                              type="number"
                              min={1}
                              max={100}
                              value={q.points}
                              onChange={(e) =>
                                updateQuestion(index, {
                                  points: Math.max(1, Number(e.target.value) || 1),
                                })
                              }
                            />
                          </Field>
                        </div>

                        {audioAtt && (
                          <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-3">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                              <IconHeadphones size={15} aria-hidden="true" />
                              Âm thanh R2 đính kèm: {audioAtt.file_name}
                            </span>
                            <audio
                              controls
                              preload="metadata"
                              src={audioAtt.content_url}
                              className="w-full"
                            />
                          </div>
                        )}

                        <Field id={`q-passage-${index}`} label="Đoạn văn / Ngữ cảnh (tùy chọn)">
                          <Textarea
                            id={`q-passage-${index}`}
                            rows={2}
                            value={q.passage}
                            onChange={(e) => updateQuestion(index, { passage: e.target.value })}
                          />
                        </Field>

                        <Field id={`q-prompt-${index}`} label="Đề bài / Câu hỏi">
                          <Textarea
                            id={`q-prompt-${index}`}
                            rows={2}
                            value={q.prompt}
                            onChange={(e) => updateQuestion(index, { prompt: e.target.value })}
                          />
                        </Field>

                        {(q.question_type === 'mcq' || q.question_type === 'true_false') && (
                          <div className="flex flex-col gap-2">
                            <span className="text-xs font-medium text-muted-foreground">
                              Các lựa chọn & đáp án đúng
                            </span>
                            {q.options.map((opt, optIdx) => (
                              <div key={opt.key + '-' + optIdx} className="flex items-center gap-2">
                                <Badge
                                  variant={
                                    q.correct_answer.toLowerCase() === opt.key.toLowerCase()
                                      ? 'default'
                                      : 'outline'
                                  }
                                >
                                  {opt.key}
                                </Badge>
                                <Input
                                  value={opt.text}
                                  onChange={(e) => {
                                    const nextOpts = q.options.map((o, i) =>
                                      i === optIdx ? { ...o, text: e.target.value } : o,
                                    );
                                    updateQuestion(index, { options: nextOpts });
                                  }}
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={
                                    q.correct_answer.toLowerCase() === opt.key.toLowerCase()
                                      ? 'default'
                                      : 'outline'
                                  }
                                  onClick={() => updateQuestion(index, { correct_answer: opt.key })}
                                >
                                  <IconCheck data-icon="inline-start" aria-hidden="true" />
                                  Đúng
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}

                        {q.question_type === 'short_answer' && (
                          <Field id={`q-ans-${index}`} label="Đáp án chuẩn">
                            <Input
                              id={`q-ans-${index}`}
                              value={q.correct_answer}
                              onChange={(e) =>
                                updateQuestion(index, { correct_answer: e.target.value })
                              }
                            />
                          </Field>
                        )}

                        {q.question_type === 'essay' &&
                          q.rubric &&
                          q.rubric.criteria.length > 0 && (
                            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3">
                              <span className="text-xs font-semibold text-foreground">
                                Tiêu chí Rubric chấm AI & Giảng viên ({q.rubric.criteria.length}{' '}
                                tiêu chí)
                              </span>
                              <div className="grid gap-2.5 sm:grid-cols-2">
                                {q.rubric.criteria.map((c, cIdx) => {
                                  const rubric = q.rubric;
                                  if (!rubric) return null;
                                  return (
                                    <div
                                      key={c.code + '-' + cIdx}
                                      className="flex flex-col gap-2 rounded-md border border-border bg-card p-2.5 text-xs"
                                    >
                                      <div className="grid grid-cols-[1fr_76px] gap-2">
                                        <Input
                                          aria-label={`Tên tiêu chí ${cIdx + 1} câu ${index + 1}`}
                                          value={c.title}
                                          onChange={(e) => {
                                            const nextCriteria = rubric.criteria.map((item, idx) =>
                                              idx === cIdx
                                                ? { ...item, title: e.target.value }
                                                : item,
                                            );
                                            updateQuestion(index, {
                                              rubric: { ...rubric, criteria: nextCriteria },
                                            });
                                          }}
                                        />
                                        <Input
                                          aria-label={`Điểm tối đa tiêu chí ${cIdx + 1} câu ${index + 1}`}
                                          type="number"
                                          min={0.5}
                                          max={100}
                                          step={0.5}
                                          value={c.max_points}
                                          onChange={(e) => {
                                            const nextPts = Math.max(
                                              0.5,
                                              Number(e.target.value) || 0.5,
                                            );
                                            const nextCriteria = rubric.criteria.map((item, idx) =>
                                              idx === cIdx
                                                ? { ...item, max_points: nextPts }
                                                : item,
                                            );
                                            updateQuestion(index, {
                                              rubric: { ...rubric, criteria: nextCriteria },
                                            });
                                          }}
                                        />
                                      </div>
                                      <Textarea
                                        aria-label={`Mô tả tiêu chí ${cIdx + 1} câu ${index + 1}`}
                                        rows={2}
                                        value={c.description}
                                        onChange={(e) => {
                                          const nextCriteria = rubric.criteria.map((item, idx) =>
                                            idx === cIdx
                                              ? { ...item, description: e.target.value }
                                              : item,
                                          );
                                          updateQuestion(index, {
                                            rubric: { ...rubric, criteria: nextCriteria },
                                          });
                                        }}
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                        <Field id={`q-exp-${index}`} label="Giải thích / Hướng dẫn chấm">
                          <Textarea
                            id={`q-exp-${index}`}
                            rows={2}
                            value={q.explanation}
                            onChange={(e) => updateQuestion(index, { explanation: e.target.value })}
                          />
                        </Field>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 p-4">
                <span className="text-xs font-medium text-muted-foreground">Thêm câu hỏi:</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addQuestion('mcq')}
                >
                  <IconPlus data-icon="inline-start" aria-hidden="true" />
                  Trắc nghiệm
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addQuestion('true_false')}
                >
                  <IconPlus data-icon="inline-start" aria-hidden="true" />
                  Đúng / Sai
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addQuestion('short_answer')}
                >
                  <IconPlus data-icon="inline-start" aria-hidden="true" />
                  Điền từ
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addQuestion('essay')}
                >
                  <IconPlus data-icon="inline-start" aria-hidden="true" />
                  Tự luận
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {step === 3 && (
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur">
          <p className="m-0 text-xs text-muted-foreground">
            {questions.length} câu hỏi · {paperDuration} phút ·{' '}
            <strong className="text-foreground">
              {paperStatus === 'published' ? 'Đang xuất bản' : 'Bản nháp'}
            </strong>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={handleSaveDraft}
            >
              <IconDeviceFloppy data-icon="inline-start" aria-hidden="true" />
              Lưu bản nháp
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={action.busy}
              onClick={handlePublishLibrary}
            >
              <IconWorldUpload data-icon="inline-start" aria-hidden="true" />
              Xuất bản Kho chung
            </Button>
            <Button
              type="button"
              disabled={action.busy || activeEnrollments.length === 0}
              onClick={openPublishAssignModal}
            >
              <IconSend data-icon="inline-start" aria-hidden="true" />
              Xuất bản & Giao học viên
            </Button>
          </div>
        </div>
      )}

      <Dialog open={assignModalOpen} onOpenChange={setAssignModalOpen}>
        <DialogContent workspaceShell="teacher" className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Xuất bản & Giao đề cho học viên</DialogTitle>
            <DialogDescription>
              Chọn một hoặc nhiều học viên đang phụ trách (tối đa 30 học viên mỗi lượt).
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex max-h-52 flex-col gap-2 overflow-y-auto rounded-lg border border-border p-3">
              {activeEnrollments.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">
                  Chưa có học viên nào đang hoạt động để giao đề.
                </p>
              ) : (
                activeEnrollments.map((enr) => {
                  const checked = selectedEnrollmentIds.includes(enr.id);
                  return (
                    <label
                      key={enr.id}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggleEnrollment(enr.id)}
                      />
                      <span className="flex flex-col">
                        <span className="font-medium text-foreground">
                          {resolveStudentName(
                            enr.student_id,
                            workspace.studentNames,
                            enr.student_display_name,
                          )}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {enr.course_title_snapshot}
                        </span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="assign-visibility" label="Hiển thị">
                <NativeSelect
                  id="assign-visibility"
                  value={assignVisibility}
                  onChange={(e) => setAssignVisibility(e.target.value as 'assigned' | 'library')}
                >
                  <option value="assigned">Chỉ học viên được giao</option>
                  <option value="library">Giao + Mở ở Kho luyện đề chung</option>
                </NativeSelect>
              </Field>
              <Field id="assign-max-attempts" label="Số lượt làm tối đa">
                <Input
                  id="assign-max-attempts"
                  type="number"
                  min={1}
                  max={20}
                  value={assignMaxAttempts}
                  onChange={(e) => setAssignMaxAttempts(Math.max(1, Number(e.target.value) || 2))}
                />
              </Field>
            </div>

            <Field
              id="assign-due-at"
              label="Hạn nộp (tùy chọn)"
              help={timezoneDisplayLabel(viewerTimezone)}
              error={assignDueError}
            >
              <Input
                id="assign-due-at"
                type="datetime-local"
                value={assignDueAt}
                aria-invalid={Boolean(assignDueError)}
                aria-describedby={assignDueError ? 'assign-due-at-error' : 'assign-due-at-help'}
                onChange={(e) => {
                  setAssignDueAt(e.target.value);
                  setAssignDueError('');
                }}
              />
            </Field>

            <Field id="assign-note" label="Lời nhắn cho học viên (tùy chọn)">
              <Textarea
                id="assign-note"
                rows={2}
                value={assignNote}
                onChange={(e) => setAssignNote(e.target.value)}
                placeholder="VD: Hoàn thành trước buổi học thứ Năm để thầy chữa chi tiết."
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAssignModalOpen(false)}>
              Hủy
            </Button>
            <Button
              type="button"
              disabled={action.busy || selectedEnrollmentIds.length === 0}
              onClick={handleConfirmPublishAndAssign}
            >
              <IconSend data-icon="inline-start" aria-hidden="true" />
              Xuất bản & Giao ({selectedEnrollmentIds.length})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
