import { useEffect, useRef, useState } from 'react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Plan } from './api';
import { errorCode, errorMessage } from './copy';
import { PlanContent } from './learning';
import { GoalEvidence } from './goal-evidence';
import { PlanAdaptation } from './plan-adaptation';
import { attainmentRequirementLabel } from './rubric-catalog';
import type { RubricMetadata, StageItemWithRequirement } from './rubric-catalog';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { stageNames } from './stage-data';
import type { AdaptationMode, StageItem, StageReport } from './stage-data';
import { Field, keepFocusedControlVisible, LoadState, Modal, Notice } from './ui';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import './stage-progress.css';

export function loadStageReport(planId: string, signal?: AbortSignal) {
  return request<StageReport>('/learning-plans/' + planId + '/stage-progress', {
    ...(signal && { signal }),
  });
}
export function StageProgress({
  plan,
  rubric,
  editable = false,
  onPlanChanged,
  allowAdapt = false,
  onDraftCreated,
  practiceHref,
  vocabHref,
}: {
  plan: Plan;
  rubric?: RubricMetadata | undefined;
  editable?: boolean;
  onPlanChanged?: (() => void) | undefined;
  allowAdapt?: boolean;
  onDraftCreated?: ((row: Plan, confirmation: string) => void) | undefined;
  practiceHref?: ((item: Plan['items'][number]) => string | undefined) | undefined;
  vocabHref?: ((item: Plan['items'][number]) => string | undefined) | undefined;
}) {
  const { result, reload } = useLoad(plan.id + ':' + plan.version, (signal) =>
    loadStageReport(plan.id, signal),
  );
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const [evidenceItem, setEvidenceItem] = useState<string>();
  const [editing, setEditing] = useState<StageItem>();
  const [adaptState, setAdaptState] = useState<{ mode: AdaptationMode; triggerId: string }>();
  const [message, setMessage] = useState('');
  const returnFocus = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!editing && !adaptState && result.state === 'ready' && returnFocus.current) {
      const target =
        document.getElementById(returnFocus.current) ??
        document.getElementById('plan-section-title');
      target?.focus();
      if (target) keepFocusedControlVisible(target);
      returnFocus.current = undefined;
    }
  }, [editing, adaptState, result.state]);
  return (
    <>
      {message && <Notice>{message}</Notice>}
      <PlanContent
        plan={plan}
        rubric={rubric}
        viewEvidence={setEvidenceItem}
        progress={result.state === 'ready' ? result.data : undefined}
        practiceHref={practiceHref}
        vocabHref={vocabHref}
        updateStage={
          editable && plan.status === 'published' && result.state === 'ready'
            ? (item) => {
                setMessage('');
                setEditing(item);
              }
            : undefined
        }
      />
      {result.state !== 'ready' ? (
        <div className="section-gap">
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        </div>
      ) : (
        <div className="stage-actions flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            id={'stage-reload-' + plan.id}
            onClick={() => {
              returnFocus.current = 'stage-reload-' + plan.id;
              reload();
            }}
          >
            Tải lại tiến độ
          </Button>
          {allowAdapt && onDraftCreated && (
            <>
              <Button
                type="button"
                variant="outline"
                id={'plan-adapt-' + plan.id}
                disabled={
                  result.data.summary.total > 0 &&
                  result.data.summary.completed === result.data.summary.total
                }
                onClick={() => {
                  setMessage('');
                  setAdaptState({
                    mode: 'pace_delay',
                    triggerId: 'plan-adapt-' + plan.id,
                  });
                }}
              >
                Gia hạn phần chưa hoàn thành
              </Button>
              <Button
                type="button"
                variant="outline"
                id={'plan-adapt-multi-' + plan.id}
                disabled={
                  result.data.summary.total > 0 &&
                  result.data.summary.completed === result.data.summary.total
                }
                onClick={() => {
                  setMessage('');
                  setAdaptState({
                    mode: result.data.suggested_mode ?? 'skill_gap',
                    triggerId: 'plan-adapt-multi-' + plan.id,
                  });
                }}
              >
                Điều chỉnh đa chế độ
              </Button>
            </>
          )}
          {allowAdapt &&
            result.data.summary.total > 0 &&
            result.data.summary.completed === result.data.summary.total && (
              <p className="muted">
                Tất cả mục tiêu đã hoàn thành. Không còn mục tiêu cần gia hạn.
              </p>
            )}
        </div>
      )}
      {evidenceItem && (
        <Modal
          title="Bằng chứng học tập"
          busy={evidenceBusy}
          close={() => {
            setEvidenceBusy(false);
            setEvidenceItem(undefined);
          }}
        >
          <GoalEvidence itemId={evidenceItem} editable={editable} busyChanged={setEvidenceBusy} />
        </Modal>
      )}
      {editing && (
        <StageForm
          plan={plan}
          initial={editing}
          close={(changed) => {
            returnFocus.current = 'stage-edit-' + editing.item_id;
            setEditing(undefined);
            reload();
            if (changed) onPlanChanged?.();
          }}
          saved={(confirmation) => {
            returnFocus.current = 'stage-edit-' + editing.item_id;
            setMessage(confirmation);
            setEditing(undefined);
            reload();
          }}
        />
      )}
      {adaptState && result.state === 'ready' && onDraftCreated && (
        <PlanAdaptation
          plan={plan}
          rubric={rubric}
          initial={result.data}
          initialMode={adaptState.mode}
          close={() => {
            returnFocus.current = adaptState.triggerId;
            setAdaptState(undefined);
            reload();
            onPlanChanged?.();
          }}
          created={(row, confirmation) => {
            setAdaptState(undefined);
            onDraftCreated(row, confirmation);
          }}
        />
      )}
    </>
  );
}
type StageBody = Input<'/api/v1/learning-plans/{id}/stage-progress/{itemId}', 'put'>;
function StageForm({
  plan,
  initial,
  close,
  saved,
}: {
  plan: Plan;
  initial: StageItem;
  close: (changed?: boolean) => void;
  saved: (confirmation: string) => void;
}) {
  const [status, setStatus] = useState(initial.status),
    [reason, setReason] = useState(''),
    [version, setVersion] = useState(initial.version);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false),
    [latest, setLatest] = useState<StageItem>(),
    [obsolete, setObsolete] = useState(false);
  const [pending, setPending] = useState<StageBody>(),
    [match, setMatch] = useState(false),
    [choice, setChoice] = useState('');
  const action = useAction();
  async function compareLatest() {
    const report = await loadStageReport(plan.id, timeoutSignal());
    const row = report.items.find((item) => item.item_id === initial.item_id);
    setLatest(row);
    return row;
  }
  async function reconcile(body: StageBody) {
    const row = await compareLatest();
    setMatch(
      Boolean(
        row && row.version > version && row.status === body.status && row.reason === body.reason,
      ),
    );
  }
  const requirement = (initial as StageItemWithRequirement).goal_requirement ?? null;
  const qualifyingCount = (initial as StageItemWithRequirement).qualifying_evidence_count ?? 0;
  return (
    <Modal
      title="Cập nhật trạng thái mục tiêu"
      close={() => close(obsolete)}
      busy={action.busy}
      initialFocusId="stage-status"
    >
      <p className="stage-objective">{initial.objective}</p>
      {requirement && (
        <Notice>
          {qualifyingCount >= requirement.min_evidence_count
            ? 'Đã đủ ' +
              qualifyingCount +
              '/' +
              requirement.min_evidence_count +
              ' bằng chứng mức "' +
              attainmentRequirementLabel(requirement.required_attainment) +
              '" để hoàn thành mục tiêu.'
            : 'Mục tiêu yêu cầu tối thiểu ' +
              requirement.min_evidence_count +
              ' bằng chứng mức "' +
              attainmentRequirementLabel(requirement.required_attainment) +
              '" (hiện có ' +
              qualifyingCount +
              '/' +
              requirement.min_evidence_count +
              ').'}
        </Notice>
      )}
      <details className="stage-evidence" open>
        <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Bằng chứng học tập
        </summary>
        <GoalEvidence itemId={initial.item_id} />
      </details>
      <p className="muted">Học viên xem được trạng thái và lý do ngay sau khi lưu.</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (pending || conflict || obsolete) return;
          const invalid =
            !reason.trim() || reason.trim().length > 2000
              ? { reason: 'Nhập lý do cập nhật từ 1 đến 2.000 ký tự.' }
              : {};
          setErrors(invalid);
          setChoice('');
          focusField('stage-', invalid);
          if (Object.keys(invalid).length) return;
          const body: StageBody = { status, reason: reason.trim(), version };
          void action.run(
            async () => {
              try {
                await request('/learning-plans/' + plan.id + '/stage-progress/' + initial.item_id, {
                  method: 'PUT',
                  body,
                });
                saved('Đã cập nhật trạng thái mục tiêu.');
              } catch (error) {
                if (uncertainWrite(error)) {
                  setPending(body);
                  await reconcile(body);
                  return;
                }
                if (errorCode(error) === 'VERSION_CONFLICT') {
                  setConflict(true);
                  await compareLatest();
                  return;
                }
                if (errorCode(error) === 'PLAN_NOT_CURRENT') {
                  setObsolete(true);
                  return;
                }
                const fields = serverFields(error, {
                  reason: 'Nhập lý do cập nhật từ 1 đến 2.000 ký tự.',
                  status: 'Chọn một trạng thái trong danh sách.',
                });
                setErrors(fields);
                focusField('stage-', fields);
                if (!Object.keys(fields).length) throw error;
              }
            },
            (error) =>
              errorCode(error) === 'GOAL_EVIDENCE_REQUIRED'
                ? 'Chưa đủ bằng chứng đạt yêu cầu để hoàn thành mục tiêu này. Hãy ghi thêm bằng chứng đạt mức yêu cầu trước khi đánh dấu Đã hoàn thành.'
                : errorMessage(error),
          );
        }}
      >
        <Field id="stage-status" label="Trạng thái" error={errors.status}>
          <NativeSelect
            id="stage-status"
            value={status}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(errors.status)}
            aria-describedby={errors.status ? 'stage-status-error' : undefined}
            onChange={(event) => setStatus(event.target.value as StageItem['status'])}
          >
            {Object.entries(stageNames).map(([value, title]) => (
              <option key={value} value={value}>
                {title}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="stage-reason" label="Lý do cập nhật" error={errors.reason}>
          <Textarea
            id="stage-reason"
            rows={4}
            maxLength={2000}
            value={reason}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={errors.reason ? 'stage-reason-error' : undefined}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        {choice && <Notice>{choice}</Notice>}
        {obsolete && (
          <p role="alert" className="notice notice-error">
            Lộ trình này không còn đang áp dụng. Lý do đang nhập vẫn được giữ. Về lộ trình để xem
            phiên bản đang áp dụng.
          </p>
        )}
        {conflict && (
          <div className="stage-comparison" role="alert">
            <p>
              Trạng thái mục tiêu đã thay đổi. Nội dung đang nhập vẫn được giữ. Kiểm tra bản mới
              trước khi lưu.
            </p>
            {latest ? (
              <div className="flex flex-wrap gap-2">
                <p className="w-full">Trạng thái mới: {stageNames[latest.status]}</p>
                <p className="prose w-full">{latest.reason}</p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setVersion(latest.version);
                    setConflict(false);
                    action.clearError();
                    setChoice(
                      'Đã giữ nội dung đang nhập. Lưu sẽ thay thế trạng thái và lý do vừa xem.',
                    );
                  }}
                >
                  Giữ nội dung đang nhập
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setVersion(latest.version);
                    setStatus(latest.status);
                    setReason(latest.reason);
                    setErrors({});
                    setConflict(false);
                    action.clearError();
                    setChoice('Đã nạp trạng thái và lý do hiện tại trên hệ thống.');
                  }}
                >
                  Nạp trạng thái mới
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    await compareLatest();
                  })
                }
              >
                Tải trạng thái mới
              </Button>
            )}
          </div>
        )}
        {pending && (
          <div className="stage-comparison" role="status">
            <p>
              {match
                ? 'Đã tìm thấy trạng thái và lý do trùng nội dung trên hệ thống. Mở lại lộ trình để kiểm tra.'
                : 'Chưa xác nhận được kết quả lưu. Nội dung đang nhập vẫn được giữ. Hãy kiểm tra lại kết quả.'}
            </p>
            {match ? (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  saved('Đã tìm thấy trạng thái và lý do trùng nội dung trên hệ thống.')
                }
              >
                Xem trạng thái đã lưu
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() => void action.run(() => reconcile(pending))}
              >
                Kiểm tra kết quả
              </Button>
            )}
          </div>
        )}
        <div className="form-actions flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={action.busy}
            onClick={() => close(obsolete)}
          >
            Hủy
          </Button>
          <Button type="submit" disabled={action.busy || Boolean(pending) || conflict || obsolete}>
            {action.busy ? 'Đang lưu…' : 'Lưu trạng thái'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
