import { useId, useState } from 'react';
import { Link } from 'react-router';
import { IconCheck, IconClipboardCheck, IconFileText, IconSend } from '@tabler/icons-react';
import { useLoad } from '../api';
import { errorMessage } from '../copy';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Badge, type BadgeProps } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Progress } from '../components/ui/progress';
import { Separator } from '../components/ui/separator';
import { Textarea } from '../components/ui/textarea';
import { cn } from '../lib/utils';
import { Field } from '../ui';
import { collectPackageAssets, PcePackageAssetList } from './lesson-pce-panel';
import {
  extractEvaluationAdaptation,
  extractEvaluationSkillScores,
  extractObjectiveScorePct,
  extractStage5Eval,
  formatEvaluationStatus,
  formatMasteryDecision,
  formatPceSkill,
  formatQuestionKind,
  generateTeacherStage5Eval,
  generateTeacherStage6Report,
  gradeTeacherModuleEvaluation,
  isStudentVisibleEvaluation,
  loadStudentPceRoadmap,
  loadTeacherEnrollmentEvaluations,
  stripModulePrefix,
  type PceBadgeMeta,
  type PceCitationView,
  type PceCoreSkill,
  type PceGradeEvaluationInput,
  type PceGradeEvaluationResponse,
  type PceLearningPackageView,
  type PceModuleEvaluationView,
  type PceModuleView,
  type PceSubmitEvaluationInput,
} from './pce-data';

const CORE_SKILLS: readonly PceCoreSkill[] = ['listening', 'reading', 'speaking', 'writing'];

function toBadgeVariant(tone: PceBadgeMeta['tone']): BadgeProps['variant'] {
  return tone;
}

export function Stage5EvalSummaryPreview({
  pkg,
  citations = [],
  newTabHintId,
}: {
  pkg: PceLearningPackageView;
  citations?: readonly PceCitationView[] | undefined;
  newTabHintId: string;
}) {
  const evalContent = extractStage5Eval(pkg);
  const assets = collectPackageAssets(pkg.items, citations);
  if (!evalContent && assets.length === 0) return null;

  return (
    <div className="pce-stage-body" data-testid="pce-stage5-preview">
      {evalContent?.summary && <p className="pce-task-text">{evalContent.summary}</p>}

      {evalContent && (
        <div className="pce-badge-row">
          <Badge variant="outline">{evalContent.questions.length} câu hỏi</Badge>
          {evalContent.pass_threshold !== undefined && (
            <Badge variant="secondary">Ngưỡng đạt {evalContent.pass_threshold}%</Badge>
          )}
          {evalContent.estimated_minutes !== undefined && (
            <Badge variant="secondary">{evalContent.estimated_minutes} phút</Badge>
          )}
          {evalContent.target_cefr && <Badge variant="outline">{evalContent.target_cefr}</Badge>}
        </div>
      )}

      {evalContent && evalContent.questions.length > 0 && (
        <ol className="pce-drill-list">
          {evalContent.questions.map((q, idx) => (
            <li key={q.id} className="pce-drill-card">
              <div className="pce-drill-head">
                <span className="pce-item-title">
                  Câu {idx + 1}: {q.prompt}
                </span>
                <div className="pce-badge-row">
                  <Badge variant="info">{formatQuestionKind(q.question_kind)}</Badge>
                  <Badge variant="secondary">{formatPceSkill(q.skill)}</Badge>
                  <Badge variant="outline">{q.points} điểm</Badge>
                </div>
              </div>
              {q.options.length > 0 && (
                <ul className="pce-plain-list">
                  {q.options.map((opt, optIdx) => (
                    <li key={optIdx}>{opt}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}

      <PcePackageAssetList assets={assets} newTabHintId={newTabHintId} />
    </div>
  );
}

export function StudentModuleEvalCard({
  evaluation,
  submitting = false,
  submitError = '',
  submitConfirmation = '',
  onSubmit,
}: {
  evaluation: PceModuleEvaluationView;
  submitting?: boolean | undefined;
  submitError?: string | undefined;
  submitConfirmation?: string | undefined;
  onSubmit?:
    ((evaluationId: string, answers: PceSubmitEvaluationInput['answers']) => void) | undefined;
}) {
  const newTabHintId = useId();
  const [answers, setAnswers] = useState<Record<string, string | number>>({});
  const [localError, setLocalError] = useState('');

  if (!isStudentVisibleEvaluation(evaluation)) {
    return null;
  }

  const pkg = evaluation.package ?? null;
  const evalContent = extractStage5Eval(pkg);
  const statusMeta = formatEvaluationStatus(evaluation.status);
  const masteryMeta = formatMasteryDecision(evaluation.mastery_decision);
  const skillScores = extractEvaluationSkillScores(evaluation.skill_scores);
  const adaptation = extractEvaluationAdaptation(evaluation.adaptation_summary);
  const objectivePct = extractObjectiveScorePct(evaluation);
  const assets = pkg ? collectPackageAssets(pkg.items) : [];

  const questions = evalContent?.questions ?? [];
  const answeredCount = questions.filter((q) => {
    const val = answers[q.id];
    return typeof val === 'number' || (typeof val === 'string' && val.trim().length > 0);
  }).length;
  const progressPct =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  function handleSubmit() {
    if (!onSubmit || submitting) return;
    setLocalError('');
    const missingRequired = questions.some((q) => {
      if (q.question_kind !== 'mcq') return false;
      return typeof answers[q.id] !== 'number';
    });
    if (missingRequired) {
      setLocalError('Chọn đầy đủ đáp án cho các câu trắc nghiệm trước khi nộp.');
      return;
    }
    if (answeredCount === 0 && questions.length > 0) {
      setLocalError('Hoàn thành ít nhất một câu trả lời trước khi nộp.');
      return;
    }
    onSubmit(evaluation.id, answers);
  }

  return (
    <Card
      className="pce-eval-card"
      data-testid="pce-student-module-eval"
      aria-label="Đánh giá cuối module"
    >
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>

      <CardHeader>
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>{pkg?.title || 'Đánh giá cuối module'}</CardTitle>
          {evalContent?.summary && <CardDescription>{evalContent.summary}</CardDescription>}
        </div>
        <CardAction>
          {evalContent?.target_cefr && <Badge variant="outline">{evalContent.target_cefr}</Badge>}
          {evalContent?.estimated_minutes && (
            <Badge variant="secondary">{evalContent.estimated_minutes} phút</Badge>
          )}
          <Badge variant={toBadgeVariant(statusMeta.tone)}>{statusMeta.label}</Badge>
          {masteryMeta && (
            <Badge variant={toBadgeVariant(masteryMeta.tone)}>{masteryMeta.label}</Badge>
          )}
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {submitConfirmation && (
          <Alert variant="success">
            <AlertDescription>{submitConfirmation}</AlertDescription>
          </Alert>
        )}

        {(localError || submitError) && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{localError || submitError}</AlertDescription>
          </Alert>
        )}

        {evaluation.status === 'assigned' && evalContent && (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <span>Tiến độ trả lời</span>
                <span>
                  {answeredCount}/{questions.length} câu
                </span>
              </div>
              <Progress value={progressPct} aria-label="Tiến độ trả lời đánh giá" />
            </div>

            <Separator />

            <ol className="pce-drill-list">
              {questions.map((q, idx) => (
                <li
                  key={q.id}
                  className="pce-eval-question"
                  data-testid={'pce-eval-question-' + q.id}
                >
                  <div className="pce-drill-head">
                    <span className="pce-item-title">
                      Câu {idx + 1}. {q.prompt}
                    </span>
                    <div className="pce-badge-row">
                      <Badge variant="secondary">{formatPceSkill(q.skill)}</Badge>
                      <Badge variant="outline">{formatQuestionKind(q.question_kind)}</Badge>
                    </div>
                  </div>

                  {q.question_kind === 'mcq' && q.options.length > 0 ? (
                    <fieldset className="pce-mcq-group">
                      <legend className="sr-only">{q.prompt}</legend>
                      {q.options.map((option, optIdx) => {
                        const checked = answers[q.id] === optIdx;
                        return (
                          <label
                            key={optIdx}
                            className={cn('pce-mcq-option', checked && 'pce-mcq-option-selected')}
                          >
                            <input
                              type="radio"
                              name={'pce-eval-q-' + q.id}
                              checked={checked}
                              disabled={submitting}
                              onChange={() =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: optIdx,
                                }))
                              }
                            />
                            <span>{option}</span>
                          </label>
                        );
                      })}
                    </fieldset>
                  ) : (
                    <Field
                      id={'pce-eval-ans-' + q.id}
                      label={
                        q.question_kind === 'speaking_prompt' ? 'Ghi chú phần nói' : 'Câu trả lời'
                      }
                    >
                      <Textarea
                        id={'pce-eval-ans-' + q.id}
                        rows={2}
                        disabled={submitting}
                        value={typeof answers[q.id] === 'string' ? String(answers[q.id]) : ''}
                        onChange={(event) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [q.id]: event.target.value,
                          }))
                        }
                      />
                    </Field>
                  )}
                </li>
              ))}
            </ol>

            <PcePackageAssetList assets={assets} newTabHintId={newTabHintId} />
          </>
        )}

        {evaluation.status === 'submitted' && (
          <div className="flex flex-wrap items-center gap-2">
            {objectivePct !== null && <Badge variant="outline">Trắc nghiệm {objectivePct}%</Badge>}
            <Badge variant="secondary">Đã gửi bài cho giáo viên</Badge>
          </div>
        )}

        {evaluation.status === 'graded' && (
          <div className="flex flex-col gap-3">
            <div className="pce-badge-row">
              {evaluation.overall_score !== null && (
                <Badge variant="outline">Tổng điểm {Math.round(evaluation.overall_score)}%</Badge>
              )}
              {evaluation.achieved_cefr && (
                <Badge variant="success">Đạt {evaluation.achieved_cefr}</Badge>
              )}
              {CORE_SKILLS.map((sk) =>
                skillScores[sk] !== undefined ? (
                  <Badge key={sk} variant="secondary">
                    {formatPceSkill(sk)} {skillScores[sk]}%
                  </Badge>
                ) : null,
              )}
            </div>

            {adaptation?.adaptation_rationale_vi && (
              <Alert variant="info">
                <AlertDescription>{adaptation.adaptation_rationale_vi}</AlertDescription>
              </Alert>
            )}

            {evaluation.teacher_feedback && (
              <p className="pce-task-text">{evaluation.teacher_feedback}</p>
            )}
          </div>
        )}
      </CardContent>

      {evaluation.status === 'assigned' && onSubmit && (
        <CardFooter>
          <Button type="button" disabled={submitting} onClick={handleSubmit}>
            <IconSend data-icon="inline-start" aria-hidden="true" />
            <span>{submitting ? 'Đang nộp…' : 'Nộp bài đánh giá'}</span>
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

function initialSkillInputValue(evaluation: PceModuleEvaluationView, skill: PceCoreSkill): string {
  const direct = extractEvaluationSkillScores(evaluation.skill_scores)[skill];
  if (direct !== undefined) return String(direct);
  const summary = evaluation.adaptation_summary;
  if (summary && typeof summary === 'object') {
    const obj = (summary as Record<string, unknown>).objective_scoring;
    if (obj && typeof obj === 'object') {
      const perSkill = (obj as Record<string, unknown>).per_skill_objective_scores;
      if (perSkill && typeof perSkill === 'object') {
        const val = (perSkill as Record<string, unknown>)[skill];
        if (typeof val === 'number' && Number.isFinite(val)) {
          return String(Math.round(val));
        }
      }
    }
  }
  return '';
}

export function TeacherEvaluationGrader({
  evaluation,
  busy = false,
  error = '',
  gradeResult = null,
  onGrade,
}: {
  evaluation: PceModuleEvaluationView;
  busy?: boolean | undefined;
  error?: string | undefined;
  gradeResult?: PceGradeEvaluationResponse | null | undefined;
  onGrade: (evaluationId: string, body: PceGradeEvaluationInput) => void;
}) {
  const [scores, setScores] = useState<Record<PceCoreSkill, string>>({
    listening: initialSkillInputValue(evaluation, 'listening'),
    reading: initialSkillInputValue(evaluation, 'reading'),
    speaking: initialSkillInputValue(evaluation, 'speaking'),
    writing: initialSkillInputValue(evaluation, 'writing'),
  });
  const [feedback, setFeedback] = useState(evaluation.teacher_feedback ?? '');
  const [localError, setLocalError] = useState('');

  const evalContent = extractStage5Eval(evaluation.package ?? null);
  const statusMeta = formatEvaluationStatus(evaluation.status);
  const masteryMeta = formatMasteryDecision(
    gradeResult?.evaluation.mastery_decision ?? evaluation.mastery_decision,
  );
  const objectivePct = extractObjectiveScorePct(evaluation);
  const answerEntries = Object.entries(evaluation.student_answers ?? {});

  function handleSubmit() {
    setLocalError('');
    const parsed: Partial<Record<PceCoreSkill, number>> = {};
    for (const sk of CORE_SKILLS) {
      const raw = scores[sk].trim();
      const num = Number(raw);
      if (raw === '' || !Number.isFinite(num) || num < 0 || num > 100) {
        setLocalError(`Nhập điểm ${formatPceSkill(sk)} hợp lệ từ 0 đến 100.`);
        return;
      }
      parsed[sk] = Math.round(num);
    }

    const trimmedFeedback = feedback.trim();
    onGrade(evaluation.id, {
      skill_scores: {
        listening: parsed.listening ?? 0,
        speaking: parsed.speaking ?? 0,
        reading: parsed.reading ?? 0,
        writing: parsed.writing ?? 0,
      },
      ...(trimmedFeedback ? { teacher_feedback: trimmedFeedback } : {}),
    });
  }

  return (
    <Card
      className="pce-eval-card"
      data-testid={'pce-teacher-eval-grader-' + evaluation.id}
      aria-label="Chấm đánh giá cuối module"
    >
      <CardHeader>
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>{evaluation.package?.title || 'Đánh giá cuối module'}</CardTitle>
        </div>
        <CardAction>
          {objectivePct !== null && <Badge variant="outline">Trắc nghiệm {objectivePct}%</Badge>}
          <Badge variant={toBadgeVariant(statusMeta.tone)}>{statusMeta.label}</Badge>
          {masteryMeta && (
            <Badge variant={toBadgeVariant(masteryMeta.tone)}>{masteryMeta.label}</Badge>
          )}
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {answerEntries.length > 0 && evalContent && (
          <div className="flex flex-col gap-2">
            <span className="pce-viz-title">Bài làm học viên</span>
            <ul className="pce-drill-list">
              {evalContent.questions.map((q, idx) => {
                const rawAns = evaluation.student_answers[q.id];
                const displayAns =
                  typeof rawAns === 'number' && q.options[rawAns]
                    ? q.options[rawAns]
                    : typeof rawAns === 'string' && rawAns.trim()
                      ? rawAns
                      : 'Chưa trả lời';
                return (
                  <li key={q.id} className="pce-drill-card">
                    <span className="pce-item-title">
                      Câu {idx + 1}: {q.prompt}
                    </span>
                    <p className="pce-task-text">{displayAns}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="pce-grade-grid">
          {CORE_SKILLS.map((sk) => (
            <Field key={sk} id={`pce-grade-${evaluation.id}-${sk}`} label={formatPceSkill(sk)}>
              <Input
                id={`pce-grade-${evaluation.id}-${sk}`}
                type="number"
                min={0}
                max={100}
                placeholder="0–100"
                disabled={busy}
                value={scores[sk]}
                onChange={(event) => setScores((prev) => ({ ...prev, [sk]: event.target.value }))}
              />
            </Field>
          ))}
        </div>

        <Field id={`pce-grade-fb-${evaluation.id}`} label="Nhận xét">
          <Textarea
            id={`pce-grade-fb-${evaluation.id}`}
            rows={2}
            disabled={busy}
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
          />
        </Field>

        {(localError || error) && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{localError || error}</AlertDescription>
          </Alert>
        )}

        {gradeResult && (
          <Alert variant="success">
            <AlertDescription>
              {gradeResult.next_module ? (
                <>
                  Đã chấm và tạo bản nháp M{gradeResult.next_module.module_index} chờ duyệt.{' '}
                  <Link
                    className="font-medium underline underline-offset-4"
                    to="/teacher/kiem-duyet-noi-dung"
                  >
                    Mở hàng chờ duyệt
                  </Link>
                </>
              ) : gradeResult.final_report_package ? (
                <>
                  Đã chấm và tạo bản nháp Báo cáo năng lực chờ duyệt.{' '}
                  <Link
                    className="font-medium underline underline-offset-4"
                    to="/teacher/kiem-duyet-noi-dung"
                  >
                    Mở hàng chờ duyệt
                  </Link>
                </>
              ) : (
                'Đã lưu kết quả chấm bài.'
              )}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>

      {evaluation.status !== 'graded' && (
        <CardFooter>
          <Button type="button" disabled={busy} onClick={handleSubmit}>
            <IconCheck data-icon="inline-start" aria-hidden="true" />
            <span>{busy ? 'Đang chấm…' : 'Chấm & điều chỉnh lộ trình'}</span>
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

export function TeacherEnrollmentEvaluationsPanel({
  enrollmentId,
  canManage = false,
}: {
  enrollmentId: string;
  canManage?: boolean | undefined;
}) {
  const { result, reload } = useLoad(
    'teacher-pce-evaluations:' + enrollmentId,
    async (signal) => {
      const [evalData, roadmap] = await Promise.all([
        loadTeacherEnrollmentEvaluations(enrollmentId, signal),
        canManage
          ? loadStudentPceRoadmap(signal, enrollmentId).catch(() => null)
          : Promise.resolve(null),
      ]);
      const modules: readonly PceModuleView[] = Array.isArray(roadmap?.modules)
        ? roadmap.modules
        : [];
      return {
        evaluations: evalData?.evaluations ?? [],
        modules,
      };
    },
    { retainOnReload: true },
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [stage5BusyModuleId, setStage5BusyModuleId] = useState<string | null>(null);
  const [stage5Notice, setStage5Notice] = useState('');
  const [stage5Error, setStage5Error] = useState('');
  const [stage6Busy, setStage6Busy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gradeResults, setGradeResults] = useState<Record<string, PceGradeEvaluationResponse>>({});
  const [stage6Notice, setStage6Notice] = useState('');
  const [stage6Error, setStage6Error] = useState('');

  if (result.state !== 'ready' || !result.data) {
    return null;
  }

  const evaluations = result.data.evaluations;
  const evaluatedModuleIds = new Set(evaluations.map((ev) => ev.module_id));
  const eligibleStage5Modules = canManage
    ? result.data.modules.filter(
        (mod) => mod.status === 'approved' && !evaluatedModuleIds.has(mod.id),
      )
    : [];

  if (evaluations.length === 0 && eligibleStage5Modules.length === 0) {
    return null;
  }

  const hasGraded = evaluations.some((ev) => ev.status === 'graded');

  async function handleGenerateStage5(mod: PceModuleView) {
    if (stage5BusyModuleId) return;
    setStage5BusyModuleId(mod.id);
    setStage5Notice('');
    setStage5Error('');
    try {
      await generateTeacherStage5Eval(mod.id, {}, crypto.randomUUID());
      setStage5Notice(
        `Đã tạo bản nháp bài kiểm tra cuối Chặng ${mod.module_index} chờ duyệt và phát cho học viên.`,
      );
      reload();
    } catch (caught) {
      setStage5Error(errorMessage(caught));
    } finally {
      setStage5BusyModuleId(null);
    }
  }

  async function handleGrade(evaluationId: string, body: PceGradeEvaluationInput) {
    if (busyId) return;
    setBusyId(evaluationId);
    setErrors((prev) => {
      const next = { ...prev };
      delete next[evaluationId];
      return next;
    });
    try {
      const res = await gradeTeacherModuleEvaluation(evaluationId, body, crypto.randomUUID());
      setGradeResults((prev) => ({ ...prev, [evaluationId]: res }));
      reload();
    } catch (caught) {
      setErrors((prev) => ({ ...prev, [evaluationId]: errorMessage(caught) }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleGenerateStage6() {
    if (stage6Busy) return;
    setStage6Busy(true);
    setStage6Notice('');
    setStage6Error('');
    try {
      await generateTeacherStage6Report(enrollmentId, {}, crypto.randomUUID());
      setStage6Notice('Đã tạo bản nháp Báo cáo năng lực chờ duyệt.');
      reload();
    } catch (caught) {
      setStage6Error(errorMessage(caught));
    } finally {
      setStage6Busy(false);
    }
  }

  return (
    <section
      className="pce-lesson-panel section-gap"
      data-testid="pce-teacher-enrollment-evaluations"
      aria-label="Đánh giá cuối module"
    >
      <div className="pce-stage-header">
        <h2 className="pce-roadmap-heading">Đánh giá cuối chặng</h2>
        {canManage && hasGraded && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="teacher-generate-stage6-btn"
            disabled={stage6Busy}
            onClick={() => void handleGenerateStage6()}
          >
            <IconFileText data-icon="inline-start" aria-hidden="true" />
            <span>{stage6Busy ? 'Đang tạo…' : 'Tạo báo cáo năng lực'}</span>
          </Button>
        )}
      </div>

      {eligibleStage5Modules.length > 0 && (
        <div className="flex flex-col gap-2">
          {eligibleStage5Modules.map((mod) => (
            <div
              key={mod.id}
              data-testid={`teacher-stage5-ready-${mod.module_index}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-semibold text-foreground">
                  Chặng {mod.module_index}: {stripModulePrefix(mod.title)}
                </span>
                <span className="text-xs text-muted-foreground">
                  Chặng đã duyệt · Tạo bài kiểm tra cuối chặng bằng AI rồi duyệt phát cho học viên.
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                className="min-h-11 shrink-0"
                data-testid={`teacher-generate-stage5-${mod.module_index}`}
                disabled={stage5BusyModuleId !== null}
                onClick={() => void handleGenerateStage5(mod)}
              >
                <IconClipboardCheck data-icon="inline-start" aria-hidden="true" />
                <span>
                  {stage5BusyModuleId === mod.id
                    ? 'Đang tạo đề…'
                    : `Tạo bài kiểm tra cuối Chặng ${mod.module_index}`}
                </span>
              </Button>
            </div>
          ))}
        </div>
      )}

      {stage5Notice && (
        <Alert variant="success">
          <AlertDescription>
            {stage5Notice}{' '}
            <Link
              className="font-medium underline underline-offset-4"
              to="/teacher/kiem-duyet-noi-dung"
            >
              Mở hàng chờ duyệt
            </Link>
          </AlertDescription>
        </Alert>
      )}
      {stage5Error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{stage5Error}</AlertDescription>
        </Alert>
      )}

      {stage6Notice && (
        <Alert variant="success">
          <AlertDescription>
            {stage6Notice}{' '}
            <Link
              className="font-medium underline underline-offset-4"
              to="/teacher/kiem-duyet-noi-dung"
            >
              Mở hàng chờ duyệt
            </Link>
          </AlertDescription>
        </Alert>
      )}
      {stage6Error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{stage6Error}</AlertDescription>
        </Alert>
      )}

      {evaluations.map((ev) => (
        <TeacherEvaluationGrader
          key={ev.id + ':' + ev.status}
          evaluation={ev}
          busy={busyId === ev.id}
          error={errors[ev.id]}
          gradeResult={gradeResults[ev.id]}
          onGrade={(id, body) => void handleGrade(id, body)}
        />
      ))}
    </section>
  );
}
