import { useState } from 'react';
import { request, useAction, useLoad } from './api';
import type { Enrollment, Input, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { calendarDate, timeLabel } from './dates';
import { LoadState, Modal, Notice } from './ui';

type Consent = Output<'/api/v1/enrollments/{id}/ai-consent'>;

function consentPath(enrollmentId: string) {
  return '/enrollments/' + encodeURIComponent(enrollmentId) + '/ai-consent';
}

export function useAiConsent(enrollmentId: string) {
  const path = consentPath(enrollmentId);
  return useLoad(path, (signal) => request<Consent>(path, { signal }));
}

export function AdminAiConsent({ enrollment }: { enrollment: Enrollment }) {
  const { result, reload } = useAiConsent(enrollment.id);
  const action = useAction();
  const [target, setTarget] = useState<Consent>();
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState(false);
  const data = result.state === 'ready' ? result.data : undefined;
  const nextAllowed = target ? !target.allowed : false;
  const actionTitle = nextAllowed ? 'Bật đồng thuận AI' : 'Tắt đồng thuận AI';

  return (
    <section className="panel section-gap" aria-labelledby="admin-ai-consent">
      <div className="panel-heading">
        <div>
          <h2 id="admin-ai-consent">Quyền đồng thuận AI</h2>
          <p>Áp dụng cho tự luyện và gợi ý AI trên hồ sơ học này.</p>
        </div>
        {data && (
          <span className={'pill ' + (data.allowed ? 'positive' : '')}>
            {data.allowed ? 'Đang bật' : 'Đang tắt'}
          </span>
        )}
      </div>
      {conflict && (
        <Notice error>Quyền đồng thuận đã thay đổi. Kiểm tra trạng thái mới bên dưới.</Notice>
      )}
      {notice && <Notice>{notice}</Notice>}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <p className="muted">
            {result.data.explicitly_set
              ? 'Đã thiết lập riêng cho hồ sơ.'
              : 'Đang áp dụng chính sách mặc định.'}
            {result.data.updated_at &&
              ' Cập nhật ' +
                calendarDate(result.data.updated_at) +
                ' lúc ' +
                timeLabel(result.data.updated_at) +
                '.'}
          </p>
          {!result.data.ai_enabled && (
            <p className="muted">Dịch vụ AI hiện đang tắt trên hệ thống.</p>
          )}
          {result.data.can_update && (
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  action.clearError();
                  setNotice('');
                  setConflict(false);
                  setTarget(result.data);
                }}
              >
                {result.data.allowed ? 'Tắt đồng thuận AI' : 'Bật đồng thuận AI'}
              </button>
            </div>
          )}
        </>
      )}
      {target && (
        <Modal title={actionTitle} close={() => setTarget(undefined)} busy={action.busy}>
          <p>
            {nextAllowed
              ? 'Chỉ bật khi học viên đã đồng ý dùng AI cho hồ sơ này.'
              : 'Việc tắt đồng thuận sẽ chặn yêu cầu AI mới và dừng các lượt xử lý AI đang chờ trên hồ sơ này.'}
          </p>
          {action.error && <Notice error>{action.error}</Notice>}
          <div className="form-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => setTarget(undefined)}
              disabled={action.busy}
            >
              Quay lại
            </button>
            <button
              type="button"
              className={'button ' + (nextAllowed ? 'primary' : 'destructive')}
              disabled={action.busy}
              onClick={() => {
                void action.run(
                  async () => {
                    const body: Input<'/api/v1/enrollments/{id}/ai-consent', 'put'> = {
                      allowed: nextAllowed,
                      version: target.version,
                    };
                    await action.send(consentPath(enrollment.id), { method: 'PUT', body }, true);
                    setTarget(undefined);
                    setNotice(nextAllowed ? 'Đã bật đồng thuận AI.' : 'Đã tắt đồng thuận AI.');
                    reload();
                  },
                  (error) => {
                    if (errorCode(error) !== 'VERSION_CONFLICT') return errorMessage(error);
                    setTarget(undefined);
                    setConflict(true);
                    reload();
                    return '';
                  },
                );
              }}
            >
              {action.busy ? 'Đang lưu…' : actionTitle}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
