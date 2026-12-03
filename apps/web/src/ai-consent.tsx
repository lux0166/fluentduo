import { useCallback, useState } from 'react';
import { IconBan, IconMessageChatbot } from '@tabler/icons-react';
import { collectPages, registerSessionCacheClearer, request, useAction, useLoad } from './api';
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

const AI_CONSENT_CACHE_TTL_MS = 2_000;
const MAX_AI_CONSENT_CACHE = 200;
const consentCache = new Map<string, { value: Consent; expiresAt: number }>();
const consentInFlight = new Map<
  string,
  {
    promise: Promise<Consent>;
    controller: AbortController;
    callers: number;
  }
>();
const consentActiveControllers = new Set<AbortController>();
const consentKeyGenerations = new Map<string, number>();
let consentGlobalGeneration = 0;

function cacheEnrollmentAiConsent(enrollmentId: string, value: Consent) {
  consentCache.delete(enrollmentId);
  consentCache.set(enrollmentId, { value, expiresAt: Date.now() + AI_CONSENT_CACHE_TTL_MS });
  if (consentCache.size > MAX_AI_CONSENT_CACHE) {
    const oldest = consentCache.keys().next().value;
    if (oldest) consentCache.delete(oldest);
  }
}

/** Clear cached/in-flight AI consent state for one enrollment or across all enrollments. */
export function invalidateEnrollmentAiConsent(
  enrollmentId?: string,
  options?: { abortInFlight?: boolean },
) {
  if (enrollmentId === undefined) {
    consentGlobalGeneration += 1;
    consentKeyGenerations.clear();
    consentCache.clear();
    consentInFlight.clear();
    if (options?.abortInFlight !== false) {
      for (const controller of consentActiveControllers) controller.abort();
      consentActiveControllers.clear();
    }
    return;
  }
  consentKeyGenerations.set(enrollmentId, (consentKeyGenerations.get(enrollmentId) ?? 0) + 1);
  consentCache.delete(enrollmentId);
  // Drop in-flight tracking without aborting so mounted subscribers resolve safely;
  // generation counters prevent stale responses from repopulating the cache.
  consentInFlight.delete(enrollmentId);
}

registerSessionCacheClearer(() => invalidateEnrollmentAiConsent());

/** Deduplicate and briefly cache GET /enrollments/{id}/ai-consent across panels. */
export function fetchEnrollmentAiConsent(
  enrollmentId: string,
  signal?: AbortSignal,
  options?: { force?: boolean },
): Promise<Consent> {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  if (!options?.force) {
    const cached = consentCache.get(enrollmentId);
    if (cached && cached.expiresAt > Date.now()) {
      consentCache.delete(enrollmentId);
      consentCache.set(enrollmentId, cached);
      return Promise.resolve(cached.value);
    }
  } else {
    invalidateEnrollmentAiConsent(enrollmentId);
  }

  let entry = consentInFlight.get(enrollmentId);
  if (!entry) {
    const globalGen = consentGlobalGeneration;
    const keyGen = consentKeyGenerations.get(enrollmentId) ?? 0;
    const controller = new AbortController();
    consentActiveControllers.add(controller);
    const created = {
      controller,
      callers: 0,
      promise: Promise.resolve(undefined as unknown as Consent),
    };
    created.promise = request<Consent>(consentPath(enrollmentId), { signal: controller.signal })
      .then((value) => {
        if (
          consentGlobalGeneration === globalGen &&
          (consentKeyGenerations.get(enrollmentId) ?? 0) === keyGen
        ) {
          cacheEnrollmentAiConsent(enrollmentId, value);
        }
        return value;
      })
      .finally(() => {
        consentActiveControllers.delete(controller);
        if (consentInFlight.get(enrollmentId) === created) consentInFlight.delete(enrollmentId);
      });
    entry = created;
    consentInFlight.set(enrollmentId, entry);
  }

  entry.callers += 1;
  const activeEntry = entry;
  if (!signal) return activeEntry.promise;
  return new Promise<Consent>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.callers = Math.max(0, activeEntry.callers - 1);
      if (activeEntry.callers === 0) {
        activeEntry.controller.abort();
        if (consentInFlight.get(enrollmentId) === activeEntry) consentInFlight.delete(enrollmentId);
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    activeEntry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export function useAiConsent(enrollmentId: string) {
  const path = consentPath(enrollmentId);
  const loaded = useLoad(path, (signal) => fetchEnrollmentAiConsent(enrollmentId, signal));
  const reload = useCallback(() => {
    invalidateEnrollmentAiConsent(enrollmentId);
    loaded.reload();
  }, [enrollmentId, loaded.reload]);
  return { ...loaded, reload };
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
            Cho phép AI hỗ trợ tạo bài tự luyện và gợi ý giảng dạy (dữ liệu định danh cá nhân được
            ẩn).
          </span>
        </div>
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
