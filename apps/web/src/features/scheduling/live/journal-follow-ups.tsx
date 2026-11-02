import { useMemo } from 'react';
import type { RefObject } from 'react';
import type { SessionUser } from '@/lib/auth/session-user';
import { ActionDialog } from '@/components/live/action-dialog';
import { instantValue, SelectField, TextField, textValue } from '@/components/live/action-form';
import { Badge } from '@/components/ui/badge';
import { JournalText } from './journal-fields';
import type { Journal } from './journal-model';
import { dateTime } from './scheduling-model';

export function JournalFollowUps({
  lessonId,
  journal,
  user,
  teacher,
  reload,
  draftScope,
}: {
  lessonId: string;
  journal: Journal;
  user: SessionUser;
  teacher: boolean;
  reload: () => void;
  draftScope: RefObject<HTMLElement | null>;
}) {
  const receivedAt = useMemo(() => performance.now(), [journal.serverTime]);
  return (
    <section className="flex flex-col gap-3 border-t pt-4" aria-label="Việc tiếp theo">
      <h3 className="font-semibold">Việc tiếp theo</h3>
      {journal.actions.length === 0 && (
        <p className="text-sm text-muted-foreground">Chưa có việc tiếp theo.</p>
      )}
      {journal.actions.map((action) => (
        <article
          key={`${action.id}:${action.version}`}
          className="flex flex-col gap-3 rounded-lg border p-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">
              {action.status === 'completed'
                ? 'Đã hoàn thành'
                : action.status === 'cancelled'
                  ? 'Đã hủy'
                  : 'Cần làm'}
            </Badge>
            {action.status === 'open' && action.overdue && <Badge variant="outline">Quá hạn</Badge>}
          </div>
          <p className="whitespace-pre-wrap break-words">{action.task}</p>
          <p className="text-sm text-muted-foreground">
            {action.ownerRole === 'student' ? 'Học viên' : 'Giáo viên'} · Hạn{' '}
            {dateTime(action.dueAt)}
          </p>
          {action.result !== null && (
            <p className="whitespace-pre-wrap">Kết quả: {action.result}</p>
          )}
          {action.reason !== null && (
            <p className="whitespace-pre-wrap">Lý do hủy: {action.reason}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {action.status === 'open' &&
              action.canComplete &&
              action.assigneeId === user.id &&
              !user.roles.includes('admin') && (
                <ActionDialog
                  title="Hoàn thành việc"
                  label={`Hoàn thành việc ${action.sequence}`}
                  description={action.task}
                  draftScope={draftScope}
                  onSuccess={reload}
                  action={(form, send) =>
                    send(
                      'POST',
                      `/lessons/${lessonId}/follow-up-actions/${action.id}/completions`,
                      { version: action.version, result_text: textValue(form, 'result_text') },
                      true,
                    )
                  }
                >
                  <JournalText name="result_text" label="Kết quả thực hiện" maxLength={2000} />
                </ActionDialog>
              )}
            {action.status === 'open' && action.canCancel && teacher && (
              <ActionDialog
                title="Hủy việc"
                label={`Hủy việc ${action.sequence}`}
                description={action.task}
                draftScope={draftScope}
                onSuccess={reload}
                action={(form, send) =>
                  send(
                    'POST',
                    `/lessons/${lessonId}/follow-up-actions/${action.id}/cancellations`,
                    { version: action.version, reason: textValue(form, 'reason') },
                    true,
                  )
                }
              >
                <JournalText name="reason" label="Lý do hủy việc" maxLength={1000} />
              </ActionDialog>
            )}
          </div>
        </article>
      ))}
      {journal.canCreateFollowUp && teacher && (
        <ActionDialog
          title="Thêm việc tiếp theo"
          description="Giao một việc cho học viên hoặc giáo viên, kèm hạn thực hiện."
          draftScope={draftScope}
          onSuccess={reload}
          action={(form, send) => {
            const dueAt = instantValue(form, 'due_at');
            const serverNow = Date.parse(journal.serverTime) + performance.now() - receivedAt;
            if (Date.parse(dueAt) <= serverNow) throw new Error('Hạn thực hiện cần ở tương lai.');
            return send(
              'POST',
              `/lessons/${lessonId}/follow-up-actions`,
              {
                owner_role: textValue(form, 'owner_role'),
                task: textValue(form, 'task'),
                due_at: dueAt,
              },
              true,
            );
          }}
        >
          <SelectField name="owner_role" label="Người phụ trách" defaultValue="student">
            <option value="student">Học viên</option>
            <option value="teacher">Giáo viên</option>
          </SelectField>
          <JournalText name="task" label="Việc cần làm" maxLength={2000} />
          <TextField name="due_at" label="Hạn thực hiện (giờ Việt Nam)" type="datetime-local" />
        </ActionDialog>
      )}
      {teacher && journal.actions.length === 10 && (
        <p className="text-sm text-muted-foreground">Buổi học đã có đủ 10 việc tiếp theo.</p>
      )}
    </section>
  );
}
