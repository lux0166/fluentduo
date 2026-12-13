import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { IconKey, IconPlus, IconUpload, IconUser, IconX } from '@tabler/icons-react';
import { request, requestFormData, safeHttpsUrl, useAction, useLoad } from './api';
import type { Input, Output, User } from './api';
import { errorCode, errorMessage, roles } from './copy';
import {
  VIETNAM_TIMEZONE,
  listSupportedTimezones,
  setUserTimezone,
  timezoneDisplayLabel,
} from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from './components/ui/card';
import { NotificationPreferencesCard } from './notification-preferences-card';
import { formatAllowedMeetingHosts, usePlatformPolicy } from './platform-policy';
import { SessionDevicesCard } from './session-devices-card';
import { normalizeTeacherCertifications } from './teacher-certifications';
import { TeacherGoogleCalendarCard } from './teacher-google-calendar-card';
import { useTeacherWorkspace } from './teacher-workspace-context';
import { Field, Heading, LoadState, Notice } from './ui';

type TeacherProfile = Output<'/api/v1/teachers/me/profile'>;
type TeacherPayoutAccount = Output<'/api/v1/teachers/me/payout-account'>;
type CertificationItem = NonNullable<TeacherProfile['certifications']>[number];

const TEACHING_LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  vi: 'Tiếng Việt',
  en: 'Tiếng Anh',
  ja: 'Tiếng Nhật',
  ko: 'Tiếng Hàn',
  zh: 'Tiếng Trung',
  fr: 'Tiếng Pháp',
  de: 'Tiếng Đức',
  es: 'Tiếng Tây Ban Nha',
};

const TEACHING_LANGUAGE_CODES_BY_LABEL: Readonly<Record<string, string>> = {
  'tiếng việt': 'vi',
  'tieng viet': 'vi',
  vietnamese: 'vi',
  'tiếng anh': 'en',
  'tieng anh': 'en',
  english: 'en',
  'tiếng nhật': 'ja',
  'tieng nhat': 'ja',
  japanese: 'ja',
  'tiếng hàn': 'ko',
  'tieng han': 'ko',
  korean: 'ko',
  'tiếng trung': 'zh',
  'tieng trung': 'zh',
  chinese: 'zh',
  'tiếng pháp': 'fr',
  'tieng phap': 'fr',
  french: 'fr',
  'tiếng đức': 'de',
  'tieng duc': 'de',
  german: 'de',
  'tiếng tây ban nha': 'es',
  'tieng tay ban nha': 'es',
  spanish: 'es',
};

export function formatTeachingLanguagesDisplay(codes: readonly string[]): string {
  return codes
    .map((raw) => {
      const trimmed = raw.trim();
      if (!trimmed) return '';
      return TEACHING_LANGUAGE_LABELS[trimmed.toLowerCase()] ?? trimmed;
    })
    .filter(Boolean)
    .join(', ');
}

export function parseTeachingLanguagesInput(input: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of input.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const lowered = trimmed.toLowerCase();
    const code = TEACHING_LANGUAGE_LABELS[lowered]
      ? lowered
      : (TEACHING_LANGUAGE_CODES_BY_LABEL[lowered] ?? trimmed);
    if (!seen.has(code)) {
      seen.add(code);
      result.push(code);
    }
  }
  return result;
}

export function buildTeacherAvatarUrl(
  avatarR2Key: string | null | undefined,
  version: number | string | null | undefined,
  cacheBust?: number | null,
): string | null {
  if (!avatarR2Key || !avatarR2Key.trim()) return null;
  const ver = encodeURIComponent(String(version ?? 0));
  return cacheBust
    ? `/api/v1/teachers/me/avatar?v=${ver}&t=${encodeURIComponent(String(cacheBust))}`
    : `/api/v1/teachers/me/avatar?v=${ver}`;
}

export function StaffProfile({ user, role }: { user: User; role: 'admin' | 'teacher' }) {
  const hasTeacherProfile = user.roles.includes('teacher');
  const workspace = useTeacherWorkspace();
  const profile = useLoad('staff-profile:' + user.id + ':' + hasTeacherProfile, async (signal) => {
    if (!hasTeacherProfile) return undefined;
    const row = await request<TeacherProfile>('/teachers/me/profile', { signal });
    setUserTimezone(row.timezone);
    return row;
  });
  const payoutAccountLoad = useLoad(
    'staff-payout-account:' + user.id + ':' + hasTeacherProfile,
    async (signal) =>
      hasTeacherProfile
        ? request<TeacherPayoutAccount>('/teachers/me/payout-account', { signal })
        : undefined,
  );
  const teacher = profile.result.state === 'ready' ? profile.result.data : undefined;
  const payoutAccount =
    payoutAccountLoad.result.state === 'ready' ? payoutAccountLoad.result.data : undefined;
  const [conflictNotice, setConflictNotice] = useState('');
  const [publicConflictNotice, setPublicConflictNotice] = useState('');
  const [payoutConflictNotice, setPayoutConflictNotice] = useState('');
  const [liveAvatarUrl, setLiveAvatarUrl] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const serverAvatarUrl = teacher
    ? buildTeacherAvatarUrl(teacher.avatar_r2_key, teacher.version)
    : null;
  const headerAvatarUrl = liveAvatarUrl ?? workspace.avatarUrl ?? serverAvatarUrl;

  useEffect(() => {
    setAvatarFailed(false);
  }, [headerAvatarUrl]);

  useEffect(() => {
    if (!liveAvatarUrl && serverAvatarUrl && workspace.inShell && !workspace.avatarUrl) {
      workspace.setAvatarUrl(serverAvatarUrl);
    }
  }, [liveAvatarUrl, serverAvatarUrl, workspace]);

  function handleAvatarUpdated(nextUrl: string | null) {
    setLiveAvatarUrl(nextUrl);
    setAvatarFailed(false);
    if (workspace.inShell) {
      workspace.setAvatarUrl(nextUrl);
    }
  }

  return (
    <>
      <Heading
        title="Thông tin cá nhân"
        description="Xem thông tin tài khoản và múi giờ của bạn."
      />
      <Card aria-label="Tài khoản đang đăng nhập" className="max-w-2xl">
        <CardHeader className="items-center border-b border-border pb-4">
          <div className="flex items-center gap-3">
            {headerAvatarUrl && !avatarFailed ? (
              <img
                src={headerAvatarUrl}
                alt={user.display_name}
                data-testid="staff-profile-header-avatar"
                className="size-10 shrink-0 rounded-full object-cover"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-foreground">
                <IconUser size={20} stroke={1.75} aria-hidden="true" />
              </span>
            )}
            <div>
              <CardTitle>{user.display_name}</CardTitle>
              <p className="text-xs text-muted-foreground">{user.email}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {user.roles.map((value) => (
              <Badge key={value} variant="secondary">
                {roles[value]}
              </Badge>
            ))}
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <dl className="divide-y divide-border text-sm">
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="text-muted-foreground">Email</dt>
              <dd className="font-medium text-foreground break-all">{user.email}</dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="text-muted-foreground">Vai trò</dt>
              <dd className="font-medium text-foreground">
                {user.roles.map((r) => roles[r]).join(', ')}
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="text-muted-foreground">Múi giờ hiển thị lịch</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {timezoneDisplayLabel(VIETNAM_TIMEZONE)}
              </dd>
            </div>
            {teacher && (
              <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
                <dt className="text-muted-foreground">Múi giờ hồ sơ giáo viên</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {timezoneDisplayLabel(teacher.timezone)}
                </dd>
              </div>
            )}
            {teacher?.bio && (
              <div className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
                <dt className="text-muted-foreground">Giới thiệu giáo viên</dt>
                <dd className="whitespace-pre-wrap text-foreground">{teacher.bio}</dd>
              </div>
            )}
          </dl>
          {hasTeacherProfile && profile.result.state !== 'ready' && (
            <LoadState
              {...(profile.result.state === 'error' && {
                message: profile.result.message,
                retry: profile.reload,
              })}
            />
          )}
        </CardContent>
        <CardFooter>
          <Button variant="outline" asChild>
            <Link to="/doi-mat-khau" state={{ returnTo: '/' + role + '/thong-tin' }}>
              <IconKey data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              Đổi mật khẩu
            </Link>
          </Button>
        </CardFooter>
      </Card>

      <div className="mt-5 max-w-2xl">
        <NotificationPreferencesCard key={`${user.id}:email-prefs`} userId={user.id} />
      </div>

      {hasTeacherProfile && (
        <div className="mt-5 max-w-2xl">
          <TeacherGoogleCalendarCard key={`${user.id}:gcal`} teacherId={user.id} />
        </div>
      )}

      {hasTeacherProfile && (
        <section className="panel section-gap" aria-label="Múi giờ và quy tắc nhận lịch">
          <div className="panel-heading">
            <div>
              <h2>Múi giờ &amp; Quy tắc nhận lịch</h2>
              <p className="muted">
                Áp dụng ngay cho lịch dạy, thông báo và tính toán khung giờ trống cho học viên.
              </p>
            </div>
          </div>
          {profile.result.state !== 'ready' ? (
            <LoadState
              {...(profile.result.state === 'error' && {
                message: profile.result.message,
                retry: profile.reload,
              })}
            />
          ) : (
            teacher && (
              <TeacherSchedulingPreferencesForm
                key={teacher.user_id + ':prefs:' + teacher.version}
                initial={teacher}
                onSaved={() => profile.reload()}
              />
            )
          )}
        </section>
      )}

      {hasTeacherProfile && (
        <section className="panel section-gap" aria-label="Hồ sơ giảng viên công khai">
          <div className="panel-heading">
            <div>
              <h2>Hồ sơ giảng viên công khai</h2>
              <p className="muted">
                Cập nhật ảnh đại diện, chuyên môn và giới thiệu. Thay đổi cần được quản trị duyệt
                trước khi hiển thị công khai.
              </p>
            </div>
            {teacher && (
              <Badge
                variant={
                  teacher.profile_review_status === 'pending_review'
                    ? 'secondary'
                    : teacher.profile_review_status === 'rejected'
                      ? 'destructive'
                      : 'success'
                }
              >
                {teacher.profile_review_status === 'pending_review'
                  ? 'Đang chờ duyệt'
                  : teacher.profile_review_status === 'rejected'
                    ? 'Bị từ chối'
                    : teacher.is_listed_publicly
                      ? 'Đang hiển thị công khai'
                      : 'Đã duyệt (chưa công khai)'}
              </Badge>
            )}
          </div>
          {profile.result.state !== 'ready' ? (
            <LoadState
              {...(profile.result.state === 'error' && {
                message: profile.result.message,
                retry: profile.reload,
              })}
            />
          ) : (
            teacher && (
              <PublicTeacherProfileForm
                key={teacher.user_id + ':public:' + teacher.version}
                initial={teacher}
                liveAvatarUrl={headerAvatarUrl}
                onAvatarUpdated={handleAvatarUpdated}
                conflictNotice={publicConflictNotice}
                onClearConflict={() => setPublicConflictNotice('')}
                onReload={profile.reload}
                onConflict={(msg) => {
                  setPublicConflictNotice(msg);
                  profile.reload();
                }}
              />
            )
          )}
        </section>
      )}

      {hasTeacherProfile && (
        <section className="panel section-gap" aria-label="Phòng học trực tuyến mặc định">
          <div className="panel-heading">
            <div>
              <h2>Phòng học trực tuyến mặc định</h2>
              <p className="muted">
                Dùng để gán nhanh cho các buổi học sắp tới chưa có liên kết phòng học.
              </p>
            </div>
          </div>
          {profile.result.state !== 'ready' ? (
            <LoadState
              {...(profile.result.state === 'error' && {
                message: profile.result.message,
                retry: profile.reload,
              })}
            />
          ) : (
            teacher && (
              <DefaultMeetingForm
                key={teacher.user_id + ':' + teacher.version}
                initial={teacher}
                conflictNotice={conflictNotice}
                onClearConflict={() => setConflictNotice('')}
                onConflict={(msg) => {
                  setConflictNotice(msg);
                  profile.reload();
                }}
              />
            )
          )}
        </section>
      )}

      {hasTeacherProfile && (
        <section className="panel section-gap" aria-label="Tài khoản ngân hàng nhận lương">
          <div className="panel-heading">
            <div>
              <h2>Tài khoản ngân hàng nhận lương</h2>
              <p className="muted">
                Dùng để bộ phận tài chính đối soát và chuyển khoản thù lao giảng dạy hàng tháng.
              </p>
            </div>
          </div>
          {payoutAccountLoad.result.state !== 'ready' ? (
            <LoadState
              {...(payoutAccountLoad.result.state === 'error' && {
                message: payoutAccountLoad.result.message,
                retry: payoutAccountLoad.reload,
              })}
            />
          ) : (
            payoutAccount && (
              <PayoutAccountForm
                key={payoutAccount.user_id + ':' + payoutAccount.version}
                initial={payoutAccount}
                conflictNotice={payoutConflictNotice}
                onClearConflict={() => setPayoutConflictNotice('')}
                onConflict={(msg) => {
                  setPayoutConflictNotice(msg);
                  payoutAccountLoad.reload();
                }}
              />
            )
          )}
        </section>
      )}

      <div className="section-gap max-w-2xl">
        <SessionDevicesCard key={`${user.id}:sessions`} userId={user.id} />
      </div>
    </>
  );
}

function DefaultMeetingForm({
  initial,
  conflictNotice,
  onClearConflict,
  onConflict,
}: {
  initial: TeacherProfile;
  conflictNotice: string;
  onClearConflict: () => void;
  onConflict: (message: string) => void;
}) {
  const [urlInput, setUrlInput] = useState(initial.default_meeting_url ?? '');
  const [savedUrl, setSavedUrl] = useState<string | null>(initial.default_meeting_url);
  const [version, setVersion] = useState(initial.version);
  const [fieldError, setFieldError] = useState('');
  const [notice, setNotice] = useState('');
  const action = useAction();
  const policyLoad = usePlatformPolicy();
  const allowedHosts =
    policyLoad.result.state === 'ready' &&
    Array.isArray(policyLoad.result.data.allowed_meeting_hosts)
      ? policyLoad.result.data.allowed_meeting_hosts
      : [];
  const hostsLabel = formatAllowedMeetingHosts(allowedHosts);
  const firstHost = allowedHosts[0];

  async function submitPatch(nextUrl: string | null, successMessage: string) {
    onClearConflict();
    await action.run(
      async () => {
        const body: Input<'/api/v1/teachers/me/profile', 'patch'> = {
          default_meeting_url: nextUrl,
          version,
        };
        const updated = await request<TeacherProfile>('/teachers/me/profile', {
          method: 'PATCH',
          body,
        });
        setVersion(updated.version);
        setSavedUrl(updated.default_meeting_url);
        setUrlInput(updated.default_meeting_url ?? '');
        setFieldError('');
        setNotice(successMessage);
      },
      (error) => {
        const code = errorCode(error);
        if (code === 'VERSION_CONFLICT') {
          const conflictMsg =
            'Thông tin vừa thay đổi ở nơi khác. Hệ thống đã tải phiên bản mới nhất, hãy kiểm tra và lưu lại.';
          onConflict(conflictMsg);
          return conflictMsg;
        }
        if (code === 'INVALID_MEETING_URL') {
          setFieldError(errorMessage(error));
          document.getElementById('default-meeting-url')?.focus();
          return '';
        }
        return errorMessage(error);
      },
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setNotice('');
        const trimmed = urlInput.trim();
        if (!trimmed) {
          setFieldError('Nhập liên kết phòng học HTTPS hợp lệ hoặc nhấn Xóa link mặc định.');
          document.getElementById('default-meeting-url')?.focus();
          return;
        }
        const safe = safeHttpsUrl(trimmed);
        let hasPort = false;
        if (safe) {
          try {
            hasPort = Boolean(new URL(safe.href).port);
          } catch {
            hasPort = true;
          }
        }
        if (!safe || !safe.host || hasPort) {
          setFieldError(
            hostsLabel
              ? `Dán liên kết HTTPS hợp lệ từ ${hostsLabel} (không kèm cổng hoặc mật khẩu).`
              : 'Dán liên kết phòng học HTTPS hợp lệ theo danh sách tên miền được phép (không kèm cổng hoặc mật khẩu).',
          );
          document.getElementById('default-meeting-url')?.focus();
          return;
        }
        setFieldError('');
        void submitPatch(safe.href, 'Đã lưu link phòng học mặc định.');
      }}
    >
      <Field
        id="default-meeting-url"
        label="Liên kết phòng học mặc định"
        help={
          hostsLabel
            ? `Chỉ hỗ trợ liên kết HTTPS thuộc tên miền được phép: ${hostsLabel}.`
            : 'Chỉ hỗ trợ liên kết phòng học HTTPS thuộc danh sách tên miền được cấu hình.'
        }
        error={fieldError}
      >
        <input
          id="default-meeting-url"
          type="url"
          placeholder={firstHost ? `https://${firstHost}/...` : 'https://...'}
          maxLength={2048}
          value={urlInput}
          disabled={action.busy}
          onChange={(event) => setUrlInput(event.target.value)}
        />
      </Field>
      {notice && <Notice>{notice}</Notice>}
      {(action.error || conflictNotice) && <Notice error>{action.error || conflictNotice}</Notice>}
      <div className="form-actions">
        <button type="submit" className="button primary" disabled={action.busy}>
          {action.busy ? 'Đang lưu…' : 'Lưu link mặc định'}
        </button>
        {savedUrl && (
          <button
            type="button"
            className="button secondary"
            disabled={action.busy}
            onClick={() => {
              setNotice('');
              setFieldError('');
              void submitPatch(null, 'Đã xóa link phòng học mặc định.');
            }}
          >
            Xóa link mặc định
          </button>
        )}
      </div>
    </form>
  );
}

function PayoutAccountForm({
  initial,
  conflictNotice,
  onClearConflict,
  onConflict,
}: {
  initial: TeacherPayoutAccount;
  conflictNotice: string;
  onClearConflict: () => void;
  onConflict: (message: string) => void;
}) {
  const [bankBin, setBankBin] = useState(initial.bank_bin ?? '');
  const [bankName, setBankName] = useState(initial.bank_name ?? '');
  const [accountNumber, setAccountNumber] = useState(initial.bank_account_number ?? '');
  const [accountHolder, setAccountHolder] = useState(initial.bank_account_holder ?? '');
  const [version, setVersion] = useState(initial.version);
  const [fieldError, setFieldError] = useState('');
  const [notice, setNotice] = useState('');
  const action = useAction();

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setNotice('');
        onClearConflict();
        const trimmedName = bankName.trim();
        const trimmedNumber = accountNumber.trim();
        const trimmedHolder = accountHolder.trim();
        if (!trimmedName || !trimmedNumber || !trimmedHolder) {
          setFieldError('Vui lòng nhập đầy đủ tên ngân hàng, số tài khoản và tên chủ tài khoản.');
          return;
        }
        setFieldError('');
        void action.run(
          async () => {
            const body: Input<'/api/v1/teachers/me/payout-account', 'patch'> = {
              bank_bin: bankBin.trim() || null,
              bank_name: trimmedName,
              bank_account_number: trimmedNumber,
              bank_account_holder: trimmedHolder,
              version,
            };
            const updated = await request<TeacherPayoutAccount>('/teachers/me/payout-account', {
              method: 'PATCH',
              body,
            });
            setVersion(updated.version);
            setBankBin(updated.bank_bin ?? '');
            setBankName(updated.bank_name ?? '');
            setAccountNumber(updated.bank_account_number ?? '');
            setAccountHolder(updated.bank_account_holder ?? '');
            setNotice('Đã lưu tài khoản ngân hàng nhận lương.');
          },
          (error) => {
            const code = errorCode(error);
            if (code === 'VERSION_CONFLICT') {
              const conflictMsg =
                'Thông tin vừa thay đổi ở nơi khác. Hệ thống đã tải phiên bản mới nhất, hãy kiểm tra và lưu lại.';
              onConflict(conflictMsg);
              return conflictMsg;
            }
            return errorMessage(error);
          },
        );
      }}
    >
      <Field id="payout-bank-bin" label="Mã BIN ngân hàng (tùy chọn)">
        <input
          id="payout-bank-bin"
          type="text"
          placeholder="Ví dụ: 970436"
          maxLength={20}
          value={bankBin}
          disabled={action.busy}
          onChange={(event) => setBankBin(event.target.value)}
        />
      </Field>
      <Field id="payout-bank-name" label="Tên ngân hàng *">
        <input
          id="payout-bank-name"
          type="text"
          placeholder="Ví dụ: Vietcombank"
          maxLength={120}
          value={bankName}
          disabled={action.busy}
          onChange={(event) => setBankName(event.target.value)}
        />
      </Field>
      <Field id="payout-account-number" label="Số tài khoản *">
        <input
          id="payout-account-number"
          type="text"
          placeholder="Nhập số tài khoản nhận lương"
          maxLength={64}
          value={accountNumber}
          disabled={action.busy}
          onChange={(event) => setAccountNumber(event.target.value)}
        />
      </Field>
      <Field id="payout-account-holder" label="Tên chủ tài khoản *" error={fieldError}>
        <input
          id="payout-account-holder"
          type="text"
          placeholder="NGUYEN VAN A"
          maxLength={120}
          value={accountHolder}
          disabled={action.busy}
          onChange={(event) => setAccountHolder(event.target.value)}
        />
      </Field>
      {notice && <Notice>{notice}</Notice>}
      {(action.error || conflictNotice) && <Notice error>{action.error || conflictNotice}</Notice>}
      <div className="form-actions">
        <button type="submit" className="button primary" disabled={action.busy}>
          {action.busy ? 'Đang lưu…' : 'Lưu tài khoản nhận lương'}
        </button>
      </div>
    </form>
  );
}

function PublicTeacherProfileForm({
  initial,
  liveAvatarUrl,
  onAvatarUpdated,
  conflictNotice,
  onClearConflict,
  onReload,
  onConflict,
}: {
  initial: TeacherProfile;
  liveAvatarUrl: string | null;
  onAvatarUpdated: (url: string | null) => void;
  conflictNotice: string;
  onClearConflict: () => void;
  onReload: () => void;
  onConflict: (message: string) => void;
}) {
  const draft = initial.pending_profile_json;
  const baseLanguages = Array.isArray(initial.languages) ? initial.languages : ['vi', 'en'];
  const baseCertifications: CertificationItem[] = normalizeTeacherCertifications(
    initial.certifications,
  );
  const [headline, setHeadline] = useState(draft?.headline ?? initial.headline ?? '');
  const [specialties, setSpecialties] = useState(draft?.specialties ?? initial.specialties ?? '');
  const [experienceYears, setExperienceYears] = useState(
    String(draft?.experience_years ?? initial.experience_years ?? 0),
  );
  const [languagesInput, setLanguagesInput] = useState(
    formatTeachingLanguagesDisplay(
      Array.isArray(draft?.languages) ? draft.languages : baseLanguages,
    ),
  );
  const [introVideoUrl, setIntroVideoUrl] = useState(
    draft?.intro_video_url ?? initial.intro_video_url ?? '',
  );
  const [bio, setBio] = useState(draft?.bio ?? initial.bio ?? '');
  const [certifications, setCertifications] = useState<CertificationItem[]>(
    Array.isArray(draft?.certifications)
      ? normalizeTeacherCertifications(draft.certifications)
      : baseCertifications,
  );
  const [isListedPublicly, setIsListedPublicly] = useState(
    Boolean(draft?.is_listed_publicly ?? initial.is_listed_publicly),
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fieldError, setFieldError] = useState('');
  const [notice, setNotice] = useState('');
  const [avatarNotice, setAvatarNotice] = useState('');
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const action = useAction();
  const avatarAction = useAction();

  async function handleUploadAvatar() {
    if (!selectedFile) return;
    setAvatarNotice('');
    await avatarAction.run(
      async () => {
        const formData = new FormData();
        formData.set('file', selectedFile);
        const updated = await requestFormData<TeacherProfile>('/teachers/me/avatar', formData);
        const nextUrl = buildTeacherAvatarUrl(
          updated?.avatar_r2_key ?? initial.avatar_r2_key ?? 'uploaded',
          updated?.version ?? initial.version + 1,
          Date.now(),
        );
        setSelectedFile(null);
        if (avatarInputRef.current) avatarInputRef.current.value = '';
        onAvatarUpdated(nextUrl);
        setAvatarNotice('Đã cập nhật ảnh đại diện.');
        onReload();
      },
      (err) => errorMessage(err),
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('');
    onClearConflict();
    const years = Number(experienceYears.trim());
    if (!Number.isInteger(years) || years < 0 || years > 60) {
      setFieldError('Số năm kinh nghiệm phải nằm trong khoảng 0 đến 60.');
      return;
    }
    const videoTrimmed = introVideoUrl.trim();
    if (videoTrimmed && !videoTrimmed.startsWith('https://')) {
      setFieldError('Liên kết video giới thiệu phải bắt đầu bằng https://');
      return;
    }
    const langs = parseTeachingLanguagesInput(languagesInput);
    if (langs.length === 0) {
      setFieldError('Nhập ít nhất một ngôn ngữ giảng dạy (ví dụ: Tiếng Việt, Tiếng Anh).');
      return;
    }
    const normalizedCerts = certifications
      .map((c) => ({
        title: c.title.trim(),
        issuer: c.issuer?.trim() || null,
        year: c.year && Number.isInteger(c.year) ? c.year : null,
      }))
      .filter((c) => c.title.length > 0);
    setFieldError('');

    void action.run(
      async () => {
        const body: Input<'/api/v1/teachers/me/profile', 'patch'> = {
          headline: headline.trim() || null,
          specialties: specialties.trim(),
          experience_years: years,
          languages: langs,
          intro_video_url: videoTrimmed || null,
          bio: bio.trim(),
          certifications: normalizedCerts,
          is_listed_publicly: isListedPublicly,
          version: initial.version,
        };
        await request<TeacherProfile>('/teachers/me/profile', { method: 'PATCH', body });
        setNotice('Đã gửi thay đổi hồ sơ. Quản trị sẽ xem xét trước khi hiển thị công khai.');
        onReload();
      },
      (error) => {
        if (errorCode(error) === 'VERSION_CONFLICT') {
          const msg =
            'Thông tin vừa thay đổi ở nơi khác. Hệ thống đã tải phiên bản mới nhất, hãy kiểm tra và lưu lại.';
          onConflict(msg);
          return msg;
        }
        return errorMessage(error);
      },
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {initial.profile_review_status === 'rejected' && initial.profile_review_note && (
        <Notice error>Lý do từ chối gần nhất: {initial.profile_review_note}</Notice>
      )}
      {typeof initial.avg_rating === 'number' && (
        <p className="text-sm text-muted-foreground">
          Đánh giá trung bình: <strong>{initial.avg_rating.toFixed(1)}/5</strong> (
          {initial.review_count ?? 0} lượt đánh giá)
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border p-3">
        {liveAvatarUrl || initial.avatar_r2_key ? (
          <img
            src={
              liveAvatarUrl ?? buildTeacherAvatarUrl(initial.avatar_r2_key, initial.version) ?? ''
            }
            alt={initial.display_name}
            className="size-16 rounded-full object-cover"
          />
        ) : (
          <span className="flex size-16 items-center justify-center rounded-full bg-secondary text-foreground">
            <IconUser size={24} aria-hidden="true" />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label htmlFor="teacher-avatar-input" className="text-sm font-medium text-foreground">
            Ảnh đại diện (PNG, JPEG, WebP, GIF)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={avatarInputRef}
              id="teacher-avatar-input"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              disabled={avatarAction.busy}
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={avatarAction.busy}
              onClick={() => avatarInputRef.current?.click()}
            >
              <IconUpload data-icon="inline-start" aria-hidden="true" />
              Chọn tệp ảnh
            </Button>
            <span className="max-w-full truncate text-xs text-muted-foreground">
              {selectedFile ? selectedFile.name : 'Chưa chọn tệp nào'}
            </span>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={!selectedFile || avatarAction.busy}
              onClick={() => void handleUploadAvatar()}
            >
              {avatarAction.busy ? 'Đang tải lên…' : 'Tải ảnh đại diện'}
            </Button>
          </div>
          {avatarNotice && <Notice>{avatarNotice}</Notice>}
          {avatarAction.error && <Notice error>{avatarAction.error}</Notice>}
        </div>
      </div>

      <form noValidate onSubmit={handleSubmit}>
        <Field id="teacher-public-headline" label="Tiêu đề nổi bật">
          <input
            id="teacher-public-headline"
            type="text"
            maxLength={200}
            placeholder="Ví dụ: IELTS 8.5 & Business English Coach"
            value={headline}
            disabled={action.busy}
            onChange={(e) => setHeadline(e.target.value)}
          />
        </Field>
        <Field id="teacher-public-specialties" label="Chuyên môn giảng dạy">
          <input
            id="teacher-public-specialties"
            type="text"
            maxLength={500}
            placeholder="IELTS Speaking, Giao tiếp công sở, Phát âm"
            value={specialties}
            disabled={action.busy}
            onChange={(e) => setSpecialties(e.target.value)}
          />
        </Field>
        <Field id="teacher-public-experience" label="Số năm kinh nghiệm">
          <input
            id="teacher-public-experience"
            type="number"
            min={0}
            max={60}
            value={experienceYears}
            disabled={action.busy}
            onChange={(e) => setExperienceYears(e.target.value)}
          />
        </Field>
        <Field id="teacher-public-languages" label="Ngôn ngữ giảng dạy (cách nhau bởi dấu phẩy)">
          <input
            id="teacher-public-languages"
            type="text"
            placeholder="Tiếng Việt, Tiếng Anh"
            value={languagesInput}
            disabled={action.busy}
            onChange={(e) => setLanguagesInput(e.target.value)}
          />
        </Field>
        <Field id="teacher-public-video" label="Liên kết video giới thiệu (HTTPS)">
          <input
            id="teacher-public-video"
            type="url"
            maxLength={2000}
            placeholder="https://www.youtube.com/watch?v=..."
            value={introVideoUrl}
            disabled={action.busy}
            onChange={(e) => setIntroVideoUrl(e.target.value)}
          />
        </Field>
        <Field id="teacher-public-bio" label="Giới thiệu bản thân">
          <textarea
            id="teacher-public-bio"
            rows={4}
            maxLength={2000}
            value={bio}
            disabled={action.busy}
            onChange={(e) => setBio(e.target.value)}
          />
        </Field>

        <div className="my-3 flex flex-col gap-2 rounded-lg border border-border p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">Chứng chỉ giảng dạy</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={action.busy || certifications.length >= 20}
              onClick={() =>
                setCertifications([...certifications, { title: '', issuer: null, year: null }])
              }
            >
              <IconPlus data-icon="inline-start" aria-hidden="true" />
              Thêm chứng chỉ
            </Button>
          </div>
          {certifications.map((cert, idx) => (
            <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_1fr_90px_auto]">
              <input
                type="text"
                placeholder="Tên chứng chỉ (VD: CELTA)"
                maxLength={160}
                value={cert.title}
                disabled={action.busy}
                onChange={(e) => {
                  const next = [...certifications];
                  next[idx] = { ...cert, title: e.target.value };
                  setCertifications(next);
                }}
              />
              <input
                type="text"
                placeholder="Đơn vị cấp"
                maxLength={160}
                value={cert.issuer ?? ''}
                disabled={action.busy}
                onChange={(e) => {
                  const next = [...certifications];
                  next[idx] = { ...cert, issuer: e.target.value || null };
                  setCertifications(next);
                }}
              />
              <input
                type="number"
                placeholder="Năm"
                min={1950}
                max={2100}
                value={cert.year ?? ''}
                disabled={action.busy}
                onChange={(e) => {
                  const next = [...certifications];
                  next[idx] = {
                    ...cert,
                    year: e.target.value ? Number(e.target.value) : null,
                  };
                  setCertifications(next);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Xóa chứng chỉ ${idx + 1}`}
                disabled={action.busy}
                onClick={() => setCertifications(certifications.filter((_, i) => i !== idx))}
              >
                <IconX className="size-4" />
              </Button>
            </div>
          ))}
        </div>

        <label className="my-2 flex items-center gap-2 text-sm font-medium text-foreground">
          <input
            id="teacher-public-listed"
            type="checkbox"
            checked={isListedPublicly}
            disabled={action.busy}
            onChange={(e) => setIsListedPublicly(e.target.checked)}
          />
          <span>Hiển thị trên danh mục giáo viên công khai</span>
        </label>

        {fieldError && <Notice error>{fieldError}</Notice>}
        {notice && <Notice>{notice}</Notice>}
        {(action.error || conflictNotice) && (
          <Notice error>{action.error || conflictNotice}</Notice>
        )}
        <div className="form-actions">
          <button type="submit" className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang gửi…' : 'Gửi duyệt hồ sơ công khai'}
          </button>
        </div>
      </form>
    </div>
  );
}

function TeacherSchedulingPreferencesForm({
  initial,
  onSaved,
}: {
  initial: TeacherProfile;
  onSaved: () => void;
}) {
  const [timezone, setTimezone] = useState(initial.timezone);
  const [bufferMinutes, setBufferMinutes] = useState(String(initial.buffer_minutes ?? 0));
  const [maxPerDay, setMaxPerDay] = useState(
    initial.max_lessons_per_day !== null && initial.max_lessons_per_day !== undefined
      ? String(initial.max_lessons_per_day)
      : '',
  );
  const [notice, setNotice] = useState('');
  const action = useAction();

  return (
    <form
      className="grid gap-3 max-w-xl"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setNotice('');
        const parsedBuffer = Number(bufferMinutes);
        const parsedMax = maxPerDay.trim() === '' ? null : Number(maxPerDay);
        void action.run(
          async () => {
            const body: Input<'/api/v1/teachers/me/profile', 'patch'> = {
              timezone,
              buffer_minutes: parsedBuffer,
              max_lessons_per_day: parsedMax,
              version: initial.version,
            };
            const updated = await request<TeacherProfile>('/teachers/me/profile', {
              method: 'PATCH',
              body,
            });
            setUserTimezone(updated.timezone);
            setNotice('Đã cập nhật múi giờ và quy tắc nhận lịch.');
            onSaved();
          },
          (error) => errorMessage(error),
        );
      }}
    >
      <Field id="teacher-pref-timezone" label="Múi giờ giảng dạy">
        <select
          id="teacher-pref-timezone"
          value={timezone}
          disabled={action.busy}
          onChange={(e) => setTimezone(e.target.value)}
        >
          {listSupportedTimezones().map((tz) => (
            <option key={tz} value={tz}>
              {timezoneDisplayLabel(tz)}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="teacher-pref-buffer" label="Thời gian nghỉ đệm giữa buổi">
          <select
            id="teacher-pref-buffer"
            value={bufferMinutes}
            disabled={action.busy}
            onChange={(e) => setBufferMinutes(e.target.value)}
          >
            {[0, 5, 10, 15, 20, 30].map((mins) => (
              <option key={mins} value={String(mins)}>
                {mins === 0 ? 'Không cần nghỉ đệm (0 phút)' : `${mins} phút`}
              </option>
            ))}
          </select>
        </Field>
        <Field id="teacher-pref-max-day" label="Giới hạn buổi / ngày">
          <select
            id="teacher-pref-max-day"
            value={maxPerDay}
            disabled={action.busy}
            onChange={(e) => setMaxPerDay(e.target.value)}
          >
            <option value="">Không giới hạn</option>
            {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={String(n)}>
                Tối đa {n} buổi/ngày
              </option>
            ))}
          </select>
        </Field>
      </div>
      {notice && <Notice>{notice}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}
      <div className="form-actions">
        <button type="submit" className="button primary" disabled={action.busy}>
          {action.busy ? 'Đang lưu…' : 'Lưu múi giờ & quy tắc'}
        </button>
      </div>
    </form>
  );
}
