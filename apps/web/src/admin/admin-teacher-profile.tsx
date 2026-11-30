import { useEffect, useState, type FormEvent } from 'react';
import { request, useAction, useLoad } from '../api';
import type { Input, Output } from '../api';
import { formatVnd } from '../billing-types';
import { errorCode, errorMessage } from '../copy';
import { Button } from '@/admin/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Textarea } from '@/admin/ui/textarea';
import { LoadState } from '../ui';

type AdminTeacherProfile = Output<'/api/v1/admin/teachers/{id}/profile'>;
type PatchBody = Input<'/api/v1/admin/teachers/{id}/profile', 'patch'>;

export function AdminTeacherProfileSection({
  teacherId,
  canManage,
}: {
  teacherId: string;
  canManage: boolean;
}) {
  const { result, reload } = useLoad(`admin-teacher-profile:${teacherId}`, (signal) =>
    request<AdminTeacherProfile>(`/admin/teachers/${teacherId}/profile`, { signal }),
  );
  const [saved, setSaved] = useState<AdminTeacherProfile>();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [fieldError, setFieldError] = useState('');
  const action = useAction();

  const current =
    saved?.user_id === teacherId ? saved : result.state === 'ready' ? result.data : undefined;

  const [bio, setBio] = useState('');
  const [specialties, setSpecialties] = useState('');
  const [experienceYears, setExperienceYears] = useState('0');
  const [profileUrl, setProfileUrl] = useState('');
  const [hourlyRate, setHourlyRate] = useState('');

  useEffect(() => {
    if (!current || editing) return;
    setBio(current.bio);
    setSpecialties(current.specialties);
    setExperienceYears(String(current.experience_years));
    setProfileUrl(current.profile_url ?? '');
    setHourlyRate(current.hourly_rate_vnd === null ? '' : String(current.hourly_rate_vnd));
  }, [current, editing]);

  function openEdit() {
    if (!current) return;
    setBio(current.bio);
    setSpecialties(current.specialties);
    setExperienceYears(String(current.experience_years));
    setProfileUrl(current.profile_url ?? '');
    setHourlyRate(current.hourly_rate_vnd === null ? '' : String(current.hourly_rate_vnd));
    setFieldError('');
    setNotice('');
    action.clearError();
    setEditing(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) return;
    const years = Number(experienceYears);
    if (!Number.isInteger(years) || years < 0 || years > 60) {
      setFieldError('Số năm kinh nghiệm phải nằm trong khoảng 0 đến 60.');
      return;
    }
    const trimmedUrl = profileUrl.trim();
    if (trimmedUrl && !trimmedUrl.startsWith('https://')) {
      setFieldError('Liên kết hồ sơ chuyên môn phải bắt đầu bằng https://');
      return;
    }
    const trimmedRate = hourlyRate.trim();
    let nextRate: number | null = null;
    if (trimmedRate !== '') {
      const parsed = Number(trimmedRate);
      if (!Number.isInteger(parsed) || parsed < 0) {
        setFieldError('Đơn giá giờ dạy phải là số nguyên không âm.');
        return;
      }
      nextRate = parsed;
    }
    const body: PatchBody = {
      version: current.version,
      bio: bio.trim(),
      specialties: specialties.trim(),
      experience_years: years,
      profile_url: trimmedUrl ? trimmedUrl : null,
      hourly_rate_vnd: nextRate,
    };
    setFieldError('');
    await action.run(
      async () => {
        const updated = await request<AdminTeacherProfile>(`/admin/teachers/${teacherId}/profile`, {
          method: 'PATCH',
          body,
        });
        setSaved(updated);
        setEditing(false);
        setNotice('Đã cập nhật hồ sơ giảng viên và đơn giá giảng dạy.');
      },
      (err) => {
        if (errorCode(err) === 'VERSION_CONFLICT') {
          reload();
          setEditing(false);
        }
        return errorMessage(err);
      },
    );
  }

  return (
    <section
      aria-label="Hồ sơ chuyên môn và thù lao giảng viên"
      className="flex flex-col gap-3 rounded-lg border border-border p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-foreground">Hồ sơ chuyên môn &amp; thù lao</h4>
        {canManage && current && !editing && (
          <Button type="button" variant="outline" size="xs" onClick={openEdit}>
            Cập nhật chuyên môn &amp; đơn giá
          </Button>
        )}
      </div>

      {notice && (
        <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
          {notice}
        </p>
      )}

      {!current ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !editing ? (
        <dl className="divide-y divide-border text-xs">
          <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
            <dt className="text-muted-foreground">Chuyên môn</dt>
            <dd className="text-foreground">{current.specialties || 'Chưa cập nhật'}</dd>
          </div>
          <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
            <dt className="text-muted-foreground">Kinh nghiệm</dt>
            <dd className="tabular-nums text-foreground">{current.experience_years} năm</dd>
          </div>
          <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
            <dt className="text-muted-foreground">Đơn giá / giờ</dt>
            <dd className="font-medium tabular-nums text-foreground">
              {current.hourly_rate_vnd !== null
                ? formatVnd(current.hourly_rate_vnd)
                : 'Chưa cấu hình'}
            </dd>
          </div>
          <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
            <dt className="text-muted-foreground">Giới thiệu</dt>
            <dd className="whitespace-pre-wrap text-foreground">{current.bio || 'Chưa có'}</dd>
          </div>
          {current.profile_url && (
            <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
              <dt className="text-muted-foreground">Liên kết hồ sơ</dt>
              <dd className="break-all text-foreground">{current.profile_url}</dd>
            </div>
          )}
        </dl>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)}>
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="teacher-specialties">Chuyên môn</FieldLabel>
              <TextInput
                id="teacher-specialties"
                maxLength={500}
                value={specialties}
                onChange={(e) => setSpecialties(e.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="teacher-experience-years">Số năm kinh nghiệm</FieldLabel>
                <TextInput
                  id="teacher-experience-years"
                  type="number"
                  min={0}
                  max={60}
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="teacher-hourly-rate">Đơn giá giờ dạy (VND)</FieldLabel>
                <TextInput
                  id="teacher-hourly-rate"
                  type="number"
                  min={0}
                  step={1000}
                  placeholder="Để trống nếu chưa chốt"
                  value={hourlyRate}
                  onChange={(e) => setHourlyRate(e.target.value)}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="teacher-profile-url">Liên kết hồ sơ HTTPS</FieldLabel>
              <TextInput
                id="teacher-profile-url"
                type="url"
                maxLength={2048}
                placeholder="https://..."
                value={profileUrl}
                onChange={(e) => setProfileUrl(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="teacher-bio">Giới thiệu chuyên môn</FieldLabel>
              <Textarea
                id="teacher-bio"
                rows={3}
                maxLength={2000}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </Field>
            {(fieldError || action.error) && <FieldError>{fieldError || action.error}</FieldError>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={action.busy}
                onClick={() => setEditing(false)}
              >
                Hủy
              </Button>
              <Button type="submit" size="xs" disabled={action.busy}>
                {action.busy ? 'Đang lưu…' : 'Lưu hồ sơ giảng viên'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      )}
    </section>
  );
}
