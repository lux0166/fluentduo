import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ActionForm, TextField, textValue, passwordValue } from '@/components/live/action-form';
import { clearSessionState, getApi, loginApi, refreshCsrf } from '@/lib/http/client';
import { parseUser } from '@/lib/auth/session-user';
import type { SessionUser } from '@/lib/auth/session-user';

export function LoginForm({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>
          <h1 tabIndex={-1}>Đăng nhập</h1>
        </CardTitle>
        <p className="text-sm text-muted-foreground">Tài khoản do trung tâm cấp.</p>
      </CardHeader>
      <CardContent>
        <ActionForm
          protectDraft={false}
          label="Đăng nhập"
          onSuccess={() => {}}
          action={async (form) => {
            onLogin(
              parseUser(await loginApi(textValue(form, 'email'), passwordValue(form, 'password'))),
            );
          }}
        >
          <TextField name="email" label="Email" type="email" maxLength={254} />
          <TextField name="password" label="Mật khẩu" type="password" maxLength={128} />
        </ActionForm>
      </CardContent>
    </Card>
  );
}
export function PasswordChange({ onChanged }: { onChanged: (user: SessionUser) => void }) {
  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>
          <h1 tabIndex={-1}>Đổi mật khẩu</h1>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ActionForm
          protectDraft={false}
          label="Đổi mật khẩu"
          onSuccess={() => {}}
          action={async (form, send) => {
            await send('POST', '/auth/password-changes', {
              old_password: passwordValue(form, 'old_password'),
              new_password: passwordValue(form, 'new_password'),
            });
            clearSessionState();
            await refreshCsrf();
            onChanged(parseUser(await getApi('/auth/me')));
          }}
        >
          <TextField
            name="old_password"
            label="Mật khẩu hiện tại"
            type="password"
            maxLength={128}
          />
          <TextField name="new_password" label="Mật khẩu mới" type="password" maxLength={128} />
        </ActionForm>
      </CardContent>
    </Card>
  );
}
