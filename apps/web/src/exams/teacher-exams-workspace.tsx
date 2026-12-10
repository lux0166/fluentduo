import { useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconCheck,
  IconDownload,
  IconEdit,
  IconExternalLink,
  IconFilePlus,
  IconPaperclip,
  IconPlus,
  IconSend,
  IconSparkles,
  IconTrash,
  IconUpload,
} from '@tabler/icons-react';
import { request, requestFormData, useAction, useLoad } from '../api';
import type { Output, User } from '../api';
import {
  ACCEPTED_ATTACHMENT_TYPES,
  StagedFilePicker,
  formatFileSize,
} from '../assignment-attachments';
import { errorMessage } from '../copy';
import { fullDay } from '../dates';
import { resolveStudentName } from '../teacher-schedule-data';
import { useTeacherWorkspace } from '../teacher-shell';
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
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import {
  BEAUTIFUL_SHADOW_LG,
  BEAUTIFUL_SHADOW_SM,
  createEmptyTeacherQuestion,
  formatExamPaperDisplay,
  resolveExamSkillLabel,
  resolveExamTrackLabel,
  resolveQuestionTypeLabel,
  validateTeacherExamForm,
  type ExamAttachment,
  type ExamAttemptRunnerData,
  type ExamQuestionType,
  type ExamSkill,
  type ExamTrack,
  type TeacherDraftQuestion,
} from './exams-utils';

type TeacherPapersResponse = Output<'/api/v1/exams/teacher/papers'>;
type TeacherAttemptsResponse = Output<'/api/v1/exams/teacher/attempts'>;
type CefrOption = 'A2' | 'B1' | 'B2' | 'C1';

async function uploadExamAttachmentFile(paperId: string, file: File): Promise<ExamAttachment> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  return requestFormData<ExamAttachment>(`/exams/teacher/papers/${paperId}/attachments`, formData);
}

export function TeacherExamsWorkspace({ user }: { user: User }) {
  const workspace = useTeacherWorkspace();
  const action = useAction();

  const papersLoad = useLoad(`teacher-exam-papers:${user.id}`, (signal) =>
    request<TeacherPapersResponse>('/exams/teacher/papers', { signal }),
  );
  const attemptsLoad = useLoad(`teacher-exam-attempts:${user.id}`, (signal) =>
    request<TeacherAttemptsResponse>('/exams/teacher/attempts', { signal }),
  );

  const [tab, setTab] = useState('papers');
  const [noticeText, setNoticeText] = useState('');

  // Builder Dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [track, setTrack] = useState<ExamTrack>('general');
  const [cefr, setCefr] = useState<CefrOption>('B1');
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [visibility, setVisibility] = useState<'assigned' | 'library'>('assigned');
  const [questions, setQuestions] = useState<TeacherDraftQuestion[]>(() => [
    createEmptyTeacherQuestion('mcq'),
  ]);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [formError, setFormError] = useState('');

  // Attachments Dialog state
  const [attachmentsPaper, setAttachmentsPaper] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [attachmentsItems, setAttachmentsItems] = useState<ExamAttachment[]>([]);
  const [attachmentsBusy, setAttachmentsBusy] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const newTabHintId = useId();

  // Assign Dialog state
  const [assignPaperId, setAssignPaperId] = useState<string | null>(null);
  const [assignEnrollmentId, setAssignEnrollmentId] = useState('');
  const [assignMaxAttempts, setAssignMaxAttempts] = useState(2);
  const [assignNote, setAssignNote] = useState('');

  // Grading Dialog state
  const [gradingData, setGradingData] = useState<ExamAttemptRunnerData | null>(null);
  const [manualGrades, setManualGrades] = useState<
    Record<string, { awarded_points: number; comment: string }>
  >({});
  const [teacherFeedback, setTeacherFeedback] = useState('');

  const activeEnrollments = useMemo(
    () =>
      workspace.enrollments.filter(
        (row) => row.status !== 'closed' && row.student_id !== user.id && row.mentor_id === user.id,
      ),
    [workspace.enrollments, user.id],
  );

  function addQuestion(type: ExamQuestionType) {
    setQuestions((prev) => [...prev, createEmptyTeacherQuestion(type)]);
  }

  function updateQuestion(index: number, patch: Partial<TeacherDraftQuestion>) {
    setQuestions((prev) => prev.map((q, idx) => (idx === index ? { ...q, ...patch } : q)));
  }

  function removeQuestion(index: number) {
    setQuestions((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  }

  function handleCreatePaper() {
    const err = validateTeacherExamForm({ title, durationMinutes, questions });
    if (err) {
      setFormError(err);
      return;
    }
    setFormError('');
    void action.run(async () => {
      const created = await action.send<{ id: string }>('/exams/teacher/papers', {
        method: 'POST',
        body: {
          title: title.trim(),
          summary: summary.trim(),
          exam_track: track,
          cefr_level: cefr,
          duration_minutes: durationMinutes,
          pass_percent: 70,
          is_timed: true,
          visibility,
          status: 'published',
          questions: questions.map((q) => ({
            skill: q.skill,
            question_type: q.question_type,
            passage: q.passage.trim() || null,
            prompt: q.prompt.trim(),
            options: q.question_type === 'mcq' || q.question_type === 'true_false' ? q.options : [],
            correct_answer: q.question_type === 'essay' ? null : q.correct_answer.trim(),
            explanation: q.explanation.trim(),
            points: q.points,
          })),
        },
      });
      for (const file of stagedFiles) {
        await uploadExamAttachmentFile(created.id, file);
      }
      setCreateOpen(false);
      setTitle('');
      setSummary('');
      setQuestions([createEmptyTeacherQuestion('mcq')]);
      setStagedFiles([]);
      setNoticeText('Đã lưu và xuất bản đề kiểm tra mới.');
      papersLoad.reload();
    });
  }

  async function openAttachmentsDialog(paperId: string, paperTitle: string) {
    setAttachmentsPaper({ id: paperId, title: paperTitle });
    setAttachmentError('');
    setAttachmentsBusy(true);
    try {
      const list = await request<{ items: ExamAttachment[] }>(
        `/exams/papers/${paperId}/attachments`,
      );
      setAttachmentsItems(list.items);
    } catch (err) {
      setAttachmentError(errorMessage(err));
      setAttachmentsItems([]);
    } finally {
      setAttachmentsBusy(false);
    }
  }

  async function handleUploadAttachment(file: File) {
    if (!attachmentsPaper) return;
    setAttachmentError('');
    setAttachmentsBusy(true);
    try {
      const uploaded = await uploadExamAttachmentFile(attachmentsPaper.id, file);
      setAttachmentsItems((prev) => [...prev, uploaded]);
      papersLoad.reload();
    } catch (err) {
      setAttachmentError(errorMessage(err));
    } finally {
      setAttachmentsBusy(false);
    }
  }

  async function handleDeleteAttachment(attachmentId: string) {
    if (!attachmentsPaper) return;
    setAttachmentError('');
    setAttachmentsBusy(true);
    try {
      await request(`/exams/teacher/papers/${attachmentsPaper.id}/attachments/${attachmentId}`, {
        method: 'DELETE',
      });
      setAttachmentsItems((prev) => prev.filter((item) => item.id !== attachmentId));
      papersLoad.reload();
    } catch (err) {
      setAttachmentError(errorMessage(err));
    } finally {
      setAttachmentsBusy(false);
    }
  }

  function handleAssignPaper() {
    if (!assignPaperId || !assignEnrollmentId) return;
    void action.run(async () => {
      await action.send(`/exams/teacher/papers/${assignPaperId}/assignments`, {
        method: 'POST',
        body: {
          enrollment_id: assignEnrollmentId,
          max_attempts: assignMaxAttempts,
          note: assignNote.trim(),
        },
      });
      setAssignPaperId(null);
      setAssignNote('');
      setNoticeText('Đã giao đề kiểm tra cho học viên.');
      papersLoad.reload();
    });
  }

  function openGradingDialog(attemptId: string) {
    void action.run(async () => {
      const detail = await request<ExamAttemptRunnerData>(`/exams/attempts/${attemptId}`);
      const initGrades: Record<string, { awarded_points: number; comment: string }> = {};
      for (const q of detail.questions) {
        if (q.question_type === 'essay') {
          const prev = detail.attempt.grading_details[q.id];
          initGrades[q.id] = {
            awarded_points: prev ? prev.awarded_points : Math.ceil(q.points * 0.7),
            comment: prev?.comment ?? '',
          };
        }
      }
      setManualGrades(initGrades);
      setTeacherFeedback(detail.attempt.teacher_feedback ?? '');
      setGradingData(detail);
    });
  }

  function handleSubmitManualGrades() {
    if (!gradingData) return;
    const gradesPayload = Object.entries(manualGrades).map(([question_id, entry]) => ({
      question_id,
      awarded_points: Number(entry.awarded_points) || 0,
      comment: entry.comment.trim(),
    }));
    if (gradesPayload.length === 0) return;

    void action.run(async () => {
      await action.send(`/exams/teacher/attempts/${gradingData.attempt.id}/grade`, {
        method: 'POST',
        body: {
          grades: gradesPayload,
          teacher_feedback: teacherFeedback.trim(),
        },
      });
      setGradingData(null);
      setNoticeText('Đã chốt điểm phần tự luận và gửi thông báo cho học viên.');
      attemptsLoad.reload();
      papersLoad.reload();
    });
  }

  if (papersLoad.result.state === 'loading' || attemptsLoad.result.state === 'loading') {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  if (papersLoad.result.state === 'error') {
    return <Notice error>{papersLoad.result.message}</Notice>;
  }
  if (attemptsLoad.result.state === 'error') {
    return <Notice error>{attemptsLoad.result.message}</Notice>;
  }

  const { papers, pending_review_count } = papersLoad.result.data;
  const { attempts } = attemptsLoad.result.data;
  const pendingAttempts = attempts.filter((a) => a.needs_teacher_review);
  const actionErrorBanner = action.error || undefined;

  return (
    <div className="flex flex-col gap-6">
      <Heading
        title="Đề kiểm tra"
        description="Soạn đề đa dạng câu hỏi, giao bài cho học viên và chấm phần tự luận."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild>
              <Link to="/teacher/de-thi/tao-de">
                <IconSparkles data-icon="inline-start" aria-hidden="true" />
                Studio Tạo đề (Kho đề / AI)
              </Link>
            </Button>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(true)}>
              <IconFilePlus data-icon="inline-start" aria-hidden="true" />
              Tạo nhanh thủ công
            </Button>
          </div>
        }
      />

      {noticeText && <Notice>{noticeText}</Notice>}
      {actionErrorBanner && <Notice error>{actionErrorBanner}</Notice>}

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList>
          <TabsTrigger value="papers">Kho đề của tôi ({papers.length})</TabsTrigger>
          <TabsTrigger value="pending">Chờ chấm tự luận ({pending_review_count})</TabsTrigger>
          <TabsTrigger value="results">Kết quả học viên ({attempts.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="papers">
          {papers.length === 0 ? (
            <Empty
              action={
                <Button type="button" onClick={() => setCreateOpen(true)}>
                  <IconFilePlus data-icon="inline-start" aria-hidden="true" />
                  Soạn đề đầu tiên
                </Button>
              }
            >
              Bạn chưa tạo đề kiểm tra nào. Tạo đề riêng để giao học viên hoặc đưa lên Kho luyện đề
              chung.
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {papers.map((paper) => {
                const display = formatExamPaperDisplay(paper.title, paper.summary);
                return (
                  <Card key={paper.id} className="justify-between">
                    <CardHeader>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="secondary">{resolveExamTrackLabel(paper.exam_track)}</Badge>
                        <Badge variant="outline">{paper.cefr_level}</Badge>
                        {paper.status === 'draft' && <Badge variant="secondary">Bản nháp</Badge>}
                        <Badge variant="outline">
                          {paper.visibility === 'library'
                            ? 'Kho luyện đề chung'
                            : 'Giao theo học viên'}
                        </Badge>
                      </div>
                      <CardTitle className="w-full pt-1">{display.title}</CardTitle>
                      {display.summary && <CardDescription>{display.summary}</CardDescription>}
                    </CardHeader>
                    <CardContent className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                      <span>{paper.question_count} câu hỏi</span>
                      <span>· {paper.duration_minutes} phút</span>
                      <span>· Tổng {paper.total_points} điểm</span>
                      {paper.attachment_count > 0 && (
                        <span>· {paper.attachment_count} tài liệu</span>
                      )}
                    </CardContent>
                    <CardFooter className="flex flex-wrap gap-2 border-t border-border/60 pt-4">
                      <Button
                        type="button"
                        size="sm"
                        disabled={activeEnrollments.length === 0 || paper.status !== 'published'}
                        onClick={() => {
                          setAssignPaperId(paper.id);
                          setAssignEnrollmentId(activeEnrollments[0]?.id ?? '');
                        }}
                      >
                        <IconSend data-icon="inline-start" aria-hidden="true" />
                        Giao đề cho học viên
                      </Button>
                      <Button asChild variant="outline" size="sm">
                        <Link to={`/teacher/de-thi/tao-de?paperId=${encodeURIComponent(paper.id)}`}>
                          <IconEdit data-icon="inline-start" aria-hidden="true" />
                          Chỉnh sửa
                        </Link>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void openAttachmentsDialog(paper.id, paper.title)}
                      >
                        <IconPaperclip data-icon="inline-start" aria-hidden="true" />
                        Tài liệu ({paper.attachment_count})
                      </Button>
                    </CardFooter>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="pending">
          {pendingAttempts.length === 0 ? (
            <Empty>Không có bài thi nào đang chờ chấm tự luận.</Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {pendingAttempts.map((attempt) => (
                <div
                  key={attempt.id}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4',
                    BEAUTIFUL_SHADOW_SM,
                  )}
                >
                  <div className="flex flex-col gap-1">
                    <strong className="text-sm text-foreground">{attempt.paper_title}</strong>
                    <span className="text-xs text-muted-foreground">
                      Học viên: {attempt.student_name ?? attempt.student_id} · Phần tự động:{' '}
                      {attempt.auto_score}/{attempt.max_score}đ · Nộp lúc{' '}
                      {fullDay(attempt.submitted_at ?? attempt.started_at)}
                    </span>
                  </div>
                  <Button type="button" size="sm" onClick={() => openGradingDialog(attempt.id)}>
                    <IconCheck data-icon="inline-start" aria-hidden="true" />
                    Chấm tự luận
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="results">
          {attempts.length === 0 ? (
            <Empty>Chưa có học viên nào làm bài kiểm tra.</Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {attempts.map((attempt) => (
                <div
                  key={attempt.id}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4',
                    BEAUTIFUL_SHADOW_SM,
                  )}
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm text-foreground">{attempt.paper_title}</strong>
                      <Badge variant={attempt.needs_teacher_review ? 'secondary' : 'outline'}>
                        {attempt.needs_teacher_review
                          ? 'Chờ chấm tự luận'
                          : `${attempt.total_score}/${attempt.max_score}đ (${attempt.percent_score}%)`}
                      </Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Học viên: {attempt.student_name ?? attempt.student_id} ·{' '}
                      {fullDay(attempt.submitted_at ?? attempt.started_at)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openGradingDialog(attempt.id)}
                  >
                    Xem / Sửa điểm
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Builder Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          workspaceShell="teacher"
          className={cn('max-h-[90dvh] sm:max-w-3xl', BEAUTIFUL_SHADOW_LG)}
        >
          <DialogHeader>
            <DialogTitle>Soạn đề kiểm tra mới</DialogTitle>
            <DialogDescription>
              Kết hợp trắc nghiệm, đúng/sai, điền từ (tự chấm) và tự luận viết (giảng viên chấm).
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            {formError && <Notice error>{formError}</Notice>}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="exam-title" label="Tiêu đề đề kiểm tra">
                <Input
                  id="exam-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="VD: Kiểm tra giữa khóa Giao tiếp B1"
                />
              </Field>
              <Field id="exam-duration" label="Thời lượng (phút)">
                <Input
                  id="exam-duration"
                  type="number"
                  min={5}
                  max={180}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value) || 20)}
                />
              </Field>
            </div>

            <Field id="exam-summary" label="Mô tả ngắn (tùy chọn)">
              <Input
                id="exam-summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Trọng tâm kiểm tra đọc hiểu email và ngữ pháp thì hiện tại hoàn thành."
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field id="exam-track" label="Hệ đề">
                <NativeSelect
                  id="exam-track"
                  value={track}
                  onChange={(e) => setTrack(e.target.value as ExamTrack)}
                >
                  <option value="general">Giao tiếp tổng hợp</option>
                  <option value="ielts">IELTS</option>
                  <option value="toeic">TOEIC</option>
                  <option value="cefr">Chuẩn CEFR</option>
                </NativeSelect>
              </Field>
              <Field id="exam-cefr" label="Trình độ">
                <NativeSelect
                  id="exam-cefr"
                  value={cefr}
                  onChange={(e) => setCefr(e.target.value as CefrOption)}
                >
                  <option value="A2">A2</option>
                  <option value="B1">B1</option>
                  <option value="B2">B2</option>
                  <option value="C1">C1</option>
                </NativeSelect>
              </Field>
              <Field id="exam-vis" label="Phạm vi hiển thị">
                <ToggleGroup
                  type="single"
                  value={visibility}
                  onValueChange={(val) => {
                    if (val) setVisibility(val as 'assigned' | 'library');
                  }}
                >
                  <ToggleGroupItem value="assigned">Giao riêng</ToggleGroupItem>
                  <ToggleGroupItem value="library">Kho luyện</ToggleGroupItem>
                </ToggleGroup>
              </Field>
            </div>

            <StagedFilePicker
              files={stagedFiles}
              onChange={setStagedFiles}
              disabled={action.busy}
              label="Tài liệu đề thi (PDF, audio Listening MP3/WAV, ảnh, tối đa 10MB)"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <strong className="text-sm text-foreground">
                Danh sách câu hỏi ({questions.length})
              </strong>
              <div className="flex flex-wrap gap-1.5">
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
                  Đúng/Sai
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

            <div className="flex flex-col gap-3">
              {questions.map((q, idx) => (
                <div
                  key={idx}
                  className={cn(
                    'flex flex-col gap-3 rounded-xl border border-border bg-muted/35 p-4',
                    BEAUTIFUL_SHADOW_SM,
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">Câu {idx + 1}</Badge>
                      <Badge variant="outline">{resolveQuestionTypeLabel(q.question_type)}</Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <NativeSelect
                        aria-label={`Kỹ năng câu ${idx + 1}`}
                        value={q.skill}
                        onChange={(e) =>
                          updateQuestion(idx, { skill: e.target.value as ExamSkill })
                        }
                      >
                        <option value="reading">{resolveExamSkillLabel('reading')}</option>
                        <option value="writing">{resolveExamSkillLabel('writing')}</option>
                        <option value="listening">{resolveExamSkillLabel('listening')}</option>
                        <option value="speaking">{resolveExamSkillLabel('speaking')}</option>
                      </NativeSelect>
                      <Input
                        aria-label={`Điểm câu ${idx + 1}`}
                        type="number"
                        className="w-20"
                        min={1}
                        max={20}
                        value={q.points}
                        onChange={(e) =>
                          updateQuestion(idx, { points: Number(e.target.value) || 1 })
                        }
                      />
                      {questions.length > 1 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => removeQuestion(idx)}
                          aria-label={`Xóa câu ${idx + 1}`}
                        >
                          <IconTrash data-icon="inline-start" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </div>

                  <Textarea
                    rows={2}
                    value={q.prompt}
                    onChange={(e) => updateQuestion(idx, { prompt: e.target.value })}
                    placeholder="Nội dung câu hỏi…"
                  />

                  <Input
                    value={q.passage}
                    onChange={(e) => updateQuestion(idx, { passage: e.target.value })}
                    placeholder="Đoạn văn / ngữ cảnh kèm theo (bỏ trống nếu không có)"
                  />

                  {(q.question_type === 'mcq' || q.question_type === 'true_false') && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {q.options.map((opt, optIdx) => (
                        <div key={opt.key} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`q-correct-${idx}`}
                            checked={q.correct_answer === opt.key}
                            onChange={() => updateQuestion(idx, { correct_answer: opt.key })}
                            aria-label={`Chọn ${opt.key} là đáp án đúng`}
                          />
                          <Input
                            value={opt.text}
                            onChange={(e) => {
                              const nextOpts = q.options.map((o, i) =>
                                i === optIdx ? { ...o, text: e.target.value } : o,
                              );
                              updateQuestion(idx, { options: nextOpts });
                            }}
                            placeholder={`Phương án ${opt.key}`}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {q.question_type === 'short_answer' && (
                    <Input
                      value={q.correct_answer}
                      onChange={(e) => updateQuestion(idx, { correct_answer: e.target.value })}
                      placeholder="Đáp án đúng chính xác (VD: on / established)"
                    />
                  )}

                  <Input
                    value={q.explanation}
                    onChange={(e) => updateQuestion(idx, { explanation: e.target.value })}
                    placeholder="Giải thích / tiêu chí chấm (hiển thị sau khi nộp bài)"
                  />
                </div>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => setCreateOpen(false)}
            >
              Hủy
            </Button>
            <Button type="button" disabled={action.busy} onClick={handleCreatePaper}>
              {action.busy ? 'Đang lưu…' : 'Xuất bản đề kiểm tra'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign Dialog */}
      <Dialog
        open={Boolean(assignPaperId)}
        onOpenChange={(open) => !open && setAssignPaperId(null)}
      >
        <DialogContent workspaceShell="teacher" className={cn('sm:max-w-md', BEAUTIFUL_SHADOW_LG)}>
          <DialogHeader>
            <DialogTitle>Giao đề kiểm tra cho học viên</DialogTitle>
            <DialogDescription>Chọn hồ sơ học viên và số lần làm bài tối đa.</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <Field id="assign-enrollment" label="Học viên">
              <NativeSelect
                id="assign-enrollment"
                value={assignEnrollmentId}
                onChange={(e) => setAssignEnrollmentId(e.target.value)}
              >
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
            <Field id="assign-max" label="Số lượt thi tối đa">
              <Input
                id="assign-max"
                type="number"
                min={1}
                max={10}
                value={assignMaxAttempts}
                onChange={(e) => setAssignMaxAttempts(Number(e.target.value) || 2)}
              />
            </Field>
            <Field id="assign-note" label="Dặn dò (tùy chọn)">
              <Input
                id="assign-note"
                value={assignNote}
                onChange={(e) => setAssignNote(e.target.value)}
                placeholder="VD: Hoàn thành trước buổi học thứ Sáu."
              />
            </Field>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAssignPaperId(null)}>
              Hủy
            </Button>
            <Button
              type="button"
              disabled={action.busy || !assignEnrollmentId}
              onClick={handleAssignPaper}
            >
              <IconSend data-icon="inline-start" aria-hidden="true" />
              Giao đề ngay
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Grading Dialog */}
      <Dialog open={Boolean(gradingData)} onOpenChange={(open) => !open && setGradingData(null)}>
        <DialogContent
          workspaceShell="teacher"
          className={cn('max-h-[90dvh] sm:max-w-2xl', BEAUTIFUL_SHADOW_LG)}
        >
          <DialogHeader>
            <DialogTitle>{gradingData?.paper.title ?? 'Chấm bài kiểm tra'}</DialogTitle>
            <DialogDescription>
              Học viên: {gradingData?.attempt.student_name ?? ''} · Phần tự động:{' '}
              {gradingData?.attempt.auto_score ?? 0}/{gradingData?.attempt.max_score ?? 0}đ
            </DialogDescription>
          </DialogHeader>

          {gradingData && (
            <div className="flex flex-col gap-4">
              {gradingData.questions
                .filter((q) => q.question_type === 'essay')
                .map((q) => {
                  const gradeState = manualGrades[q.id] ?? { awarded_points: 0, comment: '' };
                  const aiSuggestion = gradingData.attempt.grading_details[q.id]?.ai_suggestion;
                  return (
                    <div
                      key={q.id}
                      className={cn(
                        'flex flex-col gap-3 rounded-xl border border-border bg-muted/35 p-4',
                        BEAUTIFUL_SHADOW_SM,
                      )}
                    >
                      <p className="m-0 text-sm font-semibold text-foreground">{q.prompt}</p>
                      <div className="rounded-lg border border-border bg-card p-3 text-sm text-foreground whitespace-pre-wrap">
                        {gradingData.attempt.answers[q.id] || '(Học viên để trống)'}
                      </div>
                      {aiSuggestion && (
                        <div className="flex flex-col gap-2 rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                              <IconSparkles size={14} className="text-primary" aria-hidden="true" />
                              <span>
                                Gợi ý chấm Rubric từ AI ({aiSuggestion.awarded_points}/{q.points}đ)
                              </span>
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setManualGrades((prev) => ({
                                  ...prev,
                                  [q.id]: {
                                    awarded_points: Math.min(
                                      q.points,
                                      Math.max(0, aiSuggestion.awarded_points),
                                    ),
                                    comment: aiSuggestion.comment,
                                  },
                                }))
                              }
                            >
                              <IconCheck data-icon="inline-start" aria-hidden="true" />
                              Áp dụng gợi ý AI
                            </Button>
                          </div>
                          <p className="m-0 text-muted-foreground">{aiSuggestion.comment}</p>
                          {aiSuggestion.criterion_scores.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {aiSuggestion.criterion_scores.map((c) => (
                                <Badge
                                  key={c.criterion_code}
                                  variant="secondary"
                                  className="tabular-nums"
                                >
                                  {c.title}: {c.score}/{c.max_score}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                        <Field id={`pts-${q.id}`} label={`Điểm (/${q.points})`}>
                          <Input
                            id={`pts-${q.id}`}
                            type="number"
                            min={0}
                            max={q.points}
                            step={0.5}
                            value={gradeState.awarded_points}
                            onChange={(e) =>
                              setManualGrades((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...gradeState,
                                  awarded_points: Number(e.target.value) || 0,
                                },
                              }))
                            }
                          />
                        </Field>
                        <Field id={`cmt-${q.id}`} label="Nhận xét câu">
                          <Input
                            id={`cmt-${q.id}`}
                            value={gradeState.comment}
                            onChange={(e) =>
                              setManualGrades((prev) => ({
                                ...prev,
                                [q.id]: { ...gradeState, comment: e.target.value },
                              }))
                            }
                            placeholder="Góp ý ngắn về từ vựng, cấu trúc câu…"
                          />
                        </Field>
                      </div>
                    </div>
                  );
                })}

              <Field id="teacher-overall-feedback" label="Nhận xét tổng bài kiểm tra">
                <Textarea
                  id="teacher-overall-feedback"
                  rows={2}
                  value={teacherFeedback}
                  onChange={(e) => setTeacherFeedback(e.target.value)}
                  placeholder="Tổng kết điểm mạnh và hướng ôn tiếp cho học viên…"
                />
              </Field>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setGradingData(null)}>
              Đóng
            </Button>
            <Button type="button" disabled={action.busy} onClick={handleSubmitManualGrades}>
              <IconCheck data-icon="inline-start" aria-hidden="true" />
              Chốt điểm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Attachments Dialog */}
      <Dialog
        open={Boolean(attachmentsPaper)}
        onOpenChange={(open) => !open && setAttachmentsPaper(null)}
      >
        <DialogContent
          workspaceShell="teacher"
          className={cn('max-h-[85dvh] sm:max-w-xl', BEAUTIFUL_SHADOW_LG)}
        >
          <DialogHeader>
            <DialogTitle>Tài liệu đề thi</DialogTitle>
            <DialogDescription>{attachmentsPaper?.title ?? ''}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <span id={newTabHintId} className="sr-only">
              Mở trong thẻ mới
            </span>
            {attachmentError && <Notice error>{attachmentError}</Notice>}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                PDF, ảnh biểu đồ/đọc hiểu hoặc file audio (MP3, WAV, M4A, OGG, WebM).
              </span>
              <div>
                <input
                  ref={attachmentInputRef}
                  type="file"
                  accept={ACCEPTED_ATTACHMENT_TYPES}
                  className="sr-only"
                  disabled={attachmentsBusy}
                  onChange={(event) => {
                    const selected = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (selected) void handleUploadAttachment(selected);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={attachmentsBusy || attachmentsItems.length >= 10}
                  onClick={() => attachmentInputRef.current?.click()}
                >
                  <IconUpload data-icon="inline-start" aria-hidden="true" />
                  {attachmentsBusy ? 'Đang tải…' : 'Thêm tài liệu'}
                </Button>
              </div>
            </div>

            {attachmentsItems.length === 0 ? (
              <Empty>Chưa có tài liệu đính kèm nào cho đề thi này.</Empty>
            ) : (
              <div className="flex flex-col gap-2">
                {attachmentsItems.map((att) => (
                  <div
                    key={att.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <strong className="truncate text-foreground">{att.file_name}</strong>
                      <span className="text-muted-foreground tabular-nums">
                        {att.mime_type} · {formatFileSize(att.size_bytes)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button asChild variant="outline" size="sm">
                        <a
                          href={att.content_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-describedby={newTabHintId}
                        >
                          <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                          Xem
                        </a>
                      </Button>
                      <Button asChild variant="outline" size="sm">
                        <a href={att.download_url} download={att.file_name}>
                          <IconDownload data-icon="inline-start" aria-hidden="true" />
                          Tải
                        </a>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={attachmentsBusy}
                        aria-label={`Xóa tệp ${att.file_name}`}
                        onClick={() => void handleDeleteAttachment(att.id)}
                      >
                        <IconTrash data-icon="inline-start" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAttachmentsPaper(null)}>
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
