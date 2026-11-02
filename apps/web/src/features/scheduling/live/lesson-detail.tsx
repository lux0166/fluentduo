import { useRef, useState } from 'react';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import {
  ActionForm,
  TextField,
  SelectField,
  textValue,
  optionalTextValue,
} from '@/components/live/action-form';
import { ActionDialog } from '@/components/live/action-dialog';
import { DataStatus } from '@/components/live/data-state';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { parseLesson, parseNote, dateTime, time, lessonLabels } from './scheduling-model';
import type { Lesson } from './scheduling-model';
import { LessonFeedback } from './lesson-feedback';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';
import { LessonJournal } from './lesson-journal';
import type { RefObject } from 'react';

export function LessonDetails({
  id,
  user,
  onClose,
  onChanged,
  restoreFocus,
}: {
  id: string | null;
  user: SessionUser;
  onClose: () => void;
  onChanged: () => void;
  restoreFocus?: () => void;
}) {
  const content = useRef<HTMLDivElement>(null),
    confirmDiscard = useConfirmDiscard();
  const [revision, setRevision] = useState(0),
    [detailRevision, setDetailRevision] = useState(0);
  const reloadDetail = () => {
    setDetailRevision((n) => n + 1);
    onChanged();
  };
  const reload = () => {
    setRevision((n) => n + 1);
    reloadDetail();
  };
  const detail = useLiveData(
    id ? `/lessons/${encodeURIComponent(id)}` : null,
    parseLesson,
    detailRevision,
  );
  return (
    <Dialog
      open={Boolean(id)}
      onOpenChange={(open) => {
        if (!open) confirmDiscard(onClose, content.current);
      }}
    >
      <DialogContent
        ref={content}
        className="sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          if (restoreFocus) {
            event.preventDefault();
            restoreFocus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Buổi học 1–1</DialogTitle>
          <DialogDescription>Giờ Việt Nam</DialogDescription>
        </DialogHeader>
        <DataStatus
          {...detail}
          reload={() => confirmDiscard(reload, content.current, { retainDrafts: true })}
        />
        {detail.data && (
          <LessonBody
            key={`${user.id}:${detail.data.id}`}
            lesson={detail.data}
            user={user}
            revision={revision}
            reload={reload}
            onMeetingChanged={reloadDetail}
          />
        )}
        <Button
          variant="outline"
          onClick={() => confirmDiscard(reload, content.current, { retainDrafts: true })}
        >
          Tải lại buổi học
        </Button>
      </DialogContent>
    </Dialog>
  );
}
function LessonBody({
  lesson,
  user,
  revision,
  reload,
  onMeetingChanged,
}: {
  lesson: Lesson;
  user: SessionUser;
  revision: number;
  reload: () => void;
  onMeetingChanged: () => void;
}) {
  const draftScope = useRef<HTMLDivElement>(null);
  const teacher = user.roles.includes('teacher') && user.id === lesson.teacherId,
    admin = user.roles.includes('admin'),
    owner = user.roles.includes('student') && user.id === lesson.studentId;
  let room: string | null = null;
  if (lesson.meetingUrl) {
    try {
      const url = new URL(lesson.meetingUrl);
      if (url.protocol === 'https:' && !url.username && !url.password) room = url.href;
    } catch {
      /* Server link is displayed only when HTTPS. */
    }
  }
  return (
    <div ref={draftScope} className="flex min-w-0 flex-col gap-5">
      <Badge variant="secondary">{lessonLabels[lesson.status]}</Badge>
      {(lesson.studentName || lesson.teacherName) && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
          <dt>Học viên</dt>
          <dd>{lesson.studentName ?? 'Chưa có tên'}</dd>
          <dt>Giáo viên</dt>
          <dd>{lesson.teacherName ?? 'Chưa có tên'}</dd>
          {lesson.courseTitle && (
            <>
              <dt>Khóa học</dt>
              <dd>{lesson.courseTitle}</dd>
            </>
          )}
        </dl>
      )}
      <p className="font-medium tabular-nums">
        {dateTime(lesson.startsAt)}–{time(lesson.endsAt)}
      </p>
      {room && (
        <Button asChild>
          <a href={room} target="_blank" rel="noopener noreferrer">
            Mở phòng học
          </a>
        </Button>
      )}
      {lesson.cancellationReason && (
        <p className="whitespace-pre-wrap">Lý do hủy: {lesson.cancellationReason}</p>
      )}
      {lesson.status === 'scheduled' && (
        <>
          <div className="flex flex-wrap gap-3">
            {(owner || teacher || admin) && (
              <ActionDialog
                title="Hủy buổi học"
                draftScope={draftScope}
                description={
                  owner
                    ? 'Hủy trước giờ học ít nhất 12 giờ được hoàn 1 buổi; hủy muộn hơn sẽ trừ 1 buổi.'
                    : 'Hủy buổi học từ phía giáo viên/trung tâm sẽ hoàn buổi cho học viên.'
                }
                onSuccess={reload}
                action={(form, send) =>
                  send(
                    'POST',
                    `/lessons/${lesson.id}/cancellations`,
                    {
                      reason: textValue(form, 'reason'),
                      version: lesson.version,
                      accept_late_charge: form.get('accept_late_charge') === 'on',
                    },
                    true,
                  )
                }
              >
                <TextField name="reason" label="Lý do hủy" maxLength={1000} />
                {owner && (
                  <label className="flex items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      name="accept_late_charge"
                      className="mt-1 size-5 shrink-0"
                    />
                    Tôi đồng ý trừ 1 buổi nếu đây là hủy muộn.
                  </label>
                )}
              </ActionDialog>
            )}
            {teacher && (
              <ActionDialog
                title="Hoàn thành buổi học"
                draftScope={draftScope}
                description="Hoàn thành hoặc ghi nhận vắng mặt đều sử dụng 1 buổi. Chỉ xác nhận sau giờ kết thúc."
                onSuccess={reload}
                action={(form, send) =>
                  send(
                    'POST',
                    `/lessons/${lesson.id}/completions`,
                    {
                      attendance: textValue(form, 'attendance'),
                      summary: textValue(form, 'summary'),
                      version: lesson.version,
                    },
                    true,
                  )
                }
              >
                <SelectField name="attendance" label="Chuyên cần">
                  <option value="attended">Có mặt</option>
                  <option value="no_show">Vắng mặt</option>
                </SelectField>
                <TextField name="summary" label="Tóm tắt buổi học" maxLength={5000} />
              </ActionDialog>
            )}
          </div>
          {(teacher || admin) && (
            <ActionForm
              label="Lưu liên kết phòng học"
              onSuccess={onMeetingChanged}
              action={(form, send) => {
                const value = textValue(form, 'meeting_url');
                const url = new URL(value);
                if (url.protocol !== 'https:') throw new Error('Dùng liên kết HTTPS hợp lệ.');
                return send('PATCH', `/lessons/${lesson.id}/meeting-link`, {
                  meeting_url: url.href,
                  version: lesson.version,
                });
              }}
            >
              <TextField
                name="meeting_url"
                label="Liên kết phòng học (HTTPS)"
                value={lesson.meetingUrl ?? ''}
                maxLength={2048}
              />
            </ActionForm>
          )}
        </>
      )}
      <LessonJournal lesson={lesson} user={user} draftScope={draftScope} revision={revision} />
      <LessonNotes
        lesson={lesson}
        teacher={teacher}
        revision={revision}
        reload={reload}
        draftScope={draftScope}
      />
      <LessonFeedback
        lesson={lesson}
        user={user}
        revision={revision}
        reload={reload}
        draftScope={draftScope}
      />
    </div>
  );
}
function LessonNotes({
  lesson,
  teacher,
  revision,
  reload,
  draftScope,
}: {
  lesson: Lesson;
  teacher: boolean;
  revision: number;
  reload: () => void;
  draftScope: RefObject<HTMLElement | null>;
}) {
  const confirmDiscard = useConfirmDiscard();
  const notes = useLiveData(`/lessons/${lesson.id}/notes`, parseNote, revision, false, true);
  return (
    <section className="flex flex-col gap-4 border-t pt-5">
      <h3 className="font-semibold">Nhận xét sau buổi học</h3>
      <DataStatus
        {...notes}
        reload={() => confirmDiscard(reload, draftScope.current, { retainDrafts: true })}
      />
      {teacher && (!notes.error || notes.data) ? (
        <ActionForm
          key={notes.data?.version ?? 0}
          disabled={notes.loading}
          label="Lưu nhận xét"
          draftScope={draftScope}
          onSuccess={reload}
          action={(form, send) =>
            send('PUT', `/lessons/${lesson.id}/notes`, {
              summary: textValue(form, 'summary'),
              strengths: optionalTextValue(form, 'strengths'),
              improvements: optionalTextValue(form, 'improvements'),
              version: notes.data?.version ?? 0,
            })
          }
        >
          <TextField name="summary" label="Tóm tắt" value={notes.data?.summary} maxLength={5000} />
          <TextField
            name="strengths"
            label="Điểm làm tốt"
            value={notes.data?.strengths}
            required={false}
            maxLength={5000}
          />
          <TextField
            name="improvements"
            label="Cần luyện thêm"
            value={notes.data?.improvements}
            required={false}
            maxLength={5000}
          />
        </ActionForm>
      ) : notes.data ? (
        <div className="flex flex-col gap-3 whitespace-pre-wrap">
          <p>{notes.data.summary}</p>
          {notes.data.strengths && <p>Điểm làm tốt: {notes.data.strengths}</p>}
          {notes.data.improvements && <p>Cần luyện thêm: {notes.data.improvements}</p>}
        </div>
      ) : !notes.loading && !notes.error ? (
        <p className="text-sm text-muted-foreground">Chưa có nhận xét.</p>
      ) : null}
    </section>
  );
}
