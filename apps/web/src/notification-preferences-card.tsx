import { useEffect, useState } from 'react';
import { IconBellRinging, IconMailCog } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Input, Output, Role } from './api';
import { errorCode, errorMessage } from './copy';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { Checkbox } from './components/ui/checkbox';
import { Separator } from './components/ui/separator';
import { LoadState, Notice } from './ui';

type NotificationPreferences = Output<'/api/v1/notifications/preferences'>;
type PushSubscriptionsResponse = Output<'/api/v1/notifications/push-subscriptions'>;
type PushSubscriptionCreated = Output<'/api/v1/notifications/push-subscriptions', 'post', 201>;

function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replaceAll('-', '+').replaceAll('_', '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return window.btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

type PreferenceFieldKey =
  | 'email_booking_enabled'
  | 'email_billing_enabled'
  | 'email_learning_enabled'
  | 'email_marketing_enabled';

export interface NotificationPreferenceOption {
  key: PreferenceFieldKey;
  label: string;
  description: string;
}

const STUDENT_PREFERENCE_OPTIONS: ReadonlyArray<NotificationPreferenceOption> = [
  {
    key: 'email_booking_enabled',
    label: 'Lịch học & Nhắc buổi học',
    description: 'Nhận email khi đặt lịch, đổi lịch hoặc hủy buổi học.',
  },
  {
    key: 'email_billing_enabled',
    label: 'Thanh toán & Hoàn tiền',
    description: 'Nhận email xác nhận học phí và cập nhật xử lý hoàn tiền.',
  },
  {
    key: 'email_learning_enabled',
    label: 'Học tập & Chấm bài',
    description: 'Nhận email khi bài tập được chấm điểm và có nhận xét mới.',
  },
  {
    key: 'email_marketing_enabled',
    label: 'Tin tức & Ưu đãi',
    description: 'Nhận thông tin về khóa học mới và chương trình ưu đãi từ FluentDuo.',
  },
];

const TEACHER_PREFERENCE_OPTIONS: ReadonlyArray<NotificationPreferenceOption> = [
  {
    key: 'email_booking_enabled',
    label: 'Lịch dạy & Nhắc buổi dạy',
    description: 'Nhận email khi có lịch dạy mới, đổi lịch hoặc hủy buổi dạy.',
  },
  {
    key: 'email_billing_enabled',
    label: 'Thu nhập & Chi trả',
    description: 'Nhận email thông báo đối soát thu nhập và xác nhận chi trả giảng dạy.',
  },
  {
    key: 'email_learning_enabled',
    label: 'Bài tập & Chấm bài',
    description: 'Nhận email khi học viên nộp bài tập hoặc có cập nhật chấm bài.',
  },
  {
    key: 'email_marketing_enabled',
    label: 'Tin tức & Cập nhật hệ thống',
    description: 'Nhận thông tin cập nhật nền tảng và thông báo dành cho giáo viên từ FluentDuo.',
  },
];

const ADMIN_PREFERENCE_OPTIONS: ReadonlyArray<NotificationPreferenceOption> = [
  {
    key: 'email_booking_enabled',
    label: 'Lịch học & Nhắc buổi học',
    description: 'Nhận email thông báo khi có thay đổi lịch học hoặc sự cố buổi học.',
  },
  {
    key: 'email_billing_enabled',
    label: 'Thanh toán & Chi trả',
    description: 'Nhận email thông báo giao dịch học phí, hoàn tiền và đối soát chi trả.',
  },
  {
    key: 'email_learning_enabled',
    label: 'Học tập & Chấm bài',
    description: 'Nhận email cập nhật tiến độ học tập và hoạt động chấm bài.',
  },
  {
    key: 'email_marketing_enabled',
    label: 'Tin tức & Cập nhật hệ thống',
    description: 'Nhận thông tin cập nhật nền tảng và thông báo vận hành từ FluentDuo.',
  },
];

export function notificationPreferenceOptions(
  role: Role = 'student',
): ReadonlyArray<NotificationPreferenceOption> {
  if (role === 'teacher') return TEACHER_PREFERENCE_OPTIONS;
  if (role === 'admin') return ADMIN_PREFERENCE_OPTIONS;
  return STUDENT_PREFERENCE_OPTIONS;
}

export function NotificationPreferencesCard({
  userId,
  role = 'student',
}: {
  userId: string;
  role?: Role;
}) {
  const path = '/notifications/preferences';
  const { result, reload } = useLoad(`notification-preferences:${userId}`, (signal) =>
    request<NotificationPreferences>(path, { signal }),
  );
  const [conflictNotice, setConflictNotice] = useState('');

  return (
    <Card aria-label="Cài đặt thông báo email" data-testid="notification-preferences-card">
      <CardHeader>
        <div className="flex items-center gap-2">
          <IconMailCog size={18} stroke={1.75} className="text-primary" aria-hidden="true" />
          <CardTitle>Cài đặt thông báo email</CardTitle>
        </div>
        <CardDescription>
          Chọn các nhóm email bạn muốn nhận. Email bảo mật (như đặt lại mật khẩu) luôn được gửi.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <NotificationPreferencesForm
            key={`${result.data.user_id}:${result.data.version}`}
            initial={result.data}
            role={role}
            conflictNotice={conflictNotice}
            onClearConflict={() => setConflictNotice('')}
            onConflict={(message) => {
              setConflictNotice(message);
              reload();
            }}
          />
        )}
        <Separator className="my-5" />
        <WebPushOptInSection />
      </CardContent>
    </Card>
  );
}

function NotificationPreferencesForm({
  initial,
  role,
  conflictNotice,
  onClearConflict,
  onConflict,
}: {
  initial: NotificationPreferences;
  role: Role;
  conflictNotice: string;
  onClearConflict: () => void;
  onConflict: (message: string) => void;
}) {
  const options = notificationPreferenceOptions(role);
  const [draft, setDraft] = useState({
    email_booking_enabled: initial.email_booking_enabled,
    email_billing_enabled: initial.email_billing_enabled,
    email_learning_enabled: initial.email_learning_enabled,
    email_marketing_enabled: initial.email_marketing_enabled,
  });
  const [version, setVersion] = useState(initial.version);
  const [notice, setNotice] = useState('');
  const action = useAction();

  function handleSave() {
    onClearConflict();
    setNotice('');
    void action.run(
      async () => {
        const body: Input<'/api/v1/notifications/preferences', 'patch'> = {
          ...draft,
          version,
        };
        const updated = await request<NotificationPreferences>('/notifications/preferences', {
          method: 'PATCH',
          body,
        });
        setDraft({
          email_booking_enabled: updated.email_booking_enabled,
          email_billing_enabled: updated.email_billing_enabled,
          email_learning_enabled: updated.email_learning_enabled,
          email_marketing_enabled: updated.email_marketing_enabled,
        });
        setVersion(updated.version);
        setNotice('Đã lưu cài đặt thông báo email.');
      },
      (error) => {
        if (errorCode(error) === 'VERSION_CONFLICT') {
          const conflictMsg =
            'Cài đặt vừa thay đổi ở nơi khác — đã tải phiên bản mới nhất, hãy kiểm tra và lưu lại.';
          onConflict(conflictMsg);
          return conflictMsg;
        }
        return errorMessage(error);
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col divide-y divide-border rounded-xl border border-border">
        {options.map((item) => {
          const checked = draft[item.key];
          const inputId = `pref-${item.key}`;
          return (
            <label
              key={item.key}
              htmlFor={inputId}
              className="flex cursor-pointer items-start gap-3 p-3.5 transition-colors hover:bg-muted/35"
            >
              <Checkbox
                id={inputId}
                className="mt-0.5"
                checked={checked}
                disabled={action.busy}
                onCheckedChange={(value) => {
                  setNotice('');
                  setDraft((prev) => ({ ...prev, [item.key]: value === true }));
                }}
              />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-foreground">{item.label}</span>
                <span className="text-xs text-muted-foreground">{item.description}</span>
              </div>
            </label>
          );
        })}
      </div>

      {notice && <Notice>{notice}</Notice>}
      {(action.error || conflictNotice) && <Notice error>{action.error || conflictNotice}</Notice>}

      <div className="flex justify-end">
        <Button type="button" disabled={action.busy} onClick={handleSave}>
          {action.busy ? 'Đang lưu…' : 'Lưu cài đặt email'}
        </Button>
      </div>
    </div>
  );
}

function WebPushOptInSection() {
  const pushLoad = useLoad('notification-push-subscriptions', async (signal) => {
    try {
      return await request<PushSubscriptionsResponse>('/notifications/push-subscriptions', {
        signal,
      });
    } catch (caught) {
      if (signal.aborted) throw caught;
      return null;
    }
  });
  const pushAction = useAction();
  const [pushNotice, setPushNotice] = useState('');
  const [browserEndpoint, setBrowserEndpoint] = useState<string | null>(null);
  const supported = isWebPushSupported();
  const permission = supported ? window.Notification.permission : 'default';
  const serverSubscriptions =
    pushLoad.result.state === 'ready' && pushLoad.result.data ? pushLoad.result.data.items : [];
  const vapidPublicKey =
    pushLoad.result.state === 'ready' && pushLoad.result.data
      ? pushLoad.result.data.vapid_public_key
      : null;

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    void navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.pushManager.getSubscription() ?? null)
      .then((sub) => {
        if (!cancelled) setBrowserEndpoint(sub?.endpoint ?? null);
      })
      .catch(() => {
        if (!cancelled) setBrowserEndpoint(null);
      });
    return () => {
      cancelled = true;
    };
  }, [supported, serverSubscriptions.length]);

  const activeSubscription = browserEndpoint
    ? serverSubscriptions.find((item) => item.endpoint === browserEndpoint)
    : undefined;

  function handleEnablePush() {
    if (!supported || !vapidPublicKey) return;
    setPushNotice('');
    void pushAction.run(
      async () => {
        const nextPermission = await window.Notification.requestPermission();
        if (nextPermission !== 'granted') {
          setPushNotice('Bạn chưa cấp quyền hiển thị thông báo trên trình duyệt.');
          return;
        }
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        const subscription =
          existing ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
          }));
        const p256dh = arrayBufferToBase64Url(subscription.getKey('p256dh'));
        const auth = arrayBufferToBase64Url(subscription.getKey('auth'));
        if (!p256dh || !auth) {
          throw new Error('PUSH_KEY_UNAVAILABLE');
        }
        const body: Input<'/api/v1/notifications/push-subscriptions'> = {
          endpoint: subscription.endpoint,
          p256dh,
          auth,
        };
        await pushAction.send<PushSubscriptionCreated>('/notifications/push-subscriptions', {
          method: 'POST',
          body,
        });
        setBrowserEndpoint(subscription.endpoint);
        setPushNotice('Đã bật thông báo đẩy trên trình duyệt này.');
        pushLoad.reload();
      },
      (error) => errorMessage(error),
    );
  }

  function handleDisablePush() {
    if (!activeSubscription) return;
    setPushNotice('');
    void pushAction.run(
      async () => {
        if (supported) {
          const registration = await navigator.serviceWorker.getRegistration();
          const current = await registration?.pushManager.getSubscription();
          if (current && current.endpoint === activeSubscription.endpoint) {
            await current.unsubscribe().catch(() => false);
          }
        }
        await pushAction.send(
          `/notifications/push-subscriptions/${encodeURIComponent(activeSubscription.id)}`,
          { method: 'DELETE' },
        );
        setBrowserEndpoint(null);
        setPushNotice('Đã tắt thông báo đẩy trên trình duyệt này.');
        pushLoad.reload();
      },
      (error) => errorMessage(error),
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="web-push-opt-in">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <IconBellRinging size={16} stroke={1.75} className="text-primary" aria-hidden="true" />
            <span>Thông báo đẩy trên trình duyệt (Web Push)</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Nhận thông báo tức thời khi có tin nhắn mới hoặc cập nhật học tập ngay cả khi đóng tab.
          </p>
        </div>
        {supported && vapidPublicKey && (
          <Button
            type="button"
            variant={activeSubscription ? 'outline' : 'secondary'}
            size="sm"
            disabled={pushAction.busy || permission === 'denied'}
            onClick={activeSubscription ? handleDisablePush : handleEnablePush}
          >
            {pushAction.busy
              ? 'Đang xử lý…'
              : activeSubscription
                ? 'Tắt thông báo đẩy'
                : 'Bật thông báo đẩy'}
          </Button>
        )}
      </div>

      {!supported ? (
        <p className="text-xs text-muted-foreground">
          Trình duyệt hoặc môi trường hiện tại chưa hỗ trợ Web Push.
        </p>
      ) : pushLoad.result.state === 'ready' && !vapidPublicKey ? (
        <p className="text-xs text-muted-foreground">
          Thông báo đẩy Web Push chưa được cấu hình VAPID trên máy chủ.
        </p>
      ) : permission === 'denied' ? (
        <p className="text-xs text-muted-foreground">
          Quyền thông báo đang bị chặn trên trình duyệt. Hãy mở lại trong phần cài đặt trang web.
        </p>
      ) : activeSubscription ? (
        <p className="text-xs text-muted-foreground">
          Đã kết nối thông báo đẩy cho trình duyệt này ({serverSubscriptions.length} thiết bị).
        </p>
      ) : null}

      {pushNotice && <Notice>{pushNotice}</Notice>}
      {pushAction.error && <Notice error>{pushAction.error}</Notice>}
    </div>
  );
}
