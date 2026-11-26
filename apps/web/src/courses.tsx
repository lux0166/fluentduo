import { useEffect, useState } from 'react';
import { IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import { useSearchParams } from 'react-router';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorCode, errorMessage, onboardingPolicies } from './copy';
import { focusField, serverFields, uncertainWrite, vnd } from './setup-forms';
import { Empty, Field, Heading, LoadState, Modal, Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import './setup.css';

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
      <p className="muted">Số buổi và học phí này được lưu vào hồ sơ học khi chọn khóa học.</p>
      <form
        noValidate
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
            <input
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
          <select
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
          </select>
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Quay lại
          </button>
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang tạo…' : 'Tạo khóa học'}
          </button>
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
  onConflict: () => void;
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
      <p className="muted">
        {course.code} · {course.title}. Thay đổi chính sách đầu vào chỉ áp dụng cho hồ sơ mới tạo từ
        khóa học này.
      </p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const invalid: Record<string, string> = {};
          if (policy === course.onboarding_policy && active === course.active)
            invalid.onboarding_policy = 'Chọn chính sách đầu vào hoặc trạng thái khác hiện tại.';
          if (!reason.trim() || reason.trim().length > 1000)
            invalid.reason = 'Nhập lý do thay đổi từ 1 đến 1.000 ký tự.';
          setErrors(invalid);
          focusField('course-edit-', {
            ...(invalid.onboarding_policy && { policy: invalid.onboarding_policy }),
            ...(invalid.reason && { reason: invalid.reason }),
          });
          if (Object.keys(invalid).length) return;
          const body: Input<'/api/v1/courses/{id}', 'patch'> = {
            version: course.version,
            reason: reason.trim(),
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
        }}
      >
        <Field id="course-edit-policy" label="Chính sách đầu vào" error={errors.onboarding_policy}>
          <select
            id="course-edit-policy"
            value={policy}
            onChange={(event) => setPolicy(event.target.value as Course['onboarding_policy'])}
            disabled={action.busy}
          >
            <option value="flexible">{onboardingPolicies.flexible}</option>
            <option value="diagnostic_required">{onboardingPolicies.diagnostic_required}</option>
          </select>
        </Field>
        <Field id="course-edit-active" label="Trạng thái khóa học">
          <select
            id="course-edit-active"
            value={active ? 'active' : 'inactive'}
            onChange={(event) => setActive(event.target.value === 'active')}
            disabled={action.busy}
          >
            <option value="active">Đang áp dụng</option>
            <option value="inactive">Ngừng áp dụng</option>
          </select>
        </Field>
        <Field id="course-edit-reason" label="Lý do thay đổi" error={errors.reason}>
          <textarea
            id="course-edit-reason"
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={action.busy}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" disabled={action.busy} onClick={close}>
            Đóng
          </button>
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang lưu…' : 'Lưu khóa học'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function Courses() {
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
  const [creating, setCreating] = useState(false),
    [editing, setEditing] = useState<Course>(),
    [message, setMessage] = useState('');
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
      <Heading
        title="Khóa học"
        description="Quản lý số buổi và học phí dùng khi tạo hồ sơ học."
        aside={
          <Button type="button" size="sm" className="gap-1.5" onClick={() => setCreating(true)}>
            <IconPlus className="size-4" data-icon="inline-start" />
            <span>Thêm khóa học</span>
          </Button>
        }
      />
      {message && <Notice>{message}</Notice>}
      <Card aria-labelledby="course-list-title" className="gap-4 py-4 shadow-none">
        <CardHeader className="flex flex-col gap-3 px-4 pb-0 lg:flex-row lg:items-end lg:justify-between">
          <CardTitle id="course-list-title" className="text-base font-semibold">
            Danh sách khóa học
          </CardTitle>

          <form
            className="flex flex-wrap items-end gap-2.5"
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
            <div className="flex flex-col gap-1">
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
                  className="h-9 w-[210px] pl-8"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="course-status" className="text-xs text-muted-foreground">
                Trạng thái khóa học
              </Label>
              <select
                id="course-status"
                value={status}
                onChange={(event) => updateStatus(event.target.value)}
                className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="active">Đang áp dụng</option>
                <option value="inactive">Ngừng áp dụng</option>
                <option value="">Tất cả trạng thái</option>
              </select>
            </div>

            <Button type="submit" variant="outline" size="sm" className="h-9">
              Tìm
            </Button>
            {query && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 px-2"
                aria-label="Xóa từ khóa"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete('q');
                  setQueryInput('');
                  setCursors([undefined]);
                  setSearchParams(next);
                }}
              >
                <IconX className="size-4" />
              </Button>
            )}
          </form>
        </CardHeader>

        <CardContent className="flex flex-col gap-4 px-4">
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
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Mã</TableHead>
                        <TableHead>Tên khóa học</TableHead>
                        <TableHead>Số buổi</TableHead>
                        <TableHead>Học phí</TableHead>
                        <TableHead>Đầu vào</TableHead>
                        <TableHead>Trạng thái</TableHead>
                        <TableHead className="text-right">Thao tác</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.data.items.map((course) => (
                        <TableRow key={course.id} aria-label={'Khóa học ' + course.title}>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {course.code}
                          </TableCell>
                          <TableCell className="font-medium">{course.title}</TableCell>
                          <TableCell className="tabular-nums">
                            {course.package_units} buổi
                          </TableCell>
                          <TableCell className="font-semibold tabular-nums">
                            {vnd.format(course.price_vnd)}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {onboardingPolicies[course.onboarding_policy]}
                          </TableCell>
                          <TableCell>
                            <Badge variant={course.active ? 'default' : 'secondary'}>
                              {course.active ? 'Đang áp dụng' : 'Ngừng áp dụng'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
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
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {(cursors.length > 1 || result.data.next_cursor) && (
                <nav
                  className="flex items-center justify-between gap-3 pt-1"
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
                      disabled={!result.data.next_cursor}
                      onClick={() => setCursors([...cursors, result.data.next_cursor ?? undefined])}
                    >
                      Trang sau
                    </Button>
                  </div>
                </nav>
              )}
            </>
          )}
        </CardContent>
      </Card>
      {creating && (
        <CourseForm
          close={() => setCreating(false)}
          saved={() => {
            setCreating(false);
            updateStatus('active');
            setMessage('Đã tạo khóa học. Bạn có thể chọn khóa học này khi tạo hồ sơ học.');
            reload();
          }}
        />
      )}
      {editing && (
        <CourseEditForm
          course={editing}
          close={() => setEditing(undefined)}
          onConflict={reload}
          saved={() => {
            setEditing(undefined);
            setMessage('Đã cập nhật khóa học.');
            reload();
          }}
        />
      )}
    </div>
  );
}
