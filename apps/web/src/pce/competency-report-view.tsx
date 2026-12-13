import { useState } from 'react';
import { IconArrowRight, IconCheck, IconPrinter } from '@tabler/icons-react';
import { useLoad } from '../api';
import { errorMessage } from '../copy';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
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
import { Separator } from '../components/ui/separator';
import { PceEntryExitSpider } from './pce-competency-radar';
import { StudentModuleEvalCard } from './module-eval-panel';
import {
  extractStage6Report,
  formatPceSkill,
  isStudentVisibleEvaluation,
  isStudentVisibleStage6Report,
  loadStudentCompetencyReport,
  normalizeProvenanceBadge,
  startContinuationRoadmap,
  stripModulePrefix,
  submitStudentModuleEvaluation,
  type PceLearningPackageView,
  type PceSubmitEvaluationInput,
} from './pce-data';

export function CompetencyReportView({
  pkg,
  role = 'student',
  continuationFrameworkId = null,
  startingContinuation = false,
  continuationError = '',
  continuationNotice = '',
  onStartContinuation,
  onPrint,
}: {
  pkg: PceLearningPackageView | null | undefined;
  role?: 'student' | 'teacher' | undefined;
  continuationFrameworkId?: string | null | undefined;
  startingContinuation?: boolean | undefined;
  continuationError?: string | undefined;
  continuationNotice?: string | undefined;
  onStartContinuation?: (() => void) | undefined;
  onPrint?: (() => void) | undefined;
}) {
  if (!pkg) return null;
  if (role === 'student' && !isStudentVisibleStage6Report(pkg)) {
    return null;
  }

  const report = extractStage6Report(pkg);
  if (!report) return null;

  const provenanceBadge = normalizeProvenanceBadge(pkg.provenance);
  const continuation = report.continuation_roadmap;

  return (
    <Card
      className="pce-report-card"
      data-testid="pce-competency-report"
      aria-label="Báo cáo năng lực"
    >
      <CardHeader>
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>{pkg.title || 'Báo cáo năng lực'}</CardTitle>
          {report.summary && <CardDescription>{report.summary}</CardDescription>}
        </div>
        <CardAction>
          <Badge variant="default">
            {report.entry_cefr} → {report.exit_cefr}
          </Badge>
          {report.cefr_gain_steps > 0 && (
            <Badge variant="success">+{report.cefr_gain_steps} bậc</Badge>
          )}
          {report.completed_modules_count > 0 && (
            <Badge variant="secondary">{report.completed_modules_count} chặng học</Badge>
          )}
          {report.total_lessons_completed > 0 && (
            <Badge variant="secondary">{report.total_lessons_completed} buổi</Badge>
          )}
          {provenanceBadge && <Badge variant={provenanceBadge.tone}>{provenanceBadge.label}</Badge>}
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <PceEntryExitSpider
          entryCefr={report.entry_cefr}
          exitCefr={report.exit_cefr}
          cefrGainSteps={report.cefr_gain_steps}
          entrySkillScores={report.entry_skill_scores}
          exitSkillScores={report.exit_skill_scores}
          skillDeltas={report.skill_deltas}
        />

        {(report.key_achievements.length > 0 || report.remaining_focus.length > 0) && (
          <>
            <Separator />
            <div className="flex flex-col gap-2.5">
              {report.key_achievements.length > 0 && (
                <div className="pce-chip-row">
                  <span className="pce-chip-label">Thành tựu</span>
                  {report.key_achievements.map((item) => (
                    <span key={item} className="pce-chip" data-chip="strength">
                      {item}
                    </span>
                  ))}
                </div>
              )}
              {report.remaining_focus.length > 0 && (
                <div className="pce-chip-row">
                  <span className="pce-chip-label">Trọng tâm tiếp theo</span>
                  {report.remaining_focus.map((item) => (
                    <span key={item} className="pce-chip" data-chip="priority">
                      {item}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {continuation && (
          <>
            <Separator />
            <div className="pce-section" data-testid="pce-continuation-preview">
              <div className="pce-stage-header">
                <h3>Lộ trình tiếp nối</h3>
                <div className="pce-badge-row">
                  <Badge variant="outline">{continuation.recommended_track_title}</Badge>
                  <Badge variant="success">Mục tiêu {continuation.next_target_cefr}</Badge>
                  <Badge variant="secondary">{continuation.recommended_weeks} tuần</Badge>
                </div>
              </div>

              {continuation.next_milestones.length > 0 && (
                <ol className="pce-module-grid" aria-label="Chặng lộ trình tiếp nối">
                  {continuation.next_milestones.map((milestone) => (
                    <li key={milestone.module_index} className="pce-module-card">
                      <div className="pce-module-top">
                        <div className="pce-module-heading">
                          <span className="pce-module-code">M{milestone.module_index}</span>
                          <span className="pce-module-name">
                            {stripModulePrefix(milestone.title)}
                          </span>
                        </div>
                        <Badge variant="outline">{milestone.target_cefr}</Badge>
                      </div>
                      <div className="pce-badge-row">
                        <Badge variant="secondary">{milestone.estimated_lessons} buổi</Badge>
                        {milestone.focus_skills.slice(0, 2).map((sk) => (
                          <Badge key={sk} variant="secondary">
                            {formatPceSkill(sk)}
                          </Badge>
                        ))}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </>
        )}

        {continuationNotice && (
          <Alert variant="success">
            <AlertDescription>{continuationNotice}</AlertDescription>
          </Alert>
        )}

        {continuationError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{continuationError}</AlertDescription>
          </Alert>
        )}
      </CardContent>

      {role === 'student' && (
        <CardFooter className="pce-no-print justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => (onPrint ? onPrint() : window.print())}
          >
            <IconPrinter data-icon="inline-start" aria-hidden="true" />
            <span>In / Lưu PDF</span>
          </Button>

          {continuationFrameworkId ? (
            <Badge variant="success" data-testid="pce-continuation-started-badge">
              <IconCheck aria-hidden="true" />
              <span>Đã khởi tạo lộ trình tiếp nối</span>
            </Badge>
          ) : (
            onStartContinuation && (
              <Button
                type="button"
                size="sm"
                disabled={startingContinuation}
                onClick={onStartContinuation}
              >
                <span>{startingContinuation ? 'Đang khởi tạo…' : 'Bắt đầu lộ trình tiếp nối'}</span>
                <IconArrowRight data-icon="inline-end" aria-hidden="true" />
              </Button>
            )
          )}
        </CardFooter>
      )}
    </Card>
  );
}

export function StudentPceProgressionSection({
  enrollmentId,
  onContinuationStarted,
}: {
  enrollmentId?: string | undefined;
  onContinuationStarted?: ((frameworkId: string) => void) | undefined;
}) {
  const { result, reload } = useLoad(
    'student-pce-competency-report:' + (enrollmentId ?? 'active'),
    (signal) => loadStudentCompetencyReport(enrollmentId, signal),
    { retainOnReload: true },
  );
  const [submittingEvalId, setSubmittingEvalId] = useState<string | null>(null);
  const [evalError, setEvalError] = useState('');
  const [evalConfirmation, setEvalConfirmation] = useState('');
  const [startingCont, setStartingCont] = useState(false);
  const [contError, setContError] = useState('');
  const [contNotice, setContNotice] = useState('');
  const [localContinuationId, setLocalContinuationId] = useState<string | null>(null);

  if (result.state !== 'ready' || !result.data) {
    return null;
  }

  const data = result.data;
  const visibleActiveEval = isStudentVisibleEvaluation(data.active_evaluation)
    ? data.active_evaluation
    : (data.evaluations.find(isStudentVisibleEvaluation) ?? null);
  const approvedReport = isStudentVisibleStage6Report(data.competency_report)
    ? data.competency_report
    : null;
  const effectiveContinuationId = localContinuationId ?? data.continuation_framework_id;

  if (!visibleActiveEval && !approvedReport) {
    return null;
  }

  async function handleSubmitEvaluation(
    evaluationId: string,
    answers: PceSubmitEvaluationInput['answers'],
  ) {
    if (submittingEvalId) return;
    setSubmittingEvalId(evaluationId);
    setEvalError('');
    setEvalConfirmation('');
    try {
      const res = await submitStudentModuleEvaluation(evaluationId, answers, crypto.randomUUID());
      const pct = res.objective_scoring.objective_score_pct;
      setEvalConfirmation(
        pct !== null
          ? `Đã nộp bài đánh giá (Trắc nghiệm ${Math.round(pct)}%).`
          : 'Đã nộp bài đánh giá cho giáo viên.',
      );
      reload();
    } catch (caught) {
      setEvalError(errorMessage(caught));
    } finally {
      setSubmittingEvalId(null);
    }
  }

  async function handleStartContinuation() {
    if (startingCont || !approvedReport) return;
    setStartingCont(true);
    setContError('');
    setContNotice('');
    try {
      const res = await startContinuationRoadmap(approvedReport.id, crypto.randomUUID());
      setLocalContinuationId(res.continuation_framework_id);
      setContNotice('Đã khởi tạo lộ trình tiếp nối theo báo cáo năng lực.');
      onContinuationStarted?.(res.continuation_framework_id);
      reload();
    } catch (caught) {
      setContError(errorMessage(caught));
    } finally {
      setStartingCont(false);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-testid="pce-student-progression">
      {visibleActiveEval && (
        <StudentModuleEvalCard
          key={visibleActiveEval.id + ':' + visibleActiveEval.status}
          evaluation={visibleActiveEval}
          submitting={submittingEvalId === visibleActiveEval.id}
          submitError={evalError}
          submitConfirmation={evalConfirmation}
          onSubmit={(id, answers) => void handleSubmitEvaluation(id, answers)}
        />
      )}

      {approvedReport && (
        <CompetencyReportView
          pkg={approvedReport}
          role="student"
          continuationFrameworkId={effectiveContinuationId}
          startingContinuation={startingCont}
          continuationError={contError}
          continuationNotice={contNotice}
          onStartContinuation={() => void handleStartContinuation()}
        />
      )}
    </div>
  );
}
