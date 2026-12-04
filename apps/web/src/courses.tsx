import { useEffect, useState, type FormEvent } from 'react';
import { IconBooks, IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import { useSearchParams } from 'react-router';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { hasAdminPermission, useAdminUser } from './admin/admin-permissions';
import { AdminSelect } from './admin/admin-select';
import { errorCode, errorMessage, onboardingPolicies } from './copy';
import { focusField, serverFields, uncertainWrite, vnd } from './setup-forms';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Spinner } from '@/admin/ui/spinner';
import { Textarea } from '@/admin/ui/textarea';

export type Course = Output<'/api/v1/courses'>['items'][number];
type SyllabusItem = NonNullable<Input<'/api/v1/courses'>['syllabus_json']>[number];

const CEFR_OPTIONS = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
const DURATION_OPTIONS = [25, 30, 45, 50, 60, 90] as const;

const FIELD_COPY = {
  code: 'Nhập mã khóa học từ 1 đến 40 ký tự.',
  title: 'Nhập tên khóa học từ 1 đến 200 ký tự.',
  package_units: 'Nhập số buổi từ 1 đến 1.000, không nhập số lẻ.',
  price_vnd: 'Nhập học phí từ 0 đồng, không nhập phần thập phân.',
};

const CLOSE_ICON_CLASS =
  'absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none';

const COURSES_GRID_COLS =
  'md:grid-cols-[minmax(0,2fr)_80px_minmax(112px,1fr)_minmax(0,1.5fr)_152px]';

function SyllabusEditor({
  items,
  onChange,
  disabled,
}: {
  items: SyllabusItem[];
  onChange: (next: SyllabusItem[]) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">Đề cương khóa học (tùy chọn)</span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={disabled || items.length >= 30}
          onClick={() =>
            onChange([...items, { title: '', description: null, lessons_count: null }])
          }
        >
          <IconPlus data-icon="inline-start" aria-hidden="true" />
          Thêm học phần
        </Button>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">Chưa có học phần nào.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((item, index) => (
            <div
              key={index}
              className="grid gap-2 rounded border border-border/70 p-2 sm:grid-cols-[1fr_100px_auto]"
            >
              <TextInput
                placeholder={`Tên học phần ${index + 1}`}
                maxLength={200}
                value={item.title}
                disabled={disabled}
                onChange={(event) => {
                  const next = [...items];
                  next[index] = { ...item, title: event.target.value };
                  onChange(next);
                }}
              />
              <TextInput
                type="number"
                min={1}
                max={200}
                placeholder="Số buổi"
                value={item.lessons_count ?? ''}
                disabled={disabled}
                onChange={(event) => {
                  const raw = event.target.value.trim();
                  const next = [...items];
                  next[index] = {
                    ...item,
                    lessons_count: raw ? Number(raw) : null,
                  };
                  onChange(next);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Xóa học phần ${index + 1}`}
                disabled={disabled}
                onClick={() => onChange(items.filter((_, idx) => idx !== index))}
              >
                <IconX className="size-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function normalizeSyllabus(items: SyllabusItem[]): SyllabusItem[] {
  return items
    .map((item) => ({
      title: item.title.trim(),
      description: item.description?.trim() || null,
      lessons_count:
        item.lessons_count && Number.isInteger(item.lessons_count) && item.lessons_count >= 1
          ? item.lessons_count
          : null,
    }))
    .filter((item) => item.title.length > 0);
}

function CourseCreateDialogBody({
  close,
  saved,
  onBusyChange,
}: {
  close: () => void;
  saved: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [values, setValues] = useState({
    code: '',
    title: '',
    package_units: '',
    price_vnd: '',
    onboarding_policy: 'flexible' as Course['onboarding_policy'],
    description: '',
    cefr_from: '' as '' | (typeof CEFR_OPTIONS)[number],
    cefr_to: '' as '' | (typeof CEFR_OPTIONS)[number],
    lesson_duration_minutes: 60,
    credit_validity_days: '',
    cover_image_url: '',
    is_trial_eligible: false,
    is_public: true,
  });
  const [syllabus, setSyllabus] = useState<SyllabusItem[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const action = useAction();

  useEffect(() => {
    onBusyChange(action.busy);
  }, [action.busy, onBusyChange]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid: Record<string, string> = {};
    if (!values.code.trim() || values.code.trim().length > 40) invalid.code = FIELD_COPY.code;
    if (!values.title.trim() || values.title.trim().length > 200) invalid.title = FIELD_COPY.title;
    const units = Number(values.package_units);
    const price = Number(values.price_vnd);
    if (!values.package_units.trim() || !Number.isInteger(units) || units < 1 || units > 1000) {
      invalid.package_units = FIELD_COPY.package_units;
    }
    if (!values.price_vnd.trim() || !Number.isSafeInteger(price) || price < 0) {
      invalid.price_vnd = FIELD_COPY.price_vnd;
    }
    if (
      values.cefr_from &&
      values.cefr_to &&
      CEFR_OPTIONS.indexOf(values.cefr_from) > CEFR_OPTIONS.indexOf(values.cefr_to)
    ) {
      invalid.cefr_to = 'Trình độ đầu ra phải cao hơn hoặc bằng trình độ đầu vào.';
    }
    const validityRaw = values.credit_validity_days.trim();
    const validityNum = validityRaw ? Number(validityRaw) : null;
    if (validityRaw && (!Number.isInteger(validityNum) || (validityNum ?? 0) < 1)) {
      invalid.credit_validity_days = 'Hạn dùng phải là số ngày nguyên dương.';
    }
    const coverTrimmed = values.cover_image_url.trim();
    if (coverTrimmed && !coverTrimmed.startsWith('https://')) {
      invalid.cover_image_url = 'Ảnh bìa phải là liên kết HTTPS hợp lệ.';
    }
    setErrors(invalid);
    focusField('course-', invalid);
    if (Object.keys(invalid).length) return;

    const body: Input<'/api/v1/courses'> = {
      code: values.code.trim(),
      title: values.title.trim(),
      package_units: units,
      price_vnd: price,
      onboarding_policy: values.onboarding_policy,
      description: values.description.trim() || null,
      syllabus_json: normalizeSyllabus(syllabus),
      cefr_from: values.cefr_from || null,
      cefr_to: values.cefr_to || null,
      lesson_duration_minutes: values.lesson_duration_minutes,
      credit_validity_days: validityNum,
      is_trial_eligible: values.is_trial_eligible,
      is_public: values.is_public,
      cover_image_url: coverTrimmed || null,
    };

    void action.run(
      async () => {
        try {
          await request('/courses', { method: 'POST', body });
          saved();
        } catch (error) {
          const fields =
            errorCode(error) === 'CODE_EXISTS'
              ? {
                  code: 'Mã khóa học này đã được dùng. Hãy kiểm tra khóa học hiện có hoặc chọn mã khác.',
                }
              : serverFields(error, FIELD_COPY);
          setErrors(fields);
          focusField('course-', fields);
          throw error;
        }
      },
      (error) =>
        errorCode(error) === 'CODE_EXISTS' ||
        (errorCode(error) === 'VALIDATION_FAILED' &&
          Object.keys(serverFields(error, FIELD_COPY)).length)
          ? ''
          : uncertainWrite(error)
            ? 'Chưa xác nhận được kết quả tạo khóa học. Thông tin đã nhập vẫn được giữ. Kiểm tra danh sách khóa học trước khi gửi lại.'
            : errorMessage(error),
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Thêm khóa học</DialogTitle>
        <DialogDescription>Số buổi và học phí lưu vào hồ sơ khi chọn khóa học.</DialogDescription>
      </DialogHeader>

      <form noValidate onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-4">
        <FieldGroup className="gap-3.5">
          {(Object.keys(FIELD_COPY) as (keyof typeof FIELD_COPY)[]).map((name) => (
            <Field key={name} data-invalid={errors[name] ? true : undefined}>
              <FieldLabel htmlFor={'course-' + name}>
                {
                  {
                    code: 'Mã khóa học',
                    title: 'Tên khóa học',
                    package_units: 'Số buổi',
                    price_vnd: 'Học phí (VND)',
                  }[name]
                }
              </FieldLabel>
              <TextInput
                id={'course-' + name}
                autoFocus={name === 'code'}
                value={values[name]}
                onChange={(event) => setValues({ ...values, [name]: event.target.value })}
                inputMode={name === 'package_units' || name === 'price_vnd' ? 'numeric' : undefined}
                maxLength={name === 'code' ? 40 : name === 'title' ? 200 : 16}
                aria-invalid={Boolean(errors[name])}
                aria-describedby={
                  errors[name]
                    ? 'course-' + name + '-error'
                    : name === 'package_units' || name === 'price_vnd'
                      ? 'course-' + name + '-help'
                      : undefined
                }
                disabled={action.busy}
              />
              {name === 'package_units' && (
                <FieldDescription id="course-package_units-help">
                  Từ 1 đến 1.000 buổi.
                </FieldDescription>
              )}
              {name === 'price_vnd' && (
                <FieldDescription id="course-price_vnd-help">
                  Nhập số tiền bằng đồng, không dùng dấu phân cách.
                </FieldDescription>
              )}
              {errors[name] && (
                <FieldError id={'course-' + name + '-error'}>{errors[name]}</FieldError>
              )}
            </Field>
          ))}

          <Field>
            <FieldLabel htmlFor="course-onboarding_policy">Chính sách đầu vào</FieldLabel>
            <AdminSelect
              id="course-onboarding_policy"
              value={values.onboarding_policy}
              onChange={(event) =>
                setValues({
                  ...values,
                  onboarding_policy: event.target.value as Course['onboarding_policy'],
                })
              }
              disabled={action.busy}
              aria-describedby="course-onboarding_policy-help"
            >
              <option value="flexible">{onboardingPolicies.flexible}</option>
              <option value="diagnostic_required">{onboardingPolicies.diagnostic_required}</option>
            </AdminSelect>
            <FieldDescription id="course-onboarding_policy-help">
              Áp dụng mặc định khi tạo hồ sơ học.
            </FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor="course-description">Mô tả khóa học</FieldLabel>
            <Textarea
              id="course-description"
              rows={2}
              maxLength={4000}
              value={values.description}
              onChange={(event) => setValues({ ...values, description: event.target.value })}
              disabled={action.busy}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="course-cefr_from">Trình độ đầu vào</FieldLabel>
              <AdminSelect
                id="course-cefr_from"
                value={values.cefr_from}
                onChange={(event) =>
                  setValues({
                    ...values,
                    cefr_from: event.target.value as typeof values.cefr_from,
                  })
                }
                disabled={action.busy}
              >
                <option value="">Không giới hạn</option>
                {CEFR_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </AdminSelect>
            </Field>
            <Field data-invalid={errors.cefr_to ? true : undefined}>
              <FieldLabel htmlFor="course-cefr_to">Trình độ đầu ra</FieldLabel>
              <AdminSelect
                id="course-cefr_to"
                value={values.cefr_to}
                onChange={(event) =>
                  setValues({
                    ...values,
                    cefr_to: event.target.value as typeof values.cefr_to,
                  })
                }
                disabled={action.busy}
              >
                <option value="">Không giới hạn</option>
                {CEFR_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </AdminSelect>
              {errors.cefr_to && <FieldError>{errors.cefr_to}</FieldError>}
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="course-duration">Thời lượng mỗi buổi</FieldLabel>
              <AdminSelect
                id="course-duration"
                value={String(values.lesson_duration_minutes)}
                onChange={(event) =>
                  setValues({ ...values, lesson_duration_minutes: Number(event.target.value) })
                }
                disabled={action.busy}
              >
                {DURATION_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m} phút
                  </option>
                ))}
              </AdminSelect>
            </Field>
            <Field data-invalid={errors.credit_validity_days ? true : undefined}>
              <FieldLabel htmlFor="course-validity">Hạn dùng gói (ngày)</FieldLabel>
              <TextInput
                id="course-validity"
                type="number"
                min={1}
                max={3650}
                placeholder="Không giới hạn"
                value={values.credit_validity_days}
                onChange={(event) =>
                  setValues({ ...values, credit_validity_days: event.target.value })
                }
                disabled={action.busy}
              />
              {errors.credit_validity_days && (
                <FieldError>{errors.credit_validity_days}</FieldError>
              )}
            </Field>
          </div>

          <Field data-invalid={errors.cover_image_url ? true : undefined}>
            <FieldLabel htmlFor="course-cover">Ảnh bìa HTTPS (tùy chọn)</FieldLabel>
            <TextInput
              id="course-cover"
              type="url"
              placeholder="https://..."
              value={values.cover_image_url}
              onChange={(event) => setValues({ ...values, cover_image_url: event.target.value })}
              disabled={action.busy}
            />
            {errors.cover_image_url && <FieldError>{errors.cover_image_url}</FieldError>}
          </Field>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={values.is_public}
                disabled={action.busy}
                onChange={(event) => setValues({ ...values, is_public: event.target.checked })}
              />
              <span>Hiển thị trên danh mục công khai</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={values.is_trial_eligible}
                disabled={action.busy}
                onChange={(event) =>
                  setValues({ ...values, is_trial_eligible: event.target.checked })
                }
              />
              <span>Cho phép học thử</span>
            </label>
          </div>

          <SyllabusEditor items={syllabus} onChange={setSyllabus} disabled={action.busy} />
        </FieldGroup>

        {action.error && (
          <Alert variant="destructive">
            <AlertDescription>{action.error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
            Quay lại
          </Button>
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Đang tạo…' : 'Tạo khóa học'}
          </Button>
        </DialogFooter>
      </form>

      <DialogClose
        type="button"
        aria-label="Đóng"
        disabled={action.busy}
        className={CLOSE_ICON_CLASS}
      >
        <IconX className="size-4" />
        <span className="sr-only">Đóng</span>
      </DialogClose>
    </>
  );
}

function CourseEditDialogBody({
  course,
  close,
  saved,
  onConflict,
  onBusyChange,
}: {
  course: Course;
  close: () => void;
  saved: () => void;
  onConflict: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [title, setTitle] = useState(course.title);
  const [packageUnits, setPackageUnits] = useState(String(course.package_units));
  const [priceVnd, setPriceVnd] = useState(String(course.price_vnd));
  const [policy, setPolicy] = useState<Course['onboarding_policy']>(course.onboarding_policy);
  const [active, setActive] = useState(course.active);
  const [description, setDescription] = useState(course.description ?? '');
  const [cefrFrom, setCefrFrom] = useState<'' | (typeof CEFR_OPTIONS)[number]>(
    course.cefr_from ?? '',
  );
  const [cefrTo, setCefrTo] = useState<'' | (typeof CEFR_OPTIONS)[number]>(course.cefr_to ?? '');
  const [durationMinutes, setDurationMinutes] = useState(course.lesson_duration_minutes ?? 60);
  const [validityDays, setValidityDays] = useState(
    course.credit_validity_days == null ? '' : String(course.credit_validity_days),
  );
  const [coverImageUrl, setCoverImageUrl] = useState(course.cover_image_url ?? '');
  const [isTrialEligible, setIsTrialEligible] = useState(Boolean(course.is_trial_eligible));
  const [isPublic, setIsPublic] = useState(course.is_public ?? true);
  const [syllabus, setSyllabus] = useState<SyllabusItem[]>(
    Array.isArray(course.syllabus_json) ? course.syllabus_json : [],
  );
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const action = useAction();

  useEffect(() => {
    onBusyChange(action.busy);
  }, [action.busy, onBusyChange]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid: Record<string, string> = {};
    const trimmedTitle = title.trim();
    const unitsNum = Number(packageUnits.trim());
    const priceNum = Number(priceVnd.trim());
    if (!trimmedTitle || trimmedTitle.length > 200) {
      invalid.title = FIELD_COPY.title;
    }
    if (!/^\d+$/.test(packageUnits.trim()) || unitsNum < 1 || unitsNum > 1000) {
      invalid.package_units = FIELD_COPY.package_units;
    }
    if (!/^\d+$/.test(priceVnd.trim()) || !Number.isSafeInteger(priceNum) || priceNum < 0) {
      invalid.price_vnd = FIELD_COPY.price_vnd;
    }
    if (cefrFrom && cefrTo && CEFR_OPTIONS.indexOf(cefrFrom) > CEFR_OPTIONS.indexOf(cefrTo)) {
      invalid.cefr_to = 'Trình độ đầu ra phải cao hơn hoặc bằng trình độ đầu vào.';
    }
    const nextValidity = validityDays.trim() ? Number(validityDays.trim()) : null;
    if (validityDays.trim() && (!Number.isInteger(nextValidity) || (nextValidity ?? 0) < 1)) {
      invalid.credit_validity_days = 'Hạn dùng phải là số ngày nguyên dương.';
    }
    const nextCover = coverImageUrl.trim() || null;
    if (nextCover && !nextCover.startsWith('https://')) {
      invalid.cover_image_url = 'Ảnh bìa phải là liên kết HTTPS hợp lệ.';
    }
    const nextDescription = description.trim() || null;
    const nextSyllabus = normalizeSyllabus(syllabus);
    const titleChanged = trimmedTitle !== course.title;
    const unitsChanged = unitsNum !== course.package_units;
    const priceChanged = priceNum !== course.price_vnd;
    const descChanged = nextDescription !== (course.description ?? null);
    const cefrFromChanged = (cefrFrom || null) !== course.cefr_from;
    const cefrToChanged = (cefrTo || null) !== course.cefr_to;
    const durationChanged = durationMinutes !== course.lesson_duration_minutes;
    const validityChanged = nextValidity !== course.credit_validity_days;
    const coverChanged = nextCover !== (course.cover_image_url ?? null);
    const trialChanged = isTrialEligible !== course.is_trial_eligible;
    const publicChanged = isPublic !== course.is_public;
    const syllabusChanged = JSON.stringify(nextSyllabus) !== JSON.stringify(course.syllabus_json);
    if (
      !titleChanged &&
      !unitsChanged &&
      !priceChanged &&
      policy === course.onboarding_policy &&
      active === course.active &&
      !descChanged &&
      !cefrFromChanged &&
      !cefrToChanged &&
      !durationChanged &&
      !validityChanged &&
      !coverChanged &&
      !trialChanged &&
      !publicChanged &&
      !syllabusChanged
    ) {
      invalid.onboarding_policy = 'Thay đổi ít nhất một thông tin khóa học trước khi lưu.';
    }
    if (!reason.trim() || reason.trim().length > 1000) {
      invalid.reason = 'Nhập lý do thay đổi từ 1 đến 1.000 ký tự.';
    }
    setErrors(invalid);
    focusField('course-edit-', {
      ...(invalid.title && { title: invalid.title }),
      ...(invalid.package_units && { units: invalid.package_units }),
      ...(invalid.price_vnd && { price: invalid.price_vnd }),
      ...(invalid.onboarding_policy && { policy: invalid.onboarding_policy }),
      ...(invalid.reason && { reason: invalid.reason }),
    });
    if (Object.keys(invalid).length) return;

    const body: Input<'/api/v1/courses/{id}', 'patch'> = {
      version: course.version,
      reason: reason.trim(),
      ...(titleChanged ? { title: trimmedTitle } : {}),
      ...(unitsChanged ? { package_units: unitsNum } : {}),
      ...(priceChanged ? { price_vnd: priceNum } : {}),
      ...(policy !== course.onboarding_policy ? { onboarding_policy: policy } : {}),
      ...(active !== course.active ? { active } : {}),
      ...(descChanged ? { description: nextDescription } : {}),
      ...(cefrFromChanged ? { cefr_from: cefrFrom || null } : {}),
      ...(cefrToChanged ? { cefr_to: cefrTo || null } : {}),
      ...(durationChanged ? { lesson_duration_minutes: durationMinutes } : {}),
      ...(validityChanged ? { credit_validity_days: nextValidity } : {}),
      ...(coverChanged ? { cover_image_url: nextCover } : {}),
      ...(trialChanged ? { is_trial_eligible: isTrialEligible } : {}),
      ...(publicChanged ? { is_public: isPublic } : {}),
      ...(syllabusChanged ? { syllabus_json: nextSyllabus } : {}),
    };

    void action.run(
      async () => {
        await request('/courses/' + course.id, { method: 'PATCH', body });
        saved();
      },
      (caught) => {
        if (errorCode(caught) === 'VERSION_CONFLICT') {
          onConflict();
          return 'Khóa học vừa được cập nhật. Hãy kiểm tra danh sách mới trước khi lưu lại.';
        }
        return errorMessage(caught);
      },
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Cập nhật khóa học</DialogTitle>
        <DialogDescription>
          {course.code} · {course.title}. Thay đổi chỉ áp dụng cho hồ sơ mới.
        </DialogDescription>
      </DialogHeader>

      <form noValidate onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-4">
        <FieldGroup className="gap-3.5">
          <Field data-invalid={errors.title ? true : undefined}>
            <FieldLabel htmlFor="course-edit-title">Tên khóa học</FieldLabel>
            <TextInput
              id="course-edit-title"
              autoFocus
              maxLength={200}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={action.busy}
            />
            {errors.title && <FieldError>{errors.title}</FieldError>}
          </Field>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field data-invalid={errors.package_units ? true : undefined}>
              <FieldLabel htmlFor="course-edit-units">Số buổi gói</FieldLabel>
              <TextInput
                id="course-edit-units"
                type="number"
                min={1}
                max={1000}
                step={1}
                value={packageUnits}
                onChange={(event) => setPackageUnits(event.target.value)}
                disabled={action.busy}
              />
              {errors.package_units && <FieldError>{errors.package_units}</FieldError>}
            </Field>

            <Field data-invalid={errors.price_vnd ? true : undefined}>
              <FieldLabel htmlFor="course-edit-price">Học phí gói (VND)</FieldLabel>
              <TextInput
                id="course-edit-price"
                type="number"
                min={0}
                step={1000}
                value={priceVnd}
                onChange={(event) => setPriceVnd(event.target.value)}
                disabled={action.busy}
              />
              {errors.price_vnd && <FieldError>{errors.price_vnd}</FieldError>}
            </Field>
          </div>

          <Field data-invalid={errors.onboarding_policy ? true : undefined}>
            <FieldLabel htmlFor="course-edit-policy">Chính sách đầu vào</FieldLabel>
            <AdminSelect
              id="course-edit-policy"
              value={policy}
              onChange={(event) => setPolicy(event.target.value as Course['onboarding_policy'])}
              disabled={action.busy}
            >
              <option value="flexible">{onboardingPolicies.flexible}</option>
              <option value="diagnostic_required">{onboardingPolicies.diagnostic_required}</option>
            </AdminSelect>
            {errors.onboarding_policy && <FieldError>{errors.onboarding_policy}</FieldError>}
          </Field>

          <Field>
            <FieldLabel htmlFor="course-edit-active">Trạng thái khóa học</FieldLabel>
            <AdminSelect
              id="course-edit-active"
              value={active ? 'active' : 'inactive'}
              onChange={(event) => setActive(event.target.value === 'active')}
              disabled={action.busy}
            >
              <option value="active">Đang áp dụng</option>
              <option value="inactive">Ngừng áp dụng</option>
            </AdminSelect>
          </Field>

          <Field>
            <FieldLabel htmlFor="course-edit-description">Mô tả khóa học</FieldLabel>
            <Textarea
              id="course-edit-description"
              rows={2}
              maxLength={4000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={action.busy}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="course-edit-cefr-from">Trình độ đầu vào</FieldLabel>
              <AdminSelect
                id="course-edit-cefr-from"
                value={cefrFrom}
                onChange={(event) => setCefrFrom(event.target.value as typeof cefrFrom)}
                disabled={action.busy}
              >
                <option value="">Không giới hạn</option>
                {CEFR_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </AdminSelect>
            </Field>
            <Field data-invalid={errors.cefr_to ? true : undefined}>
              <FieldLabel htmlFor="course-edit-cefr-to">Trình độ đầu ra</FieldLabel>
              <AdminSelect
                id="course-edit-cefr-to"
                value={cefrTo}
                onChange={(event) => setCefrTo(event.target.value as typeof cefrTo)}
                disabled={action.busy}
              >
                <option value="">Không giới hạn</option>
                {CEFR_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </AdminSelect>
              {errors.cefr_to && <FieldError>{errors.cefr_to}</FieldError>}
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="course-edit-duration">Thời lượng mỗi buổi</FieldLabel>
              <AdminSelect
                id="course-edit-duration"
                value={String(durationMinutes)}
                onChange={(event) => setDurationMinutes(Number(event.target.value))}
                disabled={action.busy}
              >
                {DURATION_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m} phút
                  </option>
                ))}
              </AdminSelect>
            </Field>
            <Field data-invalid={errors.credit_validity_days ? true : undefined}>
              <FieldLabel htmlFor="course-edit-validity">Hạn dùng gói (ngày)</FieldLabel>
              <TextInput
                id="course-edit-validity"
                type="number"
                min={1}
                max={3650}
                placeholder="Không giới hạn"
                value={validityDays}
                onChange={(event) => setValidityDays(event.target.value)}
                disabled={action.busy}
              />
              {errors.credit_validity_days && (
                <FieldError>{errors.credit_validity_days}</FieldError>
              )}
            </Field>
          </div>

          <Field data-invalid={errors.cover_image_url ? true : undefined}>
            <FieldLabel htmlFor="course-edit-cover">Ảnh bìa HTTPS (tùy chọn)</FieldLabel>
            <TextInput
              id="course-edit-cover"
              type="url"
              placeholder="https://..."
              value={coverImageUrl}
              onChange={(event) => setCoverImageUrl(event.target.value)}
              disabled={action.busy}
            />
            {errors.cover_image_url && <FieldError>{errors.cover_image_url}</FieldError>}
          </Field>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isPublic}
                disabled={action.busy}
                onChange={(event) => setIsPublic(event.target.checked)}
              />
              <span>Hiển thị trên danh mục công khai</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isTrialEligible}
                disabled={action.busy}
                onChange={(event) => setIsTrialEligible(event.target.checked)}
              />
              <span>Cho phép học thử</span>
            </label>
          </div>

          <SyllabusEditor items={syllabus} onChange={setSyllabus} disabled={action.busy} />

          <Field data-invalid={errors.reason ? true : undefined}>
            <FieldLabel htmlFor="course-edit-reason">Lý do thay đổi</FieldLabel>
            <Textarea
              id="course-edit-reason"
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={action.busy}
            />
            {errors.reason && <FieldError>{errors.reason}</FieldError>}
          </Field>
        </FieldGroup>

        {action.error && (
          <Alert variant="destructive">
            <AlertDescription>{action.error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
            Đóng
          </Button>
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Đang lưu…' : 'Lưu khóa học'}
          </Button>
        </DialogFooter>
      </form>

      <DialogClose
        type="button"
        aria-label="Đóng"
        disabled={action.busy}
        className={CLOSE_ICON_CLASS}
      >
        <IconX className="size-4" />
        <span className="sr-only">Đóng</span>
      </DialogClose>
    </>
  );
}

/** Admin Courses page (/admin/khoa-hoc). */
export function Courses() {
  const adminUser = useAdminUser();
  const canManageAcademics =
    adminUser === undefined || hasAdminPermission(adminUser, 'academics.manage');
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get('trang-thai');
  const status =
    rawStatus === null
      ? 'active'
      : rawStatus === 'inactive' || rawStatus === ''
        ? rawStatus
        : 'active';
  const query = searchParams.get('q') ?? '';
  const [queryInput, setQueryInput] = useState(query);
  useEffect(() => {
    setQueryInput(query);
  }, [query]);

  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const [creating, setCreating] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [editing, setEditing] = useState<Course>();
  const [editBusy, setEditBusy] = useState(false);
  const [message, setMessage] = useState('');

  const { result, reload } = useLoad(`courses:${status}:${query}:${cursor ?? ''}`, (signal) => {
    const params = new URLSearchParams({ limit: '20' });
    if (status) params.set('status', status);
    if (query) params.set('q', query);
    if (cursor) params.set('cursor', cursor);
    return request<Output<'/api/v1/courses'>>('/courses?' + params.toString(), { signal });
  });

  function updateStatus(nextStatus: string) {
    const next = new URLSearchParams(searchParams);
    if (nextStatus === 'active') next.delete('trang-thai');
    else next.set('trang-thai', nextStatus);
    setCursors([undefined]);
    setSearchParams(next);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Khóa học</h1>
          <p className="text-sm text-muted-foreground">Quản lý số buổi và học phí khóa học.</p>
        </div>
        {canManageAcademics && (
          <Button type="button" size="sm" onClick={() => setCreating(true)}>
            <IconPlus data-icon="inline-start" />
            Thêm khóa học
          </Button>
        )}
      </div>

      {message && (
        <Alert role="status">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}

      <Card aria-labelledby="course-list-title" className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b px-4 py-4 sm:px-5 lg:flex-row lg:items-end lg:justify-between">
          <CardTitle id="course-list-title" className="text-base font-semibold">
            Danh sách khóa học
          </CardTitle>

          <form
            className="flex min-w-0 flex-wrap items-end gap-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = queryInput.trim();
              const next = new URLSearchParams(searchParams);
              if (trimmed) next.set('q', trimmed);
              else next.delete('q');
              setCursors([undefined]);
              if (trimmed === query) reload();
              else setSearchParams(next);
            }}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="course-search" className="text-xs text-muted-foreground">
                Tìm kiếm
              </Label>
              <div className="relative">
                <IconSearch className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                <TextInput
                  id="course-search"
                  type="search"
                  placeholder="Mã hoặc tên khóa học…"
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                  className="w-full min-w-0 pl-8 sm:w-[220px]"
                />
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="course-status" className="text-xs text-muted-foreground">
                Trạng thái khóa học
              </Label>
              <AdminSelect
                id="course-status"
                value={status}
                onChange={(event) => updateStatus(event.target.value)}
                className="sm:w-[170px]"
              >
                <option value="active">Đang áp dụng</option>
                <option value="inactive">Ngừng áp dụng</option>
                <option value="">Tất cả trạng thái</option>
              </AdminSelect>
            </div>

            <Button type="submit" variant="outline" size="sm" className="h-9">
              Tìm
            </Button>
            {query && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-9 w-9"
                aria-label="Xóa từ khóa"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete('q');
                  setQueryInput('');
                  setCursors([undefined]);
                  setSearchParams(next);
                }}
              >
                <IconX />
              </Button>
            )}
          </form>
        </CardHeader>

        <CardContent className="p-0">
          {result.state === 'loading' ? (
            <div className="flex items-center justify-center gap-2 px-5 py-10 text-sm text-muted-foreground">
              <Spinner />
              <span>Đang tải…</span>
            </div>
          ) : result.state === 'error' ? (
            <div className="p-5">
              <Alert variant="destructive">
                <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                  <span>{result.message}</span>
                  <Button type="button" variant="outline" size="sm" onClick={reload}>
                    Thử lại
                  </Button>
                </AlertDescription>
              </Alert>
            </div>
          ) : !result.data.items.length ? (
            <div className="p-5">
              <Empty className="border border-dashed">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <IconBooks />
                  </EmptyMedia>
                  <EmptyTitle className="text-base font-medium">Chưa có khóa học</EmptyTitle>
                  <EmptyDescription>
                    {status === 'inactive'
                      ? 'Chưa có khóa học ngừng áp dụng.'
                      : 'Chưa có khóa học theo bộ lọc này.'}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="md:min-w-[720px]">
                <div
                  className={`hidden border-b bg-muted/35 px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid ${COURSES_GRID_COLS} md:items-center md:gap-4`}
                >
                  <div>Khóa học</div>
                  <div>Số buổi</div>
                  <div>Học phí</div>
                  <div>Trạng thái &amp; Đầu vào</div>
                  <div className="text-right">Thao tác</div>
                </div>

                <div className="divide-y divide-border">
                  {result.data.items.map((course) => (
                    <article
                      key={course.id}
                      aria-label={'Khóa học ' + course.title}
                      className={`grid grid-cols-1 gap-3 px-4 py-3.5 sm:px-5 md:grid ${COURSES_GRID_COLS} md:items-center md:gap-4`}
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium text-foreground break-words">
                          {course.title}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {course.code} · {course.lesson_duration_minutes ?? 60} phút/buổi
                          {course.cefr_from || course.cefr_to
                            ? ` · ${course.cefr_from ?? 'Pre-A1'}–${course.cefr_to ?? 'C2'}`
                            : ''}
                        </span>
                      </div>

                      <div className="min-w-0 text-sm whitespace-nowrap tabular-nums">
                        {course.package_units} buổi
                      </div>

                      <div className="min-w-0 text-sm whitespace-nowrap tabular-nums">
                        {vnd.format(course.price_vnd)}
                      </div>

                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Badge variant={course.active ? 'success' : 'secondary'}>
                          {course.active ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                        </Badge>
                        {course.is_public === false && (
                          <Badge variant="outline">Ẩn công khai</Badge>
                        )}
                        {course.is_trial_eligible && <Badge variant="secondary">Học thử</Badge>}
                        <span className="text-xs text-muted-foreground">
                          {onboardingPolicies[course.onboarding_policy]}
                        </span>
                      </div>

                      <div className="flex md:justify-end">
                        {canManageAcademics ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setMessage('');
                              setEditing(course);
                            }}
                          >
                            Cập nhật khóa học
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          )}

          {(cursors.length > 1 || (result.state === 'ready' && result.data.next_cursor)) && (
            <nav
              className="flex items-center justify-between gap-3 border-t px-4 py-3 sm:px-5"
              aria-label="Phân trang khóa học"
            >
              <span className="text-xs text-muted-foreground">Trang {cursors.length}</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cursors.length === 1}
                  onClick={() => setCursors(cursors.slice(0, -1))}
                >
                  Trang trước
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={result.state !== 'ready' || !result.data.next_cursor}
                  onClick={() =>
                    result.state === 'ready' &&
                    setCursors([...cursors, result.data.next_cursor ?? undefined])
                  }
                >
                  Trang sau
                </Button>
              </div>
            </nav>
          )}
        </CardContent>
      </Card>

      <Dialog open={creating} onOpenChange={(next) => !next && !createBusy && setCreating(false)}>
        <DialogContent
          showCloseButton={false}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden sm:max-w-lg"
          onEscapeKeyDown={(event) => {
            if (createBusy) event.preventDefault();
          }}
        >
          {creating && (
            <CourseCreateDialogBody
              close={() => setCreating(false)}
              onBusyChange={setCreateBusy}
              saved={() => {
                setCreating(false);
                updateStatus('active');
                setMessage('Đã tạo khóa học. Bạn có thể chọn khóa học này khi tạo hồ sơ học.');
                reload();
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(next) => !next && !editBusy && setEditing(undefined)}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden sm:max-w-lg"
          onEscapeKeyDown={(event) => {
            if (editBusy) event.preventDefault();
          }}
        >
          {editing && (
            <CourseEditDialogBody
              course={editing}
              close={() => setEditing(undefined)}
              onBusyChange={setEditBusy}
              onConflict={reload}
              saved={() => {
                setEditing(undefined);
                setMessage('Đã cập nhật khóa học.');
                reload();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
