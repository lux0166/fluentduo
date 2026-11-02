import type { SessionUser } from '@/lib/auth/session-user';
import type { RefObject } from 'react';
import { useLiveData } from '@/lib/http/use-api-data';
import {
  ActionForm,
  SelectField,
  TextField,
  intValue,
  optionalTextValue,
} from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { parseFeedback } from './scheduling-model';
import type { Lesson } from './scheduling-model';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';

export function LessonFeedback({
  lesson,
  user,
  revision,
  reload,
  draftScope,
}: {
  lesson: Lesson;
  user: SessionUser;
  revision: number;
  reload: () => void;
  draftScope: RefObject<HTMLElement | null>;
}) {
  const confirmDiscard = useConfirmDiscard();
  const owner = user.roles.includes('student') && user.id === lesson.studentId;
  const feedback = useLiveData(
    owner && lesson.status === 'completed' ? `/lessons/${lesson.id}/feedback` : null,
    parseFeedback,
    revision,
    false,
    true,
  );
  if (!owner || lesson.status !== 'completed') return null;
  const windowClosed =
    lesson.endedAt !== null && Date.now() - new Date(lesson.endedAt).getTime() > 30 * 86400000;
  return (
    <section className="flex flex-col gap-4 border-t pt-5">
      <h3 className="font-semibold">Đánh giá buổi học</h3>
      <DataStatus
        {...feedback}
        reload={() => confirmDiscard(reload, draftScope.current, { retainDrafts: true })}
      />
      {feedback.data ? (
        <div className="flex flex-col gap-2">
          <p>Mức hài lòng: {feedback.data.satisfaction}/5</p>
          <p>Nội dung phù hợp: {feedback.data.contentFit}/5</p>
          <p className="whitespace-pre-wrap">{feedback.data.comment}</p>
        </div>
      ) : !feedback.loading && !feedback.error && windowClosed ? (
        <p>Đã hết hạn đánh giá buổi học (30 ngày).</p>
      ) : !feedback.loading && !feedback.error ? (
        <ActionForm
          label="Gửi đánh giá"
          draftScope={draftScope}
          onSuccess={reload}
          action={(form, send) =>
            send('POST', `/lessons/${lesson.id}/feedback`, {
              satisfaction: intValue(form, 'satisfaction', 1, 5),
              content_fit: intValue(form, 'content_fit', 1, 5),
              comment: optionalTextValue(form, 'comment'),
            })
          }
        >
          <p className="text-sm text-muted-foreground">
            Gửi một lần trong 30 ngày sau khi hoàn thành buổi học. Giáo viên chỉ xem điểm tổng hợp.
          </p>
          <SelectField name="satisfaction" label="Mức hài lòng">
            <option value="">Chọn mức đánh giá</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} / 5
              </option>
            ))}
          </SelectField>
          <SelectField name="content_fit" label="Nội dung phù hợp">
            <option value="">Chọn mức đánh giá</option>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} / 5
              </option>
            ))}
          </SelectField>
          <TextField name="comment" label="Góp ý" required={false} maxLength={2000} />
        </ActionForm>
      ) : null}
    </section>
  );
}
