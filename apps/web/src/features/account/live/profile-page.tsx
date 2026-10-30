import { useState } from 'react';
import type { SessionUser } from '@/lib/auth/session-user';
import { useSession } from '@/lib/auth/session-context';
import { useLiveData } from '@/lib/http/use-api-data';
import { number, nullableString, record, string } from '@/lib/http/response';
import { clearSessionState, refreshCsrf } from '@/lib/http/client';
import {
  ActionForm,
  TextField,
  passwordValue,
  optionalTextValue,
} from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';

function parseProfile(input: unknown) {
  const row = record(input);
  return {
    id: string(row['user_id']),
    name: string(row['display_name']),
    contact: nullableString(row['contact']),
    target: string(row['target_description']),
    timezone: string(row['timezone']),
    version: number(row['version']),
  };
}
export function ProfilePage({ user }: { user: SessionUser }) {
  const [revision, setRevision] = useState(0),
    reload = () => setRevision((n) => n + 1);
  const { refresh } = useSession();
  const student = user.roles.includes('student');
  const profile = useLiveData(student ? `/students/${user.id}` : null, parseProfile, revision);
  return (
    <div className="flex max-w-3xl flex-col gap-7">
      <h1 tabIndex={-1}>Hồ sơ</h1>
      <p className="font-medium">{user.name}</p>
      <DataStatus {...profile} reload={reload} />
      {profile.data && (
        <Card key={profile.data.version}>
          <CardHeader>
            <CardTitle>
              <h2>Thông tin học viên</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ActionForm
              label="Lưu hồ sơ"
              onSuccess={reload}
              action={async (form, send) => {
                await send('PATCH', `/students/${user.id}`, {
                  contact: optionalTextValue(form, 'contact') || null,
                  target_description: optionalTextValue(form, 'target_description'),
                  version: profile.data?.version,
                });
              }}
            >
              <TextField
                name="contact"
                label="Thông tin liên hệ"
                value={profile.data.contact ?? ''}
                required={false}
                maxLength={300}
              />
              <Field>
                <FieldLabel htmlFor="profile-target">Mục tiêu tự khai</FieldLabel>
                <Textarea
                  id="profile-target"
                  name="target_description"
                  defaultValue={profile.data.target}
                  maxLength={2000}
                />
                <FieldDescription>
                  Thông tin này không thay đổi mục tiêu trong lộ trình đã công bố.
                </FieldDescription>
              </Field>
              <p className="text-sm text-muted-foreground">Múi giờ: {profile.data.timezone}</p>
            </ActionForm>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Đổi mật khẩu</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ActionForm
            label="Đổi mật khẩu"
            onSuccess={() => {}}
            action={async (form, send) => {
              const password = passwordValue(form, 'new_password');
              if (password.length < 12) throw new Error('Mật khẩu mới cần ít nhất 12 ký tự.');
              await send('POST', '/auth/password-changes', {
                old_password: passwordValue(form, 'old_password'),
                new_password: password,
              });
              clearSessionState();
              await refreshCsrf();
              await refresh();
            }}
          >
            <TextField
              name="old_password"
              label="Mật khẩu hiện tại"
              type="password"
              maxLength={128}
            />
            <TextField name="new_password" label="Mật khẩu mới" type="password" maxLength={128} />
            <p className="text-sm text-muted-foreground">
              Ít nhất 12 ký tự. Các phiên đăng nhập khác sẽ kết thúc.
            </p>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
