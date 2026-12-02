import { useEffect, useState, type FormEvent } from 'react';
import { request, useAction, useLoad } from '../api';
import type { Input, Output } from '../api';
import { formatVnd } from '../billing-types';
import { errorCode, errorMessage } from '../copy';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Textarea } from '@/admin/ui/textarea';
import { LoadState } from '../ui';

type AdminTeacherProfile = Output<'/api/v1/admin/teachers/{id}/profile'>;
type PatchBody = Input<'/api/v1/admin/teachers/{id}/profile', 'patch'>;
type ApprovalBody = Input<'/api/v1/admin/teachers/{id}/profile-approval'>;

export function AdminTeacherProfileSection({
  teacherId,
  canManage,
  canApproveProfile = canManage,
}: {
  teacherId: string;
  canManage: boolean;
  canApproveProfile?: boolean;
}) {
  const { result, reload } = useLoad(`admin-teacher-profile:${teacherId}`, (signal) =>
    request<AdminTeacherProfile>(`/admin/teachers/${teacherId}/profile`, { signal }),
  );
  const [saved, setSaved] = useState<AdminTeacherProfile>();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [reviewReason, setReviewReason] = useState('');
  const action = useAction();
  const reviewAction = useAction();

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

  async function handleReview(decision: 'approve' | 'reject') {
    if (!current) return;
    setNotice('');
    await reviewAction.run(
      async () => {
        const body: ApprovalBody = {
          decision,
          version: current.version,
          ...(reviewReason.trim() ? { reason: reviewReason.trim() } : {}),
        };
        const updated = await request<AdminTeacherProfile>(
          `/admin/teachers/${teacherId}/profile-approval`,
          { method: 'POST', body },
        );
        setSaved(updated);
        setReviewReason('');
        setNotice(
          decision === 'approve'
            ? 'Đã phê duyệt hồ sơ công khai của giảng viên.'
            : 'Đã từ chối yêu cầu cập nhật hồ sơ công khai.',
        );
      },
      (err) => {
        if (errorCode(err) === 'VERSION_CONFLICT') reload();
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
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-foreground">Hồ sơ chuyên môn &amp; thù lao</h4>
          {current && (
            <Badge
              variant={
                current.profile_review_status === 'pending_review'
                  ? 'secondary'
                  : current.profile_review_status === 'rejected'
                    ? 'destructive'
                    : 'outline'
              }
            >
              {current.profile_review_status === 'pending_review'
                ? 'Chờ duyệt hồ sơ'
                : current.profile_review_status === 'rejected'
                  ? 'Từ chối gần nhất'
                  : current.is_listed_publicly
                    ? 'Công khai'
                    : 'Nội bộ'}
            </Badge>
          )}
        </div>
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

      {current &&
        current.profile_review_status === 'pending_review' &&
        current.pending_profile_json && (
          <div className="flex flex-col gap-2.5 rounded-md border border-amber-300/70 bg-amber-50/70 p-3 text-xs dark:border-amber-500/30 dark:bg-amber-500/10">
            <div className="font-semibold text-foreground">
              Thay đổi hồ sơ công khai đang chờ duyệt
            </div>
            <dl className="grid gap-1 text-foreground">
              {current.pending_profile_json.headline !== undefined && (
                <div>
                  <span className="text-muted-foreground">Tiêu đề: </span>
                  {current.pending_profile_json.headline || '—'}
                </div>
              )}
              {current.pending_profile_json.specialties !== undefined && (
                <div>
                  <span className="text-muted-foreground">Chuyên môn: </span>
                  {current.pending_profile_json.specialties || '—'}
                </div>
              )}
              {current.pending_profile_json.experience_years !== undefined && (
                <div>
                  <span className="text-muted-foreground">Kinh nghiệm: </span>
                  {current.pending_profile_json.experience_years} năm
                </div>
              )}
              {current.pending_profile_json.languages !== undefined && (
                <div>
                  <span className="text-muted-foreground">Ngôn ngữ: </span>
                  {current.pending_profile_json.languages.join(', ')}
                </div>
              )}
              {current.pending_profile_json.bio !== undefined && (
                <div className="whitespace-pre-wrap">
                  <span className="text-muted-foreground">Giới thiệu: </span>
                  {current.pending_profile_json.bio || '—'}
                </div>
              )}
              {current.pending_profile_json.is_listed_publicly !== undefined && (
                <div>
                  <span className="text-muted-foreground">Hiển thị công khai: </span>
                  {current.pending_profile_json.is_listed_publicly ? 'Có' : 'Không'}
                </div>
              )}
            </dl>
            {canApproveProfile && (
              <div className="flex flex-col gap-2 pt-1">
                <Textarea
                  id="teacher-review-reason"
                  rows={2}
                  maxLength={1000}
                  placeholder="Ghi chú duyệt hoặc lý do từ chối (tùy chọn)"
                  value={reviewReason}
                  disabled={reviewAction.busy}
                  onChange={(e) => setReviewReason(e.target.value)}
                />
                {reviewAction.error && <FieldError>{reviewAction.error}</FieldError>}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="xs"
                    disabled={reviewAction.busy}
                    onClick={() => void handleReview('approve')}
                  >
                    Phê duyệt hồ sơ
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={reviewAction.busy}
                    onClick={() => void handleReview('reject')}
                  >
                    Từ chối hồ sơ
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

      {!current ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !editing ? (
        <dl className="divide-y divide-border text-xs">
          {current.avatar_r2_key && (
            <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr] sm:items-center">
              <dt className="text-muted-foreground">Ảnh đại diện</dt>
              <dd>
                <img
                  src={`/api/v1/admin/teachers/${teacherId}/avatar?v=${current.version}`}
                  alt={current.display_name}
                  className="size-12 rounded-full object-cover"
                />
              </dd>
            </div>
          )}
          {current.headline && (
            <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
              <dt className="text-muted-foreground">Tiêu đề</dt>
              <dd className="font-medium text-foreground">{current.headline}</dd>
            </div>
          )}
          <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
            <dt className="text-muted-foreground">Chuyên môn</dt>
            <dd className="text-foreground">{current.specialties || 'Chưa cập nhật'}</dd>
          </div>
          <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
            <dt className="text-muted-foreground">Kinh nghiệm</dt>
            <dd className="tabular-nums text-foreground">{current.experience_years} năm</dd>
          </div>
          <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
            <dt className="text-muted-foreground">Ngôn ngữ</dt>
            <dd className="text-foreground">
              {(Array.isArray(current.languages) ? current.languages : ['vi', 'en']).join(', ')}
            </dd>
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
          {current.intro_video_url && (
            <div className="grid gap-1 py-2 sm:grid-cols-[130px_1fr]">
              <dt className="text-muted-foreground">Video giới thiệu</dt>
              <dd className="break-all text-foreground">{current.intro_video_url}</dd>
            </div>
          )}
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
