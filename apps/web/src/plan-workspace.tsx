import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { collectPages, useAction, useLoad } from './api';
import type { Enrollment, Output, Plan, User } from './api';
import { latestAssessment, loadAssessments } from './assessment-data';
import { AssessmentResult } from './competency-profile';
import { copy, errorCode, errorMessage } from './copy';
import { PlanContent } from './learning';
import { PlanEditor } from './plan-editor';
import { StageProgress } from './stage-progress';
import { AiPlanSuggestionPanel } from './ai-assistant';
import { useTeacherWorkspace } from './teacher-shell';
import { Empty, Field, keepFocusedControlVisible, LoadState, Modal, Notice } from './ui';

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
  const [message, setMessage] = useState('');
  const returnFocus = useRef(false);
  const action = useAction();
  const { result, reload } = useLoad(enrollment.id + ':plans', async (signal) => {
    const [plans, assessments] = await Promise.all([
      collectPages<Plan>('/enrollments/' + enrollment.id + '/learning-plans', {}, signal),
      loadAssessments(enrollment.id, signal),
    ]);
    return {
      plans,
      assessment:
        latestAssessment(assessments) ?? assessments.find((row) => row.status === 'draft'),
    };
  });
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
  const selected = params.get('lo-trinh');
  const latest = result.state === 'ready' ? result.data.plans[0] : undefined;
  const current =
    result.state === 'ready'
      ? selected
        ? result.data.plans.find((row) => row.id === selected)
        : (result.data.plans.find((row) => row.status === 'draft') ??
          result.data.plans.find((row) => row.status === 'published') ??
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
    <section aria-labelledby="plan-section-title">
      <div className="section-heading">
        <h2 id="plan-section-title" tabIndex={-1}>
          Lộ trình
        </h2>
      </div>
      {message && <Notice>{message}</Notice>}
      {action.error && !publishing && <Notice error>{action.error}</Notice>}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : editing ? (
        <>
          <aside className="panel plan-reference" aria-label="Thông tin để soạn lộ trình">
            <h3>Mục tiêu học viên</h3>
            <p className="prose">
              {profile.target_description || 'Hồ sơ chưa có mục tiêu học tập.'}
            </p>
            {result.data.assessment ? (
              <details>
                <summary>
                  {result.data.assessment.status === 'draft'
                    ? 'Xem bản nháp đánh giá'
                    : 'Xem kết quả đánh giá đã công bố'}
                </summary>
                <AssessmentResult assessment={result.data.assessment} />
              </details>
            ) : (
              <p className="muted">Chưa có kết quả đánh giá cho hồ sơ này.</p>
            )}
          </aside>
          <PlanEditor
            enrollmentId={enrollment.id}
            {...editing}
            close={finish}
            saved={(row, confirmation) => {
              choose(row.id);
              setMessage(confirmation);
              finish();
            }}
          />
        </>
      ) : (
        <>
          <div className="plan-toolbar">
            {result.data.plans.length > 0 && (
              <Field id="plan-revision" label="Phiên bản lộ trình">
                <select
                  id="plan-revision"
                  value={current?.id ?? ''}
                  onChange={(event) => choose(event.target.value)}
                >
                  {!current && (
                    <option value="" disabled>
                      Chọn phiên bản
                    </option>
                  )}
                  {result.data.plans.map((row) => (
                    <option key={row.id} value={row.id}>
                      Phiên bản {row.revision} ·{' '}
                      {row.status === 'draft'
                        ? 'Bản nháp'
                        : row.status === 'published'
                          ? 'Đang áp dụng'
                          : 'Phiên bản trước'}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {writable &&
              (!latest ? (
                <button className="button primary" onClick={() => start(null, false)}>
                  Tạo lộ trình
                </button>
              ) : current?.status === 'draft' ? (
                <>
                  <button className="button secondary" onClick={() => start(current, true)}>
                    Sửa bản nháp
                  </button>
                  <button
                    className="button primary"
                    onClick={() => {
                      action.clearError();
                      setPublishing(current);
                    }}
                  >
                    Công bố lộ trình
                  </button>
                </>
              ) : latest.status === 'draft' ? (
                <button className="button secondary" onClick={() => choose(latest.id)}>
                  Mở bản nháp mới nhất
                </button>
              ) : (
                <button
                  className="button secondary"
                  onClick={() => start(current ?? latest, false)}
                >
                  Tạo phiên bản mới
                </button>
              ))}
          </div>
          {current ? (
            current.status === 'draft' ? (
              <PlanContent plan={current} />
            ) : (
              <StageProgress
                key={current.id}
                plan={current}
                editable={writable}
                onPlanChanged={() => {
                  returnFocus.current = true;
                  reload();
                }}
                allowAdapt={writable && latest?.id === current.id && current.status === 'published'}
                onDraftCreated={(row, confirmation) => {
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
        </>
      )}
      {!editing && writable && (
        <div className="section-gap">
          <AiPlanSuggestionPanel
            enrollmentId={enrollment.id}
            planId={current?.status === 'published' ? current.id : undefined}
            onDraftCreated={(row, msg) => {
              choose(row.id);
              setMessage(msg ?? 'Đã tạo bản nháp lộ trình từ gợi ý AI.');
              returnFocus.current = true;
              reload();
            }}
          />
        </div>
      )}
      {publishing && (
        <Modal title="Công bố lộ trình" close={() => setPublishing(undefined)} busy={action.busy}>
          <p>
            Học viên sẽ thấy mục tiêu và nội dung của phiên bản này. Bản đang áp dụng sẽ được chuyển
            vào lịch sử.
          </p>
          <p className="muted">
            {publishing.goal} · Phiên bản {publishing.revision}
          </p>
          {action.error && <Notice error>{action.error}</Notice>}
          <div className="form-actions">
            <button
              className="button secondary"
              disabled={action.busy}
              onClick={() => setPublishing(undefined)}
            >
              Giữ bản nháp
            </button>
            <button
              className="button primary"
              disabled={action.busy}
              onClick={() =>
                void action.run(
                  async () => {
                    await action.send(
                      '/learning-plans/' + publishing.id + '/publications',
                      { method: 'POST', body: { version: publishing.version } },
                      true,
                    );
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
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
