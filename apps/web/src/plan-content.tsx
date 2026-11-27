import { Link } from 'react-router';
import {
  IconAlertTriangle,
  IconCheck,
  IconCircleCheck,
  IconClock,
  IconMessageChatbot,
} from '@tabler/icons-react';
import type { Plan } from './api';
import { skillNames } from './assessment-data';
import { stageDate, stageNames, adaptationModeNames } from './stage-data';
import type { StageItem, StageReport } from './stage-data';
import { calendarDate, fullDay, timeLabel } from './dates';
import {
  attainmentRequirementLabel,
  FALLBACK_RUBRICS,
  formatNumberVi,
  formatScoreWithUnit,
} from './rubric-catalog';
import type {
  PlanWithRequirement,
  RubricMetadata,
  StageItemWithRequirement,
} from './rubric-catalog';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Progress } from './components/ui/progress';
import './rubrics.css';

const DEFAULT_PLAN_RUBRIC = FALLBACK_RUBRICS['internal-v1'] as RubricMetadata;

function formatPlanTargetScore(score: number, rubric?: RubricMetadata): string {
  if (rubric && score >= rubric.scale_min && score <= rubric.scale_max) {
    return formatScoreWithUnit(score, rubric);
  }
  if (!rubric && score >= DEFAULT_PLAN_RUBRIC.scale_min && score <= DEFAULT_PLAN_RUBRIC.scale_max) {
    return formatScoreWithUnit(score, DEFAULT_PLAN_RUBRIC);
  }
  return formatNumberVi(score);
}

export function PlanContent({
  plan,
  rubric,
  progress,
  updateStage,
  viewEvidence,
  practiceHref,
  vocabHref,
  embedded = false,
}: {
  viewEvidence?: ((itemId: string) => void) | undefined;
  plan: Plan;
  rubric?: RubricMetadata | undefined;
  progress?: StageReport | undefined;
  updateStage?: ((item: StageItem) => void) | undefined;
  practiceHref?: ((item: Plan['items'][number]) => string | undefined) | undefined;
  vocabHref?: ((item: Plan['items'][number]) => string | undefined) | undefined;
  embedded?: boolean;
}) {
  const typedPlan = plan as PlanWithRequirement;
  const statusLabel =
    typedPlan.status === 'published'
      ? 'Đã công bố'
      : typedPlan.status === 'draft'
        ? 'Bản nháp'
        : 'Phiên bản trước';

  const headerContent = (
    <>
      <div className="min-w-0">
        {embedded ? (
          <h3 className="text-base font-semibold tracking-tight text-foreground">
            {typedPlan.goal}
          </h3>
        ) : (
          <CardTitle className="text-lg">{typedPlan.goal}</CardTitle>
        )}
        <p className="mt-0.5 text-xs text-muted-foreground">Phiên bản {typedPlan.revision}</p>
      </div>
      <div className="shrink-0">
        <Badge
          variant={typedPlan.status === 'published' ? 'success' : 'warning'}
          className={cn('pill', typedPlan.status === 'published' ? 'positive' : 'pending')}
          icon={
            typedPlan.status === 'published' ? (
              <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
            ) : (
              <IconClock size={13} stroke={2} aria-hidden="true" />
            )
          }
        >
          {statusLabel}
        </Badge>
      </div>
    </>
  );

  const body = (
    <>
      {progress && (
        <section
          className="rounded-xl border border-border bg-muted/50 p-4"
          aria-label="Tiến độ lộ trình"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Đã hoàn thành {progress.summary.completed}/{progress.summary.total} mục tiêu
            </h3>
            <strong className="text-sm font-bold text-foreground tabular-nums">
              {formatNumberVi(progress.summary.completion_percent)}%
            </strong>
          </div>
          <Progress
            value={progress.summary.completion_percent}
            aria-label="Tỷ lệ hoàn thành mục tiêu"
          />
          <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
            <div>
              <dt className="text-xs text-muted-foreground">Đang học</dt>
              <dd className="text-base font-bold text-foreground tabular-nums">
                {progress.summary.in_progress}
              </dd>
            </div>
            <div className="border-l border-border">
              <dt className="text-xs text-muted-foreground">Chưa bắt đầu</dt>
              <dd className="text-base font-bold text-foreground tabular-nums">
                {progress.summary.not_started}
              </dd>
            </div>
            <div className="border-l border-border">
              <dt className="text-xs text-muted-foreground">Quá ngày dự kiến</dt>
              <dd className="text-base font-bold text-foreground tabular-nums">
                {progress.summary.overdue}
              </dd>
            </div>
          </dl>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Cập nhật đến {stageDate(progress.as_of_date)}</span>
            {progress.prior_completed_count > 0 && (
              <span>
                Đã hoàn thành trước đó: {progress.prior_completed_count} mục tiêu ở các phiên bản
                trước.
              </span>
            )}
            {progress.suggested_mode && (
              <span>
                Gợi ý điều chỉnh:{' '}
                <strong className="text-foreground">
                  {adaptationModeNames[progress.suggested_mode]}
                </strong>
              </span>
            )}
          </div>
        </section>
      )}

      <ol className="plan-list m-0 list-none divide-y divide-border p-0">
        {typedPlan.items.map((item) => {
          const state = progress?.items.find((row) => row.item_id === item.id) as
            StageItemWithRequirement | undefined;
          const requirement = state?.goal_requirement ?? item.goal_requirement ?? null;
          const qualifyingCount = state?.qualifying_evidence_count ?? 0;
          const ready = requirement !== null && qualifyingCount >= requirement.min_evidence_count;
          const practiceUrl = practiceHref?.(item);
          const vocabUrl = vocabHref?.(item);
          return (
            <li
              className="flex flex-wrap items-start gap-3 py-4 first:pt-1 last:pb-0"
              key={item.id}
              aria-label={'Mục tiêu ' + item.sequence_no}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-xs font-bold text-foreground tabular-nums">
                {item.sequence_no}
              </span>
              <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm font-semibold text-foreground">
                    {item.objective}
                  </strong>
                  <Badge variant="outline">{skillNames[item.skill]}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {item.target_score !== null && (
                    <span className="tabular-nums">
                      Điểm mục tiêu {formatPlanTargetScore(item.target_score, rubric)}
                    </span>
                  )}
                  <span>
                    {item.target_date
                      ? 'Ngày dự kiến ' + calendarDate(item.target_date)
                      : 'Chưa đặt ngày dự kiến'}
                  </span>
                </div>
                {requirement && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Badge
                      variant={ready ? 'success' : 'warning'}
                      className={cn('pill', ready ? 'positive' : 'pending')}
                      icon={
                        ready ? (
                          <IconCheck size={13} stroke={2} aria-hidden="true" />
                        ) : (
                          <IconClock size={13} stroke={2} aria-hidden="true" />
                        )
                      }
                    >
                      {state
                        ? 'Bằng chứng: ' +
                          qualifyingCount +
                          '/' +
                          requirement.min_evidence_count +
                          ' (' +
                          attainmentRequirementLabel(requirement.required_attainment) +
                          ')'
                        : 'Yêu cầu: tối thiểu ' +
                          requirement.min_evidence_count +
                          ' bằng chứng (' +
                          attainmentRequirementLabel(requirement.required_attainment) +
                          ')'}
                    </Badge>
                    {state && (
                      <span className="text-xs text-muted-foreground">
                        {ready
                          ? 'Đủ điều kiện hoàn thành'
                          : 'Cần thêm ' +
                            (requirement.min_evidence_count - qualifyingCount) +
                            ' bằng chứng'}
                      </span>
                    )}
                  </div>
                )}
                {state && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Badge
                      variant={state.status === 'completed' ? 'success' : 'secondary'}
                      className={cn('pill', state.status === 'completed' && 'positive')}
                    >
                      {stageNames[state.status]}
                    </Badge>
                    {state.overdue && (
                      <Badge
                        variant="destructive"
                        icon={<IconAlertTriangle size={13} stroke={2} aria-hidden="true" />}
                      >
                        Quá ngày dự kiến
                      </Badge>
                    )}
                    {state.reason && (
                      <p className="w-full text-xs text-muted-foreground">{state.reason}</p>
                    )}
                    {state.updated_at && (
                      <small className="text-xs text-muted-foreground tabular-nums">
                        Cập nhật {fullDay(state.updated_at)} · {timeLabel(state.updated_at)}
                      </small>
                    )}
                  </div>
                )}
              </div>
              {(viewEvidence || practiceUrl || vocabUrl || (state && updateStage)) && (
                <div className="flex flex-wrap items-center gap-2">
                  {viewEvidence && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={'Xem bằng chứng · ' + item.objective}
                      onClick={() => viewEvidence(item.id)}
                    >
                      Xem bằng chứng
                    </Button>
                  )}
                  {practiceUrl && (
                    <Button variant="outline" size="sm" asChild>
                      <Link aria-label={'Tự luyện AI · ' + item.objective} to={practiceUrl}>
                        <IconMessageChatbot
                          data-icon="inline-start"
                          stroke={1.75}
                          aria-hidden="true"
                        />
                        Tự luyện AI
                      </Link>
                    </Button>
                  )}
                  {vocabUrl && (
                    <Button variant="outline" size="sm" asChild>
                      <Link aria-label={'Sổ từ mục tiêu · ' + item.objective} to={vocabUrl}>
                        Sổ từ mục tiêu
                      </Link>
                    </Button>
                  )}
                  {state && updateStage && (
                    <Button
                      id={'stage-edit-' + state.item_id}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => updateStage(state)}
                    >
                      Cập nhật trạng thái
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );

  if (embedded) {
    return (
      <div className="flex flex-col gap-4" aria-label="Nội dung lộ trình">
        <div className="flex flex-wrap items-start justify-between gap-2">{headerContent}</div>
        <div className="flex flex-col gap-4">{body}</div>
      </div>
    );
  }

  return (
    <Card aria-label="Nội dung lộ trình">
      <CardHeader className="items-start">
        <div className="min-w-0">
          <CardTitle className="text-lg">{typedPlan.goal}</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">Phiên bản {typedPlan.revision}</p>
        </div>
        <CardAction>
          <Badge
            variant={typedPlan.status === 'published' ? 'success' : 'warning'}
            className={cn('pill', typedPlan.status === 'published' ? 'positive' : 'pending')}
            icon={
              typedPlan.status === 'published' ? (
                <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
              ) : (
                <IconClock size={13} stroke={2} aria-hidden="true" />
              )
            }
          >
            {statusLabel}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{body}</CardContent>
    </Card>
  );
}
