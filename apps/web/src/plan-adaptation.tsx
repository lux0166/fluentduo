import { useState } from 'react';
import { collectPages, request, timeoutSignal, useAction } from './api';
import type { Input, Plan } from './api';
import { errorCode } from './copy';
import {
  adaptationPreview,
  parseShiftDays,
  stageDate,
  stageNames,
  stageSnapshot,
  validateAdaptation,
} from './stage-data';
import type { StageReport } from './stage-data';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import { Field, Modal, Notice } from './ui';
type Body = Input<'/api/v1/learning-plans/{id}/adaptations'>;

export function PlanAdaptation({
  plan,
  initial,
  close,
  created,
}: {
  plan: Plan;
  initial: StageReport;
  close: () => void;
  created: (row: Plan, message: string) => void;
}) {
  const [days, setDays] = useState('7'),
    [reason, setReason] = useState('');
  const [report, setReport] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Body>();
  const [versionIssue, setVersionIssue] = useState(false),
    [latest, setLatest] = useState<Plan>();
  const [notice, setNotice] = useState('');
  const action = useAction();
  const shift = parseShiftDays(days);
  let preview: ReturnType<typeof adaptationPreview> | undefined, rangeProblem: string | undefined;
  try {
    if (shift !== null) preview = adaptationPreview(report, shift);
  } catch {
    rangeProblem = 'Ngày dự kiến sau gia hạn vượt phạm vi cho phép. Hãy giảm số ngày.';
  }
  const empty = preview?.length === 0;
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
  return (
    <Modal
      title="Gia hạn phần chưa hoàn thành"
      close={close}
      busy={action.busy}
      initialFocusId="adaptation-shift_days"
    >
      <p>
        Các mục tiêu chưa hoàn thành tại thời điểm tạo sẽ được đưa vào bản nháp mới. Mục tiêu đã
        hoàn thành được giữ ở phiên bản trước.
      </p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (versionIssue || empty) return;
          const validation = validateAdaptation(days, reason);
          if (rangeProblem) validation.errors.shift_days = rangeProblem;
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
                  'Tiến độ vừa thay đổi. Đã cập nhật phần gia hạn bên dưới. Kiểm tra lại trước khi tạo bản nháp.',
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
              created(draft, 'Đã tạo bản nháp gia hạn. Kiểm tra nội dung trước khi công bố.');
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
              const fields =
                errorCode(error) === 'TARGET_DATE_OUT_OF_RANGE'
                  ? {
                      shift_days:
                        'Ngày dự kiến sau gia hạn vượt phạm vi cho phép. Hãy giảm số ngày.',
                    }
                  : serverFields(error, {
                      shift_days: 'Nhập số ngày nguyên từ 1 đến 365.',
                      reason: 'Nhập lý do gia hạn từ 1 đến 2.000 ký tự.',
                    });
              setErrors(fields);
              focusField('adaptation-', fields);
              if (!Object.keys(fields).length) throw error;
            }
          });
        }}
      >
        <Field
          id="adaptation-shift_days"
          label="Số ngày gia hạn"
          error={errors.shift_days ?? rangeProblem}
          help="Từ 1 đến 365 ngày. Mục tiêu chưa có ngày dự kiến được giữ nguyên."
        >
          <input
            id="adaptation-shift_days"
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            step={1}
            value={days}
            disabled={action.busy || Boolean(pending)}
            aria-invalid={Boolean(errors.shift_days || rangeProblem)}
            aria-describedby={
              'adaptation-shift_days-help' +
              (errors.shift_days || rangeProblem ? ' adaptation-shift_days-error' : '')
            }
            onChange={(event) => setDays(event.target.value)}
          />
        </Field>
        <Field
          id="adaptation-reason"
          label="Lý do gia hạn"
          error={errors.reason}
          help="Bắt buộc. Tối đa 2.000 ký tự."
        >
          <textarea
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
              Lộ trình đã có phiên bản mới. Số ngày và lý do đang nhập vẫn được giữ. Kiểm tra phiên
              bản mới trước khi tiếp tục.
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
              <button
                type="button"
                className="button secondary"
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
              </button>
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
          {preview ? (
            empty ? (
              <p>Tất cả mục tiêu đã hoàn thành. Không còn mục tiêu cần gia hạn.</p>
            ) : (
              <ol>
                {preview.map((item) => (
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
                      ) : (
                        'Chưa có ngày dự kiến; giữ nguyên khi gia hạn.'
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            )
          ) : (
            <p>Nhập số ngày hợp lệ để xem trước ngày dự kiến.</p>
          )}
        </section>
        <p className="muted">
          Trong bản mới, các mục tiêu có trạng thái Chưa bắt đầu. Chỉ tạo bản nháp. Học viên vẫn xem
          lộ trình đang áp dụng cho đến khi bạn công bố phiên bản mới.
        </p>
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Về lộ trình
          </button>
          <button
            className="button primary"
            disabled={action.busy || versionIssue || empty || Boolean(rangeProblem)}
          >
            {action.busy ? 'Đang tạo…' : pending ? 'Thử lại tạo bản nháp' : 'Tạo bản nháp gia hạn'}
          </button>
        </div>
        {!pending && (
          <button
            type="button"
            className="button secondary"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await readCurrent();
                setNotice('Đã tải lại phần gia hạn. Kiểm tra ngày dự kiến trước khi tạo bản nháp.');
              })
            }
          >
            Tải lại phần gia hạn
          </button>
        )}
      </form>
    </Modal>
  );
}
