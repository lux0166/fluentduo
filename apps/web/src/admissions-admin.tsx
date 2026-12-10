import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  IconAlertCircle,
  IconArrowRight,
  IconCircleCheck,
  IconClipboardList,
  IconClockHour4,
  IconEye,
  IconEyeOff,
  IconSearch,
  IconX,
} from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import {
  collectPages,
  listPath,
  request,
  safeHttpsUrl,
  timeoutSignal,
  useAction,
  useLoad,
} from './api';
import type { Input, Output } from './api';
import { hasAdminPermission, useAdminUser } from './admin/admin-permissions';
import { AdminSelect } from './admin/admin-select';
import { errorCode } from './copy';
import { fullDay, timeLabel } from './dates';
import { validPassword } from './setup-forms';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/ui/card';
import { Checkbox } from '@/admin/ui/checkbox';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Separator } from '@/admin/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/admin/ui/sheet';
import { Spinner } from '@/admin/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '@/admin/ui/tabs';
import { Textarea } from '@/admin/ui/textarea';

type AdmissionsPage = Output<'/api/v1/admissions'>;
type Admission = AdmissionsPage['items'][number];

const STATUS_NAMES: Record<Admission['status'], string> = {
  pending: 'Chờ xem xét',
  needs_information: 'Cần bổ sung',
  accepted: 'Đã tiếp nhận',
  rejected: 'Không tiếp nhận',
};

const STATUS_BADGE_VARIANTS: Record<
  Admission['status'],
  'warning' | 'info' | 'success' | 'danger'
> = {
  pending: 'warning',
  needs_information: 'info',
  accepted: 'success',
  rejected: 'danger',
};

/** Admin Admissions review page (/admin/dang-ky). */
export function AdmissionsAdmin() {
  const adminUser = useAdminUser();
  const canManageAdmissions =
    adminUser === undefined || hasAdminPermission(adminUser, 'admissions.manage');
  const canManageAcademics =
    adminUser === undefined || hasAdminPermission(adminUser, 'academics.manage');
  const [search, setSearch] = useSearchParams();
  const requestedKind = search.get('loai') ?? '';
  const kind = requestedKind === 'student' || requestedKind === 'tutor' ? requestedKind : '';
  const requestedStatus = search.get('trang-thai') ?? 'pending';
  const status =
    requestedStatus === '' || Object.hasOwn(STATUS_NAMES, requestedStatus)
      ? requestedStatus
      : 'pending';
  const query = search.get('q') ?? '';
  const [queryInput, setQueryInput] = useState(query);
  useEffect(() => {
    setQueryInput(query);
  }, [query]);

  const [selected, setSelected] = useState<Admission>();
  const applicantSetsPassword = selected?.has_applicant_password === true;
  const [decision, setDecision] = useState<'accepted' | 'needs_information' | 'rejected'>(
    'needs_information',
  );
  const [note, setNote] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [message, setMessage] = useState('');
  const [acceptedStudent, setAcceptedStudent] = useState<string>();
  const [statusCounts, setStatusCounts] = useState<
    Partial<Record<'pending' | 'needs_information' | 'accepted', number>>
  >({});

  const reloadController = useRef<AbortController | null>(null);
  useEffect(() => () => reloadController.current?.abort(), []);
  const action = useAction();

  const params = {
    ...(kind && { kind }),
    ...(status && { status }),
    ...(query && { q: query }),
  };

  const { result, reload } = useLoad(`admissions:${kind}:${status}:${query}`, async (signal) => {
    const first = await request<AdmissionsPage>(
      listPath('/admissions', { ...params, limit: '50' }),
      { signal },
    );
    const items: Admission[] = [...first.items];
    let cursor = first.next_cursor;
    for (let page = 1; page < 40 && cursor; page += 1) {
      const next = await request<AdmissionsPage>(
        listPath('/admissions', { ...params, limit: '50', cursor }),
        { signal },
      );
      items.push(...next.items);
      cursor = next.next_cursor;
    }
    return {
      items,
      countsByStatus: first.counts_by_status,
    };
  });

  useEffect(() => {
    if (result.state !== 'ready') return;
    if (result.data.countsByStatus) {
      setStatusCounts({
        pending: result.data.countsByStatus.pending,
        needs_information: result.data.countsByStatus.needs_information,
        accepted: result.data.countsByStatus.accepted,
      });
      return;
    }
    if (kind || query) return;
    const rows = result.data.items;
    if (status === '') {
      setStatusCounts({
        pending: rows.filter((item) => item.status === 'pending').length,
        needs_information: rows.filter((item) => item.status === 'needs_information').length,
        accepted: rows.filter((item) => item.status === 'accepted').length,
      });
    } else if (status === 'pending' || status === 'needs_information' || status === 'accepted') {
      setStatusCounts((prev) => ({ ...prev, [status]: rows.length }));
    }
  }, [result, status, kind, query]);

  function updateStatusParam(nextStatus: string) {
    const next = new URLSearchParams(search);
    if (nextStatus === 'pending') next.delete('trang-thai');
    else next.set('trang-thai', nextStatus);
    setSearch(next);
  }

  function handleDecisionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const fields = new FormData(event.currentTarget);
    if (decision === 'accepted' && applicantSetsPassword && !fields.has('email_verified')) return;
    const temporaryPassword = String(fields.get('temporary_password') ?? '');
    setPasswordError('');
    if (decision === 'accepted' && !applicantSetsPassword && !validPassword(temporaryPassword)) {
      setPasswordError('Nhập mật khẩu tạm từ 12 đến 128 ký tự, không chỉ gồm khoảng trắng.');
      event.currentTarget.querySelector<HTMLInputElement>('#temporary-password')?.focus();
      return;
    }
    const body: Input<'/api/v1/admissions/{id}/decisions'> =
      decision === 'accepted'
        ? {
            status: decision,
            version: selected.version,
            note: note.trim(),
            ...(applicantSetsPassword
              ? { email_verified: true as const }
              : { temporary_password: temporaryPassword }),
          }
        : { status: decision, version: selected.version, note: note.trim() };

    void action.run(async () => {
      try {
        const updated = await request<Admission>('/admissions/' + selected.id + '/decisions', {
          method: 'POST',
          body,
        });
        setAcceptedStudent(
          updated.kind === 'student' && updated.status === 'accepted'
            ? (updated.user_id ?? undefined)
            : undefined,
        );
        setMessage(
          decision === 'accepted'
            ? applicantSetsPassword
              ? 'Đã tiếp nhận hồ sơ, cấp tài khoản và gửi email xác nhận cho người đăng ký.'
              : 'Đã tiếp nhận hồ sơ, cấp tài khoản và gửi email hướng dẫn đăng nhập cho người đăng ký.'
            : decision === 'needs_information'
              ? 'Đã lưu yêu cầu bổ sung và gửi email kèm liên kết bổ sung hồ sơ (hiệu lực 7 ngày) cho người đăng ký.'
              : 'Đã lưu kết quả không tiếp nhận hồ sơ và gửi email thông báo cho người đăng ký.',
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
  }

  const pendingCount = statusCounts.pending;
  const needsInfoCount = statusCounts.needs_information;
  const acceptedCount = statusCounts.accepted;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Hồ sơ đăng ký</h1>
          <p className="text-sm text-muted-foreground">Xem xét đăng ký và cấp tài khoản.</p>
        </div>
        {acceptedStudent && canManageAcademics && (
          <Button asChild variant="outline" size="sm">
            <Link to={'/admin/ho-so-moi?hoc-vien=' + acceptedStudent}>
              Tạo hồ sơ học
              <IconArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </div>

      {message && (
        <Alert role="status">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}

      <section aria-label="Tổng quan hồ sơ đăng ký" className="grid gap-4 sm:grid-cols-3">
        <Card className="gap-2 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Chờ duyệt
            </CardTitle>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconClockHour4 className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {pendingCount ?? '—'}
            </div>
          </CardContent>
        </Card>

        <Card className="gap-2 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Cần bổ sung
            </CardTitle>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconAlertCircle className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {needsInfoCount ?? '—'}
            </div>
          </CardContent>
        </Card>

        <Card className="gap-2 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Đã duyệt
            </CardTitle>
            <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconCircleCheck className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {acceptedCount ?? '—'}
            </div>
          </CardContent>
        </Card>
      </section>

      <Card className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-3 border-b px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base font-semibold">Danh sách hồ sơ</CardTitle>

            <Tabs
              value={status || 'all'}
              onValueChange={(value) => updateStatusParam(value === 'all' ? '' : value)}
            >
              <TabsList className="h-auto flex-wrap">
                <TabsTrigger value="pending">Chờ duyệt</TabsTrigger>
                <TabsTrigger value="needs_information">Cần bổ sung</TabsTrigger>
                <TabsTrigger value="accepted">Đã duyệt</TabsTrigger>
                <TabsTrigger value="rejected">Từ chối</TabsTrigger>
                <TabsTrigger value="all">Tất cả</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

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
            <div className="flex min-w-0 flex-col gap-1">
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
                  className="pl-8"
                />
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="admission-kind" className="text-xs text-muted-foreground">
                Loại hồ sơ
              </Label>
              <AdminSelect
                id="admission-kind"
                value={kind}
                onChange={(event) => {
                  const next = new URLSearchParams(search);
                  if (event.target.value) next.set('loai', event.target.value);
                  else next.delete('loai');
                  setSearch(next);
                }}
              >
                <option value="">Tất cả hồ sơ</option>
                <option value="student">Học viên</option>
                <option value="tutor">Giáo viên</option>
              </AdminSelect>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="admission-status" className="text-xs text-muted-foreground">
                Trạng thái
              </Label>
              <AdminSelect
                id="admission-status"
                value={status}
                onChange={(event) => updateStatusParam(event.target.value)}
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(STATUS_NAMES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </AdminSelect>
            </div>

            <div className="flex items-end gap-2">
              <Button type="submit" variant="outline" size="sm" className="h-9">
                Tìm kiếm
              </Button>
              {query && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="h-9 w-9"
                  aria-label="Xóa từ khóa"
                  onClick={() => {
                    const next = new URLSearchParams(search);
                    next.delete('q');
                    setQueryInput('');
                    setSearch(next);
                  }}
                >
                  <IconX />
                </Button>
              )}
            </div>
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
                    <IconClipboardList />
                  </EmptyMedia>
                  <EmptyTitle className="text-base font-medium">Không có hồ sơ</EmptyTitle>
                  <EmptyDescription>
                    Không có hồ sơ theo bộ lọc đã chọn. Hãy chọn trạng thái khác hoặc xem tất cả hồ
                    sơ.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </div>
          ) : (
            <div>
              <div className="hidden border-b bg-muted/35 px-5 py-2.5 text-xs font-medium text-muted-foreground lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,1.5fr)_minmax(0,0.9fr)_auto] lg:items-center lg:gap-4">
                <div>Ứng viên</div>
                <div>Loại & Thời gian</div>
                <div>Nhu cầu & Chuyên môn</div>
                <div>Trạng thái</div>
                <div className="text-right">Thao tác</div>
              </div>

              <div className="divide-y divide-border">
                {result.data.items.map((item) => {
                  const profileLink = safeHttpsUrl(item.profile_url);
                  return (
                    <article
                      key={item.id}
                      aria-label={'Hồ sơ ' + item.display_name}
                      className="grid grid-cols-1 gap-3 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,1.5fr)_minmax(0,0.9fr)_auto] lg:items-center lg:gap-4"
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium text-foreground break-words">
                          {item.display_name}
                        </span>
                        <span className="text-xs text-muted-foreground break-all">
                          {item.email}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          #{item.id.slice(0, 8)}
                        </span>
                      </div>

                      <div className="flex min-w-0 flex-col gap-0.5 text-xs">
                        <span className="font-medium text-foreground">
                          {item.kind === 'tutor' ? 'Ứng tuyển giáo viên' : 'Đăng ký học'}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {fullDay(item.created_at)} · {timeLabel(item.created_at)}
                        </span>
                      </div>

                      <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                        <span className="line-clamp-2 text-foreground">{item.motivation}</span>
                        <span>Thời gian: {item.availability}</span>
                        {item.kind === 'tutor' && (
                          <span>
                            {item.specialties} · {item.experience_years} năm KN
                          </span>
                        )}
                        {profileLink && (
                          <>
                            <a
                              className="inline-flex w-fit items-center gap-1 font-medium text-primary hover:underline"
                              href={profileLink.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-describedby={'admission-profile-new-tab-' + item.id}
                            >
                              Hồ sơ ({profileLink.host})
                              <IconArrowRight className="size-3.5" />
                            </a>
                            <span id={'admission-profile-new-tab-' + item.id} className="sr-only">
                              Mở trong tab mới
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-col items-start gap-1">
                        <Badge variant={STATUS_BADGE_VARIANTS[item.status]}>
                          {STATUS_NAMES[item.status]}
                        </Badge>
                        {item.user_id && (
                          <span className="text-[11px] text-muted-foreground">
                            Đã cấp tài khoản
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                        {canManageAcademics &&
                          item.kind === 'student' &&
                          item.status === 'accepted' &&
                          item.user_id && (
                            <Button asChild variant="outline" size="sm">
                              <Link to={'/admin/ho-so-moi?hoc-vien=' + item.user_id}>
                                Tạo hồ sơ học
                                <IconArrowRight data-icon="inline-end" />
                              </Link>
                            </Button>
                          )}
                        {canManageAdmissions &&
                          (item.status === 'pending' || item.status === 'needs_information') && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                action.clearError();
                                setNote('');
                                setShowPassword(false);
                                setPasswordError('');
                                setDecision('needs_information');
                                setSelected(item);
                              }}
                            >
                              Xem xét hồ sơ
                              <IconArrowRight data-icon="inline-end" />
                            </Button>
                          )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Sheet
        open={Boolean(selected)}
        onOpenChange={(next) => !next && !action.busy && setSelected(undefined)}
      >
        <SheetContent
          side="right"
          className="w-full sm:max-w-lg overflow-y-auto"
          onEscapeKeyDown={(event) => {
            if (action.busy) event.preventDefault();
          }}
        >
          {selected && (
            <>
              <SheetHeader className="border-b pb-4">
                <SheetTitle>
                  {selected.kind === 'tutor' ? 'Xét duyệt giáo viên' : 'Tiếp nhận học viên'}
                </SheetTitle>
                <SheetDescription>
                  {selected.display_name} · {selected.email}
                </SheetDescription>
              </SheetHeader>

              <div className="flex flex-1 flex-col gap-5 p-4">
                <section aria-label="Chi tiết ứng viên" className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      Thông tin đăng ký
                    </span>
                    <Badge variant={STATUS_BADGE_VARIANTS[selected.status]}>
                      {STATUS_NAMES[selected.status]}
                    </Badge>
                  </div>

                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                      <dt className="text-xs text-muted-foreground">Mã hồ sơ</dt>
                      <dd className="font-mono text-xs break-all">{selected.id}</dd>
                    </div>
                    <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                      <dt className="text-xs text-muted-foreground">Thời điểm gửi</dt>
                      <dd className="tabular-nums">
                        {fullDay(selected.created_at)} · {timeLabel(selected.created_at)}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3 sm:col-span-2">
                      <dt className="text-xs text-muted-foreground">Thời gian</dt>
                      <dd className="break-words">{selected.availability}</dd>
                    </div>
                    {selected.kind === 'tutor' && (
                      <>
                        <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                          <dt className="text-xs text-muted-foreground">Chuyên môn</dt>
                          <dd className="break-words">{selected.specialties}</dd>
                        </div>
                        <div className="flex flex-col gap-0.5 rounded-lg border bg-muted/30 p-3">
                          <dt className="text-xs text-muted-foreground">Kinh nghiệm</dt>
                          <dd className="tabular-nums">{selected.experience_years} năm</dd>
                        </div>
                      </>
                    )}
                  </dl>
                </section>

                <section aria-label="Động lực và năng lực" className="flex flex-col gap-2 text-sm">
                  <h3 className="text-sm font-semibold">
                    {selected.kind === 'tutor' ? 'Cách giảng dạy' : 'Mục tiêu học'}
                  </h3>
                  <p className="rounded-lg border bg-muted/20 p-3 leading-relaxed break-words">
                    {selected.motivation}
                  </p>
                  {(() => {
                    const profileLink = safeHttpsUrl(selected.profile_url);
                    return (
                      profileLink && (
                        <>
                          <a
                            className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline"
                            href={profileLink.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-describedby={'admission-detail-profile-new-tab-' + selected.id}
                          >
                            Mở CV hoặc hồ sơ giảng dạy ({profileLink.host})
                            <IconArrowRight className="size-4" />
                          </a>
                          <span
                            id={'admission-detail-profile-new-tab-' + selected.id}
                            className="sr-only"
                          >
                            Mở trong tab mới
                          </span>
                        </>
                      )
                    );
                  })()}
                  {selected.review_note && (
                    <div className="flex flex-col gap-1 rounded-lg border bg-muted/40 p-3">
                      <span className="text-xs font-medium text-muted-foreground">
                        Ghi chú xét duyệt trước đó
                      </span>
                      <p className="break-words">{selected.review_note}</p>
                    </div>
                  )}
                </section>

                <Separator />

                <form onSubmit={handleDecisionSubmit} className="flex flex-col gap-4">
                  <FieldGroup className="gap-4">
                    <Field>
                      <FieldLabel htmlFor="admission-decision">Kết quả xét duyệt</FieldLabel>
                      <AdminSelect
                        id="admission-decision"
                        value={decision}
                        onChange={(event) => {
                          setPasswordError('');
                          setDecision(event.target.value as typeof decision);
                        }}
                        disabled={
                          action.busy ||
                          selected.status === 'accepted' ||
                          selected.status === 'rejected'
                        }
                      >
                        <option value="needs_information">Yêu cầu bổ sung thông tin</option>
                        <option value="accepted">
                          {selected.kind === 'tutor'
                            ? 'Phê duyệt và cấp tài khoản giáo viên'
                            : 'Tiếp nhận và cấp tài khoản học viên'}
                        </option>
                        <option value="rejected">Không tiếp nhận hồ sơ</option>
                      </AdminSelect>
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="review-note">Ghi chú xét duyệt</FieldLabel>
                      <Textarea
                        id="review-note"
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        rows={3}
                        maxLength={2000}
                        required
                        disabled={action.busy}
                      />
                      <FieldDescription>
                        Ghi rõ thông tin còn thiếu hoặc lý do duyệt, từ chối.
                      </FieldDescription>
                    </Field>

                    {decision === 'accepted' && (
                      <>
                        <Alert>
                          <AlertDescription>
                            {selected.kind === 'tutor'
                              ? 'Xác nhận sẽ tạo tài khoản giáo viên cho email trên hồ sơ.'
                              : 'Xác nhận sẽ tạo tài khoản học viên. Học viên cần có hồ sơ học, giáo viên phụ trách và số buổi trước khi đặt lịch.'}{' '}
                            {applicantSetsPassword
                              ? 'Học viên dùng mật khẩu đã đặt khi đăng ký.'
                              : 'Người dùng phải đổi mật khẩu khi đăng nhập lần đầu.'}
                          </AlertDescription>
                        </Alert>

                        {applicantSetsPassword ? (
                          <Field orientation="horizontal">
                            <Checkbox
                              id="admission-email-verified"
                              name="email_verified"
                              aria-describedby="admission-email-verified-help"
                              required
                              disabled={action.busy}
                            />
                            <div className="flex flex-col gap-1">
                              <FieldLabel htmlFor="admission-email-verified">
                                Đã xác minh email của người đăng ký
                              </FieldLabel>
                              <FieldDescription id="admission-email-verified-help">
                                Xác nhận sau khi người đăng ký phản hồi từ email trên hồ sơ.
                              </FieldDescription>
                            </div>
                          </Field>
                        ) : (
                          <Field data-invalid={passwordError ? true : undefined}>
                            <FieldLabel htmlFor="temporary-password">Mật khẩu tạm</FieldLabel>
                            <div className="relative flex items-center">
                              <TextInput
                                id="temporary-password"
                                name="temporary_password"
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                minLength={12}
                                maxLength={128}
                                required
                                disabled={action.busy}
                                aria-invalid={Boolean(passwordError)}
                                aria-describedby={
                                  passwordError
                                    ? 'temporary-password-error'
                                    : 'temporary-password-help'
                                }
                                onChange={() => setPasswordError('')}
                                className="pr-10"
                              />
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={action.busy}
                                onClick={() => setShowPassword((prev) => !prev)}
                                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                                className="absolute right-1"
                              >
                                {showPassword ? <IconEyeOff /> : <IconEye />}
                              </Button>
                            </div>
                            <FieldDescription id="temporary-password-help">
                              Dùng từ 12 đến 128 ký tự.
                            </FieldDescription>
                            {passwordError && (
                              <FieldError id="temporary-password-error">{passwordError}</FieldError>
                            )}
                          </Field>
                        )}
                      </>
                    )}
                  </FieldGroup>

                  {action.error && (
                    <Alert variant="destructive">
                      <AlertDescription>{action.error}</AlertDescription>
                    </Alert>
                  )}

                  {(selected.status === 'accepted' || selected.status === 'rejected') && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        Hồ sơ đã được người khác xử lý. Hãy đóng hộp thoại để xem kết quả.
                      </AlertDescription>
                    </Alert>
                  )}

                  <SheetFooter className="flex-row justify-end gap-2 px-0 pt-2">
                    <Button
                      type="button"
                      variant="outline"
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
                  </SheetFooter>
                </form>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
