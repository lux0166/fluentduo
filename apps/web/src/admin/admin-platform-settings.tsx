import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  IconAdjustments,
  IconAlertTriangle,
  IconBuildingBank,
  IconCheck,
  IconClock,
  IconRefresh,
  IconVideo,
} from '@tabler/icons-react';
import { toast } from 'sonner';
import { ApiError, request, useLoad } from '../api';
import type { Input, Output } from '../api';
import { invalidateScheduleLimitsCache } from '../availability-data';
import { errorCode, errorMessage } from '../copy';
import { calendarDate, timeLabel } from '../dates';
import { invalidatePlatformPolicyCache } from '../platform-policy';
import { Heading, LoadState } from '../ui';
import { AdminSystemSubnav } from './admin-subnav';
import { Alert, AlertDescription, AlertTitle } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from './ui/field';
import { Input as TextInput } from './ui/input';
import { Textarea } from './ui/textarea';

type PlatformSettingsResponse = Output<'/api/v1/admin/platform-settings'>;
type PlatformSettingItem = PlatformSettingsResponse['items'][number];
type PlatformSettingKey = PlatformSettingItem['key'];
type UpdatePlatformSettingsBody = Input<'/api/v1/admin/platform-settings', 'put'>;

type VietQrConfigValue = {
  bank_bin?: string;
  bank_account?: string;
  bank_account_name?: string;
};

type FormState = {
  min_advance_booking_hours: string;
  max_booking_days: string;
  refund_notice_hours: string;
  reschedule_notice_hours: string;
  max_student_reschedules: string;
  noshow_grace_minutes: string;
  overdue_reminder_hours: string;
  overdue_escalation_hours: string;
  allowed_meeting_hosts: string;
  bank_bin: string;
  bank_account: string;
  bank_account_name: string;
};

type FieldErrors = Partial<Record<keyof FormState, string | undefined>>;

const HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function toMap(
  items: readonly PlatformSettingItem[],
): Map<PlatformSettingKey, PlatformSettingItem> {
  return new Map(items.map((item) => [item.key, item]));
}

function readInt(
  map: Map<PlatformSettingKey, PlatformSettingItem>,
  key: PlatformSettingKey,
): string {
  const val = map.get(key)?.value_json;
  return typeof val === 'number' ? String(val) : '';
}

function itemsToForm(items: readonly PlatformSettingItem[]): FormState {
  const map = toMap(items);
  const hostsRaw = map.get('allowed_meeting_hosts')?.value_json;
  const hosts = Array.isArray(hostsRaw) ? hostsRaw.join('\n') : '';
  const vietqrRaw = map.get('vietqr_bank_config')?.value_json;
  const vietqr: VietQrConfigValue =
    vietqrRaw && typeof vietqrRaw === 'object' && !Array.isArray(vietqrRaw)
      ? (vietqrRaw as VietQrConfigValue)
      : {};
  return {
    min_advance_booking_hours: readInt(map, 'min_advance_booking_hours'),
    max_booking_days: readInt(map, 'max_booking_days'),
    refund_notice_hours: readInt(map, 'refund_notice_hours'),
    reschedule_notice_hours: readInt(map, 'reschedule_notice_hours'),
    max_student_reschedules: readInt(map, 'max_student_reschedules'),
    noshow_grace_minutes: readInt(map, 'noshow_grace_minutes'),
    overdue_reminder_hours: readInt(map, 'overdue_reminder_hours'),
    overdue_escalation_hours: readInt(map, 'overdue_escalation_hours'),
    allowed_meeting_hosts: hosts,
    bank_bin: vietqr.bank_bin ?? '',
    bank_account: vietqr.bank_account ?? '',
    bank_account_name: vietqr.bank_account_name ?? '',
  };
}

function parseIntField(raw: string, min: number, max: number, label: string): number | string {
  const trimmed = raw.trim();
  if (!trimmed) return `Nhập ${label.toLowerCase()}.`;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return `${label} phải là số nguyên từ ${min} đến ${max}.`;
  }
  return parsed;
}

function parseHosts(raw: string): string[] | string {
  const tokens = raw
    .split(/[\n,]+/)
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0 || tokens.length > 20) {
    return 'Cần từ 1 đến 20 tên miền hợp lệ (ví dụ: meet.google.com).';
  }
  const unique: string[] = [];
  for (const host of tokens) {
    if (!HOSTNAME_RE.test(host)) {
      return `Tên miền "${host}" không hợp lệ (chỉ nhập hostname, không kèm https://).`;
    }
    if (!unique.includes(host)) unique.push(host);
  }
  return unique;
}

/** Admin Platform Settings page (/admin/cai-dat). */
export function AdminPlatformSettingsPage() {
  const { result, reload } = useLoad('admin-platform-settings', (signal) =>
    request<PlatformSettingsResponse>('/admin/platform-settings', { signal }),
  );

  const [overrideData, setOverrideData] = useState<PlatformSettingsResponse | null>(null);
  const loadedData = result.state === 'ready' ? result.data : null;
  const currentData = overrideData ?? loadedData;

  const syncedRef = useRef<PlatformSettingsResponse | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [versionConflict, setVersionConflict] = useState(false);

  useEffect(() => {
    if (!loadedData) return;
    if (syncedRef.current !== loadedData) {
      syncedRef.current = loadedData;
      setOverrideData(null);
      setForm(itemsToForm(loadedData.items));
      setFieldErrors({});
      setSaveError('');
      setVersionConflict(false);
    }
  }, [loadedData]);

  function handleReloadLatest() {
    syncedRef.current = null;
    setOverrideData(null);
    setVersionConflict(false);
    setSaveError('');
    reload();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!form || !currentData || saving) return;

    setSaveError('');
    setVersionConflict(false);

    const errors: FieldErrors = {};
    const minAdvance = parseIntField(
      form.min_advance_booking_hours,
      0,
      168,
      'Thời gian đặt trước tối thiểu',
    );
    if (typeof minAdvance === 'string') errors.min_advance_booking_hours = minAdvance;

    const maxDays = parseIntField(form.max_booking_days, 1, 365, 'Số ngày đặt trước tối đa');
    if (typeof maxDays === 'string') errors.max_booking_days = maxDays;

    const refundHours = parseIntField(
      form.refund_notice_hours,
      0,
      168,
      'Mốc hủy hoàn buổi miễn phí',
    );
    if (typeof refundHours === 'string') errors.refund_notice_hours = refundHours;

    const rescheduleHours = parseIntField(
      form.reschedule_notice_hours,
      0,
      168,
      'Mốc báo trước khi đổi lịch',
    );
    if (typeof rescheduleHours === 'string') errors.reschedule_notice_hours = rescheduleHours;

    const maxReschedules = parseIntField(
      form.max_student_reschedules,
      0,
      20,
      'Giới hạn đổi lịch của học viên',
    );
    if (typeof maxReschedules === 'string') errors.max_student_reschedules = maxReschedules;

    const noshowMinutes = parseIntField(form.noshow_grace_minutes, 0, 120, 'Ân hạn vắng mặt');
    if (typeof noshowMinutes === 'string') errors.noshow_grace_minutes = noshowMinutes;

    const overdueReminder = parseIntField(
      form.overdue_reminder_hours,
      1,
      168,
      'Giờ nhắc điểm danh quá hạn',
    );
    if (typeof overdueReminder === 'string') errors.overdue_reminder_hours = overdueReminder;

    const overdueEscalation = parseIntField(
      form.overdue_escalation_hours,
      1,
      336,
      'Giờ cảnh báo quản trị quá hạn',
    );
    if (typeof overdueEscalation === 'string') errors.overdue_escalation_hours = overdueEscalation;

    const hosts = parseHosts(form.allowed_meeting_hosts);
    if (typeof hosts === 'string') errors.allowed_meeting_hosts = hosts;

    const bin = form.bank_bin.trim();
    const acct = form.bank_account.trim().toUpperCase();
    const acctName = form.bank_account_name.trim();
    if (bin && !/^\d{6}$/.test(bin)) {
      errors.bank_bin = 'Mã BIN ngân hàng gồm đúng 6 chữ số (ví dụ: 970422).';
    }
    if (acct && !/^[A-Z0-9]{6,24}$/.test(acct)) {
      errors.bank_account = 'Số tài khoản gồm 6–24 ký tự chữ hoa hoặc số.';
    }
    if (acctName && acctName.length > 120) {
      errors.bank_account_name = 'Tên chủ tài khoản tối đa 120 ký tự.';
    }

    if (
      Object.keys(errors).length > 0 ||
      typeof minAdvance === 'string' ||
      typeof maxDays === 'string' ||
      typeof refundHours === 'string' ||
      typeof rescheduleHours === 'string' ||
      typeof maxReschedules === 'string' ||
      typeof noshowMinutes === 'string' ||
      typeof overdueReminder === 'string' ||
      typeof overdueEscalation === 'string' ||
      typeof hosts === 'string'
    ) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});

    const vietqrValue: VietQrConfigValue = {
      ...(bin ? { bank_bin: bin } : {}),
      ...(acct ? { bank_account: acct } : {}),
      ...(acctName ? { bank_account_name: acctName } : {}),
    };

    const nextValues: Record<PlatformSettingKey, PlatformSettingItem['value_json']> = {
      min_advance_booking_hours: minAdvance,
      max_booking_days: maxDays,
      refund_notice_hours: refundHours,
      reschedule_notice_hours: rescheduleHours,
      max_student_reschedules: maxReschedules,
      noshow_grace_minutes: noshowMinutes,
      overdue_reminder_hours: overdueReminder,
      overdue_escalation_hours: overdueEscalation,
      allowed_meeting_hosts: hosts,
      vietqr_bank_config: vietqrValue,
    };

    const byKey = toMap(currentData.items);
    const updates: UpdatePlatformSettingsBody['items'] = [];
    for (const key of Object.keys(nextValues) as PlatformSettingKey[]) {
      const existing = byKey.get(key);
      if (!existing) continue;
      if (JSON.stringify(existing.value_json) !== JSON.stringify(nextValues[key])) {
        updates.push({
          key,
          value_json: nextValues[key],
          version: existing.version,
        });
      }
    }

    if (updates.length === 0) {
      toast.info('Chưa có thay đổi nào cần lưu.');
      return;
    }

    setSaving(true);
    try {
      const updated = await request<PlatformSettingsResponse>('/admin/platform-settings', {
        method: 'PUT',
        body: { items: updates },
      });
      setOverrideData(updated);
      setForm(itemsToForm(updated.items));
      invalidatePlatformPolicyCache();
      invalidateScheduleLimitsCache();
      toast.success('Đã cập nhật cấu hình vận hành và áp dụng ngay.');
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        (caught.status === 409 || errorCode(caught) === 'VERSION_CONFLICT')
      ) {
        setVersionConflict(true);
      } else {
        setSaveError(errorMessage(caught));
      }
    } finally {
      setSaving(false);
    }
  }

  const latestUpdate = currentData?.items
    .filter((item) => item.updated_by !== null)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <AdminSystemSubnav active="settings" />
      <Heading
        title="Cấu hình vận hành trung tâm"
        description="Điều chỉnh quy tắc đặt lịch, hủy/đổi buổi học, cảnh báo quá hạn, tên miền phòng học và tài khoản VietQR theo thời gian thực."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving || result.state === 'loading'}
              onClick={handleReloadLatest}
            >
              <IconRefresh data-icon="inline-start" className="size-4" aria-hidden="true" />
              Tải lại
            </Button>
            <Button
              type="submit"
              form="admin-platform-settings-form"
              size="sm"
              disabled={!form || saving}
            >
              <IconCheck data-icon="inline-start" className="size-4" aria-hidden="true" />
              {saving ? 'Đang lưu…' : 'Lưu cấu hình'}
            </Button>
          </div>
        }
      />

      {!currentData || !form ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {versionConflict && (
            <Alert variant="destructive">
              <IconAlertTriangle className="size-4" aria-hidden="true" />
              <AlertTitle>Cấu hình đã được cập nhật ở phiên khác</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>Phiên bản bạn đang mở đã cũ. Tải lại dữ liệu mới nhất trước khi lưu.</span>
                <Button type="button" variant="outline" size="sm" onClick={handleReloadLatest}>
                  <IconRefresh data-icon="inline-start" className="size-4" aria-hidden="true" />
                  Tải lại cấu hình mới nhất
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {saveError && (
            <Alert variant="destructive">
              <IconAlertTriangle className="size-4" aria-hidden="true" />
              <AlertTitle>Không thể lưu cấu hình</AlertTitle>
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="secondary">10 tham số vận hành</Badge>
            <span>
              {latestUpdate
                ? `Cập nhật gần nhất: ${calendarDate(latestUpdate.updated_at)} · ${timeLabel(latestUpdate.updated_at)}${latestUpdate.updated_by_name ? ` bởi ${latestUpdate.updated_by_name}` : ''}`
                : 'Đang áp dụng giá trị mặc định của hệ thống'}
            </span>
          </div>

          <form
            id="admin-platform-settings-form"
            noValidate
            onSubmit={handleSubmit}
            className="grid min-w-0 gap-5 lg:grid-cols-2"
          >
            <fieldset disabled={saving} className="contents">
              <Card className="gap-0 overflow-hidden py-0">
                <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 py-4">
                  <div className="flex flex-col gap-1">
                    <CardTitle className="text-base">Đặt lịch, hủy &amp; đổi buổi học</CardTitle>
                    <CardDescription>
                      Áp dụng ngay cho học viên khi đặt lịch, hủy hoặc đổi giờ học.
                    </CardDescription>
                  </div>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <IconClock className="size-4" aria-hidden="true" />
                  </span>
                </CardHeader>
                <CardContent className="p-4">
                  <FieldGroup className="gap-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field data-invalid={Boolean(fieldErrors.min_advance_booking_hours)}>
                        <FieldLabel htmlFor="ps-min-advance">Đặt trước tối thiểu (giờ)</FieldLabel>
                        <TextInput
                          id="ps-min-advance"
                          inputMode="numeric"
                          value={form.min_advance_booking_hours}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev ? { ...prev, min_advance_booking_hours: e.target.value } : prev,
                            )
                          }
                        />
                        {fieldErrors.min_advance_booking_hours && (
                          <FieldError>{fieldErrors.min_advance_booking_hours}</FieldError>
                        )}
                      </Field>

                      <Field data-invalid={Boolean(fieldErrors.max_booking_days)}>
                        <FieldLabel htmlFor="ps-max-days">Đặt trước tối đa (ngày)</FieldLabel>
                        <TextInput
                          id="ps-max-days"
                          inputMode="numeric"
                          value={form.max_booking_days}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev ? { ...prev, max_booking_days: e.target.value } : prev,
                            )
                          }
                        />
                        {fieldErrors.max_booking_days && (
                          <FieldError>{fieldErrors.max_booking_days}</FieldError>
                        )}
                      </Field>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field data-invalid={Boolean(fieldErrors.refund_notice_hours)}>
                        <FieldLabel htmlFor="ps-refund-notice">Mốc hủy hoàn buổi (giờ)</FieldLabel>
                        <TextInput
                          id="ps-refund-notice"
                          inputMode="numeric"
                          value={form.refund_notice_hours}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev ? { ...prev, refund_notice_hours: e.target.value } : prev,
                            )
                          }
                        />
                        <FieldDescription>
                          Hủy trước số giờ này được hoàn lại buổi học.
                        </FieldDescription>
                        {fieldErrors.refund_notice_hours && (
                          <FieldError>{fieldErrors.refund_notice_hours}</FieldError>
                        )}
                      </Field>

                      <Field data-invalid={Boolean(fieldErrors.reschedule_notice_hours)}>
                        <FieldLabel htmlFor="ps-reschedule-notice">Mốc đổi lịch (giờ)</FieldLabel>
                        <TextInput
                          id="ps-reschedule-notice"
                          inputMode="numeric"
                          value={form.reschedule_notice_hours}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev ? { ...prev, reschedule_notice_hours: e.target.value } : prev,
                            )
                          }
                        />
                        <FieldDescription>
                          Học viên chỉ được đổi lịch trước giờ học tối thiểu số giờ này.
                        </FieldDescription>
                        {fieldErrors.reschedule_notice_hours && (
                          <FieldError>{fieldErrors.reschedule_notice_hours}</FieldError>
                        )}
                      </Field>
                    </div>

                    <Field data-invalid={Boolean(fieldErrors.max_student_reschedules)}>
                      <FieldLabel htmlFor="ps-max-reschedules">
                        Số lần đổi lịch tối đa của học viên
                      </FieldLabel>
                      <TextInput
                        id="ps-max-reschedules"
                        inputMode="numeric"
                        value={form.max_student_reschedules}
                        onChange={(e) =>
                          setForm((prev) =>
                            prev ? { ...prev, max_student_reschedules: e.target.value } : prev,
                          )
                        }
                      />
                      {fieldErrors.max_student_reschedules && (
                        <FieldError>{fieldErrors.max_student_reschedules}</FieldError>
                      )}
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>

              <Card className="gap-0 overflow-hidden py-0">
                <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 py-4">
                  <div className="flex flex-col gap-1">
                    <CardTitle className="text-base">Điểm danh &amp; cảnh báo quá hạn</CardTitle>
                    <CardDescription>
                      Kiểm soát thời gian ân hạn vắng mặt và tự động nhắc nhở chốt buổi.
                    </CardDescription>
                  </div>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <IconAdjustments className="size-4" aria-hidden="true" />
                  </span>
                </CardHeader>
                <CardContent className="p-4">
                  <FieldGroup className="gap-4">
                    <Field data-invalid={Boolean(fieldErrors.noshow_grace_minutes)}>
                      <FieldLabel htmlFor="ps-noshow-grace">
                        Thời gian ân hạn vắng mặt (phút)
                      </FieldLabel>
                      <TextInput
                        id="ps-noshow-grace"
                        inputMode="numeric"
                        value={form.noshow_grace_minutes}
                        onChange={(e) =>
                          setForm((prev) =>
                            prev ? { ...prev, noshow_grace_minutes: e.target.value } : prev,
                          )
                        }
                      />
                      <FieldDescription>
                        Số phút sau giờ bắt đầu trước khi cho phép đánh dấu vắng mặt.
                      </FieldDescription>
                      {fieldErrors.noshow_grace_minutes && (
                        <FieldError>{fieldErrors.noshow_grace_minutes}</FieldError>
                      )}
                    </Field>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field data-invalid={Boolean(fieldErrors.overdue_reminder_hours)}>
                        <FieldLabel htmlFor="ps-overdue-remind">
                          Nhắc giáo viên sau (giờ)
                        </FieldLabel>
                        <TextInput
                          id="ps-overdue-remind"
                          inputMode="numeric"
                          value={form.overdue_reminder_hours}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev ? { ...prev, overdue_reminder_hours: e.target.value } : prev,
                            )
                          }
                        />
                        {fieldErrors.overdue_reminder_hours && (
                          <FieldError>{fieldErrors.overdue_reminder_hours}</FieldError>
                        )}
                      </Field>

                      <Field data-invalid={Boolean(fieldErrors.overdue_escalation_hours)}>
                        <FieldLabel htmlFor="ps-overdue-escalate">
                          Báo quản trị sau (giờ)
                        </FieldLabel>
                        <TextInput
                          id="ps-overdue-escalate"
                          inputMode="numeric"
                          value={form.overdue_escalation_hours}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev ? { ...prev, overdue_escalation_hours: e.target.value } : prev,
                            )
                          }
                        />
                        {fieldErrors.overdue_escalation_hours && (
                          <FieldError>{fieldErrors.overdue_escalation_hours}</FieldError>
                        )}
                      </Field>
                    </div>
                  </FieldGroup>
                </CardContent>
              </Card>

              <Card className="gap-0 overflow-hidden py-0">
                <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 py-4">
                  <div className="flex flex-col gap-1">
                    <CardTitle className="text-base">Tên miền phòng học cho phép</CardTitle>
                    <CardDescription>
                      Whitelist hostname hợp lệ khi giáo viên hoặc admin gắn link phòng học.
                    </CardDescription>
                  </div>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <IconVideo className="size-4" aria-hidden="true" />
                  </span>
                </CardHeader>
                <CardContent className="p-4">
                  <Field data-invalid={Boolean(fieldErrors.allowed_meeting_hosts)}>
                    <FieldLabel htmlFor="ps-meeting-hosts">
                      Danh sách tên miền (mỗi dòng hoặc cách nhau dấu phẩy)
                    </FieldLabel>
                    <Textarea
                      id="ps-meeting-hosts"
                      rows={4}
                      value={form.allowed_meeting_hosts}
                      onChange={(e) =>
                        setForm((prev) =>
                          prev ? { ...prev, allowed_meeting_hosts: e.target.value } : prev,
                        )
                      }
                      placeholder={'meet.google.com\nzoom.us'}
                    />
                    {fieldErrors.allowed_meeting_hosts && (
                      <FieldError>{fieldErrors.allowed_meeting_hosts}</FieldError>
                    )}
                  </Field>
                </CardContent>
              </Card>

              <Card className="gap-0 overflow-hidden py-0">
                <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 py-4">
                  <div className="flex flex-col gap-1">
                    <CardTitle className="text-base">Tài khoản nhận VietQR</CardTitle>
                    <CardDescription>
                      Để trống nếu muốn sử dụng cấu hình mặc định từ biến môi trường hệ thống.
                    </CardDescription>
                  </div>
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <IconBuildingBank className="size-4" aria-hidden="true" />
                  </span>
                </CardHeader>
                <CardContent className="p-4">
                  <FieldGroup className="gap-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field data-invalid={Boolean(fieldErrors.bank_bin)}>
                        <FieldLabel htmlFor="ps-bank-bin">Mã BIN ngân hàng (6 số)</FieldLabel>
                        <TextInput
                          id="ps-bank-bin"
                          placeholder="970422"
                          value={form.bank_bin}
                          onChange={(e) =>
                            setForm((prev) => (prev ? { ...prev, bank_bin: e.target.value } : prev))
                          }
                        />
                        {fieldErrors.bank_bin && <FieldError>{fieldErrors.bank_bin}</FieldError>}
                      </Field>

                      <Field data-invalid={Boolean(fieldErrors.bank_account)}>
                        <FieldLabel htmlFor="ps-bank-account">Số tài khoản</FieldLabel>
                        <TextInput
                          id="ps-bank-account"
                          placeholder="0000123456789"
                          value={form.bank_account}
                          onChange={(e) =>
                            setForm((prev) =>
                              prev ? { ...prev, bank_account: e.target.value } : prev,
                            )
                          }
                        />
                        {fieldErrors.bank_account && (
                          <FieldError>{fieldErrors.bank_account}</FieldError>
                        )}
                      </Field>
                    </div>

                    <Field data-invalid={Boolean(fieldErrors.bank_account_name)}>
                      <FieldLabel htmlFor="ps-bank-holder">Tên chủ tài khoản</FieldLabel>
                      <TextInput
                        id="ps-bank-holder"
                        placeholder="FLUENTDUO EDUCATION"
                        value={form.bank_account_name}
                        onChange={(e) =>
                          setForm((prev) =>
                            prev ? { ...prev, bank_account_name: e.target.value } : prev,
                          )
                        }
                      />
                      {fieldErrors.bank_account_name && (
                        <FieldError>{fieldErrors.bank_account_name}</FieldError>
                      )}
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            </fieldset>
          </form>
        </>
      )}
    </div>
  );
}
