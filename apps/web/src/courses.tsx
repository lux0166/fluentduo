import { useState } from 'react';
import { IconBan, IconCircleCheck, IconEdit, IconPlus } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorCode, errorMessage, onboardingPolicies } from './copy';
import { focusField, serverFields, uncertainWrite, vnd } from './setup-forms';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Input as TextInput } from './components/ui/input';
import { NativeSelect } from './components/ui/native-select';
import { Textarea } from './components/ui/textarea';
import { Empty, Field, Heading, LoadState, Modal, Notice } from './ui';

export type Course = Output<'/api/v1/courses'>['items'][number];
const fieldCopy = {
  code: 'Nhập mã khóa học từ 1 đến 40 ký tự.',
  title: 'Nhập tên khóa học từ 1 đến 200 ký tự.',
  package_units: 'Nhập số buổi từ 1 đến 1.000, không nhập số lẻ.',
  price_vnd: 'Nhập học phí từ 0 đồng, không nhập phần thập phân.',
};

function CourseForm({ close, saved }: { close: () => void; saved: () => void }) {
  const [values, setValues] = useState({
    code: '',
    title: '',
    package_units: '',
    price_vnd: '',
    onboarding_policy: 'flexible' as Course['onboarding_policy'],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const action = useAction();
  return (
    <Modal title="Thêm khóa học" close={close} busy={action.busy} initialFocusId="course-code">
      <p className="text-xs text-muted-foreground">
        Số buổi và học phí này được lưu vào hồ sơ học khi chọn khóa học.
      </p>
      <form
        noValidate
        className="grid gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          const invalid: Record<string, string> = {};
          if (!values.code.trim() || values.code.trim().length > 40) invalid.code = fieldCopy.code;
          if (!values.title.trim() || values.title.trim().length > 200)
            invalid.title = fieldCopy.title;
          const units = Number(values.package_units),
            price = Number(values.price_vnd);
          if (!values.package_units.trim() || !Number.isInteger(units) || units < 1 || units > 1000)
            invalid.package_units = fieldCopy.package_units;
          if (!values.price_vnd.trim() || !Number.isSafeInteger(price) || price < 0)
            invalid.price_vnd = fieldCopy.price_vnd;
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
                    : serverFields(error, fieldCopy);
                setErrors(fields);
                focusField('course-', fields);
                throw error;
              }
            },
            (error) =>
              errorCode(error) === 'CODE_EXISTS' ||
              (errorCode(error) === 'VALIDATION_FAILED' &&
                Object.keys(serverFields(error, fieldCopy)).length)
                ? ''
                : uncertainWrite(error)
                  ? 'Chưa xác nhận được kết quả tạo khóa học. Thông tin đã nhập vẫn được giữ. Kiểm tra danh sách khóa học trước khi gửi lại.'
                  : errorMessage(error),
          );
        }}
      >
        {(Object.keys(fieldCopy) as (keyof typeof fieldCopy)[]).map((name) => (
          <Field
            key={name}
            id={'course-' + name}
            label={
              {
                code: 'Mã khóa học',
                title: 'Tên khóa học',
                package_units: 'Số buổi',
                price_vnd: 'Học phí (VND)',
              }[name]
            }
            error={errors[name]}
            help={
              name === 'package_units'
                ? 'Từ 1 đến 1.000 buổi.'
                : name === 'price_vnd'
                  ? 'Nhập số tiền bằng đồng, không dùng dấu phân cách.'
                  : undefined
            }
          >
            <TextInput
              id={'course-' + name}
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
          </Field>
        ))}
        <Field
          id="course-onboarding_policy"
          label="Chính sách đầu vào"
          help="Áp dụng mặc định khi tạo hồ sơ học từ khóa học này."
        >
          <NativeSelect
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
          </NativeSelect>
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
            Quay lại
          </Button>
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Đang tạo…' : 'Tạo khóa học'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function CourseEditForm({
  course,
  close,
  saved,
  onConflict,
}: {
  course: Course;
  close: () => void;
  saved: () => void;
  onConflict: (message: string) => void;
}) {
  const [policy, setPolicy] = useState<Course['onboarding_policy']>(course.onboarding_policy);
  const [active, setActive] = useState(course.active);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const action = useAction();
  return (
    <Modal
      title="Cập nhật khóa học"
      close={close}
      busy={action.busy}
      initialFocusId="course-edit-policy"
    >
      <p className="text-xs text-muted-foreground">
        {course.code} · {course.title}. Thay đổi chính sách đầu vào chỉ áp dụng cho hồ sơ mới tạo từ
        khóa học này.
      </p>
      <form
        noValidate
        className="grid gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          const invalid: Record<string, string> = {};
          if (policy === course.onboarding_policy && active === course.active)
            invalid.onboarding_policy = 'Chọn chính sách đầu vào hoặc trạng thái khác hiện tại.';
          if (!reason.trim() || reason.trim().length > 1000)
            invalid.reason = 'Nhập lý do thay đổi từ 1 đến 1.000 ký tự.';
          setErrors(invalid);
          if (Object.keys(invalid).length) return;
          const body: Input<'/api/v1/courses/{id}', 'patch'> = {
            version: course.version,
            reason: reason.trim(),
            ...(policy !== course.onboarding_policy ? { onboarding_policy: policy } : {}),
            ...(active !== course.active ? { active } : {}),
          };
          void action.run(
            async () => {
              await request('/courses/' + encodeURIComponent(course.id), { method: 'PATCH', body });
              saved();
            },
            (caught) => {
              const msg = errorMessage(caught);
              if (errorCode(caught) === 'VERSION_CONFLICT') {
                onConflict(msg + ' Danh sách khóa học đã được tải lại với phiên bản mới nhất.');
              }
              return msg;
            },
          );
        }}
      >
        <Field id="course-edit-policy" label="Chính sách đầu vào" error={errors.onboarding_policy}>
          <NativeSelect
            id="course-edit-policy"
            value={policy}
            onChange={(event) => setPolicy(event.target.value as Course['onboarding_policy'])}
            disabled={action.busy}
          >
            <option value="flexible">{onboardingPolicies.flexible}</option>
            <option value="diagnostic_required">{onboardingPolicies.diagnostic_required}</option>
          </NativeSelect>
        </Field>
        <Field id="course-edit-active" label="Trạng thái khóa học">
          <NativeSelect
            id="course-edit-active"
            value={active ? 'active' : 'inactive'}
            onChange={(event) => setActive(event.target.value === 'active')}
            disabled={action.busy}
          >
            <option value="active">Đang áp dụng</option>
            <option value="inactive">Ngừng áp dụng</option>
          </NativeSelect>
        </Field>
        <Field id="course-edit-reason" label="Lý do thay đổi" error={errors.reason}>
          <Textarea
            id="course-edit-reason"
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={action.busy}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" disabled={action.busy} onClick={close}>
            Đóng
          </Button>
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Đang lưu…' : 'Lưu khóa học'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function Courses() {
  const [status, setStatus] = useState('active');
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const [creating, setCreating] = useState(false),
    [editing, setEditing] = useState<Course>(),
    [message, setMessage] = useState(''),
    [conflictError, setConflictError] = useState('');
  const { result, reload } = useLoad(`courses:${status}:${cursor ?? ''}`, (signal) => {
    const query = new URLSearchParams({ limit: '20' });
    if (status) query.set('status', status);
    if (cursor) query.set('cursor', cursor);
    return request<Output<'/api/v1/courses'>>('/courses?' + query.toString(), { signal });
  });

  return (
    <>
      <Heading
        title="Khóa học"
        aside={
          <Button type="button" onClick={() => setCreating(true)}>
            <IconPlus data-icon="inline-start" stroke={2} aria-hidden="true" />
            Thêm khóa học
          </Button>
        }
      />
      {message && <Notice>{message}</Notice>}
      {conflictError && <Notice error>{conflictError}</Notice>}
      <Card aria-labelledby="course-list-title">
        <CardHeader className="items-end">
          <CardTitle id="course-list-title">Danh sách khóa học</CardTitle>
          <div className="w-full sm:w-56">
            <Field id="course-status" label="Trạng thái khóa học">
              <NativeSelect
                id="course-status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setCursors([undefined]);
                }}
              >
                <option value="active">Đang áp dụng</option>
                <option value="inactive">Ngừng áp dụng</option>
                <option value="">Tất cả trạng thái</option>
              </NativeSelect>
            </Field>
          </div>
        </CardHeader>
        <CardContent>
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : (
            <>
              {!result.data.items.length ? (
                <Empty>
                  {status === 'inactive'
                    ? 'Chưa có khóa học ngừng áp dụng.'
                    : 'Chưa có khóa học theo bộ lọc này.'}
                </Empty>
              ) : (
                <div className="divide-y divide-border">
                  {result.data.items.map((course) => (
                    <article
                      key={course.id}
                      className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0"
                      aria-label={'Khóa học ' + course.title}
                    >
                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-foreground">{course.title}</h3>
                          <Badge variant="outline" className="font-mono text-[0.6875rem]">
                            {course.code}
                          </Badge>
                          <Badge
                            variant={course.active ? 'success' : 'secondary'}
                            className={cn('pill', course.active && 'positive')}
                            icon={
                              course.active ? (
                                <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
                              ) : (
                                <IconBan size={13} stroke={2} aria-hidden="true" />
                              )
                            }
                          >
                            {course.active ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                          </Badge>
                        </div>
                        <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                          <div>
                            <dt className="inline">Số buổi: </dt>
                            <dd className="inline font-semibold text-foreground">
                              {course.package_units} buổi
                            </dd>
                          </div>
                          <div>
                            <dt className="inline">Học phí: </dt>
                            <dd className="inline font-semibold text-foreground">
                              {vnd.format(course.price_vnd)}
                            </dd>
                          </div>
                          <div>
                            <dt className="inline">Đầu vào: </dt>
                            <dd className="inline font-medium text-foreground">
                              {onboardingPolicies[course.onboarding_policy]}
                            </dd>
                          </div>
                        </dl>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setMessage('');
                          setEditing(course);
                        }}
                      >
                        <IconEdit data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        Cập nhật khóa học
                      </Button>
                    </article>
                  ))}
                </div>
              )}
              <nav
                className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4"
                aria-label="Phân trang khóa học"
              >
                <span className="text-xs text-muted-foreground tabular-nums">
                  Trang {cursors.length}
                </span>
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
                    disabled={!result.data.next_cursor}
                    onClick={() => setCursors([...cursors, result.data.next_cursor ?? undefined])}
                  >
                    Trang sau
                  </Button>
                </div>
              </nav>
            </>
          )}
        </CardContent>
      </Card>
      {creating && (
        <CourseForm
          close={() => setCreating(false)}
          saved={() => {
            setCreating(false);
            setStatus('active');
            setCursors([undefined]);
            setMessage('Đã tạo khóa học. Bạn có thể chọn khóa học này khi tạo hồ sơ học.');
            reload();
          }}
        />
      )}
      {editing && (
        <CourseEditForm
          course={editing}
          close={() => setEditing(undefined)}
          saved={() => {
            setEditing(undefined);
            setConflictError('');
            setMessage('Đã cập nhật khóa học.');
            reload();
          }}
          onConflict={(errorText) => {
            setEditing(undefined);
            setMessage('');
            setConflictError(errorText);
            reload();
          }}
        />
      )}
    </>
  );
}
