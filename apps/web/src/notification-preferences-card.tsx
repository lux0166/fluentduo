import { useState } from 'react';
import { IconMailCog } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { Checkbox } from './components/ui/checkbox';
import { LoadState, Notice } from './ui';

type NotificationPreferences = Output<'/api/v1/notifications/preferences'>;

type PreferenceFieldKey =
  | 'email_booking_enabled'
  | 'email_billing_enabled'
  | 'email_learning_enabled'
  | 'email_marketing_enabled';

const PREFERENCE_OPTIONS: ReadonlyArray<{
  key: PreferenceFieldKey;
  label: string;
  description: string;
}> = [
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

export function NotificationPreferencesCard({ userId }: { userId: string }) {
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
            conflictNotice={conflictNotice}
            onClearConflict={() => setConflictNotice('')}
            onConflict={(message) => {
              setConflictNotice(message);
              reload();
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}

function NotificationPreferencesForm({
  initial,
  conflictNotice,
  onClearConflict,
  onConflict,
}: {
  initial: NotificationPreferences;
  conflictNotice: string;
  onClearConflict: () => void;
  onConflict: (message: string) => void;
}) {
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
        {PREFERENCE_OPTIONS.map((item) => {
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
