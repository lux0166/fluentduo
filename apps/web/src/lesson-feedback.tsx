import { useEffect, useRef, useState } from 'react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Lesson, Output } from './api';
import { errorCode } from './copy';
import { fullDay, getUserTimezone, timeLabel, timezoneDisplayLabel } from './dates';
import { focusField, serverFields, uncertainWrite } from './setup-forms';
import {
  Empty,
  Field,
  keepFocusedControlVisible,
  LoadState,
  Notice,
  useFormFocusVisibility,
} from './ui';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import './quality.css';

type Feedback = Output<'/api/v1/lessons/{id}/feedback'> & {
  is_public?: boolean | undefined;
};
type Body = Input<'/api/v1/lessons/{id}/feedback'> & {
  is_public?: boolean | undefined;
};
const questions = {
  satisfaction: 'Bạn hài lòng với buổi học đến mức nào?',
  content_fit: 'Nội dung phù hợp với mục tiêu của bạn đến mức nào?',
};
const ratings = {
  satisfaction: ['Rất không hài lòng', 'Chưa hài lòng', 'Bình thường', 'Hài lòng', 'Rất hài lòng'],
  content_fit: [
    'Hoàn toàn chưa phù hợp',
    'Chưa phù hợp',
    'Phù hợp một phần',
    'Phù hợp',
    'Rất phù hợp',
  ],
};
const validation = {
  satisfaction: 'Chọn mức độ hài lòng từ 1 đến 5.',
  content_fit: 'Chọn mức độ phù hợp từ 1 đến 5.',
  comment: 'Nhận xét không được dài quá 2.000 ký tự.',
};
async function readFeedback(id: string, signal?: AbortSignal) {
  try {
    return await request<Feedback>('/lessons/' + id + '/feedback', { ...(signal && { signal }) });
  } catch (error) {
    if (errorCode(error) === 'NOT_FOUND') return null;
    throw error;
  }
}
function Content({ feedback }: { feedback: Feedback }) {
  return (
    <div>
      <dl className="feedback-scores">
        <div>
          <dt>Mức độ hài lòng</dt>
          <dd>
            {feedback.satisfaction} / 5 · {ratings.satisfaction[feedback.satisfaction - 1]}
          </dd>
        </div>
        <div>
          <dt>Mức độ phù hợp của nội dung</dt>
          <dd>
            {feedback.content_fit} / 5 · {ratings.content_fit[feedback.content_fit - 1]}
          </dd>
        </div>
      </dl>
      <h3>Nhận xét</h3>
      <p className="prose">{feedback.comment || 'Không có nhận xét kèm theo.'}</p>
      {feedback.is_public && (
        <p className="muted">
          Nhận xét này được phép hiển thị ẩn danh trên hồ sơ công khai của giáo viên.
        </p>
      )}
      <p className="muted">
        Đã gửi {fullDay(feedback.created_at)} · {timeLabel(feedback.created_at)} (
        {timezoneDisplayLabel(getUserTimezone())})
      </p>
    </div>
  );
}
export function LessonFeedback({ lesson, canSubmit }: { lesson: Lesson; canSubmit: boolean }) {
  const [saved, setSaved] = useState<Feedback>();
  const shouldLoad = lesson.has_feedback !== false || Boolean(saved);
  const { result, reload } = useLoad(lesson.id + ':' + (shouldLoad ? '1' : '0'), (signal) =>
    shouldLoad ? readFeedback(lesson.id, signal) : Promise.resolve(null),
  );
  const [message, setMessage] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (saved || (returnFocus.current && result.state !== 'loading')) {
      title.current?.focus();
      if (title.current) keepFocusedControlVisible(title.current);
      returnFocus.current = false;
    }
  }, [saved, result.state]);
  const row = saved ?? (result.state === 'ready' ? result.data : null);
  return (
    <Card className="section-gap" aria-labelledby="feedback-title">
      <CardContent className="flex flex-col gap-4 feedback-panel p-5 sm:p-6">
        <h2
          ref={title}
          tabIndex={-1}
          id="feedback-title"
          className="text-base font-semibold tracking-tight text-foreground"
        >
          Phản hồi buổi học
        </h2>
        {message && <Notice>{message}</Notice>}
        {row ? (
          <Content feedback={row} />
        ) : result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && {
              message: result.message,
              retry: () => {
                returnFocus.current = true;
                reload();
              },
            })}
          />
        ) : !canSubmit ? (
          <Empty>Học viên chưa gửi phản hồi cho buổi học này.</Empty>
        ) : lesson.status !== 'completed' || !lesson.ended_at ? (
          <Empty>Bạn có thể gửi phản hồi sau khi giáo viên ghi nhận buổi học là đã học.</Empty>
        ) : (
          <FeedbackForm
            lesson={lesson}
            saved={(row) => {
              setSaved(row);
              setMessage('Đã gửi phản hồi. Bạn có thể xem lại tại đây.');
            }}
          />
        )}
      </CardContent>
    </Card>
  );
}
function FeedbackForm({ lesson, saved }: { lesson: Lesson; saved: (feedback: Feedback) => void }) {
  const [values, setValues] = useState({
    satisfaction: 0,
    content_fit: 0,
    comment: '',
    is_public: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Body>();
  const [knownSubmitted, setKnownSubmitted] = useState(false);
  const [closed, setClosed] = useState('');
  const [notice, setNotice] = useState('');
  const [canonical, setCanonical] = useState<Feedback>();
  const action = useAction();
  const focusVisibility = useFormFocusVisibility();
  const checkButton = useRef<HTMLButtonElement>(null);
  const canonicalTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (action.busy) return;
    if (Object.keys(errors).length) {
      focusField('feedback-', errors);
      return;
    }
    const target = canonical ? canonicalTitle.current : pending ? checkButton.current : null;
    target?.focus();
    if (target) keepFocusedControlVisible(target);
  }, [action.busy, errors, pending, canonical]);
  const locked = action.busy || Boolean(pending) || Boolean(closed) || Boolean(canonical);
  const deadline = new Date(
    Date.parse(lesson.ended_at ?? lesson.ends_at) + 30 * 86400000,
  ).toISOString();
  async function reconcile(body: Body, duplicate: boolean) {
    const row = await readFeedback(lesson.id, timeoutSignal());
    if (row) {
      if (
        row.satisfaction === body.satisfaction &&
        row.content_fit === body.content_fit &&
        row.comment === body.comment
      )
        saved(row);
      else {
        setCanonical(row);
        setNotice('Buổi học này đã có phản hồi. Nội dung bạn chưa gửi được giữ lại để sao chép.');
      }
    } else if (!duplicate) {
      setPending(undefined);
      setNotice('Chưa tìm thấy phản hồi đã lưu. Bạn có thể gửi lại nội dung đang nhập.');
      requestAnimationFrame(() => document.getElementById('feedback-send')?.focus());
    } else {
      setNotice(
        'Phản hồi đã được gửi nhưng chưa tải được nội dung. Hãy kiểm tra kết quả một lần nữa.',
      );
    }
  }
  return (
    <form
      noValidate
      {...focusVisibility}
      onSubmit={(event) => {
        event.preventDefault();
        if (locked) return;
        const body: Body = { ...values, comment: values.comment.trim() };
        const invalid: Record<string, string> = {};
        if (!body.satisfaction) invalid.satisfaction = validation.satisfaction;
        if (!body.content_fit) invalid.content_fit = validation.content_fit;
        if ((body.comment ?? '').length > 2000) invalid.comment = validation.comment;
        setErrors(invalid);
        focusField('feedback-', invalid);
        if (Object.keys(invalid).length) return;
        setNotice('');
        void action.run(async () => {
          try {
            const row = await request<Feedback>('/lessons/' + lesson.id + '/feedback', {
              method: 'POST',
              body,
            });
            saved(row);
          } catch (error) {
            const duplicate = errorCode(error) === 'FEEDBACK_ALREADY_SUBMITTED';
            if (duplicate || uncertainWrite(error)) {
              setPending(body);
              setKnownSubmitted(duplicate);
              setNotice(
                duplicate
                  ? 'Buổi học này đã có phản hồi. Kiểm tra nội dung đã lưu để xem lại.'
                  : 'Chưa xác định được phản hồi đã gửi hay chưa. Kiểm tra kết quả trước khi gửi lại.',
              );
              if (duplicate) await reconcile(body, true);
              return;
            }
            if (['LESSON_NOT_COMPLETED', 'FEEDBACK_WINDOW_CLOSED'].includes(errorCode(error))) {
              setClosed(
                errorCode(error) === 'LESSON_NOT_COMPLETED'
                  ? 'Buổi học chưa được ghi nhận là đã học. Hãy tải lại buổi học để kiểm tra trạng thái.'
                  : 'Chỉ có thể gửi phản hồi trong 30 ngày kể từ lúc buổi học được ghi nhận hoàn tất.',
              );
              return;
            }
            const invalid = serverFields(error, validation);
            setErrors(invalid);
            if (!Object.keys(invalid).length) throw error;
          }
        });
      }}
    >
      {canonical ? (
        <>
          <h3 ref={canonicalTitle} tabIndex={-1}>
            Phản hồi đã lưu
          </h3>
          <Content feedback={canonical} />
          <h3>Nội dung chưa gửi của bạn</h3>
          <dl className="feedback-scores">
            <div>
              <dt>Mức độ hài lòng</dt>
              <dd>{values.satisfaction} / 5</dd>
            </div>
            <div>
              <dt>Mức độ phù hợp của nội dung</dt>
              <dd>{values.content_fit} / 5</dd>
            </div>
          </dl>
          <p className="prose">{values.comment || 'Không có nhận xét kèm theo.'}</p>
        </>
      ) : (
        <>
          <p className="muted">Phản hồi chỉ gửi một lần và không thể sửa sau khi gửi.</p>
          <p className="muted">
            Quản trị có thể xem nội dung phản hồi. Báo cáo của giáo viên chỉ hiển thị số liệu tổng
            hợp.
          </p>
          <p className="muted">
            Hạn gửi: {fullDay(deadline)} · {timeLabel(deadline)} (
            {timezoneDisplayLabel(getUserTimezone())}).
          </p>
          {(['satisfaction', 'content_fit'] as const).map((name) => (
            <fieldset
              className="feedback-rating"
              key={name}
              disabled={locked}
              aria-describedby={errors[name] ? 'feedback-' + name + '-error' : undefined}
            >
              <legend>{questions[name]}</legend>
              <div className="feedback-options">
                {ratings[name].map((label, i) => (
                  <label key={label}>
                    <input
                      id={i === 0 ? 'feedback-' + name : undefined}
                      type="radio"
                      name={name}
                      value={i + 1}
                      checked={values[name] === i + 1}
                      aria-invalid={Boolean(errors[name])}
                      onChange={() => setValues({ ...values, [name]: i + 1 })}
                    />
                    <span>
                      {i + 1} · {label}
                    </span>
                  </label>
                ))}
              </div>
              {errors[name] && (
                <p className="field-error" id={'feedback-' + name + '-error'} role="alert">
                  {errors[name]}
                </p>
              )}
            </fieldset>
          ))}
          <Field
            id="feedback-comment"
            label="Nhận xét (không bắt buộc)"
            help="Tối đa 2.000 ký tự."
            error={errors.comment}
          >
            <Textarea
              id="feedback-comment"
              rows={4}
              maxLength={2000}
              disabled={locked}
              value={values.comment}
              onChange={(event) => setValues({ ...values, comment: event.target.value })}
              aria-invalid={Boolean(errors.comment)}
              aria-describedby={
                'feedback-comment-help' + (errors.comment ? ' feedback-comment-error' : '')
              }
            />
          </Field>
          <label
            htmlFor="feedback-is-public"
            className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-muted/30 p-3 text-sm"
          >
            <Checkbox
              id="feedback-is-public"
              className="mt-0.5"
              checked={values.is_public}
              disabled={locked}
              onCheckedChange={(checked) =>
                setValues((prev) => ({ ...prev, is_public: checked === true }))
              }
            />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">
                Hiển thị nhận xét ẩn danh trên hồ sơ giáo viên
              </span>
              <span className="text-xs text-muted-foreground">
                Tên của bạn sẽ được viết tắt ẩn danh (ví dụ: Minh N.) khi hiển thị công khai giúp
                học viên khác tham khảo.
              </span>
            </span>
          </label>
        </>
      )}
      {notice && (
        <p className="quality-info" role="status">
          {notice}
        </p>
      )}
      {closed && <Notice error>{closed}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}
      {!canonical && (
        <div className="form-actions flex flex-wrap gap-2">
          {pending ? (
            <Button
              ref={checkButton}
              variant="outline"
              type="button"
              disabled={action.busy}
              onClick={() => void action.run(() => reconcile(pending, knownSubmitted))}
            >
              {action.busy ? 'Đang kiểm tra…' : 'Kiểm tra kết quả'}
            </Button>
          ) : (
            !closed && (
              <Button id="feedback-send" type="submit" disabled={action.busy}>
                {action.busy ? 'Đang gửi…' : 'Gửi phản hồi'}
              </Button>
            )
          )}
        </div>
      )}
    </form>
  );
}
