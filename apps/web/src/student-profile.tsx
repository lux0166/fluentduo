import { useEffect, useRef, useState } from 'react';
import { IconEdit } from '@tabler/icons-react';
import { Link } from 'react-router';
import { cacheStudentProfile, request, timeoutSignal, useLoad } from './api';
import type { Input, Output } from './api';
import { errorMessage } from './copy';
import { listSupportedTimezones, setUserTimezone, timezoneDisplayLabel } from './dates';
import {
  extractFrameworkProfile,
  extractFrameworkRoadmap,
  loadStudentPceRoadmap,
  type PceRoadmapResponse,
} from './pce/pce-data';
import { focusField, serverFields } from './setup-forms';
import { RecordComparison, useRecordEdit } from './record-edit';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { InfoTip } from './components/ui/info-tip';
import { Input as TextInput } from './components/ui/input';
import { Textarea } from './components/ui/textarea';
import { cn } from './lib/utils';
import {
  Field,
  keepFocusedControlVisible,
  LoadState,
  Modal,
  Notice,
  useFormFocusVisibility,
} from './ui';

export const DAILY_STUDY_MINUTES_OPTIONS = [15, 30, 45, 60, 90, 120] as const;
export type DailyStudyMinutesValue = (typeof DAILY_STUDY_MINUTES_OPTIONS)[number];

export const STUDY_PURPOSE_OPTIONS = [
  'Giao tiếp hằng ngày',
  'Công việc',
  'Luyện thi IELTS/TOEIC',
  'Học thuật',
  'Du lịch',
  'Thăng tiến',
] as const;

const STUDY_PURPOSE_FALLBACK_LABELS: Readonly<Record<string, string>> = {
  daily_communication: 'Giao tiếp hằng ngày',
  work: 'Công việc',
  exam_prep: 'Luyện thi IELTS/TOEIC',
  academic: 'Học thuật',
  travel: 'Du lịch',
  career: 'Thăng tiến',
};

export function formatStudyPurposeLabel(value: string): string {
  return STUDY_PURPOSE_FALLBACK_LABELS[value] ?? value;
}

export function isValidDailyStudyMinutes(value: number): value is DailyStudyMinutesValue {
  return (DAILY_STUDY_MINUTES_OPTIONS as readonly number[]).includes(value);
}

export type StudentProfileRecord = Output<'/api/v1/students/{id}'>;
type Body = Input<'/api/v1/students/{id}', 'patch'>;
const messages = {
  display_name: 'Tên hiển thị cần từ 1 đến 120 ký tự.',
  contact: 'Thông tin liên hệ không được dài quá 300 ký tự.',
  target_description: 'Mục tiêu học không được dài quá 2.000 ký tự.',
  weekly_study_goal_days: 'Chọn mục tiêu từ 1 đến 7 ngày mỗi tuần.',
  daily_study_minutes: 'Chọn mục tiêu 15, 30, 45, 60, 90 hoặc 120 phút mỗi ngày.',
  study_purposes: 'Mục đích học không hợp lệ.',
};

const CEFR_OPTIONS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
const SKILL_OPTIONS = [
  { id: 'speaking', label: 'Nói' },
  { id: 'listening', label: 'Nghe' },
  { id: 'reading', label: 'Đọc' },
  { id: 'writing', label: 'Viết' },
  { id: 'vocabulary', label: 'Từ vựng' },
] as const;

type CefrValue = (typeof CEFR_OPTIONS)[number];
type SkillValue = (typeof SKILL_OPTIONS)[number]['id'];

function skillLabel(skill: string): string {
  return SKILL_OPTIONS.find((item) => item.id === skill)?.label ?? skill;
}

const VALID_CEFR_SET = new Set<string>(CEFR_OPTIONS);
const VALID_SKILL_SET = new Set<string>(SKILL_OPTIONS.map((item) => item.id));

export function mergeStudentProfileWithRoadmap(
  profile: StudentProfileRecord,
  roadmap: PceRoadmapResponse | null | undefined,
): StudentProfileRecord {
  const framework = roadmap?.framework;
  if (!framework || profile.version !== 1) return profile;
  const plan = extractFrameworkRoadmap(framework);
  const gapProfile = extractFrameworkProfile(framework);

  const fallbackTarget = plan?.title?.trim() || plan?.summary?.trim() || '';
  const targetDescription = profile.target_description.trim()
    ? profile.target_description
    : fallbackTarget;

  const cefrTarget =
    profile.cefr_target ??
    (VALID_CEFR_SET.has(framework.target_cefr) ? (framework.target_cefr as CefrValue) : null);

  const rawFocusSkills = gapProfile?.goal_synthesis?.focus_skills ?? [];
  const fallbackSkills = rawFocusSkills.filter((sk): sk is SkillValue => VALID_SKILL_SET.has(sk));
  const preferredSkills: SkillValue[] =
    profile.preferred_skills && profile.preferred_skills.length > 0
      ? profile.preferred_skills
      : fallbackSkills;

  const hasExistingWeeklyGoalDays =
    typeof profile.weekly_study_goal_days === 'number' &&
    Number.isInteger(profile.weekly_study_goal_days) &&
    profile.weekly_study_goal_days >= 1 &&
    profile.weekly_study_goal_days <= 7;
  const roadmapDays =
    gapProfile?.goal_synthesis?.weekly_days ?? plan?.weekly_cadence?.sessions_per_week;
  const weeklyGoalDays = hasExistingWeeklyGoalDays
    ? profile.weekly_study_goal_days
    : typeof roadmapDays === 'number' &&
        Number.isInteger(roadmapDays) &&
        roadmapDays >= 1 &&
        roadmapDays <= 7
      ? roadmapDays
      : profile.weekly_study_goal_days;

  return {
    ...profile,
    target_description: targetDescription,
    cefr_target: cefrTarget,
    preferred_skills: preferredSkills,
    weekly_study_goal_days: weeklyGoalDays,
  };
}

export function StudentProfileDetails({
  profile,
  showContact,
}: {
  profile: StudentProfileRecord;
  showContact: boolean;
}) {
  const goalDays = profile.weekly_study_goal_days ?? 4;
  const dailyMinutes =
    typeof profile.daily_study_minutes === 'number' &&
    isValidDailyStudyMinutes(profile.daily_study_minutes)
      ? profile.daily_study_minutes
      : 30;
  const studyPurposes = profile.study_purposes ?? [];
  const eveningReminderEnabled = Boolean(profile.evening_reminder_enabled);
  const preferredSkills = profile.preferred_skills ?? [];
  return (
    <dl className="detail-list divide-y divide-border text-sm">
      {showContact && (
        <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
          <dt className="text-muted-foreground">Thông tin liên hệ</dt>
          <dd className="whitespace-pre-wrap font-medium text-foreground">
            {profile.contact || 'Chưa có thông tin liên hệ.'}
          </dd>
        </div>
      )}
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Mục tiêu học</dt>
        <dd className="whitespace-pre-wrap font-medium text-foreground">
          {profile.target_description || 'Chưa ghi mục tiêu học.'}
        </dd>
      </div>
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Trình độ CEFR mục tiêu</dt>
        <dd className="font-medium text-foreground">{profile.cefr_target ?? 'Chưa chọn'}</dd>
      </div>
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Hạn hoàn thành</dt>
        <dd className="font-medium text-foreground tabular-nums">
          {profile.target_deadline ?? 'Chưa đặt hạn'}
        </dd>
      </div>
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Kỹ năng ưu tiên</dt>
        <dd className="font-medium text-foreground">
          {preferredSkills.length > 0 ? preferredSkills.map(skillLabel).join(', ') : 'Chưa chọn'}
        </dd>
      </div>
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Mục đích học</dt>
        <dd className="font-medium text-foreground" data-testid="student-profile-study-purposes">
          {studyPurposes.length > 0
            ? studyPurposes.map(formatStudyPurposeLabel).join(', ')
            : 'Chưa chọn'}
        </dd>
      </div>
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Múi giờ cá nhân</dt>
        <dd className="font-medium text-foreground tabular-nums">
          {timezoneDisplayLabel(profile.timezone)}
        </dd>
      </div>
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Mục tiêu mỗi ngày</dt>
        <dd
          className="font-medium text-foreground tabular-nums"
          data-testid="student-profile-daily-minutes"
        >
          {dailyMinutes} phút/ngày
        </dd>
      </div>
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Mục tiêu mỗi tuần</dt>
        <dd className="font-medium text-foreground tabular-nums">{goalDays} ngày/tuần</dd>
      </div>
      <div className="grid grid-cols-1 gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[176px_1fr]">
        <dt className="text-muted-foreground">Nhắc học buổi tối (~19h)</dt>
        <dd className="font-medium text-foreground" data-testid="student-profile-evening-reminder">
          {eveningReminderEnabled ? 'Đang bật (gửi lúc 19h nếu trong ngày chưa học)' : 'Đang tắt'}
        </dd>
      </div>
    </dl>
  );
}

export function StudentProfile({
  studentId,
  hidePasswordAction = false,
}: {
  studentId: string;
  hidePasswordAction?: boolean;
}) {
  const { result, reload } = useLoad(studentId, async (signal) => {
    const [row, roadmap] = await Promise.all([
      request<StudentProfileRecord>('/students/' + studentId, { signal }),
      loadStudentPceRoadmap(signal).catch(() => null),
    ]);
    cacheStudentProfile(row);
    setUserTimezone(row.timezone);
    return { row, roadmap };
  });
  const [saved, setSaved] = useState<StudentProfileRecord>();
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (returnFocus.current && result.state !== 'loading') {
      title.current?.focus();
      if (title.current) keepFocusedControlVisible(title.current);
      returnFocus.current = false;
    }
  }, [result.state]);
  const rawProfile =
    saved?.user_id === studentId ? saved : result.state === 'ready' ? result.data.row : undefined;
  const pceRoadmap = result.state === 'ready' ? result.data.roadmap : null;
  const profile = rawProfile ? mergeStudentProfileWithRoadmap(rawProfile, pceRoadmap) : undefined;

  return (
    <section className="student-profile mt-5" aria-labelledby="student-profile-title">
      <Card>
        <CardHeader className="items-center">
          <div className="flex items-center gap-1.5">
            <div>
              <CardTitle id="student-profile-title" ref={title} tabIndex={-1}>
                Thông tin học viên
              </CardTitle>
              {profile && (
                <p className="mt-0.5 text-xs text-muted-foreground">{profile.display_name}</p>
              )}
            </div>
            <InfoTip label="Quyền xem thông tin học viên">
              Thông tin liên hệ dành cho học viên và quản trị. Giáo viên xem được mục tiêu học.
            </InfoTip>
          </div>
          <CardAction className="flex flex-wrap items-center gap-2">
            {!hidePasswordAction && (
              <Button variant="outline" size="sm" asChild>
                <Link to="/doi-mat-khau" state={{ returnTo: '/student/ho-so' }}>
                  Đổi mật khẩu
                </Link>
              </Button>
            )}
            {profile && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setMessage('');
                  setEditing(true);
                }}
              >
                <IconEdit data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                Sửa thông tin học viên
              </Button>
            )}
          </CardAction>
        </CardHeader>
        <CardContent>
          {message && <Notice>{message}</Notice>}
          {profile ? (
            <StudentProfileDetails profile={profile} showContact />
          ) : (
            <LoadState
              {...(result.state === 'error' && {
                message: result.message,
                retry: () => {
                  returnFocus.current = true;
                  reload();
                },
              })}
            />
          )}
        </CardContent>
        {editing && profile && rawProfile && (
          <ProfileEdit
            profile={rawProfile}
            initialProfile={profile}
            current={setSaved}
            close={() => setEditing(false)}
            saved={(row) => {
              setSaved(row);
              setEditing(false);
              setMessage('Đã cập nhật thông tin học viên. Lộ trình đã công bố giữ nguyên.');
            }}
          />
        )}
      </Card>
    </section>
  );
}

function ProfileEdit({
  profile,
  initialProfile,
  current,
  close,
  saved,
}: {
  profile: StudentProfileRecord;
  initialProfile?: StudentProfileRecord;
  current: (row: StudentProfileRecord) => void;
  close: () => void;
  saved: (row: StudentProfileRecord) => void;
}) {
  const prefill = initialProfile ?? profile;
  const [baseline, setBaseline] = useState(profile);
  const [values, setValues] = useState({
    display_name: prefill.display_name,
    contact: prefill.contact ?? '',
    target_description: prefill.target_description,
    weekly_study_goal_days: prefill.weekly_study_goal_days ?? 4,
    daily_study_minutes: (typeof prefill.daily_study_minutes === 'number' &&
    isValidDailyStudyMinutes(prefill.daily_study_minutes)
      ? prefill.daily_study_minutes
      : 30) as DailyStudyMinutesValue,
    study_purposes: [...(prefill.study_purposes ?? [])],
    evening_reminder_enabled: Boolean(prefill.evening_reminder_enabled),
    cefr_target: (prefill.cefr_target ?? '') as CefrValue | '',
    target_deadline: prefill.target_deadline ?? '',
    preferred_skills: (prefill.preferred_skills ?? []) as SkillValue[],
    timezone: prefill.timezone,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const visibility = useFormFocusVisibility();
  const edit = useRecordEdit<StudentProfileRecord, Body>({
    read: async () => {
      const row = await request<StudentProfileRecord>('/students/' + profile.user_id, {
        signal: timeoutSignal(),
      });
      cacheStudentProfile(row);
      return row;
    },
    write: async (body) => {
      const row = await request<StudentProfileRecord>('/students/' + profile.user_id, {
        method: 'PATCH',
        body,
      });
      cacheStudentProfile(row);
      setUserTimezone(row.timezone);
      return row;
    },
    matches: (row, body) =>
      (body.display_name === undefined || row.display_name === body.display_name) &&
      (!Object.hasOwn(body, 'contact') || row.contact === body.contact) &&
      (body.target_description === undefined ||
        row.target_description === body.target_description) &&
      (body.weekly_study_goal_days === undefined ||
        (row.weekly_study_goal_days ?? 4) === body.weekly_study_goal_days) &&
      (body.daily_study_minutes === undefined ||
        (row.daily_study_minutes ?? 30) === body.daily_study_minutes) &&
      (body.study_purposes === undefined ||
        JSON.stringify([...(row.study_purposes ?? [])].sort()) ===
          JSON.stringify([...body.study_purposes].sort())) &&
      (body.evening_reminder_enabled === undefined ||
        Boolean(row.evening_reminder_enabled) === body.evening_reminder_enabled) &&
      (!Object.hasOwn(body, 'cefr_target') || (row.cefr_target ?? null) === body.cefr_target) &&
      (!Object.hasOwn(body, 'target_deadline') ||
        (row.target_deadline ?? null) === body.target_deadline) &&
      (body.preferred_skills === undefined ||
        JSON.stringify(row.preferred_skills ?? []) === JSON.stringify(body.preferred_skills)) &&
      (body.timezone === undefined || row.timezone === body.timezone),
    saved,
    current,
  });
  const locked = edit.busy || edit.mode !== 'ready';
  useEffect(() => {
    if (edit.busy) return;
    if (Object.keys(errors).length) focusField('profile-', errors);
    else if (edit.mode !== 'ready')
      form.current
        ?.querySelector<HTMLButtonElement>('.record-comparison button:not(:disabled)')
        ?.focus();
  }, [edit.busy, edit.mode, errors]);
  function choose(load: boolean) {
    if (!edit.latest || !edit.canChoose) return;
    setBaseline(edit.latest);
    if (load)
      setValues({
        display_name: edit.latest.display_name,
        contact: edit.latest.contact ?? '',
        target_description: edit.latest.target_description,
        weekly_study_goal_days: edit.latest.weekly_study_goal_days ?? 4,
        daily_study_minutes: (typeof edit.latest.daily_study_minutes === 'number' &&
        isValidDailyStudyMinutes(edit.latest.daily_study_minutes)
          ? edit.latest.daily_study_minutes
          : 30) as DailyStudyMinutesValue,
        study_purposes: [...(edit.latest.study_purposes ?? [])],
        evening_reminder_enabled: Boolean(edit.latest.evening_reminder_enabled),
        cefr_target: (edit.latest.cefr_target ?? '') as CefrValue | '',
        target_deadline: edit.latest.target_deadline ?? '',
        preferred_skills: (edit.latest.preferred_skills ?? []) as SkillValue[],
        timezone: edit.latest.timezone,
      });
    setErrors({});
    edit.resolve();
    setChoice(
      load
        ? 'Đang dùng thông tin đã lưu.'
        : 'Đã giữ nội dung đang nhập. Chọn Lưu thông tin học viên để gửi lại.',
    );
    requestAnimationFrame(() => {
      const input = document.getElementById('profile-contact');
      input?.focus();
      if (input) keepFocusedControlVisible(input);
    });
  }
  return (
    <Modal
      title="Sửa thông tin học viên"
      initialFocusId="profile-contact"
      busy={edit.busy}
      close={close}
    >
      <form
        ref={form}
        className="record-modal-form grid gap-4"
        noValidate
        {...visibility}
        onSubmit={(event) => {
          event.preventDefault();
          if (locked) return;
          const displayName = values.display_name.trim(),
            contact = values.contact.trim() || null,
            target = values.target_description.trim();
          const baseGoalDays = baseline.weekly_study_goal_days ?? 4;
          const baseDailyMinutes = baseline.daily_study_minutes ?? 30;
          const basePurposes = baseline.study_purposes ?? [];
          const purposesChanged =
            JSON.stringify([...values.study_purposes].sort()) !==
            JSON.stringify([...basePurposes].sort());
          const baseEveningReminder = Boolean(baseline.evening_reminder_enabled);
          const nextCefr = values.cefr_target || null;
          const nextDeadline = values.target_deadline.trim() || null;
          const baseCefr = baseline.cefr_target ?? null;
          const baseDeadline = baseline.target_deadline ?? null;
          const baseSkills = baseline.preferred_skills ?? [];
          const skillsChanged =
            JSON.stringify([...values.preferred_skills].sort()) !==
            JSON.stringify([...baseSkills].sort());
          const invalid: Record<string, string> = {};
          if (displayName.length < 1 || displayName.length > 120) {
            invalid.display_name = messages.display_name;
          }
          if (values.contact.trim().length > 300) invalid.contact = messages.contact;
          if (target.length > 2000) invalid.target_description = messages.target_description;
          if (
            !Number.isInteger(values.weekly_study_goal_days) ||
            values.weekly_study_goal_days < 1 ||
            values.weekly_study_goal_days > 7
          ) {
            invalid.weekly_study_goal_days = messages.weekly_study_goal_days;
          }
          if (!isValidDailyStudyMinutes(values.daily_study_minutes)) {
            invalid.daily_study_minutes = messages.daily_study_minutes;
          }
          if (
            displayName === baseline.display_name &&
            contact === baseline.contact &&
            target === baseline.target_description &&
            values.weekly_study_goal_days === baseGoalDays &&
            values.daily_study_minutes === baseDailyMinutes &&
            !purposesChanged &&
            values.evening_reminder_enabled === baseEveningReminder &&
            nextCefr === baseCefr &&
            nextDeadline === baseDeadline &&
            !skillsChanged &&
            values.timezone === baseline.timezone
          )
            invalid.target_description =
              'Thông tin chưa thay đổi. Sửa nội dung cần cập nhật hoặc đóng form.';
          setErrors(invalid);
          focusField('profile-', invalid);
          if (Object.keys(invalid).length) return;
          const body: Body = {
            version: baseline.version,
            ...(displayName !== baseline.display_name && { display_name: displayName }),
            ...(contact !== baseline.contact && { contact }),
            ...(target !== baseline.target_description && { target_description: target }),
            ...(values.weekly_study_goal_days !== baseGoalDays && {
              weekly_study_goal_days: values.weekly_study_goal_days,
            }),
            ...(values.daily_study_minutes !== baseDailyMinutes && {
              daily_study_minutes: values.daily_study_minutes,
            }),
            ...(purposesChanged && { study_purposes: values.study_purposes }),
            ...(values.evening_reminder_enabled !== baseEveningReminder && {
              evening_reminder_enabled: values.evening_reminder_enabled,
            }),
            ...(nextCefr !== baseCefr && { cefr_target: nextCefr }),
            ...(nextDeadline !== baseDeadline && { target_deadline: nextDeadline }),
            ...(skillsChanged && { preferred_skills: values.preferred_skills }),
            ...(values.timezone !== baseline.timezone && { timezone: values.timezone }),
          };
          setChoice('');
          void edit.submit(body, (error) => {
            const invalid = serverFields(error, messages);
            setErrors(invalid);
            return Object.keys(invalid).length ? '' : errorMessage(error);
          });
        }}
      >
        <Field
          id="profile-display_name"
          label="Tên hiển thị"
          help="Hiển thị trên hồ sơ và chứng chỉ hoàn thành khóa học (tối đa 2 lần đổi / 30 ngày)."
          error={errors.display_name}
        >
          <TextInput
            id="profile-display_name"
            maxLength={120}
            disabled={locked}
            value={values.display_name}
            onChange={(event) => setValues({ ...values, display_name: event.target.value })}
            aria-invalid={Boolean(errors.display_name)}
            aria-describedby={
              'profile-display_name-help' +
              (errors.display_name ? ' profile-display_name-error' : '')
            }
          />
        </Field>
        <Field
          id="profile-contact"
          label="Thông tin liên hệ"
          help="Không bắt buộc. Số điện thoại hoặc cách liên hệ khác, tối đa 300 ký tự."
          error={errors.contact}
        >
          <Textarea
            id="profile-contact"
            rows={3}
            maxLength={300}
            disabled={locked}
            value={values.contact}
            onChange={(event) => setValues({ ...values, contact: event.target.value })}
            aria-invalid={Boolean(errors.contact)}
            aria-describedby={
              'profile-contact-help' + (errors.contact ? ' profile-contact-error' : '')
            }
          />
        </Field>
        <Field
          id="profile-target_description"
          label="Mục tiêu học"
          help="Không bắt buộc. Tối đa 2.000 ký tự."
          error={errors.target_description}
        >
          <Textarea
            id="profile-target_description"
            rows={5}
            maxLength={2000}
            disabled={locked}
            value={values.target_description}
            onChange={(event) => setValues({ ...values, target_description: event.target.value })}
            aria-invalid={Boolean(errors.target_description)}
            aria-describedby={
              'profile-target_description-help' +
              (errors.target_description ? ' profile-target_description-error' : '')
            }
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="profile-cefr_target" label="Trình độ CEFR mục tiêu">
            <select
              id="profile-cefr_target"
              disabled={locked}
              value={values.cefr_target}
              onChange={(event) =>
                setValues({ ...values, cefr_target: event.target.value as CefrValue | '' })
              }
            >
              <option value="">Chưa chọn</option>
              {CEFR_OPTIONS.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </Field>
          <Field id="profile-target_deadline" label="Hạn hoàn thành mục tiêu">
            <input
              id="profile-target_deadline"
              type="date"
              disabled={locked}
              value={values.target_deadline}
              onChange={(event) => setValues({ ...values, target_deadline: event.target.value })}
            />
          </Field>
        </div>
        <Field id="profile-preferred_skills" label="Kỹ năng ưu tiên">
          <div className="flex flex-wrap gap-3">
            {SKILL_OPTIONS.map((skill) => {
              const checked = values.preferred_skills.includes(skill.id);
              return (
                <label key={skill.id} className="inline-flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    disabled={locked}
                    checked={checked}
                    onChange={(event) => {
                      const next = event.target.checked
                        ? [...values.preferred_skills, skill.id]
                        : values.preferred_skills.filter((s) => s !== skill.id);
                      setValues({ ...values, preferred_skills: next });
                    }}
                  />
                  <span>{skill.label}</span>
                </label>
              );
            })}
          </div>
        </Field>
        <Field
          id="profile-timezone"
          label="Múi giờ cá nhân"
          help="Lịch học, đặt buổi và thông báo sẽ quy đổi theo múi giờ bạn chọn."
        >
          <select
            id="profile-timezone"
            disabled={locked}
            value={values.timezone}
            onChange={(event) => setValues({ ...values, timezone: event.target.value })}
          >
            {listSupportedTimezones().map((tz) => (
              <option key={tz} value={tz}>
                {timezoneDisplayLabel(tz)}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="profile-weekly_study_goal_days"
          label="Mục tiêu mỗi tuần"
          help="Số ngày bạn đặt mục tiêu duy trì thói quen học trong tuần (1–7 ngày)."
          error={errors.weekly_study_goal_days}
        >
          <select
            id="profile-weekly_study_goal_days"
            disabled={locked}
            value={String(values.weekly_study_goal_days)}
            onChange={(event) =>
              setValues({ ...values, weekly_study_goal_days: Number(event.target.value) })
            }
          >
            {[1, 2, 3, 4, 5, 6, 7].map((days) => (
              <option key={days} value={days}>
                {days} ngày/tuần
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="profile-daily_study_minutes"
          label="Mục tiêu mỗi ngày"
          error={errors.daily_study_minutes}
        >
          <div
            id="profile-daily_study_minutes"
            role="group"
            aria-label="Chọn mục tiêu mỗi ngày"
            className="flex flex-wrap gap-2"
            data-testid="profile-daily-minutes-group"
          >
            {DAILY_STUDY_MINUTES_OPTIONS.map((minutes) => {
              const selected = values.daily_study_minutes === minutes;
              return (
                <button
                  key={minutes}
                  type="button"
                  disabled={locked}
                  aria-pressed={selected}
                  data-testid={`profile-daily-minutes-${minutes}`}
                  onClick={() => setValues({ ...values, daily_study_minutes: minutes })}
                  className={cn(
                    'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border px-3.5 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                    selected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-foreground hover:bg-muted',
                  )}
                >
                  {minutes} phút
                </button>
              );
            })}
          </div>
        </Field>
        <Field id="profile-study_purposes" label="Mục đích học" error={errors.study_purposes}>
          <div
            id="profile-study_purposes"
            role="group"
            aria-label="Chọn mục đích học"
            className="flex flex-wrap gap-2"
            data-testid="profile-study-purposes-group"
          >
            {STUDY_PURPOSE_OPTIONS.map((purpose, idx) => {
              const selected = values.study_purposes.includes(purpose);
              return (
                <button
                  key={purpose}
                  type="button"
                  disabled={locked}
                  aria-pressed={selected}
                  data-testid={`profile-study-purpose-${idx}`}
                  onClick={() => {
                    const next = selected
                      ? values.study_purposes.filter((item) => item !== purpose)
                      : [...values.study_purposes, purpose];
                    setValues({ ...values, study_purposes: next });
                  }}
                  className={cn(
                    'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                    selected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-foreground hover:bg-muted',
                  )}
                >
                  {purpose}
                </button>
              );
            })}
          </div>
        </Field>
        <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-muted/30 p-3.5">
          <label
            htmlFor="profile-evening_reminder_enabled"
            className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold text-foreground"
          >
            <span>Nhắc học buổi tối (~19h)</span>
            <input
              id="profile-evening_reminder_enabled"
              type="checkbox"
              disabled={locked}
              checked={values.evening_reminder_enabled}
              data-testid="profile-evening-reminder-toggle"
              onChange={(event) =>
                setValues({ ...values, evening_reminder_enabled: event.target.checked })
              }
              className="size-4 accent-primary"
            />
          </label>
          <p className="m-0 text-xs text-muted-foreground">
            Gửi tối đa 1 email lúc 19h nếu trong ngày bạn chưa học.
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          Giáo viên xem được mục tiêu học. Thay đổi tại đây không tự sửa lộ trình đã công bố.
        </p>
        {choice && (
          <p role="status" className="text-xs font-medium text-foreground">
            {choice}
          </p>
        )}
        {edit.error && <Notice error>{edit.error}</Notice>}
        <RecordComparison
          mode={edit.mode}
          latest={Boolean(edit.latest)}
          canChoose={edit.canChoose}
          busy={edit.busy}
          check={() => void edit.check()}
          keep={() => choose(false)}
          load={() => choose(true)}
        >
          {edit.latest && <StudentProfileDetails profile={edit.latest} showContact />}
        </RecordComparison>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" type="button" disabled={edit.busy} onClick={close}>
            Đóng
          </Button>
          <Button type="submit" disabled={locked}>
            {edit.busy ? 'Đang lưu…' : 'Lưu thông tin học viên'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
