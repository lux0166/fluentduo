import { useEffect, useRef, useState } from 'react';
import { IconArrowRight, IconSearch, IconX } from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import { collectPages, request, safeHttpsUrl, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorCode } from './copy';
import { fullDay, timeLabel } from './dates';
import { validPassword } from './setup-forms';
import { Empty, Field, Heading, LoadState, Modal, Notice, PasswordInput } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input as TextInput } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import './registration.css';

type Admission = Output<'/api/v1/admissions'>['items'][number];
const statusNames: Record<Admission['status'], string> = {
  pending: 'Chờ xem xét',
  needs_information: 'Cần bổ sung',
  accepted: 'Đã tiếp nhận',
  rejected: 'Không tiếp nhận',
};

export function AdmissionsAdmin() {
  const [search, setSearch] = useSearchParams();
  const requestedKind = search.get('loai') ?? '';
  const kind = requestedKind === 'student' || requestedKind === 'tutor' ? requestedKind : '';
  const requestedStatus = search.get('trang-thai') ?? 'pending';
  const status =
    requestedStatus === '' || Object.hasOwn(statusNames, requestedStatus)
      ? requestedStatus
      : 'pending';
  const query = search.get('q') ?? '';
  const [queryInput, setQueryInput] = useState(query);
  useEffect(() => {
    setQueryInput(query);
  }, [query]);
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
  const params = {
    ...(kind && { kind }),
    ...(status && { status }),
    ...(query && { q: query }),
  };
  const { result, reload } = useLoad(`admissions:${kind}:${status}:${query}`, (signal) =>
    collectPages<Admission>('/admissions', params, signal),
  );

  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Hồ sơ đăng ký"
        description="Xem đăng ký học, xét hồ sơ giáo viên và cấp tài khoản sau khi duyệt."
      />
      {message && <Notice>{message}</Notice>}
      {acceptedStudent && (
        <div className="setup-back">
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link to={'/admin/ho-so-moi?hoc-vien=' + acceptedStudent}>
              <span>Tạo hồ sơ học</span>
              <IconArrowRight className="size-4" data-icon="inline-end" />
            </Link>
          </Button>
        </div>
      )}
      <Card className="py-3 shadow-none">
        <CardContent className="px-4">
          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              const next = new URLSearchParams(search);
              const trimmed = queryInput.trim();
              if (trimmed) next.set('q', trimmed);
              else next.delete('q');
              setSearch(next);
            }}
          >
            <div className="flex flex-col gap-1">
              <Label htmlFor="admission-search" className="text-xs text-muted-foreground">
                Tìm kiếm
              </Label>
              <div className="relative">
                <IconSearch className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                <TextInput
                  id="admission-search"
                  type="search"
                  placeholder="Tên ứng viên hoặc email…"
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                  className="h-9 pl-8"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="admission-kind" className="text-xs text-muted-foreground">
                Loại hồ sơ
              </Label>
              <select
                id="admission-kind"
                value={kind}
                onChange={(event) => {
                  const next = new URLSearchParams(search);
                  if (event.target.value) next.set('loai', event.target.value);
                  else next.delete('loai');
                  setSearch(next);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Tất cả hồ sơ</option>
                <option value="student">Học viên</option>
                <option value="tutor">Giáo viên</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="admission-status" className="text-xs text-muted-foreground">
                Trạng thái
              </Label>
              <select
                id="admission-status"
                value={status}
                onChange={(event) => {
                  const next = new URLSearchParams(search);
                  if (event.target.value === 'pending') next.delete('trang-thai');
                  else next.set('trang-thai', event.target.value);
                  setSearch(next);
                }}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(statusNames).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end gap-2">
              <Button type="submit" variant="outline" size="sm" className="h-9">
                Tìm kiếm
              </Button>
              {query && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9 px-2"
                  aria-label="Xóa từ khóa"
                  onClick={() => {
                    const next = new URLSearchParams(search);
                    next.delete('q');
                    setQueryInput('');
                    setSearch(next);
                  }}
                >
                  <IconX className="size-4" />
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !result.data.length ? (
        <Empty>
          Không có hồ sơ theo bộ lọc đã chọn. Hãy chọn trạng thái khác hoặc xem tất cả hồ sơ.
        </Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {result.data.map((item) => (
            <Card key={item.id} className="py-4 shadow-none">
              <article
                className="flex h-full flex-col gap-4"
                aria-label={'Hồ sơ ' + item.display_name}
              >
                <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pb-0">
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                      {item.kind === 'tutor' ? 'Ứng tuyển giáo viên' : 'Đăng ký học'}
                    </p>
                    <CardTitle className="text-base font-semibold">{item.display_name}</CardTitle>
                  </div>
                  <Badge
                    variant={
                      item.status === 'accepted'
                        ? 'success'
                        : item.status === 'rejected'
                          ? 'danger'
                          : item.status === 'needs_information'
                            ? 'info'
                            : 'warning'
                    }
                  >
                    {statusNames[item.status]}
                  </Badge>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col gap-3 px-4 text-sm">
                  <dl className="detail-list">
                    <div>
                      <dt>Mã hồ sơ</dt>
                      <dd>
                        <code title={item.id}>{item.id.slice(0, 8)}</code>
                      </dd>
                    </div>
                    <div>
                      <dt>Email liên hệ</dt>
                      <dd>{item.email}</dd>
                    </div>
                    <div>
                      <dt>Thời điểm gửi</dt>
                      <dd>
                        {fullDay(item.created_at)} · {timeLabel(item.created_at)}
                      </dd>
                    </div>
                    <div>
                      <dt>Thời gian</dt>
                      <dd className="prose">{item.availability}</dd>
                    </div>
                    {item.kind === 'tutor' && (
                      <>
                        <div>
                          <dt>Chuyên môn</dt>
                          <dd>{item.specialties}</dd>
                        </div>
                        <div>
                          <dt>Kinh nghiệm</dt>
                          <dd>{item.experience_years} năm</dd>
                        </div>
                      </>
                    )}
                  </dl>
                  <h3>{item.kind === 'tutor' ? 'Cách giảng dạy' : 'Mục tiêu học'}</h3>
                  <p className="prose">{item.motivation}</p>
                  {(() => {
                    const profileLink = safeHttpsUrl(item.profile_url);
                    return (
                      profileLink && (
                        <a
                          className="text-link"
                          href={profileLink.href}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Mở CV hoặc hồ sơ giảng dạy ({profileLink.host})
                          <IconArrowRight size={16} aria-hidden="true" />
                        </a>
                      )
                    );
                  })()}
                  {item.review_note && (
                    <div className="review-box">
                      <h3>Ghi chú xét duyệt</h3>
                      <p className="prose">{item.review_note}</p>
                    </div>
                  )}
                  {item.user_id && (
                    <p className="muted">
                      Đã cấp tài khoản {item.kind === 'tutor' ? 'giáo viên' : 'học viên'}. Người
                      dùng cần đổi mật khẩu khi đăng nhập lần đầu.
                    </p>
                  )}
                  {item.kind === 'student' && item.status === 'accepted' && item.user_id && (
                    <Link
                      className="button secondary"
                      to={'/admin/ho-so-moi?hoc-vien=' + item.user_id}
                    >
                      Tạo hồ sơ học
                      <IconArrowRight size={17} aria-hidden="true" />
                    </Link>
                  )}
                  {(item.status === 'pending' || item.status === 'needs_information') && (
                    <button
                      className="button secondary"
                      onClick={() => {
                        action.clearError();
                        setNote('');
                        setPasswordError('');
                        setDecision('needs_information');
                        setSelected(item);
                      }}
                    >
                      Xem xét hồ sơ
                      <IconArrowRight size={17} aria-hidden="true" />
                    </button>
                  )}
                </CardContent>
              </article>
            </Card>
          ))}
        </div>
      )}
      {selected && (
        <Modal
          title={selected.kind === 'tutor' ? 'Xét duyệt giáo viên' : 'Tiếp nhận học viên'}
          close={() => setSelected(undefined)}
          busy={action.busy}
        >
          <div className="admission-review">
            <p>
              <strong>{selected.display_name}</strong> · {selected.email}
            </p>
            <p className="muted">
              Mã hồ sơ: <code>{selected.id}</code> · {fullDay(selected.created_at)} ·{' '}
              {timeLabel(selected.created_at)}
            </p>
            <p className="muted">
              Ghi chú này chỉ lưu trong hồ sơ. Hãy liên hệ người đăng ký để trao đổi kết quả.
            </p>
            <form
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
                <select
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
                </select>
              </Field>
              <Field
                id="review-note"
                label="Ghi chú xét duyệt"
                help="Ghi rõ thông tin còn thiếu hoặc lý do duyệt, từ chối hồ sơ."
              >
                <textarea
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
              <div className="form-actions">
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => setSelected(undefined)}
                  disabled={action.busy}
                >
                  Quay lại
                </button>
                <button
                  className="button primary"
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
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
