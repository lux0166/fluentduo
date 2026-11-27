import { useState } from 'react';
import { collectPages, request, timeoutSignal, useAction } from './api';
import type { Input, Plan } from './api';
import { skillNames } from './assessment-data';
import { errorCode } from './copy';
import {
  FALLBACK_RUBRICS,
  formatNumberVi,
  formatScoreWithUnit,
  type RubricMetadata,
} from './rubric-catalog';
import {
  acceleratedPreview,
  adaptationModeNames,
  maxTargetBoostForRubric,
  paceDelayPreview,
  parseIntInRange,
  parseShiftDays,
  skillGapPreview,
  stageDate,
  stageNames,
  stageSnapshot,
  validateAcceleratedAdaptation,
  validatePaceDelayAdaptation,
  validateSkillGapAdaptation,
} from './stage-data';
import type { AdaptationMode, RemedialStepDraft, StageReport } from './stage-data';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { Field, Modal, Notice } from './ui';
import { Button } from '@/components/ui/button';
import { Input as TextInput } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

type Body = Input<'/api/v1/learning-plans/{id}/adaptations'>;
const emptyStep = (): RemedialStepDraft => ({ objective: '', target_score: '', target_date: '' });

export function PlanAdaptation({
  plan,
  rubric,
  initial,
  initialMode = 'pace_delay',
  close,
  created,
}: {
  plan: Plan;
  rubric?: RubricMetadata | undefined;
  initial: StageReport;
  initialMode?: AdaptationMode;
  close: () => void;
  created: (row: Plan, message: string) => void;
}) {
  const activeRubric = rubric ?? (FALLBACK_RUBRICS['internal-v1'] as RubricMetadata);
  const maxBoost = maxTargetBoostForRubric(activeRubric);
  const [mode, setMode] = useState<AdaptationMode>(initialMode);
  const [days, setDays] = useState('7');
  const [anchorMissingFrom, setAnchorMissingFrom] = useState('');
  const [splitItemId, setSplitItemId] = useState(
    () => initial.items.find((item) => item.status !== 'completed')?.item_id ?? '',
  );
  const [steps, setSteps] = useState<RemedialStepDraft[]>(() => [emptyStep(), emptyStep()]);
  const [laterShiftDays, setLaterShiftDays] = useState('0');
  const [advanceDays, setAdvanceDays] = useState('7');
  const [scoreBoost, setScoreBoost] = useState('0');
  const [reason, setReason] = useState('');
  const [report, setReport] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Body>();
  const [versionIssue, setVersionIssue] = useState(false);
  const [latest, setLatest] = useState<Plan>();
  const [notice, setNotice] = useState('');
  const action = useAction();

  const unfinished = report.items.filter((item) => item.status !== 'completed');
  const empty = unfinished.length === 0;
  const planById = new Map(plan.items.map((item) => [item.id, item]));

  let pacePreview: ReturnType<typeof paceDelayPreview> | undefined;
  let gapPreview: ReturnType<typeof skillGapPreview> | undefined;
  let fastPreview: ReturnType<typeof acceleratedPreview> | undefined;
  let rangeProblem: string | undefined;

  try {
    if (mode === 'pace_delay') {
      const shift = parseShiftDays(days);
      if (shift !== null) pacePreview = paceDelayPreview(report, shift, anchorMissingFrom);
    } else if (mode === 'skill_gap') {
      const laterShift = laterShiftDays.trim() === '' ? 0 : parseIntInRange(laterShiftDays, 0, 180);
      if (laterShift !== null && splitItemId)
        gapPreview = skillGapPreview(report, plan.items, splitItemId, steps, laterShift);
    } else {
      const adv = parseIntInRange(advanceDays, 1, 180);
      const cleanBoost = scoreBoost.trim().replace(',', '.');
      const boostVal =
        cleanBoost === ''
          ? 0
          : /^\d+(?:\.\d{1,2})?$/.test(cleanBoost) && Number(cleanBoost) <= maxBoost
            ? Number(cleanBoost)
            : null;
      if (adv !== null && boostVal !== null)
        fastPreview = acceleratedPreview(report, plan.items, adv, boostVal, activeRubric);
    }
  } catch {
    rangeProblem = 'Ngày dự kiến sau điều chỉnh vượt phạm vi cho phép. Hãy giảm số ngày.';
  }

  async function readCurrent() {
    const [progress, plans] = await Promise.all([
      request<StageReport>('/learning-plans/' + plan.id + '/stage-progress', {
        signal: timeoutSignal(),
      }),
      collectPages<Plan>(
        '/enrollments/' + plan.enrollment_id + '/learning-plans',
        {},
        timeoutSignal(),
      ),
    ]);
    setReport(progress);
    setLatest(plans[0]);
    const current = plans[0];
    const validBase =
      current?.id === plan.id && current.version === plan.version && current.status === 'published';
    setVersionIssue(!validBase);
    return { progress, validBase };
  }

  function validateForSubmit() {
    if (mode === 'pace_delay') {
      const result = validatePaceDelayAdaptation(days, reason, anchorMissingFrom);
      if (rangeProblem) result.errors.shift_days = rangeProblem;
      return result;
    }
    if (mode === 'skill_gap') {
      const result = validateSkillGapAdaptation(
        splitItemId,
        steps,
        laterShiftDays,
        reason,
        activeRubric,
      );
      if (rangeProblem) result.errors.shift_days = rangeProblem;
      return result;
    }
    const result = validateAcceleratedAdaptation(advanceDays, scoreBoost, reason, activeRubric);
    if (rangeProblem) result.errors.advance_days = rangeProblem;
    return result;
  }

  return (
    <Modal
      title={
        mode === 'pace_delay' ? 'Gia hạn phần chưa hoàn thành' : 'Điều chỉnh lộ trình đa chế độ'
      }
      close={close}
      busy={action.busy}
      initialFocusId={initialMode === 'pace_delay' ? 'adaptation-shift_days' : 'adaptation-mode'}
    >
      <p>
        Các mục tiêu chưa hoàn thành tại thời điểm tạo sẽ được đưa vào bản nháp mới. Mục tiêu đã
        hoàn thành được giữ ở phiên bản trước.
      </p>
      {report.suggested_mode && (
        <p className="muted">
          Gợi ý hệ thống: <strong>{adaptationModeNames[report.suggested_mode]}</strong>
        </p>
      )}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (versionIssue || empty) return;
          const validation = validateForSubmit();
          setErrors(validation.errors);
          focusField('adaptation-', validation.errors);
          if (!validation.data || Object.keys(validation.errors).length) return;
          const body: Body = pending ?? {
            base_plan_id: plan.id,
            base_version: plan.version,
            ...validation.data,
          };
          setNotice('');
          void action.run(async () => {
            if (!pending) {
              const current = await readCurrent();
              if (!current.validBase) return;
              if (stageSnapshot(current.progress) !== stageSnapshot(report)) {
                setNotice(
                  'Tiến độ vừa thay đổi. Đã cập nhật phần điều chỉnh bên dưới. Kiểm tra lại trước khi tạo bản nháp.',
                );
                return;
              }
            }
            try {
              const draft = await action.send<Plan>(
                '/learning-plans/' + plan.id + '/adaptations',
                { method: 'POST', body },
                true,
              );
              created(
                draft,
                mode === 'pace_delay'
                  ? 'Đã tạo bản nháp gia hạn. Kiểm tra nội dung trước khi công bố.'
                  : 'Đã tạo bản nháp điều chỉnh. Kiểm tra nội dung trước khi công bố.',
              );
            } catch (error) {
              if (uncertainWrite(error) || errorCode(error) === 'REQUEST_IN_PROGRESS') {
                setPending(body);
                throw error;
              }
              setPending(undefined);
              if (['VERSION_CONFLICT', 'PLAN_NOT_CURRENT'].includes(errorCode(error))) {
                setVersionIssue(true);
                await readCurrent();
                return;
              }
              if (errorCode(error) === 'ALL_STAGES_COMPLETED') {
                setNotice('');
                await readCurrent();
                return;
              }
              const code = errorCode(error);
              const fields =
                code === 'TARGET_DATE_OUT_OF_RANGE'
                  ? {
                      [mode === 'accelerated' ? 'advance_days' : 'shift_days']:
                        'Ngày dự kiến sau điều chỉnh vượt phạm vi cho phép. Hãy điều chỉnh lại số ngày.',
                    }
                  : code === 'INVALID_SPLIT_TARGET' || code === 'SPLIT_TARGET_COMPLETED'
                    ? {
                        split_item_id:
                          'Mục tiêu đã hoàn thành hoặc không hợp lệ. Hãy chọn lại mục tiêu.',
                      }
                    : serverFields(error, {
                        shift_days: 'Số ngày dời lịch không hợp lệ.',
                        anchor_missing_dates_from: 'Ngày bắt đầu cho mục chưa có hạn không hợp lệ.',
                        split_item_id: 'Chọn mục tiêu cần tách nhỏ.',
                        remedial_steps: 'Kiểm tra nội dung 2 đến 3 bước bù lỗ hổng.',
                        advance_days: 'Nhập số ngày đẩy sớm từ 1 đến 180.',
                        target_score_boost: `Mức tăng điểm phải từ 0 đến ${formatNumberVi(maxBoost)} ${activeRubric.unit_label}.`,
                        reason: 'Nhập lý do từ 1 đến 2.000 ký tự.',
                      });
              setErrors(fields);
              focusField('adaptation-', fields);
              if (!Object.keys(fields).length) throw error;
            }
          });
        }}
      >
        <Field id="adaptation-mode" label="Chế độ điều chỉnh">
          <NativeSelect
            id="adaptation-mode"
            value={mode}
            disabled={action.busy || Boolean(pending)}
            onChange={(event) => {
              const nextMode = event.target.value as AdaptationMode;
              setMode(nextMode);
              setErrors({});
              if (nextMode === 'skill_gap' && !unfinished.some((i) => i.item_id === splitItemId))
                setSplitItemId(unfinished[0]?.item_id ?? '');
            }}
          >
            <option value="pace_delay">{adaptationModeNames.pace_delay}</option>
            <option value="skill_gap">{adaptationModeNames.skill_gap}</option>
            <option value="accelerated">{adaptationModeNames.accelerated}</option>
          </NativeSelect>
        </Field>

        {mode === 'pace_delay' && (
          <Field
            id="adaptation-shift_days"
            label="Số ngày gia hạn"
            error={errors.shift_days}
            help="Từ 1 đến 365 ngày. Mục tiêu chưa có ngày dự kiến được giữ nguyên trừ khi bạn đặt mốc bên dưới."
          >
            <TextInput
              id="adaptation-shift_days"
              type="number"
              inputMode="numeric"
              min={1}
              max={365}
              step={1}
              value={days}
              disabled={action.busy || Boolean(pending)}
              aria-invalid={Boolean(errors.shift_days ?? rangeProblem)}
              aria-describedby={
                'adaptation-shift_days-help' +
                (errors.shift_days || rangeProblem ? ' adaptation-shift_days-error' : '')
              }
              onChange={(event) => setDays(event.target.value)}
            />
          </Field>
        )}

        {mode === 'skill_gap' && (
          <>
            <Field
              id="adaptation-split_item_id"
              label="Mục tiêu cần tách nhỏ"
              error={errors.split_item_id}
            >
              <NativeSelect
                id="adaptation-split_item_id"
                value={splitItemId}
                disabled={action.busy || Boolean(pending)}
                onChange={(event) => setSplitItemId(event.target.value)}
              >
                {unfinished.map((item) => {
                  const pItem = planById.get(item.item_id);
                  return (
                    <option key={item.item_id} value={item.item_id}>
                      {item.sequence_no}. {item.objective}
                      {pItem ? ` (${skillNames[pItem.skill]})` : ''}
                    </option>
                  );
                })}
              </NativeSelect>
            </Field>

            <div className="remedial-steps-group" role="group" aria-label="Các bước bù lỗ hổng">
              {errors.remedial_steps && <Notice error>{errors.remedial_steps}</Notice>}
              {steps.map((step, idx) => (
                <fieldset key={idx} className="remedial-step-card">
                  <legend>Bước bù {idx + 1}</legend>
                  <Field
                    id={`adaptation-step_${idx}_objective`}
                    label={`Nội dung bước bù ${idx + 1}`}
                    error={errors[`step_${idx}_objective`]}
                  >
                    <TextInput
                      id={`adaptation-step_${idx}_objective`}
                      type="text"
                      maxLength={2000}
                      value={step.objective}
                      disabled={action.busy || Boolean(pending)}
                      onChange={(event) =>
                        setSteps((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, objective: event.target.value } : row,
                          ),
                        )
                      }
                    />
                  </Field>
                  <div className="remedial-step-row">
                    <Field
                      id={`adaptation-step_${idx}_target_score`}
                      label="Điểm mục tiêu (tuỳ chọn)"
                      error={errors[`step_${idx}_target_score`]}
                    >
                      <TextInput
                        id={`adaptation-step_${idx}_target_score`}
                        type="text"
                        inputMode="decimal"
                        value={step.target_score}
                        disabled={action.busy || Boolean(pending)}
                        onChange={(event) =>
                          setSteps((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, target_score: event.target.value } : row,
                            ),
                          )
                        }
                      />
                    </Field>
                    <Field
                      id={`adaptation-step_${idx}_target_date`}
                      label="Ngày dự kiến (tuỳ chọn)"
                      error={errors[`step_${idx}_target_date`]}
                    >
                      <TextInput
                        id={`adaptation-step_${idx}_target_date`}
                        type="date"
                        value={step.target_date}
                        disabled={action.busy || Boolean(pending)}
                        onChange={(event) =>
                          setSteps((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, target_date: event.target.value } : row,
                            ),
                          )
                        }
                      />
                    </Field>
                  </div>
                  {steps.length > 2 && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={action.busy || Boolean(pending)}
                      onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      Xoá bước bù {idx + 1}
                    </Button>
                  )}
                </fieldset>
              ))}
              {steps.length < 3 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy || Boolean(pending)}
                  onClick={() => setSteps((prev) => [...prev, emptyStep()])}
                >
                  Thêm bước bù (tối đa 3)
                </Button>
              )}
            </div>

            <Field
              id="adaptation-shift_days"
              label="Dời các mục tiêu phía sau (ngày, 0–180)"
              error={errors.shift_days}
            >
              <TextInput
                id="adaptation-shift_days"
                type="number"
                inputMode="numeric"
                min={0}
                max={180}
                step={1}
                value={laterShiftDays}
                disabled={action.busy || Boolean(pending)}
                onChange={(event) => setLaterShiftDays(event.target.value)}
              />
            </Field>
          </>
        )}

        {mode === 'accelerated' && (
          <>
            <Field
              id="adaptation-advance_days"
              label="Số ngày đẩy sớm"
              error={errors.advance_days}
              help="Từ 1 đến 180 ngày. Ngày sau khi đẩy sớm sẽ không sớm hơn ngày hiện tại (giờ Việt Nam)."
            >
              <TextInput
                id="adaptation-advance_days"
                type="number"
                inputMode="numeric"
                min={1}
                max={180}
                step={1}
                value={advanceDays}
                disabled={action.busy || Boolean(pending)}
                onChange={(event) => setAdvanceDays(event.target.value)}
              />
            </Field>
            <Field
              id="adaptation-target_score_boost"
              label={`Tăng điểm mục tiêu (0–${formatNumberVi(maxBoost)}, tuỳ chọn)`}
              error={errors.target_score_boost}
              help={`Cộng thêm cho các mục tiêu đã đặt điểm (giới hạn tối đa ${formatScoreWithUnit(activeRubric.scale_max, activeRubric)}).`}
            >
              <TextInput
                id="adaptation-target_score_boost"
                type="text"
                inputMode="decimal"
                value={scoreBoost}
                disabled={action.busy || Boolean(pending)}
                onChange={(event) => setScoreBoost(event.target.value)}
              />
            </Field>
          </>
        )}

        <Field
          id="adaptation-reason"
          label={mode === 'pace_delay' ? 'Lý do gia hạn' : 'Lý do điều chỉnh'}
          error={errors.reason}
          help="Bắt buộc. Tối đa 2.000 ký tự."
        >
          <Textarea
            id="adaptation-reason"
            rows={3}
            maxLength={2000}
            value={reason}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={
              'adaptation-reason-help' + (errors.reason ? ' adaptation-reason-error' : '')
            }
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>

        {action.error && <Notice error>{action.error}</Notice>}
        {notice && (
          <p className="stage-notice" role="status">
            {notice}
          </p>
        )}
        {versionIssue && (
          <div className="stage-comparison" role="alert">
            <p>
              Lộ trình đã có phiên bản mới. Nội dung đang nhập vẫn được giữ. Kiểm tra phiên bản mới
              trước khi tiếp tục.
            </p>
            {latest && (
              <p>
                Phiên bản {latest.revision} ·{' '}
                {latest.status === 'draft'
                  ? 'Bản nháp'
                  : latest.status === 'published'
                    ? 'Đang áp dụng'
                    : 'Phiên bản trước'}
              </p>
            )}
            {latest && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  created(
                    latest,
                    latest.status === 'draft'
                      ? 'Đã mở bản nháp mới nhất.'
                      : 'Đã mở phiên bản lộ trình mới nhất.',
                  )
                }
              >
                Mở phiên bản mới nhất
              </Button>
            )}
          </div>
        )}
        {pending && (
          <p className="notice notice-error" role="status">
            Chưa xác nhận được kết quả tạo bản nháp. Thử lại sẽ gửi đúng yêu cầu vừa rồi để kiểm tra
            kết quả.
          </p>
        )}

        <section className="adaptation-preview" aria-label="Xem trước ngày dự kiến">
          <h3>Xem trước ngày dự kiến</h3>
          {empty ? (
            <p>Tất cả mục tiêu đã hoàn thành. Không còn mục tiêu cần gia hạn.</p>
          ) : mode === 'pace_delay' ? (
            pacePreview ? (
              <ol>
                {pacePreview.map((item) => (
                  <li key={item.item_id}>
                    <strong>{item.objective}</strong>
                    <span className="muted">Trạng thái hiện tại: {stageNames[item.status]}</span>
                    <p>
                      {item.target_date && item.next_date ? (
                        <>
                          {stageDate(item.target_date)} <span aria-hidden="true">→</span>
                          <span className="sr-only"> chuyển thành </span>{' '}
                          {stageDate(item.next_date)}
                        </>
                      ) : item.next_date ? (
                        <>Đặt hạn dự kiến: {stageDate(item.next_date)}</>
                      ) : (
                        'Chưa có ngày dự kiến; giữ nguyên khi gia hạn.'
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p>Nhập số ngày hợp lệ để xem trước ngày dự kiến.</p>
            )
          ) : mode === 'skill_gap' ? (
            gapPreview ? (
              <ol>
                {gapPreview.map((row) => (
                  <li key={row.key}>
                    <strong>{row.objective}</strong>
                    <span className="muted">{row.subtitle}</span>
                    <p>
                      {row.target_date && row.next_date ? (
                        <>
                          {stageDate(row.target_date)} <span aria-hidden="true">→</span>
                          <span className="sr-only"> chuyển thành </span> {stageDate(row.next_date)}
                        </>
                      ) : row.next_date ? (
                        <>Dự kiến: {stageDate(row.next_date)}</>
                      ) : (
                        'Chưa đặt ngày dự kiến.'
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p>Chọn mục tiêu và kiểm tra số ngày dời hợp lệ để xem trước.</p>
            )
          ) : fastPreview ? (
            <ol>
              {fastPreview.map((item) => (
                <li key={item.item_id}>
                  <strong>{item.objective}</strong>
                  <span className="muted">Trạng thái hiện tại: {stageNames[item.status]}</span>
                  <p>
                    {item.target_date && item.next_date ? (
                      <>
                        {stageDate(item.target_date)} <span aria-hidden="true">→</span>
                        <span className="sr-only"> chuyển thành </span> {stageDate(item.next_date)}
                      </>
                    ) : (
                      'Chưa có ngày dự kiến.'
                    )}
                    {item.target_score !== null && item.next_score !== null && (
                      <>
                        {' '}
                        · Điểm mục tiêu: {formatScoreWithUnit(
                          item.target_score,
                          activeRubric,
                        )} → {formatScoreWithUnit(item.next_score, activeRubric)}
                      </>
                    )}
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p>Nhập số ngày đẩy sớm và mức tăng điểm hợp lệ để xem trước.</p>
          )}
        </section>

        <p className="muted">
          Trong bản mới, các mục tiêu có trạng thái Chưa bắt đầu. Chỉ tạo bản nháp. Học viên vẫn xem
          lộ trình đang áp dụng cho đến khi bạn công bố phiên bản mới.
        </p>
        <div className="form-actions flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
            Hủy
          </Button>
          <Button
            type="submit"
            disabled={action.busy || versionIssue || empty || Boolean(rangeProblem)}
          >
            {action.busy
              ? 'Đang tạo…'
              : pending
                ? 'Thử lại tạo bản nháp'
                : mode === 'pace_delay'
                  ? 'Tạo bản nháp gia hạn'
                  : 'Tạo bản nháp điều chỉnh'}
          </Button>
        </div>

        {mode === 'pace_delay' && (
          <Field
            id="adaptation-anchor_missing_dates_from"
            label="Ngày bắt đầu cho mục chưa có hạn (tuỳ chọn)"
            error={errors.anchor_missing_dates_from}
            help="Nếu nhập, các mục tiêu chưa có ngày sẽ được gán cách nhau mỗi 7 ngày từ ngày này."
          >
            <TextInput
              id="adaptation-anchor_missing_dates_from"
              type="date"
              value={anchorMissingFrom}
              disabled={action.busy || Boolean(pending)}
              onChange={(event) => setAnchorMissingFrom(event.target.value)}
            />
          </Field>
        )}

        {!pending && (
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await readCurrent();
                setNotice(
                  'Đã tải lại phần điều chỉnh. Kiểm tra ngày dự kiến trước khi tạo bản nháp.',
                );
              })
            }
          >
            Tải lại phần gia hạn
          </Button>
        )}
      </form>
    </Modal>
  );
}
