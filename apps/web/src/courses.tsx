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

const FIELD_COPY = {
  code: 'Nhập mã khóa học từ 1 đến 40 ký tự.',
  title: 'Nhập tên khóa học từ 1 đến 200 ký tự.',
  package_units: 'Nhập số buổi từ 1 đến 1.000, không nhập số lẻ.',
  price_vnd: 'Nhập học phí từ 0 đồng, không nhập phần thập phân.',
};

const CLOSE_ICON_CLASS =
  'absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none';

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
  });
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
    setErrors(invalid);
    focusField('course-', invalid);
    if (Object.keys(invalid).length) return;

    const body: Input<'/api/v1/courses'> = {
      code: values.code.trim(),
      title: values.title.trim(),
      package_units: units,
      price_vnd: price,
      onboarding_policy: values.onboarding_policy,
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
    const titleChanged = trimmedTitle !== course.title;
    const unitsChanged = unitsNum !== course.package_units;
    const priceChanged = priceNum !== course.price_vnd;
    if (
      !titleChanged &&
      !unitsChanged &&
      !priceChanged &&
      policy === course.onboarding_policy &&
      active === course.active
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
            <div>
              <div className="hidden border-b bg-muted/35 px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] md:items-center md:gap-4">
                <div>Khóa học</div>
                <div>Số buổi</div>
                <div>Học phí</div>
                <div>Trạng thái & Đầu vào</div>
                <div className="text-right">Thao tác</div>
              </div>

              <div className="divide-y divide-border">
                {result.data.items.map((course) => (
                  <article
                    key={course.id}
                    aria-label={'Khóa học ' + course.title}
                    className="grid grid-cols-1 gap-3 px-4 py-3.5 sm:px-5 md:grid-cols-[minmax(0,2fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] md:items-center md:gap-4"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-medium text-foreground break-words">
                        {course.title}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">{course.code}</span>
                    </div>

                    <div className="text-sm tabular-nums">{course.package_units} buổi</div>

                    <div className="text-sm tabular-nums">{vnd.format(course.price_vnd)}</div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={course.active ? 'success' : 'secondary'}>
                        {course.active ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                      </Badge>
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
