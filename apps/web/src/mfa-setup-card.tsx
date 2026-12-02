import { useState } from 'react';
import { IconCheck, IconKey, IconLock, IconShieldCheck } from '@tabler/icons-react';
import { request, useAction, useLoad, type Output } from './api';
import { Alert, AlertDescription, AlertTitle } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import { Input } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { LoadState, Notice } from './ui';

type MfaStatus = Output<'/api/v1/auth/mfa/status'>;
type MfaSetup = Output<'/api/v1/auth/mfa/setup', 'post', 201>;

export function MfaSetupCard({ userId }: { userId: string }) {
  const statusQuery = useLoad(`auth:mfa:status:${userId}`, (signal) =>
    request<MfaStatus>('/auth/mfa/status', { signal }),
  );
  const action = useAction();
  const [setupData, setSetupData] = useState<MfaSetup | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  const status = statusQuery.result.state === 'ready' ? statusQuery.result.data : null;

  return (
    <Card data-testid="mfa-setup-card" className="min-w-0">
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="flex items-center gap-2">
              <IconShieldCheck className="size-5 text-primary" aria-hidden="true" />
              <span>Xác thực 2 bước (TOTP)</span>
            </CardTitle>
            {status && (
              <Badge variant={status.enabled ? 'default' : 'secondary'}>
                {status.enabled ? 'Đã bật' : 'Chưa bật'}
              </Badge>
            )}
          </div>
          <CardDescription>
            Bảo vệ tài khoản quản trị bằng mã OTP 6 chữ số từ Google Authenticator / Authy và bộ mã
            khôi phục dự phòng.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {notice && <Notice>{notice}</Notice>}
        {action.error && <Notice error>{action.error}</Notice>}

        {status?.mfa_policy_required && !status.enabled && (
          <Alert>
            <IconLock className="size-4" aria-hidden="true" />
            <AlertTitle>Khuyến nghị bảo mật quản trị</AlertTitle>
            <AlertDescription>
              Chính sách hệ thống yêu cầu tài khoản quản trị bật xác thực 2 bước TOTP.
            </AlertDescription>
          </Alert>
        )}

        {statusQuery.result.state !== 'ready' ? (
          <LoadState
            {...(statusQuery.result.state === 'error' && {
              message: statusQuery.result.message,
              retry: statusQuery.reload,
            })}
          />
        ) : !status?.enabled ? (
          <>
            {!setupData ? (
              <div>
                <Button
                  type="button"
                  disabled={action.busy}
                  onClick={() => {
                    setNotice('');
                    void action.run(async () => {
                      const created = await request<MfaSetup>('/auth/mfa/setup', {
                        method: 'POST',
                        body: {},
                      });
                      setSetupData(created);
                    });
                  }}
                >
                  <IconKey data-icon="inline-start" className="size-4" aria-hidden="true" />
                  <span>Thiết lập TOTP 2FA</span>
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-4 rounded-xl border border-border bg-muted/20 p-4">
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    1. Nhập khóa bí mật vào ứng dụng Authenticator
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded-md border border-border bg-background px-2.5 py-1 font-mono text-xs break-all">
                      {setupData.secret}
                    </code>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard?.writeText(setupData.secret);
                        setCopiedSecret(true);
                      }}
                    >
                      {copiedSecret ? (
                        <>
                          <IconCheck
                            data-icon="inline-start"
                            className="size-3.5"
                            aria-hidden="true"
                          />
                          <span>Đã sao chép</span>
                        </>
                      ) : (
                        'Sao chép khóa'
                      )}
                    </Button>
                  </div>
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer select-none">
                      Xem đường dẫn otpauth://
                    </summary>
                    <code className="mt-1 block break-all rounded bg-background p-2 font-mono text-[11px]">
                      {setupData.otpauth_uri}
                    </code>
                  </details>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    2. Lưu bộ 8 mã khôi phục dùng một lần (chỉ hiển thị một lần)
                  </span>
                  <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {setupData.recovery_codes.map((code) => (
                      <li
                        key={code}
                        className="rounded-md border border-border bg-background px-2 py-1 text-center font-mono text-xs tabular-nums"
                      >
                        {code}
                      </li>
                    ))}
                  </ul>
                </div>

                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setNotice('');
                    void action.run(async () => {
                      await request('/auth/mfa/verify-enable', {
                        method: 'POST',
                        body: { code: otpCode.trim() },
                      });
                      setSetupData(null);
                      setOtpCode('');
                      setNotice('Đã kích hoạt xác thực 2 bước TOTP và thu hồi các phiên cũ khác.');
                      statusQuery.reload();
                    });
                  }}
                >
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="mfa-verify-code" className="text-xs">
                      3. Nhập mã OTP 6 chữ số để kích hoạt
                    </Label>
                    <Input
                      id="mfa-verify-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      maxLength={12}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      className="w-[180px] font-mono tabular-nums"
                      required
                    />
                  </div>
                  <Button type="submit" disabled={action.busy || !otpCode.trim()}>
                    Xác nhận &amp; Bật 2FA
                  </Button>
                </form>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <span>
                Số mã khôi phục còn lại:{' '}
                <strong className="font-semibold text-foreground tabular-nums">
                  {status.recovery_codes_remaining}
                </strong>
              </span>
              {status.enabled_at && (
                <span>Kích hoạt lúc: {new Date(status.enabled_at).toLocaleString('vi-VN')}</span>
              )}
            </div>

            <form
              className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-muted/20 p-3.5"
              onSubmit={(event) => {
                event.preventDefault();
                setNotice('');
                void action.run(async () => {
                  await request('/auth/mfa/disable', {
                    method: 'POST',
                    body: { code: disableCode.trim() },
                  });
                  setDisableCode('');
                  setNotice('Đã tắt xác thực 2 bước TOTP.');
                  statusQuery.reload();
                });
              }}
            >
              <div className="flex flex-col gap-1">
                <Label htmlFor="mfa-disable-code" className="text-xs">
                  Nhập mã OTP 6 số hoặc mã khôi phục để tắt 2FA
                </Label>
                <Input
                  id="mfa-disable-code"
                  type="text"
                  autoComplete="one-time-code"
                  placeholder="123456 hoặc XXXX-XXXX"
                  maxLength={20}
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value)}
                  className="w-[220px] font-mono"
                  required
                />
              </div>
              <Button type="submit" variant="outline" disabled={action.busy || !disableCode.trim()}>
                Tắt 2FA
              </Button>
            </form>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
