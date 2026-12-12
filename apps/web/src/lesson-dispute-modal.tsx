import { useId, useState } from 'react';
import { IconAlertTriangle, IconFlag } from '@tabler/icons-react';
import { safeHttpsUrl, useAction } from './api';
import type { Input, Lesson, Output } from './api';
import { errorCode, errorMessage } from './copy';
import { calendarDate, timeLabel } from './dates';
import { getLatestSchedulingPolicy } from './platform-policy-store';
import { LessonAttendanceLogCard } from './lesson-attendance-log';
import { preserveLessonFlags } from './lesson-flags';
import {
  disputeReasonLabels,
  DisputeStatusBadge,
  type DisputeReasonCode,
  type LessonDispute,
} from './status-badges';
import { Field, Modal, Notice } from './ui';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

type TeacherNoShowResponse = Output<'/api/v1/lessons/{id}/teacher-no-show', 'post'>;
type CreateDisputeResponse = Output<'/api/v1/lessons/{id}/disputes', 'post', 201>;

function parseEvidenceUrls(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function DisputeEvidenceLinks({ urls }: { urls: readonly string[] }) {
  const newTabHintId = useId();
  const safeUrls = urls
    .map((raw) => ({ raw, parsed: safeHttpsUrl(raw) }))
    .filter(
      (entry): entry is { raw: string; parsed: NonNullable<ReturnType<typeof safeHttpsUrl>> } =>
        Boolean(entry.parsed),
    );
  if (safeUrls.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 text-xs">
      <span id={newTabHintId} className="sr-only">
        Mở trong tab mới
      </span>
      <span className="text-muted-foreground">Bằng chứng:</span>
      {safeUrls.map(({ raw, parsed }) => (
        <a
          key={raw}
          href={parsed.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby={newTabHintId}
          className="font-medium text-foreground underline underline-offset-4"
        >
          {parsed.host}
        </a>
      ))}
    </div>
  );
}

export function LessonDisputeStatusBox({ dispute }: { dispute: LessonDispute }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-foreground">Khiếu nại buổi học</span>
          <DisputeStatusBadge status={dispute.status} />
          <Badge variant="outline">{disputeReasonLabels[dispute.reason_code]}</Badge>
          {dispute.credit_action === 'dispute_refund' && (
            <Badge variant="success">Đã hoàn lại +1 buổi</Badge>
          )}
          {dispute.credit_action === 'admin_compensation' && (
            <Badge variant="success">Đã tặng +1 buổi bù</Badge>
          )}
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {calendarDate(dispute.created_at)} · {timeLabel(dispute.created_at)}
        </span>
      </div>
      <p className="text-foreground">{dispute.description}</p>
      <DisputeEvidenceLinks urls={dispute.evidence_urls} />
      {dispute.resolution_note && (
        <div className="rounded-md border border-border bg-background/70 p-2.5 text-xs text-foreground">
          <span className="font-semibold">Phản hồi từ trung tâm: </span>
          {dispute.resolution_note}
        </div>
      )}
    </div>
  );
}

export function TeacherDisputeAlert({ dispute }: { dispute: LessonDispute }) {
  const isOpen = dispute.status === 'open' || dispute.status === 'under_review';
  return (
    <Alert variant={isOpen ? 'destructive' : 'default'} className="my-2">
      <IconAlertTriangle className="size-4" aria-hidden="true" />
      <AlertDescription className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">
            {isOpen ? 'Buổi học đang có khiếu nại từ học viên' : 'Thông tin khiếu nại buổi học'}
          </span>
          <DisputeStatusBadge status={dispute.status} />
          <Badge variant="outline">{disputeReasonLabels[dispute.reason_code]}</Badge>
        </div>
        <p>{dispute.description}</p>
        {dispute.resolution_note && (
          <p className="text-xs">
            <strong>Kết quả xử lý:</strong> {dispute.resolution_note}
          </p>
        )}
      </AlertDescription>
    </Alert>
  );
}

export function LessonDisputeActions({
  lesson,
  onChanged,
  onReload,
}: {
  lesson: Lesson;
  onChanged: (next: Lesson) => void;
  onReload: () => void;
}) {
  const action = useAction();
  const [modalKind, setModalKind] = useState<'teacher_no_show' | 'dispute' | null>(null);
  const [noShowReason, setNoShowReason] = useState('');
  const [reasonCode, setReasonCode] = useState<DisputeReasonCode>('wrong_attendance');
  const [description, setDescription] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [urlError, setUrlError] = useState('');
  const [feedback, setFeedback] = useState('');

  const canReportNoShow = Boolean(!lesson.dispute && lesson.actions?.can_report_teacher_no_show);
  const canOpenDispute = Boolean(!lesson.dispute && lesson.actions?.can_open_dispute);
  const noshowGraceMinutes =
    lesson.actions?.noshow_grace_minutes ?? getLatestSchedulingPolicy()?.noshow_grace_minutes;

  return (
    <>
      {feedback && <Notice>{feedback}</Notice>}
      {lesson.dispute && <LessonDisputeStatusBox dispute={lesson.dispute} />}
      {(lesson.dispute || lesson.status !== 'scheduled' || canReportNoShow || canOpenDispute) && (
        <LessonAttendanceLogCard lessonId={lesson.id} compact />
      )}

      {(canReportNoShow || canOpenDispute) && (
        <div className="flex flex-wrap items-center gap-2">
          {canReportNoShow && (
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => {
                setFeedback('');
                setNoShowReason('');
                setModalKind('teacher_no_show');
              }}
            >
              <IconAlertTriangle data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              Báo giáo viên vắng
            </Button>
          )}
          {canOpenDispute && (
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => {
                setFeedback('');
                setReasonCode(
                  lesson.status === 'scheduled'
                    ? 'teacher_absent'
                    : lesson.status === 'no_show'
                      ? 'wrong_attendance'
                      : 'technical_issue',
                );
                setDescription('');
                setEvidenceText('');
                setUrlError('');
                setModalKind('dispute');
              }}
            >
              <IconFlag data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              {canReportNoShow ? 'Khiếu nại buổi học' : 'Báo giáo viên vắng / Khiếu nại buổi học'}
            </Button>
          )}
        </div>
      )}

      {modalKind === 'teacher_no_show' && (
        <Modal title="Báo giáo viên vắng mặt" busy={action.busy} close={() => setModalKind(null)}>
          <p className="text-sm text-muted-foreground">
            {typeof noshowGraceMinutes === 'number'
              ? `Nếu giáo viên không tham gia sau ${noshowGraceMinutes} phút kể từ giờ bắt đầu, báo cáo này sẽ mở một khiếu nại tranh chấp để quản trị viên đối chiếu nhật ký phòng học và xử lý hoàn buổi khi xác minh đúng.`
              : 'Nếu giáo viên không tham gia sau thời gian chờ quy định kể từ giờ bắt đầu, báo cáo này sẽ mở một khiếu nại tranh chấp để quản trị viên đối chiếu nhật ký phòng học và xử lý hoàn buổi khi xác minh đúng.'}
          </p>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void action.run(
                async () => {
                  const body: Input<'/api/v1/lessons/{id}/teacher-no-show'> = {
                    version: lesson.version,
                    ...(noShowReason.trim() ? { reason: noShowReason.trim() } : {}),
                  };
                  const res = await action.send<TeacherNoShowResponse>(
                    '/lessons/' + encodeURIComponent(lesson.id) + '/teacher-no-show',
                    { method: 'POST', body },
                    true,
                  );
                  const nextLesson = { ...res };
                  delete (nextLesson as { credits?: unknown }).credits;
                  onChanged(
                    preserveLessonFlags(lesson, {
                      ...nextLesson,
                      actions: {
                        ...(lesson.actions ?? {
                          cancellation: null,
                          can_reschedule: false,
                          reschedule_block: null,
                          reschedule_limit: null,
                          reschedule_notice_hours: null,
                          reschedule_teacher_id: null,
                          can_edit_meeting: false,
                          reason_max_length: 1000,
                          earliest_slot: new Date().toISOString(),
                          latest_slot: new Date().toISOString(),
                        }),
                        can_report_teacher_no_show: false,
                        can_open_dispute: false,
                      },
                    }),
                  );
                  setFeedback(
                    'Đã mở khiếu nại báo giáo viên vắng mặt. Quản trị viên sẽ kiểm tra nhật ký phòng học và phản hồi sớm.',
                  );
                  setModalKind(null);
                  onReload();
                },
                (caught) => {
                  const code = errorCode(caught);
                  if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(code)) {
                    onReload();
                  }
                  return errorMessage(caught);
                },
              );
            }}
          >
            <Field id="teacher-noshow-reason" label="Mô tả thêm (không bắt buộc)">
              <Textarea
                id="teacher-noshow-reason"
                maxLength={1000}
                placeholder="Ví dụ: Tôi đã vào phòng học từ 19:00 đến 19:20 nhưng giáo viên không xuất hiện."
                value={noShowReason}
                onChange={(event) => setNoShowReason(event.target.value)}
              />
            </Field>
            {action.error && <Notice error>{action.error}</Notice>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() => setModalKind(null)}
              >
                Quay lại
              </Button>
              <Button type="submit" variant="destructive" disabled={action.busy}>
                {action.busy ? 'Đang gửi…' : 'Gửi báo cáo giáo viên vắng'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {modalKind === 'dispute' && (
        <Modal title="Khiếu nại buổi học" busy={action.busy} close={() => setModalKind(null)}>
          <p className="text-sm text-muted-foreground">
            Bạn có thể gửi khiếu nại trong vòng 7 ngày kể từ khi buổi học kết thúc để quản trị viên
            kiểm tra và điều chỉnh số buổi nếu phù hợp.
          </p>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              setUrlError('');
              const evidenceUrls = parseEvidenceUrls(evidenceText);
              for (const url of evidenceUrls) {
                if (!safeHttpsUrl(url)) {
                  setUrlError('Mỗi liên kết bằng chứng phải là đường dẫn https:// hợp lệ.');
                  return;
                }
              }
              void action.run(
                async () => {
                  const body: Input<'/api/v1/lessons/{id}/disputes'> = {
                    reason_code: reasonCode,
                    description: description.trim(),
                    evidence_urls: evidenceUrls,
                  };
                  const created = await action.send<CreateDisputeResponse>(
                    '/lessons/' + encodeURIComponent(lesson.id) + '/disputes',
                    { method: 'POST', body },
                    true,
                  );
                  onChanged({
                    ...lesson,
                    dispute: {
                      id: created.id,
                      lesson_id: created.lesson_id,
                      raised_by: created.raised_by,
                      reason_code: created.reason_code,
                      description: created.description,
                      evidence_urls: created.evidence_urls,
                      status: created.status,
                      resolution_note: created.resolution_note,
                      resolved_by: created.resolved_by,
                      resolved_at: created.resolved_at,
                      credit_action: created.credit_action,
                      version: created.version,
                      created_at: created.created_at,
                    },
                    ...(lesson.actions && {
                      actions: {
                        ...lesson.actions,
                        can_open_dispute: false,
                        can_report_teacher_no_show: false,
                      },
                    }),
                  });
                  setFeedback('Đã gửi khiếu nại buổi học. Quản trị viên sẽ xem xét và phản hồi.');
                  setModalKind(null);
                  onReload();
                },
                (caught) => {
                  const code = errorCode(caught);
                  if (['DISPUTE_ALREADY_EXISTS', 'INVALID_STATE'].includes(code)) {
                    onReload();
                  }
                  return errorMessage(caught);
                },
              );
            }}
          >
            <Field id="dispute-reason-code" label="Lý do khiếu nại">
              <select
                id="dispute-reason-code"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                value={reasonCode}
                disabled={action.busy}
                onChange={(event) => setReasonCode(event.target.value as DisputeReasonCode)}
              >
                <option value="teacher_absent">{disputeReasonLabels.teacher_absent}</option>
                <option value="wrong_attendance">{disputeReasonLabels.wrong_attendance}</option>
                <option value="short_lesson">{disputeReasonLabels.short_lesson}</option>
                <option value="technical_issue">{disputeReasonLabels.technical_issue}</option>
                <option value="other">{disputeReasonLabels.other}</option>
              </select>
            </Field>
            <Field id="dispute-description" label="Mô tả chi tiết">
              <Textarea
                id="dispute-description"
                required
                rows={4}
                maxLength={4000}
                placeholder="Mô tả rõ sự việc, thời điểm vào lớp và vấn đề bạn gặp phải."
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
            <Field
              id="dispute-evidence"
              label="Liên kết ảnh / video bằng chứng (không bắt buộc, mỗi dòng 1 URL https://)"
            >
              <Textarea
                id="dispute-evidence"
                rows={2}
                placeholder="https://..."
                value={evidenceText}
                onChange={(event) => setEvidenceText(event.target.value)}
              />
            </Field>
            {urlError && <Notice error>{urlError}</Notice>}
            {action.error && <Notice error>{action.error}</Notice>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() => setModalKind(null)}
              >
                Đóng
              </Button>
              <Button type="submit" disabled={action.busy || !description.trim()}>
                {action.busy ? 'Đang gửi…' : 'Gửi khiếu nại'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
