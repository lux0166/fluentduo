import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { IconAlertTriangle, IconExternalLink, IconFlag, IconRefresh } from '@tabler/icons-react';
import { listPath, request, safeHttpsUrl, useAction, useLoad } from '../api';
import type { Input, Output, User } from '../api';
import { errorCode, errorMessage } from '../copy';
import { calendarDate, fullDay, timeLabel, timeRange } from '../dates';
import { LessonAttendanceLogCard } from '../lesson-attendance-log';
import {
  disputeReasonLabels,
  DisputeStatusBadge,
  disputeStatusLabels,
  LessonStatusBadge,
  type DisputeStatus,
} from '../status-badges';
import { LoadState } from '../ui';
import { hasAdminPermission } from './admin-permissions';
import { AdminScheduleSubnav } from './admin-subnav';
import { AdminSelect } from './admin-select';
import { Alert, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from './ui/empty';
import { Field, FieldGroup, FieldLabel } from './ui/field';
import { Textarea } from './ui/textarea';

type DisputePage = Output<'/api/v1/admin/lesson-disputes'>;
type DisputeItem = DisputePage['items'][number];
type ResolveInput = Input<'/api/v1/admin/lesson-disputes/{id}/resolve'>;
type ResolveOutcome = ResolveInput['outcome'];
type ResolveOutput = Output<'/api/v1/admin/lesson-disputes/{id}/resolve', 'post'>;

const OUTCOME_LABELS: Record<ResolveOutcome, string> = {
  upheld: 'Giữ nguyên trạng thái buổi học',
  dismissed: 'Đóng khiếu nại',
  refund_credit: 'Chấp thuận & hoàn lại 1 buổi học',
  grant_bonus_credit: 'Giữ buổi học & tặng thêm 1 buổi bù',
};

export function AdminDisputesPage({ user }: { user: User }) {
  const newTabHintId = useId();
  const canManageScheduling = hasAdminPermission(user, 'scheduling.manage');
  const canManageBilling = hasAdminPermission(user, 'billing.manage');

  const [statusFilter, setStatusFilter] = useState<'' | DisputeStatus>('open');
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<DisputeItem | null>(null);
  const [expandedLogIds, setExpandedLogIds] = useState<Record<string, boolean>>({});
  const [outcome, setOutcome] = useState<ResolveOutcome>('upheld');
  const [targetStatus, setTargetStatus] = useState<'teacher_no_show' | 'cancelled'>(
    'teacher_no_show',
  );
  const [resolutionNote, setResolutionNote] = useState('');
  const [feedback, setFeedback] = useState('');

  const action = useAction();

  const queryPath = listPath('/admin/lesson-disputes', {
    limit: '25',
    status: statusFilter || undefined,
    cursor: cursors.at(-1),
  });

  const { result, reload } = useLoad(
    queryPath,
    (signal) => request<DisputePage>(queryPath, { signal }),
    { retainOnReload: true },
  );

  useEffect(() => {
    setCursors([]);
  }, [statusFilter]);

  const items = useMemo(() => (result.state === 'ready' ? result.data.items : []), [result]);

  function openResolveDialog(item: DisputeItem) {
    setFeedback('');
    setSelected(item);
    setOutcome(
      canManageBilling && item.reason_code === 'teacher_absent' ? 'refund_credit' : 'upheld',
    );
    setTargetStatus('teacher_no_show');
    setResolutionNote('');
  }

  return (
    <div className="flex flex-col gap-5">
      <AdminScheduleSubnav active="disputes" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Khiếu nại buổi học</h1>
          <p className="text-sm text-muted-foreground">
            Đối chiếu báo cáo giáo viên vắng, khiếu nại điểm danh và quyết định hoàn hoặc bù buổi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/lich-hoc">Về lịch học trung tâm</Link>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={reload}>
            <IconRefresh data-icon="inline-start" />
            Tải lại
          </Button>
        </div>
      </div>

      {feedback && (
        <Alert>
          <AlertDescription>{feedback}</AlertDescription>
        </Alert>
      )}

      {!canManageBilling && canManageScheduling && (
        <Alert>
          <IconAlertTriangle className="size-4" aria-hidden="true" />
          <AlertDescription>
            Tài khoản hiện có quyền điều phối lịch học nhưng chưa có quyền quản lý thanh toán (
            <code>billing.manage</code>), nên chỉ có thể giữ nguyên hoặc đóng khiếu nại.
          </AlertDescription>
        </Alert>
      )}

      <Card className="gap-4 py-4">
        <CardHeader className="flex flex-col gap-3 border-b px-4 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Hàng đợi xử lý khiếu nại</CardTitle>
            <CardDescription className="text-xs">
              Mỗi buổi học chỉ có tối đa một hồ sơ khiếu nại và một giao dịch hoàn/bù buổi.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="admin-dispute-status-filter" className="text-xs text-muted-foreground">
              Trạng thái
            </label>
            <AdminSelect
              id="admin-dispute-status-filter"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as '' | DisputeStatus)}
              className="w-48"
            >
              <option value="">Tất cả</option>
              <option value="open">{disputeStatusLabels.open}</option>
              <option value="under_review">{disputeStatusLabels.under_review}</option>
              <option value="resolved_refund">{disputeStatusLabels.resolved_refund}</option>
              <option value="resolved_upheld">{disputeStatusLabels.resolved_upheld}</option>
              <option value="dismissed">{disputeStatusLabels.dismissed}</option>
            </AdminSelect>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3 px-4">
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : items.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconFlag className="size-5" />
                </EmptyMedia>
                <EmptyTitle>Không có khiếu nại nào</EmptyTitle>
                <EmptyDescription>
                  Chưa có khiếu nại buổi học nào khớp bộ lọc hiện tại.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {items.map((item) => {
                const isOpen = item.status === 'open' || item.status === 'under_review';
                const safeEvidence = item.evidence_urls
                  .map((url) => ({ url, parsed: safeHttpsUrl(url) }))
                  .filter((entry) => Boolean(entry.parsed));
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">
                            {item.student_display_name}
                          </span>
                          <span className="text-xs text-muted-foreground">với GV</span>
                          <span className="font-medium text-foreground">
                            {item.teacher_display_name}
                          </span>
                          <DisputeStatusBadge status={item.status} />
                          <Badge variant="outline">{disputeReasonLabels[item.reason_code]}</Badge>
                          <LessonStatusBadge status={item.lesson_status} />
                          {item.credit_action === 'dispute_refund' && (
                            <Badge variant="success">Hoàn +1 buổi</Badge>
                          )}
                          {item.credit_action === 'admin_compensation' && (
                            <Badge variant="success">Tặng +1 buổi bù</Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {item.course_title_snapshot} · Buổi học {fullDay(item.lesson_starts_at)} (
                          {timeRange(item.lesson_starts_at, item.lesson_ends_at)}) · Gửi lúc{' '}
                          {calendarDate(item.created_at)} {timeLabel(item.created_at)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setExpandedLogIds((prev) => ({
                              ...prev,
                              [item.id]: !prev[item.id],
                            }))
                          }
                        >
                          {expandedLogIds[item.id] ? 'Ẩn nhật ký phòng' : 'Nhật ký phòng học'}
                        </Button>
                        <Button asChild variant="outline" size="sm">
                          <Link to={`/admin/buoi-hoc/${item.lesson_id}`}>
                            <IconExternalLink data-icon="inline-start" />
                            Xem buổi học
                          </Link>
                        </Button>
                        {isOpen && canManageScheduling && (
                          <Button type="button" size="sm" onClick={() => openResolveDialog(item)}>
                            Xử lý khiếu nại
                          </Button>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-foreground">{item.description}</p>

                    {expandedLogIds[item.id] && (
                      <LessonAttendanceLogCard lessonId={item.lesson_id} />
                    )}

                    {safeEvidence.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span id={`${newTabHintId}-${item.id}`} className="sr-only">
                          Mở trong tab mới
                        </span>
                        <span className="text-muted-foreground">Bằng chứng:</span>
                        {safeEvidence.map(
                          ({ url, parsed }) =>
                            parsed && (
                              <a
                                key={url}
                                href={parsed.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-describedby={`${newTabHintId}-${item.id}`}
                                className="font-medium text-foreground underline underline-offset-4"
                              >
                                {parsed.host}
                              </a>
                            ),
                        )}
                      </div>
                    )}

                    {item.resolution_note && (
                      <div className="rounded-md bg-muted/50 p-2.5 text-xs text-foreground">
                        <span className="font-semibold">Kết quả xử lý: </span>
                        {item.resolution_note}
                        {item.resolved_by_name && (
                          <span className="text-muted-foreground">
                            {' '}
                            · bởi {item.resolved_by_name}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {result.state === 'ready' && (cursors.length > 0 || result.data.next_cursor) && (
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {cursors.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCursors(cursors.slice(0, -1))}
                >
                  Trang trước
                </Button>
              )}
              {result.data.next_cursor && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const next = result.data.next_cursor;
                    if (next && !cursors.includes(next)) {
                      setCursors([...cursors, next]);
                    }
                  }}
                >
                  Trang sau
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(next) => !next && !action.busy && setSelected(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Xử lý khiếu nại buổi học</DialogTitle>
            <DialogDescription>
              {selected
                ? `${selected.student_display_name} · ${fullDay(selected.lesson_starts_at)} (${timeRange(selected.lesson_starts_at, selected.lesson_ends_at)})`
                : ''}
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!resolutionNote.trim()) return;
                void action.run(
                  async () => {
                    const body: ResolveInput = {
                      outcome,
                      resolution_note: resolutionNote.trim(),
                      target_lesson_status: targetStatus,
                      version: selected.version,
                    };
                    const res = await action.send<ResolveOutput>(
                      '/admin/lesson-disputes/' + encodeURIComponent(selected.id) + '/resolve',
                      { method: 'POST', body },
                      true,
                    );
                    setFeedback(`Đã xử lý khiếu nại (${disputeStatusLabels[res.dispute.status]}).`);
                    setSelected(null);
                    reload();
                  },
                  (caught) => {
                    if (
                      ['VERSION_CONFLICT', 'DISPUTE_ALREADY_RESOLVED', 'INVALID_STATE'].includes(
                        errorCode(caught),
                      )
                    ) {
                      reload();
                    }
                    return errorMessage(caught);
                  },
                );
              }}
            >
              <FieldGroup className="gap-4">
                <div className="rounded-md bg-muted/50 p-3 text-sm">
                  <div className="mb-1 text-xs font-medium text-muted-foreground">
                    Nội dung học viên gửi ({disputeReasonLabels[selected.reason_code]})
                  </div>
                  <p>{selected.description}</p>
                </div>

                <LessonAttendanceLogCard lessonId={selected.lesson_id} compact />

                <Field>
                  <FieldLabel htmlFor="resolve-outcome">Quyết định xử lý</FieldLabel>
                  <AdminSelect
                    id="resolve-outcome"
                    value={outcome}
                    disabled={action.busy}
                    onChange={(event) => setOutcome(event.target.value as ResolveOutcome)}
                  >
                    <option value="upheld">{OUTCOME_LABELS.upheld}</option>
                    <option value="dismissed">{OUTCOME_LABELS.dismissed}</option>
                    {canManageBilling && (
                      <option value="refund_credit">{OUTCOME_LABELS.refund_credit}</option>
                    )}
                    {canManageBilling && (
                      <option value="grant_bonus_credit">
                        {OUTCOME_LABELS.grant_bonus_credit}
                      </option>
                    )}
                  </AdminSelect>
                </Field>

                {outcome === 'refund_credit' && (
                  <Field>
                    <FieldLabel htmlFor="resolve-target-status">
                      Trạng thái buổi học sau khi hoàn
                    </FieldLabel>
                    <AdminSelect
                      id="resolve-target-status"
                      value={targetStatus}
                      disabled={action.busy}
                      onChange={(event) =>
                        setTargetStatus(event.target.value as 'teacher_no_show' | 'cancelled')
                      }
                    >
                      <option value="teacher_no_show">Giáo viên vắng mặt</option>
                      <option value="cancelled">Đã hủy &amp; hoàn buổi</option>
                    </AdminSelect>
                  </Field>
                )}

                <Field>
                  <FieldLabel htmlFor="resolve-note">
                    Ghi chú quyết định (gửi cho HV & GV)
                  </FieldLabel>
                  <Textarea
                    id="resolve-note"
                    required
                    rows={3}
                    maxLength={2000}
                    placeholder="Nhập lý do và kết luận đối chiếu để thông báo cho học viên và giáo viên."
                    value={resolutionNote}
                    disabled={action.busy}
                    onChange={(event) => setResolutionNote(event.target.value)}
                  />
                </Field>

                {action.error && (
                  <Alert variant="destructive">
                    <AlertDescription>{action.error}</AlertDescription>
                  </Alert>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={action.busy}
                    onClick={() => setSelected(null)}
                  >
                    Hủy
                  </Button>
                  <Button type="submit" disabled={action.busy || !resolutionNote.trim()}>
                    {action.busy ? 'Đang lưu…' : 'Xác nhận xử lý'}
                  </Button>
                </DialogFooter>
              </FieldGroup>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
