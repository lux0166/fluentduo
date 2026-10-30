import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, ArrowUpRight, Search } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { reviewAssignments, reviewDate, reviewTime, reviewSubmissions } from './review-data';
import { ReviewUnsavedChanges } from './review-unsaved-changes';
import { ReviewAssignmentStatus } from './review-assignment-status';

export function ReviewAssignments() {
  const [search, setSearch] = useState('');
  const assignments = reviewAssignments.filter((item) =>
    item.title.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')),
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-sm items-center gap-3">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Tìm bài tập"
          placeholder="Tìm bài tập"
        />
      </div>
      {assignments.length ? (
        <ol className="assignment-list">
          {assignments.map((item, index) => (
            <li key={item.id}>
              <Link to={item.id} className="assignment-row assignment-row-large">
                <span className="row-index">{String(index + 1).padStart(2, '0')}</span>
                <span className="assignment-name">
                  <span>{item.title}</span>
                  <ReviewAssignmentStatus assignmentId={item.id} />
                </span>
                <span className="assignment-due">Hạn {reviewDate(item.dueAt)}</span>
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Không tìm thấy bài tập</EmptyTitle>
          </EmptyHeader>
          <Button variant="outline" onClick={() => setSearch('')}>
            Xóa tìm kiếm
          </Button>
        </Empty>
      )}
    </div>
  );
}

export function ReviewAssignmentDetail() {
  const { assignmentId } = useParams();
  return <ReviewAssignmentContent key={assignmentId} assignmentId={assignmentId} />;
}

function ReviewAssignmentContent({ assignmentId }: { assignmentId: string | undefined }) {
  const assignment = reviewAssignments.find((item) => item.id === assignmentId);
  const submission = assignment ? reviewSubmissions[assignment.id] : undefined;
  const initialContent =
    submission && submission.state !== 'not_submitted' ? submission.content : '';
  const input = useRef<HTMLTextAreaElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const [content, setContent] = useState(initialContent);
  const [url, setUrl] = useState('');
  const [errors, setErrors] = useState<{ content?: string; url?: string }>({});
  const [message, setMessage] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: { content?: string; url?: string } = {};
    if (!content.trim()) nextErrors.content = 'Nhập nội dung bài nộp.';
    if (url.trim()) {
      try {
        if (new URL(url).protocol !== 'https:') nextErrors.url = 'Dùng liên kết HTTPS.';
      } catch {
        nextErrors.url = 'Nhập liên kết HTTPS hợp lệ.';
      }
    }
    setErrors(nextErrors);
    setMessage(Object.keys(nextErrors).length ? '' : 'Bản thử: bài chưa được gửi.');
    if (nextErrors.content) input.current?.focus();
    else if (nextErrors.url) urlInput.current?.focus();
  }

  if (!assignment)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Không tìm thấy bài tập</EmptyTitle>
        </EmptyHeader>
        <Button variant="outline" asChild>
          <Link to="/preview/student/assignments">Về bài tập</Link>
        </Button>
      </Empty>
    );
  return (
    <div className="assignment-detail">
      <ReviewUnsavedChanges dirty={content !== initialContent || Boolean(url)} />
      <Link to="/preview/student/assignments" className="quiet-link">
        <ArrowLeft aria-hidden="true" />
        Tất cả bài tập
      </Link>
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{assignment.title}</h2>
        <div className="mt-3">
          <ReviewAssignmentStatus assignmentId={assignment.id} />
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Hạn {reviewTime(assignment.dueAt)}, {reviewDate(assignment.dueAt)} · Giờ Việt Nam
        </p>
      </div>
      <section className="assignment-instructions" aria-label="Yêu cầu bài tập">
        <p>{assignment.instructions}</p>
      </section>
      {submission?.state === 'reviewed' ? (
        <section className="flex flex-col gap-4" aria-label="Bài đã nhận xét">
          <h3 className="font-semibold">Bài đã nộp</h3>
          <p className="leading-relaxed">{submission.content}</p>
          <h3 className="font-semibold">Nhận xét của giáo viên</h3>
          <p className="leading-relaxed">{submission.feedback}</p>
        </section>
      ) : (
        <>
          <form onSubmit={submit} noValidate className="flex flex-col gap-6">
            <p className="text-sm text-muted-foreground">Bản thử: nội dung nhập chưa được lưu.</p>
            <FieldGroup>
              <Field data-invalid={Boolean(errors.content)}>
                <FieldLabel htmlFor="submission-content">Bài nộp</FieldLabel>
                <Textarea
                  ref={input}
                  id="submission-content"
                  rows={7}
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setMessage('');
                  }}
                  aria-invalid={Boolean(errors.content)}
                  aria-describedby={errors.content ? 'content-error' : undefined}
                  required
                />
                {errors.content && <FieldError id="content-error">{errors.content}</FieldError>}
              </Field>
              <Field data-invalid={Boolean(errors.url)}>
                <FieldLabel htmlFor="submission-url">Liên kết đính kèm</FieldLabel>
                <Input
                  ref={urlInput}
                  id="submission-url"
                  type="url"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setMessage('');
                  }}
                  aria-invalid={Boolean(errors.url)}
                  aria-describedby={errors.url ? 'url-error' : 'url-help'}
                />
                <FieldDescription id="url-help">
                  Không bắt buộc. Chỉ nhận liên kết HTTPS.
                </FieldDescription>
                {errors.url && <FieldError id="url-error">{errors.url}</FieldError>}
              </Field>
            </FieldGroup>
            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit">Nộp bài</Button>
              <span role="status" className="text-sm text-muted-foreground">
                {message}
              </span>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
