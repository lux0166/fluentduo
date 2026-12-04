import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { collectPages, useAction, useLoad } from './api';
import type { Enrollment, Output, Plan, User } from './api';
import { invalidateLessonLearningGoals } from './activity-goals';
import { latestAssessment, loadAssessments } from './assessment-data';
import { AssessmentResult } from './competency-profile';
import { copy, errorCode, errorMessage } from './copy';
import { PlanContent } from './learning';
import { PlanEditor } from './plan-editor';
import { resolveRubricMetadata } from './rubric-catalog';
import { StageProgress } from './stage-progress';
import { AiPlanSuggestionPanel } from './ai-assistant';
import { useTeacherWorkspace } from './teacher-shell';
import { Empty, Field, keepFocusedControlVisible, LoadState, Modal, Notice } from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';

/** Merge a freshly saved/created/published plan into retained reload results until the server list catches up. */
export function reconcilePlansWithRecent<
  T extends { id: string; enrollment_id: string; version: number; status?: string },
>(plans: ReadonlyArray<T>, recent: T | undefined, enrollmentId: string): T[] {
  if (!recent || recent.enrollment_id !== enrollmentId) {
    return [...plans];
  }
  const existing = plans.find((row) => row.id === recent.id);
  const retirePrevious = (rows: ReadonlyArray<T>) =>
    recent.status === 'published'
      ? rows.map((row) =>
          row.id !== recent.id && row.status === 'published'
            ? ({ ...row, status: 'retired' } as T)
            : row,
        )
      : [...rows];
  if (!existing) {
    return [recent, ...retirePrevious(plans)];
  }
  if (recent.version > existing.version) {
    return retirePrevious(plans).map((row) => (row.id === recent.id ? recent : row));
  }
  return [...plans];
}

export function TeacherPlans({
  enrollment,
  user,
  profile,
  onEditing,
}: {
  enrollment: Enrollment;
  user: User;
  profile: Output<'/api/v1/students/{id}'>;
  onEditing: (value: boolean) => void;
}) {
  const workspace = useTeacherWorkspace();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<{
    initial: Plan | null;
    base: Plan | null;
    edit: boolean;
  }>();
  const [publishing, setPublishing] = useState<Plan>();
  const [recentPlan, setRecentPlan] = useState<Plan>();
  const [message, setMessage] = useState('');
  const returnFocus = useRef(false);
  const action = useAction();
  const { result, reload } = useLoad(
    enrollment.id + ':plans',
    async (signal) => {
      const [plans, assessments] = await Promise.all([
        collectPages<Plan>('/enrollments/' + enrollment.id + '/learning-plans', {}, signal),
        loadAssessments(enrollment.id, signal),
      ]);
      return {
        plans,
        assessment:
          latestAssessment(assessments) ?? assessments.find((row) => row.status === 'draft'),
      };
    },
    { retainOnReload: true },
  );
  useEffect(() => {
    if (returnFocus.current && result.state === 'ready' && !editing) {
      const heading = document.getElementById('plan-section-title');
      if (heading) {
        heading.focus();
        keepFocusedControlVisible(heading);
      }
      returnFocus.current = false;
    }
  }, [result.state, editing]);
  const writable =
    user.roles.includes('teacher') &&
    user.id === enrollment.mentor_id &&
    user.id !== enrollment.student_id &&
    enrollment.status !== 'closed';
  const activeRubric =
    result.state === 'ready' && result.data.assessment
      ? resolveRubricMetadata(
          result.data.assessment.rubric_version,
          undefined,
          result.data.assessment.rubric,
        )
      : undefined;
  const selected = params.get('lo-trinh');
  const plans =
    result.state === 'ready'
      ? reconcilePlansWithRecent(result.data.plans, recentPlan, enrollment.id)
      : [];
  const latest = plans[0];
  const current =
    result.state === 'ready'
      ? selected
        ? plans.find((row) => row.id === selected)
        : (plans.find((row) => row.status === 'draft') ??
          plans.find((row) => row.status === 'published') ??
          latest)
      : undefined;
  function choose(id: string) {
    const next = new URLSearchParams(params);
    next.set('ho-so', enrollment.id);
    next.set('lo-trinh', id);
    setParams(next);
  }
  function start(initial: Plan | null, edit: boolean) {
    setMessage('');
    setEditing({ initial, base: latest ?? null, edit });
    onEditing(true);
  }
  function finish() {
    setEditing(undefined);
    onEditing(false);
    returnFocus.current = true;
    reload();
  }
  return (
    <section className="flex flex-col gap-4" aria-labelledby="plan-section-title">
      <h2
        id="plan-section-title"
        tabIndex={-1}
        className="text-lg font-semibold tracking-tight text-foreground"
      >
        Lộ trình
      </h2>
      {message && <Notice>{message}</Notice>}
      {action.error && !publishing && <Notice error>{action.error}</Notice>}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : editing ? (
        <div className="flex flex-col gap-4">
          <aside aria-label="Thông tin để soạn lộ trình">
            <Card>
              <CardContent className="flex flex-col gap-3 p-5">
                <h3 className="text-sm font-semibold text-foreground">Mục tiêu học viên</h3>
                <p className="prose text-sm text-foreground">
                  {profile.target_description || 'Hồ sơ chưa có mục tiêu học tập.'}
                </p>
                {result.data.assessment ? (
                  <details className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                    <summary className="flex min-h-11 cursor-pointer items-center font-medium text-foreground">
                      {result.data.assessment.status === 'draft'
                        ? 'Xem bản nháp đánh giá'
                        : 'Xem kết quả đánh giá đã công bố'}
                    </summary>
                    <div className="mt-3 border-t border-border pt-3">
                      <AssessmentResult assessment={result.data.assessment} embedded />
                    </div>
                  </details>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Chưa có kết quả đánh giá cho hồ sơ này.
                  </p>
                )}
              </CardContent>
            </Card>
          </aside>
          <PlanEditor
            enrollmentId={enrollment.id}
            rubric={activeRubric}
            {...editing}
            close={finish}
            saved={(row, confirmation) => {
              setRecentPlan(row);
              choose(row.id);
              setMessage(confirmation);
              finish();
            }}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            {plans.length > 0 && (
              <div className="w-full max-w-sm">
                <Field id="plan-revision" label="Phiên bản lộ trình">
                  <NativeSelect
                    id="plan-revision"
                    value={current?.id ?? ''}
                    onChange={(event) => choose(event.target.value)}
                  >
                    {!current && (
                      <option value="" disabled>
                        Chọn phiên bản
                      </option>
                    )}
                    {plans.map((row) => (
                      <option key={row.id} value={row.id}>
                        Phiên bản {row.revision} ·{' '}
                        {row.status === 'draft'
                          ? 'Bản nháp'
                          : row.status === 'published'
                            ? 'Đang áp dụng'
                            : 'Phiên bản trước'}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              </div>
            )}
            {writable && (
              <div className="flex flex-wrap gap-2">
                {!latest ? (
                  <>
                    <Button type="button" onClick={() => start(null, false)}>
                      Tạo lộ trình
                    </Button>
                    {result.data.assessment?.status === 'published' && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={action.busy}
                        onClick={() => {
                          setMessage('');
                          void action.run(async () => {
                            const draft = await action.send<Plan>(
                              `/enrollments/${encodeURIComponent(enrollment.id)}/plans/starter-draft`,
                              { method: 'POST' },
                            );
                            setRecentPlan(draft);
                            choose(draft.id);
                            setMessage('Đã tạo bản nháp lộ trình gợi ý từ kết quả đánh giá.');
                            returnFocus.current = true;
                            reload();
                          });
                        }}
                      >
                        {action.busy ? 'Đang tạo gợi ý…' : 'Tạo gợi ý từ đánh giá'}
                      </Button>
                    )}
                  </>
                ) : current?.status === 'draft' ? (
                  <>
                    <Button type="button" variant="outline" onClick={() => start(current, true)}>
                      Sửa bản nháp
                    </Button>
                    <Button
                      type="button"
                      onClick={() => {
                        action.clearError();
                        setPublishing(current);
                      }}
                    >
                      Công bố lộ trình
                    </Button>
                  </>
                ) : latest.status === 'draft' ? (
                  <Button type="button" variant="outline" onClick={() => choose(latest.id)}>
                    Mở bản nháp mới nhất
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => start(current ?? latest, false)}
                  >
                    Tạo phiên bản mới
                  </Button>
                )}
              </div>
            )}
          </div>
          {current ? (
            current.status === 'draft' ? (
              <PlanContent plan={current} rubric={activeRubric} />
            ) : (
              <StageProgress
                key={current.id}
                plan={current}
                rubric={activeRubric}
                editable={writable}
                onPlanChanged={() => {
                  returnFocus.current = true;
                  reload();
                }}
                allowAdapt={writable && latest?.id === current.id && current.status === 'published'}
                onDraftCreated={(row, confirmation) => {
                  setRecentPlan(row);
                  choose(row.id);
                  setMessage(confirmation);
                  returnFocus.current = true;
                  reload();
                }}
              />
            )
          ) : (
            <Empty>
              {selected
                ? 'Phiên bản này không có trong hồ sơ đang xem. Chọn một phiên bản ở phía trên.'
                : 'Chưa có lộ trình cho hồ sơ này.'}
            </Empty>
          )}
        </div>
      )}
      {!editing && writable && (
        <AiPlanSuggestionPanel
          enrollmentId={enrollment.id}
          planId={current?.status === 'published' ? current.id : undefined}
          onDraftCreated={(row, msg) => {
            setRecentPlan(row);
            choose(row.id);
            setMessage(msg ?? 'Đã tạo bản nháp lộ trình từ gợi ý AI.');
            returnFocus.current = true;
            reload();
          }}
        />
      )}
      {publishing && (
        <Modal title="Công bố lộ trình" close={() => setPublishing(undefined)} busy={action.busy}>
          <p className="text-sm text-muted-foreground">
            Học viên sẽ thấy mục tiêu và nội dung của phiên bản này. Bản đang áp dụng sẽ được chuyển
            vào lịch sử.
          </p>
          <p className="mt-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs font-medium text-foreground">
            {publishing.goal} · Phiên bản {publishing.revision}
          </p>
          {action.error && (
            <div className="mt-3">
              <Notice error>{action.error}</Notice>
            </div>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => setPublishing(undefined)}
            >
              Giữ bản nháp
            </Button>
            <Button
              type="button"
              disabled={action.busy}
              onClick={() =>
                void action.run(
                  async () => {
                    const published = await action.send<Plan>(
                      '/learning-plans/' + publishing.id + '/publications',
                      { method: 'POST', body: { version: publishing.version } },
                      true,
                    );
                    invalidateLessonLearningGoals();
                    setRecentPlan(published);
                    choose(published.id);
                    setPublishing(undefined);
                    returnFocus.current = true;
                    setMessage(copy.planPublished);
                    workspace.reloadEnrollments();
                    reload();
                  },
                  (error) => {
                    if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(error))) {
                      setPublishing(undefined);
                      workspace.reloadEnrollments();
                      reload();
                    }
                    return errorMessage(error);
                  },
                )
              }
            >
              {action.busy ? 'Đang công bố…' : 'Công bố lộ trình'}
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
