import { useState } from 'react';
import { IconBan, IconMessageChatbot } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Enrollment, Input, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { calendarDate, timeLabel } from './dates';
import { Empty, LoadState, Modal, Notice } from './ui';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';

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
    <Card aria-labelledby="admin-ai-consent">
      <CardContent className="flex flex-col gap-3.5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2
              id="admin-ai-consent"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              Quyền đồng thuận AI
            </h2>
            <InfoTip label="Thông tin quyền đồng thuận AI">
              Áp dụng cho tự luyện và gợi ý AI trên hồ sơ học này.
            </InfoTip>
          </div>
          {data && (
            <Badge
              variant={data.allowed ? 'success' : 'secondary'}
              className={cn('pill', data.allowed && 'positive')}
            >
              {data.allowed ? (
                <IconMessageChatbot size={14} aria-hidden="true" />
              ) : (
                <IconBan size={14} aria-hidden="true" />
              )}
              <span>{data.allowed ? 'Đang bật' : 'Đang tắt'}</span>
            </Badge>
          )}
        </div>
        {conflict && (
          <Notice error>Quyền đồng thuận đã thay đổi. Kiểm tra trạng thái mới bên dưới.</Notice>
        )}
        {notice && <Notice>{notice}</Notice>}
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3.5">
            <div className="flex flex-col gap-0.5 text-sm text-muted-foreground">
              <p>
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
                <p className="text-xs">Dịch vụ AI hiện đang tắt trên hệ thống.</p>
              )}
            </div>
            {result.data.can_update && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  action.clearError();
                  setNotice('');
                  setConflict(false);
                  setTarget(result.data);
                }}
              >
                {result.data.allowed ? 'Tắt đồng thuận AI' : 'Bật đồng thuận AI'}
              </Button>
            )}
          </div>
        )}
        {target && (
          <Modal title={actionTitle} close={() => setTarget(undefined)} busy={action.busy}>
            <p className="text-sm text-muted-foreground">
              {nextAllowed
                ? 'Chỉ bật khi học viên đã đồng ý dùng AI cho hồ sơ này.'
                : 'Việc tắt đồng thuận sẽ chặn yêu cầu AI mới và dừng các lượt xử lý AI đang chờ trên hồ sơ này.'}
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
                onClick={() => setTarget(undefined)}
                disabled={action.busy}
              >
                Quay lại
              </Button>
              <Button
                type="button"
                variant={nextAllowed ? 'default' : 'destructive'}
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
              </Button>
            </div>
          </Modal>
        )}
      </CardContent>
    </Card>
  );
}

function StudentEnrollmentConsentRow({ enrollment }: { enrollment: Enrollment }) {
  const { result, reload } = useAiConsent(enrollment.id);
  const action = useAction();
  const [notice, setNotice] = useState('');
  const consent = result.state === 'ready' ? result.data : undefined;

  function toggleConsent(nextAllowed: boolean, currentVersion: number) {
    setNotice('');
    void action.run(
      async () => {
        await action.send(
          consentPath(enrollment.id),
          {
            method: 'PUT',
            body: { allowed: nextAllowed, version: currentVersion },
          },
          true,
        );
        setNotice(nextAllowed ? 'Đã bật quyền đồng thuận AI.' : 'Đã tắt quyền đồng thuận AI.');
        reload();
      },
      (caught) => {
        if (errorCode(caught) === 'VERSION_CONFLICT') {
          reload();
        }
        return errorMessage(caught);
      },
    );
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
      data-testid="ai-consent-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-sm font-semibold text-foreground">
              {enrollment.course_title_snapshot}
            </strong>
            {consent && (
              <Badge variant={consent.allowed ? 'success' : 'secondary'}>
                {consent.allowed
                  ? 'Quyền đồng thuận AI: Đang bật'
                  : 'Quyền đồng thuận AI: Đang tắt'}
              </Badge>
            )}
          </div>
          <span className="text-xs text-muted-foreground">
            AI hỗ trợ tạo bài luyện tập và gợi ý giảng dạy. Khi bạn đồng ý, hệ thống sẽ lọc thông
            tin liên hệ rồi gửi bài làm đến các mô hình AI trên NVIDIA để chấm độc lập. Nếu Qwen gặp
            lỗi, một mô hình dự phòng trên NVIDIA có thể chấm thay. Bạn có thể tắt quyền này bất cứ
            lúc nào.
          </span>
        </div>
        {consent?.allowed && !consent.explicitly_set && (
          <Button
            type="button"
            variant="outline"
            data-testid="ai-consent-confirm-btn"
            disabled={!consent.can_update || action.busy}
            onClick={() => toggleConsent(true, consent.version)}
          >
            Đồng ý chấm bài với AI
          </Button>
        )}
        {consent && (
          <Button
            type="button"
            variant="outline"
            data-testid="ai-consent-toggle-btn"
            disabled={!consent.can_update || action.busy}
            onClick={() => toggleConsent(!consent.allowed, consent.version)}
          >
            {action.busy
              ? 'Đang cập nhật…'
              : consent.allowed
                ? 'Tắt đồng thuận AI'
                : 'Bật lại đồng thuận AI'}
          </Button>
        )}
      </div>

      {result.state !== 'ready' && (
        <LoadState
          {...(result.state === 'error' && {
            message: result.message,
            retry: reload,
          })}
        />
      )}
      {notice && <Notice>{notice}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}
    </div>
  );
}

export function StudentAiConsentSettings({ studentId }: { studentId: string }) {
  const { result, reload } = useLoad(`student-ai-consent:${studentId}`, (signal) =>
    collectPages<Enrollment>('/enrollments', { student_id: studentId }, signal),
  );

  return (
    <Card
      className="mt-5"
      aria-labelledby="student-ai-consent-title"
      data-testid="student-ai-consent-settings"
    >
      <CardHeader>
        <CardTitle id="student-ai-consent-title">Quyền riêng tư &amp; Đồng thuận AI</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.length === 0 ? (
          <Empty>Chưa có hồ sơ học nào để thiết lập quyền dùng AI.</Empty>
        ) : (
          result.data.map((enrollment) => (
            <StudentEnrollmentConsentRow key={enrollment.id} enrollment={enrollment} />
          ))
        )}
      </CardContent>
    </Card>
  );
}
