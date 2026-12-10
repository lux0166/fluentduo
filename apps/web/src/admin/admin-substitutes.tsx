import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  IconCheck,
  IconExternalLink,
  IconRefresh,
  IconUserCheck,
  IconX,
} from '@tabler/icons-react';
import { collectPages, listPath, request, useAction, useLoad } from '../api';
import type { Input, Output, User } from '../api';
import { errorCode, errorMessage } from '../copy';
import { calendarDate, fullDay, timeLabel, timeRange } from '../dates';
import { LessonStatusBadge } from '../status-badges';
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

type SubstitutePage = Output<'/api/v1/substitute-requests'>;
type SubstituteItem = SubstitutePage['items'][number];
type SubstituteStatus = SubstituteItem['status'];
type TeacherItem = Output<'/api/v1/teachers'>['items'][number];
type ApproveInput = Input<'/api/v1/admin/substitute-requests/{id}/approve'>;
type RejectInput = Input<'/api/v1/admin/substitute-requests/{id}/reject'>;

const STATUS_LABELS: Record<SubstituteStatus, string> = {
  open: 'Chờ GV nhận',
  accepted_by_teacher: 'GV đã nhận (chờ duyệt)',
  approved: 'Đã duyệt dạy thay',
  rejected: 'Đã từ chối',
  cancelled: 'Đã hủy',
};

const STATUS_BADGE_VARIANT: Record<
  SubstituteStatus,
  'default' | 'secondary' | 'outline' | 'destructive' | 'success' | 'warning'
> = {
  open: 'warning',
  accepted_by_teacher: 'default',
  approved: 'success',
  rejected: 'destructive',
  cancelled: 'secondary',
};

export function AdminSubstitutesPage({ user }: { user: User }) {
  const canManageScheduling = hasAdminPermission(user, 'scheduling.manage');
  const [statusFilter, setStatusFilter] = useState<'' | SubstituteStatus>('');
  const [cursors, setCursors] = useState<string[]>([]);
  const [modal, setModal] = useState<{
    mode: 'approve' | 'reject';
    item: SubstituteItem;
  } | null>(null);
  const [candidateTeacherId, setCandidateTeacherId] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [feedback, setFeedback] = useState('');

  const action = useAction();

  const queryPath = listPath('/substitute-requests', {
    limit: '25',
    status: statusFilter || undefined,
    cursor: cursors.at(-1),
  });

  const { result, reload } = useLoad(
    queryPath,
    (signal) => request<SubstitutePage>(queryPath, { signal }),
    { retainOnReload: true },
  );

  const teachersLoad = useLoad(
    canManageScheduling ? 'admin-substitutes:teachers' : '',
    (signal) =>
      canManageScheduling
        ? collectPages<TeacherItem>('/teachers', {}, signal)
        : Promise.resolve([] as TeacherItem[]),
    { retainOnReload: true },
  );

  useEffect(() => {
    setCursors([]);
  }, [statusFilter]);

  const items = useMemo(() => (result.state === 'ready' ? result.data.items : []), [result]);
  const teachers = useMemo(
    () => (teachersLoad.result.state === 'ready' ? teachersLoad.result.data : []),
    [teachersLoad.result],
  );

  function openApproveDialog(item: SubstituteItem) {
    setFeedback('');
    action.clearError();
    setCandidateTeacherId(item.candidate_teacher_id ?? '');
    setReviewNote('');
    setModal({ mode: 'approve', item });
  }

  function openRejectDialog(item: SubstituteItem) {
    setFeedback('');
    action.clearError();
    setCandidateTeacherId('');
    setReviewNote('');
    setModal({ mode: 'reject', item });
  }

  return (
    <div className="flex flex-col gap-5">
      <AdminScheduleSubnav active="substitutes" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Yêu cầu dạy thay</h1>
          <p className="text-sm text-muted-foreground">
            Duyệt hoặc chỉ định giáo viên dạy thay cho các buổi học đã lên lịch.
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

      <Card className="gap-4 py-4">
        <CardHeader className="flex flex-col gap-3 border-b px-4 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Danh sách yêu cầu dạy thay</CardTitle>
            <CardDescription className="text-xs">
              Khi duyệt, hệ thống tự động cập nhật giáo viên đứng lớp của buổi học và gửi thông báo
              cho học viên cùng hai giáo viên.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <label
              htmlFor="admin-substitute-status-filter"
              className="shrink-0 whitespace-nowrap text-xs text-muted-foreground"
            >
              Trạng thái
            </label>
            <AdminSelect
              id="admin-substitute-status-filter"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as '' | SubstituteStatus)}
              className="w-52"
            >
              <option value="">Tất cả</option>
              <option value="accepted_by_teacher">{STATUS_LABELS.accepted_by_teacher}</option>
              <option value="open">{STATUS_LABELS.open}</option>
              <option value="approved">{STATUS_LABELS.approved}</option>
              <option value="rejected">{STATUS_LABELS.rejected}</option>
              <option value="cancelled">{STATUS_LABELS.cancelled}</option>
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
                  <IconUserCheck className="size-5" />
                </EmptyMedia>
                <EmptyTitle>Không có yêu cầu dạy thay nào</EmptyTitle>
                <EmptyDescription>
                  Chưa có yêu cầu dạy thay nào khớp bộ lọc hiện tại.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-col gap-3">
              {items.map((item) => {
                const actionable = item.status === 'open' || item.status === 'accepted_by_teacher';
                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">
                            {item.requested_by_teacher_name}
                          </span>
                          <span className="text-xs text-muted-foreground">nhờ dạy thay HV</span>
                          <span className="font-medium text-foreground">
                            {item.student_display_name}
                          </span>
                          <Badge variant={STATUS_BADGE_VARIANT[item.status]}>
                            {STATUS_LABELS[item.status]}
                          </Badge>
                          <LessonStatusBadge status={item.lesson_status} />
                        </div>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {item.course_title_snapshot} ({item.duration_minutes} phút) ·{' '}
                          {fullDay(item.lesson_starts_at)} (
                          {timeRange(item.lesson_starts_at, item.lesson_ends_at)}) · Gửi lúc{' '}
                          {calendarDate(item.created_at)} {timeLabel(item.created_at)}
                        </p>
                        {item.candidate_teacher_name && (
                          <p className="text-xs font-medium text-foreground">
                            Giáo viên nhận dạy thay: {item.candidate_teacher_name}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button asChild variant="outline" size="sm">
                          <Link to={`/admin/buoi-hoc/${item.lesson_id}`}>
                            <IconExternalLink data-icon="inline-start" />
                            Xem buổi học
                          </Link>
                        </Button>
                        {actionable && canManageScheduling && (
                          <>
                            <Button type="button" size="sm" onClick={() => openApproveDialog(item)}>
                              <IconCheck data-icon="inline-start" />
                              Duyệt dạy thay
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openRejectDialog(item)}
                            >
                              <IconX data-icon="inline-start" />
                              Từ chối
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-foreground">{item.reason}</p>

                    {item.review_note && (
                      <div className="rounded-md bg-muted/50 p-2.5 text-xs text-foreground">
                        <span className="font-semibold">Ghi chú duyệt: </span>
                        {item.review_note}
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
        open={Boolean(modal)}
        onOpenChange={(next) => !next && !action.busy && setModal(null)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {modal?.mode === 'approve' ? 'Duyệt yêu cầu dạy thay' : 'Từ chối yêu cầu dạy thay'}
            </DialogTitle>
            <DialogDescription>
              {modal
                ? `${modal.item.student_display_name} · ${fullDay(modal.item.lesson_starts_at)} (${timeRange(modal.item.lesson_starts_at, modal.item.lesson_ends_at)})`
                : ''}
            </DialogDescription>
          </DialogHeader>

          {modal && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void action.run(
                  async () => {
                    if (modal.mode === 'approve') {
                      const body: ApproveInput = {
                        ...(candidateTeacherId ? { candidate_teacher_id: candidateTeacherId } : {}),
                        ...(reviewNote.trim() ? { review_note: reviewNote.trim() } : {}),
                        version: modal.item.version,
                      };
                      await action.send(
                        '/admin/substitute-requests/' +
                          encodeURIComponent(modal.item.id) +
                          '/approve',
                        { method: 'POST', body },
                        true,
                      );
                      setFeedback('Đã duyệt và cập nhật giáo viên dạy thay cho buổi học.');
                    } else {
                      const body: RejectInput = {
                        ...(reviewNote.trim() ? { review_note: reviewNote.trim() } : {}),
                        version: modal.item.version,
                      };
                      await action.send(
                        '/admin/substitute-requests/' +
                          encodeURIComponent(modal.item.id) +
                          '/reject',
                        { method: 'POST', body },
                        true,
                      );
                      setFeedback('Đã từ chối yêu cầu dạy thay.');
                    }
                    setModal(null);
                    reload();
                  },
                  (caught) => {
                    if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(caught))) {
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
                    Lý do của {modal.item.requested_by_teacher_name}
                  </div>
                  <p>{modal.item.reason}</p>
                </div>

                {modal.mode === 'approve' && (
                  <Field>
                    <FieldLabel htmlFor="substitute-candidate-teacher">
                      Giáo viên dạy thay
                    </FieldLabel>
                    <AdminSelect
                      id="substitute-candidate-teacher"
                      value={candidateTeacherId}
                      disabled={action.busy}
                      onChange={(event) => setCandidateTeacherId(event.target.value)}
                    >
                      <option value="">
                        {modal.item.candidate_teacher_name
                          ? `Giữ nguyên: ${modal.item.candidate_teacher_name}`
                          : 'Chọn giáo viên dạy thay…'}
                      </option>
                      {teachers
                        .filter((t) => t.id !== modal.item.requested_by_teacher_id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.display_name}
                          </option>
                        ))}
                    </AdminSelect>
                  </Field>
                )}

                <Field>
                  <FieldLabel htmlFor="substitute-review-note">
                    Ghi chú duyệt (không bắt buộc)
                  </FieldLabel>
                  <Textarea
                    id="substitute-review-note"
                    rows={3}
                    maxLength={1000}
                    placeholder="Ghi chú gửi cho giáo viên liên quan…"
                    value={reviewNote}
                    disabled={action.busy}
                    onChange={(event) => setReviewNote(event.target.value)}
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
                    onClick={() => setModal(null)}
                  >
                    Hủy
                  </Button>
                  <Button
                    type="submit"
                    variant={modal.mode === 'reject' ? 'destructive' : 'default'}
                    disabled={
                      action.busy ||
                      (modal.mode === 'approve' &&
                        !candidateTeacherId &&
                        !modal.item.candidate_teacher_id)
                    }
                  >
                    {action.busy
                      ? 'Đang xử lý…'
                      : modal.mode === 'approve'
                        ? 'Xác nhận duyệt'
                        : 'Xác nhận từ chối'}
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
