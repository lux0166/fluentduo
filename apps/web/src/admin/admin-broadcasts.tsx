import { useRef, useState, type FormEvent } from 'react';
import {
  IconAlertTriangle,
  IconBroadcast,
  IconCheck,
  IconMail,
  IconRefresh,
  IconSend,
  IconUsers,
} from '@tabler/icons-react';
import { toast } from 'sonner';
import { listPath, request, useLoad } from '../api';
import type { Input, Output } from '../api';
import { errorMessage } from '../copy';
import { usePageCursor } from '../cursor-history';
import { calendarDate, timeLabel } from '../dates';
import { Empty, Heading, LoadState, PageControls } from '../ui';
import { AdminSelect } from './admin-select';
import { AdminSystemSubnav } from './admin-subnav';
import { Alert, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Checkbox } from './ui/checkbox';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from './ui/field';
import { Input as TextInput } from './ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Textarea } from './ui/textarea';

type BroadcastPage = Output<'/api/v1/admin/broadcasts'>;
type BroadcastItem = BroadcastPage['items'][number];
type CreateBroadcastBody = Input<'/api/v1/admin/broadcasts'>;
type BroadcastAudience = CreateBroadcastBody['target_audience'];

const AUDIENCE_LABELS: Record<BroadcastAudience, string> = {
  all: 'Tất cả người dùng',
  students: 'Chỉ học viên',
  teachers: 'Chỉ giáo viên',
};

const AUDIENCE_VARIANTS: Record<BroadcastAudience, 'default' | 'info' | 'secondary'> = {
  all: 'default',
  students: 'info',
  teachers: 'secondary',
};

/** Admin Broadcasts page (/admin/thong-bao/gui-hang-loat). */
export function AdminBroadcastsPage() {
  const [audience, setAudience] = useState<BroadcastAudience>('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sendEmail, setSendEmail] = useState(false);

  const [errors, setErrors] = useState<{ title?: string; body?: string }>({});
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [lastSent, setLastSent] = useState<BroadcastItem | null>(null);
  const idemRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const pages = usePageCursor();
  const path = listPath('/admin/broadcasts', {
    limit: '20',
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) => request<BroadcastPage>(path, { signal }));

  const items = result.state === 'ready' ? result.data.items : [];
  const nextCursor = result.state === 'ready' ? result.data.next_cursor : null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setSubmitError('');

    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    const nextErrors: { title?: string; body?: string } = {};
    if (!trimmedTitle || trimmedTitle.length > 200) {
      nextErrors.title = 'Tiêu đề cần từ 1 đến 200 ký tự.';
    }
    if (!trimmedBody || trimmedBody.length > 4000) {
      nextErrors.body = 'Nội dung cần từ 1 đến 4.000 ký tự.';
    }
    if (nextErrors.title || nextErrors.body) {
      setErrors(nextErrors);
      return;
    }
    setErrors({});

    const payload: CreateBroadcastBody = {
      target_audience: audience,
      title: trimmedTitle,
      body: trimmedBody,
      send_email: sendEmail,
    };
    const fingerprint = JSON.stringify(payload);
    const idempotencyKey =
      idemRef.current?.fingerprint === fingerprint ? idemRef.current.key : crypto.randomUUID();
    idemRef.current = { fingerprint, key: idempotencyKey };

    setSending(true);
    try {
      const created = await request<BroadcastItem>('/admin/broadcasts', {
        method: 'POST',
        body: payload,
        key: idempotencyKey,
      });
      idemRef.current = null;
      setLastSent(created);
      setTitle('');
      setBody('');
      setSendEmail(false);
      pages.reset();
      reload();
      toast.success(`Đã gửi thông báo đến ${created.recipient_count} người nhận.`);
    } catch (caught) {
      setSubmitError(errorMessage(caught));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <AdminSystemSubnav active="broadcasts" />
      <Heading
        title="Gửi thông báo hàng loạt"
        description="Phát thông báo trong hệ thống tới toàn bộ học viên, giáo viên hoặc tất cả tài khoản đang hoạt động, kèm tùy chọn gửi email."
        aside={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={sending || result.state === 'loading'}
            onClick={reload}
          >
            <IconRefresh data-icon="inline-start" className="size-4" aria-hidden="true" />
            Tải lại
          </Button>
        }
      />

      {lastSent && (
        <Alert
          role="status"
          className="border-emerald-200/80 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          <IconCheck className="size-4" aria-hidden="true" />
          <AlertDescription className="text-current">
            Đã phát thông báo “{lastSent.title}” tới {lastSent.recipient_count} người nhận (
            {AUDIENCE_LABELS[lastSent.target_audience]}).
          </AlertDescription>
        </Alert>
      )}

      {submitError && (
        <Alert variant="destructive">
          <IconAlertTriangle className="size-4" aria-hidden="true" />
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      )}

      <div className="grid min-w-0 gap-5 lg:grid-cols-12 lg:items-start">
        <Card className="gap-0 overflow-hidden py-0 lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 py-4">
            <div className="flex flex-col gap-1">
              <CardTitle className="text-base">Soạn thông báo mới</CardTitle>
              <CardDescription>
                Thông báo được gửi ngay vào hộp thư trong ứng dụng của người nhận.
              </CardDescription>
            </div>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconBroadcast className="size-4" aria-hidden="true" />
            </span>
          </CardHeader>

          <CardContent className="p-4">
            <form noValidate onSubmit={handleSubmit}>
              <fieldset disabled={sending} className="contents">
                <FieldGroup className="gap-4">
                  <Field>
                    <FieldLabel htmlFor="broadcast-audience">Đối tượng nhận</FieldLabel>
                    <AdminSelect
                      id="broadcast-audience"
                      value={audience}
                      onChange={(e) => setAudience(e.target.value as BroadcastAudience)}
                    >
                      <option value="all">Tất cả người dùng (Học viên, Giáo viên, Quản trị)</option>
                      <option value="students">Chỉ học viên</option>
                      <option value="teachers">Chỉ giáo viên</option>
                    </AdminSelect>
                  </Field>

                  <Field data-invalid={Boolean(errors.title)}>
                    <FieldLabel htmlFor="broadcast-title">Tiêu đề</FieldLabel>
                    <TextInput
                      id="broadcast-title"
                      maxLength={200}
                      placeholder="Ví dụ: Thông báo lịch nghỉ lễ Quốc khánh"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                    <FieldDescription>{title.trim().length}/200 ký tự</FieldDescription>
                    {errors.title && <FieldError>{errors.title}</FieldError>}
                  </Field>

                  <Field data-invalid={Boolean(errors.body)}>
                    <FieldLabel htmlFor="broadcast-body">Nội dung</FieldLabel>
                    <Textarea
                      id="broadcast-body"
                      rows={5}
                      maxLength={4000}
                      placeholder="Nhập nội dung chi tiết thông báo..."
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                    />
                    <FieldDescription>{body.trim().length}/4.000 ký tự</FieldDescription>
                    {errors.body && <FieldError>{errors.body}</FieldError>}
                  </Field>

                  <label
                    htmlFor="broadcast-send-email"
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 transition-colors hover:bg-muted/50"
                  >
                    <div className="flex items-start gap-2.5">
                      <IconMail
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium text-foreground">
                          Gửi kèm email thông báo
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Đưa email vào hàng đợi Email Outbox cho toàn bộ người nhận.
                        </span>
                      </div>
                    </div>
                    <Checkbox
                      id="broadcast-send-email"
                      checked={sendEmail}
                      onCheckedChange={(checked) => setSendEmail(checked === true)}
                    />
                  </label>

                  <Button type="submit" disabled={sending} className="w-full sm:w-auto">
                    <IconSend data-icon="inline-start" className="size-4" aria-hidden="true" />
                    {sending ? 'Đang gửi thông báo…' : 'Gửi thông báo'}
                  </Button>
                </FieldGroup>
              </fieldset>
            </form>
          </CardContent>
        </Card>

        <Card className="gap-0 overflow-hidden py-0 lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 py-4">
            <div className="flex flex-col gap-1">
              <CardTitle className="text-base">Lịch sử đã gửi</CardTitle>
              <CardDescription>
                Theo dõi các đợt phát thông báo và số lượng người nhận.
              </CardDescription>
            </div>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconUsers className="size-4" aria-hidden="true" />
            </span>
          </CardHeader>

          <CardContent className="p-0">
            {result.state !== 'ready' ? (
              <div className="p-5">
                <LoadState
                  {...(result.state === 'error' && { message: result.message, retry: reload })}
                />
              </div>
            ) : items.length === 0 ? (
              <div className="p-6">
                <Empty>Chưa có đợt thông báo hàng loạt nào được gửi.</Empty>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tiêu đề</TableHead>
                      <TableHead>Đối tượng</TableHead>
                      <TableHead>Người nhận</TableHead>
                      <TableHead>Kênh</TableHead>
                      <TableHead>Người gửi</TableHead>
                      <TableHead>Thời gian</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="max-w-xs whitespace-normal">
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-foreground">{item.title}</span>
                            <span className="line-clamp-2 text-xs text-muted-foreground">
                              {item.body}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={AUDIENCE_VARIANTS[item.target_audience]}>
                            {AUDIENCE_LABELS[item.target_audience]}
                          </Badge>
                        </TableCell>
                        <TableCell className="tabular-nums text-sm font-medium">
                          {item.recipient_count}
                        </TableCell>
                        <TableCell>
                          <Badge variant={item.send_email ? 'success' : 'secondary'}>
                            {item.send_email ? 'App + Email' : 'Chỉ trong App'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {item.created_by_name ?? 'Quản trị viên'}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground tabular-nums">
                          {calendarDate(item.sent_at)} · {timeLabel(item.sent_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {result.state === 'ready' && (pages.previous || nextCursor) && (
              <div className="border-t border-border px-4 py-3">
                <PageControls
                  label="Trang lịch sử thông báo hàng loạt"
                  previous={pages.previous}
                  next={nextCursor ? () => pages.next(nextCursor) : undefined}
                />
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
