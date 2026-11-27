import { useEffect, useId, useRef, useState } from 'react';
import {
  IconAlertCircle,
  IconArrowRight,
  IconBan,
  IconCircleCheck,
  IconClock,
  IconExternalLink,
} from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import { collectPages, request, safeHttpsUrl, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorCode } from './copy';
import { fullDay, timeLabel } from './dates';
import { invalidateTeachersCache } from './enrollments';
import { cn } from './lib/utils';
import { validPassword } from './setup-forms';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from './components/ui/card';
import { NativeSelect } from './components/ui/native-select';
import { Textarea } from './components/ui/textarea';
import { Empty, Field, Heading, LoadState, Modal, Notice, PasswordInput } from './ui';

type Admission = Output<'/api/v1/admissions'>['items'][number];
const statusNames: Record<Admission['status'], string> = {
  pending: 'Chờ xem xét',
  needs_information: 'Cần bổ sung',
  accepted: 'Đã tiếp nhận',
  rejected: 'Không tiếp nhận',
};

export function AdmissionsAdmin() {
  const newTabHintId = useId();
  const [search, setSearch] = useSearchParams();
  const [kind, setKind] = useState('');
  const requestedStatus = search.get('trang-thai') ?? 'pending';
  const status =
    requestedStatus === '' || Object.hasOwn(statusNames, requestedStatus)
      ? requestedStatus
      : 'pending';
  const [selected, setSelected] = useState<Admission>();
  const [decision, setDecision] = useState<'accepted' | 'needs_information' | 'rejected'>(
    'needs_information',
  );
  const [note, setNote] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [message, setMessage] = useState('');
  const [acceptedStudent, setAcceptedStudent] = useState<string>();
  const reloadController = useRef<AbortController | null>(null);
  useEffect(() => () => reloadController.current?.abort(), []);
  const action = useAction();
  const params = { ...(kind && { kind }), ...(status && { status }) };
  const { result, reload } = useLoad('admissions:' + kind + ':' + status, (signal) =>
    collectPages<Admission>('/admissions', params, signal),
  );

  return (
    <>
      <Heading title="Hồ sơ đăng ký" />
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>
      {message && <Notice>{message}</Notice>}
      {acceptedStudent && (
        <div className="mb-4">
          <Button variant="outline" asChild>
            <Link to={'/admin/ho-so-moi?hoc-vien=' + acceptedStudent}>
              Tạo hồ sơ học
              <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
            </Link>
          </Button>
        </div>
      )}

      <Card className="mb-5">
        <CardContent className="grid grid-cols-1 gap-3 pt-5 sm:grid-cols-2 lg:max-w-xl">
          <Field id="admission-kind" label="Loại hồ sơ">
            <NativeSelect
              id="admission-kind"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="">Tất cả hồ sơ</option>
              <option value="student">Học viên</option>
              <option value="tutor">Giáo viên</option>
            </NativeSelect>
          </Field>
          <Field id="admission-status" label="Trạng thái">
            <NativeSelect
              id="admission-status"
              value={status}
              onChange={(event) => {
                const next = new URLSearchParams(search);
                if (event.target.value === 'pending') next.delete('trang-thai');
                else next.set('trang-thai', event.target.value);
                setSearch(next);
              }}
            >
              <option value="">Tất cả trạng thái</option>
              {Object.entries(statusNames).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </CardContent>
      </Card>

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !result.data.length ? (
        <Empty>
          Không có hồ sơ theo bộ lọc đã chọn. Hãy chọn trạng thái khác hoặc xem tất cả hồ sơ.
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {result.data.map((item) => {
            const statusVariant =
              item.status === 'accepted'
                ? 'success'
                : item.status === 'pending'
                  ? 'warning'
                  : item.status === 'needs_information'
                    ? 'info'
                    : 'secondary';
            const statusIcon =
              item.status === 'accepted' ? (
                <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
              ) : item.status === 'pending' ? (
                <IconClock size={13} stroke={2} aria-hidden="true" />
              ) : item.status === 'needs_information' ? (
                <IconAlertCircle size={13} stroke={2} aria-hidden="true" />
              ) : (
                <IconBan size={13} stroke={2} aria-hidden="true" />
              );
            const profileLink = safeHttpsUrl(item.profile_url);

            return (
              <Card
                key={item.id}
                aria-label={'Hồ sơ ' + item.display_name}
                className="justify-between"
              >
                <div>
                  <CardHeader className="items-start">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle>{item.display_name}</CardTitle>
                        <Badge variant="outline">
                          {item.kind === 'tutor' ? 'Ứng tuyển giáo viên' : 'Đăng ký học'}
                        </Badge>
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">{item.email}</p>
                    </div>
                    <CardAction>
                      <Badge
                        variant={statusVariant}
                        icon={statusIcon}
                        className={cn(
                          'pill',
                          item.status === 'accepted' && 'positive',
                          item.status === 'pending' && 'pending',
                        )}
                      >
                        {statusNames[item.status]}
                      </Badge>
                    </CardAction>
                  </CardHeader>

                  <CardContent className="flex flex-col gap-3 text-sm">
                    <dl className="divide-y divide-border text-xs">
                      <div className="grid grid-cols-[120px_1fr] gap-2 py-2 first:pt-0">
                        <dt className="text-muted-foreground">Mã hồ sơ</dt>
                        <dd className="font-mono text-foreground">
                          <code title={item.id}>{item.id.slice(0, 8)}</code>
                        </dd>
                      </div>
                      <div className="grid grid-cols-[120px_1fr] gap-2 py-2">
                        <dt className="text-muted-foreground">Thời điểm gửi</dt>
                        <dd className="text-foreground tabular-nums">
                          {fullDay(item.created_at)} · {timeLabel(item.created_at)}
                        </dd>
                      </div>
                      <div className="grid grid-cols-[120px_1fr] gap-2 py-2">
                        <dt className="text-muted-foreground">Thời gian</dt>
                        <dd className="whitespace-pre-wrap text-foreground">{item.availability}</dd>
                      </div>
                      {item.kind === 'tutor' && (
                        <>
                          <div className="grid grid-cols-[120px_1fr] gap-2 py-2">
                            <dt className="text-muted-foreground">Chuyên môn</dt>
                            <dd className="text-foreground">{item.specialties}</dd>
                          </div>
                          <div className="grid grid-cols-[120px_1fr] gap-2 py-2">
                            <dt className="text-muted-foreground">Kinh nghiệm</dt>
                            <dd className="text-foreground tabular-nums">
                              {item.experience_years} năm
                            </dd>
                          </div>
                        </>
                      )}
                    </dl>

                    <div className="border-t border-border pt-2.5">
                      <h3 className="text-xs font-semibold text-muted-foreground">
                        {item.kind === 'tutor' ? 'Cách giảng dạy' : 'Mục tiêu học'}
                      </h3>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                        {item.motivation}
                      </p>
                    </div>

                    {profileLink && (
                      <a
                        className="inline-flex min-h-11 self-start items-center gap-1.5 text-xs font-semibold text-foreground underline-offset-4 hover:underline"
                        href={profileLink.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-describedby={newTabHintId}
                      >
                        <IconExternalLink size={15} stroke={1.75} aria-hidden="true" />
                        Mở CV hoặc hồ sơ giảng dạy ({profileLink.host})
                      </a>
                    )}

                    {item.review_note && (
                      <div className="review-box rounded-lg border border-border bg-muted/50 p-3">
                        <h3 className="text-xs font-semibold text-muted-foreground">
                          Ghi chú xét duyệt
                        </h3>
                        <p className="mt-1 whitespace-pre-wrap text-xs text-foreground">
                          {item.review_note}
                        </p>
                      </div>
                    )}

                    {item.user_id && (
                      <p className="text-xs text-muted-foreground">
                        Đã cấp tài khoản {item.kind === 'tutor' ? 'giáo viên' : 'học viên'}. Người
                        dùng cần đổi mật khẩu khi đăng nhập lần đầu.
                      </p>
                    )}
                  </CardContent>
                </div>

                {((item.kind === 'student' && item.status === 'accepted' && item.user_id) ||
                  item.status === 'pending' ||
                  item.status === 'needs_information') && (
                  <CardFooter className="justify-end">
                    {item.kind === 'student' && item.status === 'accepted' && item.user_id && (
                      <Button variant="outline" size="sm" asChild>
                        <Link to={'/admin/ho-so-moi?hoc-vien=' + item.user_id}>
                          Tạo hồ sơ học
                          <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                        </Link>
                      </Button>
                    )}
                    {(item.status === 'pending' || item.status === 'needs_information') && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          action.clearError();
                          setNote('');
                          setPasswordError('');
                          setDecision('needs_information');
                          setSelected(item);
                        }}
                      >
                        Xem xét hồ sơ
                        <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                      </Button>
                    )}
                  </CardFooter>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {selected && (
        <Modal
          title={selected.kind === 'tutor' ? 'Xét duyệt giáo viên' : 'Tiếp nhận học viên'}
          close={() => setSelected(undefined)}
          busy={action.busy}
        >
          <div className="flex flex-col gap-3">
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <p className="font-semibold text-foreground">
                {selected.display_name} · {selected.email}
              </p>
              <p className="mt-1 text-muted-foreground tabular-nums">
                Mã hồ sơ: <code>{selected.id}</code> · {fullDay(selected.created_at)} ·{' '}
                {timeLabel(selected.created_at)}
              </p>
            </div>
            <form
              className="grid gap-3.5"
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                const temporaryPassword = String(fields.get('temporary_password') ?? '');
                setPasswordError('');
                if (decision === 'accepted' && !validPassword(temporaryPassword)) {
                  setPasswordError(
                    'Nhập mật khẩu tạm từ 12 đến 128 ký tự, không chỉ gồm khoảng trắng.',
                  );
                  event.currentTarget
                    .querySelector<HTMLInputElement>('#temporary-password')
                    ?.focus();
                  return;
                }
                const body: Input<'/api/v1/admissions/{id}/decisions'> =
                  decision === 'accepted'
                    ? {
                        status: decision,
                        version: selected.version,
                        note: note.trim(),
                        temporary_password: temporaryPassword,
                      }
                    : { status: decision, version: selected.version, note: note.trim() };
                void action.run(async () => {
                  try {
                    const updated = await request<Admission>(
                      '/admissions/' + selected.id + '/decisions',
                      {
                        method: 'POST',
                        body,
                      },
                    );
                    if (updated.kind === 'tutor' && updated.status === 'accepted') {
                      invalidateTeachersCache();
                    }
                    setAcceptedStudent(
                      updated.kind === 'student' && updated.status === 'accepted'
                        ? (updated.user_id ?? undefined)
                        : undefined,
                    );
                    setMessage(
                      decision === 'accepted'
                        ? 'Đã tiếp nhận hồ sơ và cấp tài khoản. Hãy gửi thông tin đăng nhập cho người đăng ký sau khi xác minh email.'
                        : decision === 'needs_information'
                          ? 'Đã lưu yêu cầu bổ sung. Hãy liên hệ người đăng ký và nêu rõ thông tin còn thiếu.'
                          : 'Đã lưu kết quả không tiếp nhận hồ sơ.',
                    );
                    setSelected(undefined);
                    reload();
                  } catch (error) {
                    if (errorCode(error) === 'VERSION_CONFLICT') {
                      reloadController.current?.abort();
                      const controller = new AbortController();
                      reloadController.current = controller;
                      const items = await collectPages<Admission>(
                        '/admissions',
                        {},
                        AbortSignal.any([controller.signal, timeoutSignal()]),
                      );
                      const fresh = items.find((item) => item.id === selected.id);
                      if (fresh) setSelected(fresh);
                      reload();
                    }
                    throw error;
                  }
                });
              }}
            >
              <Field id="admission-decision" label="Kết quả xét duyệt">
                <NativeSelect
                  id="admission-decision"
                  value={decision}
                  onChange={(event) => {
                    setPasswordError('');
                    setDecision(event.target.value as typeof decision);
                  }}
                  disabled={
                    action.busy || selected.status === 'accepted' || selected.status === 'rejected'
                  }
                >
                  <option value="needs_information">Yêu cầu bổ sung thông tin</option>
                  <option value="accepted">
                    {selected.kind === 'tutor'
                      ? 'Phê duyệt và cấp tài khoản giáo viên'
                      : 'Tiếp nhận và cấp tài khoản học viên'}
                  </option>
                  <option value="rejected">Không tiếp nhận hồ sơ</option>
                </NativeSelect>
              </Field>
              <Field
                id="review-note"
                label="Ghi chú xét duyệt"
                help="Ghi rõ thông tin còn thiếu hoặc lý do duyệt, từ chối hồ sơ."
              >
                <Textarea
                  id="review-note"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  rows={3}
                  maxLength={2000}
                  required
                  disabled={action.busy}
                />
              </Field>
              {decision === 'accepted' && (
                <>
                  <Notice>
                    {selected.kind === 'tutor'
                      ? 'Xác nhận sẽ tạo tài khoản giáo viên cho email trên hồ sơ.'
                      : 'Xác nhận sẽ tạo tài khoản học viên. Học viên cần có hồ sơ học, giáo viên phụ trách và số buổi trước khi đặt lịch.'}{' '}
                    Người dùng phải đổi mật khẩu khi đăng nhập lần đầu.
                  </Notice>
                  <Field
                    id="temporary-password"
                    label="Mật khẩu tạm"
                    help="Dùng từ 12 đến 128 ký tự."
                    error={passwordError}
                  >
                    <PasswordInput
                      id="temporary-password"
                      name="temporary_password"
                      autoComplete="new-password"
                      minLength={12}
                      maxLength={128}
                      required
                      disabled={action.busy}
                      onChange={() => setPasswordError('')}
                    />
                  </Field>
                </>
              )}
              {action.error && <Notice error>{action.error}</Notice>}
              {(selected.status === 'accepted' || selected.status === 'rejected') && (
                <Notice error>
                  Hồ sơ đã được người khác xử lý. Hãy đóng hộp thoại để xem kết quả.
                </Notice>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => setSelected(undefined)}
                  disabled={action.busy}
                >
                  Quay lại
                </Button>
                <Button
                  type="submit"
                  disabled={
                    action.busy ||
                    !note.trim() ||
                    selected.status === 'accepted' ||
                    selected.status === 'rejected'
                  }
                >
                  {action.busy
                    ? 'Đang lưu…'
                    : decision === 'accepted'
                      ? 'Xác nhận và cấp tài khoản'
                      : 'Lưu kết quả'}
                </Button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </>
  );
}
