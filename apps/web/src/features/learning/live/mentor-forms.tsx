import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import {
  ActionForm,
  intValue,
  SelectField,
  TextField,
  textValue,
} from '@/components/live/action-form';
import { useLiveData } from '@/lib/http/use-api-data';
import { list, number, record, string } from './live-model';
import type { Workspace, Content } from './live-model';
import { ContentCatalogue, ContentPicker, parseContentDetail } from './content-catalogue';
import { Button } from '@/components/ui/button';
import { ContentRevisionActions } from './teacher-actions/public';

const parseSources = (input: unknown) =>
  list(record(input)['items']).map((input) => {
    const r = record(input);
    return {
      id: string(r['id']),
      version: number(r['version']),
      status: string(r['status']),
      label: typeof r['comment'] === 'string' ? r['comment'] : string(r['id']),
    };
  });
const parseAssignments = (input: unknown) =>
  list(record(input)['items']).map((input) => {
    const r = record(input);
    return { id: string(r['id']), title: string(r['title']) };
  });
const parseSubmission = (input: unknown) => {
  const r = record(input);
  return {
    id: string(r['id']),
    version: number(r['version']),
    reviewed: r['reviewed_at'] !== null,
  };
};
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
function EmptyOption() {
  return <option value="">Chọn…</option>;
}

export function ObservationForm({
  workspace,
  reload,
  revision,
}: {
  workspace: Workspace;
  reload: () => void;
  revision: number;
}) {
  const sources = useLiveData(
    `/assessments?enrollment_id=${workspace.enrollmentId}&limit=100`,
    parseSources,
    revision,
    true,
  );
  const published = sources.data?.filter((row) => row.status === 'published') ?? [];
  return (
    <Panel title="Ghi nhận năng lực từ đánh giá">
      {sources.loading && <p role="status">Đang tải đánh giá…</p>}
      {sources.error && (
        <p role="alert" className="text-destructive">
          {sources.error}
        </p>
      )}
      {!sources.loading && !sources.error && !published.length ? (
        <p>Chưa có đánh giá đã công bố. Cần đánh giá có bằng chứng trước khi ghi nhận.</p>
      ) : (
        <ActionForm
          label="Ghi nhận quan sát"
          onSuccess={reload}
          disabled={!workspace.criteria.length || !published.length}
          action={(form, send) => {
            const source = published.find((row) => row.id === textValue(form, 'source_id'));
            if (!source) throw new Error('Hãy chọn đánh giá đã công bố.');
            return send('POST', `/enrollments/${workspace.enrollmentId}/criterion-observations`, {
              criterion_id: textValue(form, 'criterion_id'),
              source_kind: 'assessment',
              source_id: source.id,
              source_version: source.version,
              outcome: textValue(form, 'outcome'),
              reason: textValue(form, 'reason'),
            });
          }}
        >
          <SelectField name="criterion_id" label="Tiêu chí">
            <EmptyOption />
            {workspace.criteria.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </SelectField>
          <SelectField name="source_id" label="Đánh giá nguồn">
            <EmptyOption />
            {published.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label || s.id}
              </option>
            ))}
          </SelectField>
          <SelectField name="outcome" label="Kết quả">
            <option value="needs_practice">Cần luyện thêm</option>
            <option value="with_support">Làm được khi hỗ trợ</option>
            <option value="independent">Thực hiện độc lập</option>
          </SelectField>
          <TextField name="reason" label="Nhận xét dựa trên bằng chứng" />
        </ActionForm>
      )}
    </Panel>
  );
}
export function ContentForm({
  workspace,
  reload,
  revision,
}: {
  workspace: Workspace;
  reload: () => void;
  revision: number;
}) {
  const [opened, setOpened] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const created = useLiveData(
    createdId ? `/learning-content/${createdId}` : null,
    parseContentDetail,
    revision,
  );
  return (
    <Panel title="Nội dung luyện tập">
      <ActionForm
        label="Tạo nội dung nháp"
        onSuccess={reload}
        disabled={!workspace.criteria.length}
        action={async (form, send) => {
          const result = await send('POST', '/learning-content', {
            competency_code: textValue(form, 'competency_code'),
            title: textValue(form, 'title'),
            prompt: textValue(form, 'prompt'),
            options: [textValue(form, 'option_0'), textValue(form, 'option_1')],
            correct_index: intValue(form, 'correct_index', 0, 1),
            explanation: textValue(form, 'explanation'),
            support_level: textValue(form, 'support_level'),
            estimated_minutes: intValue(form, 'estimated_minutes', 1, 60),
          });
          setCreatedId(parseContentDetail(result).id);
          setOpened(true);
          return result;
        }}
      >
        <SelectField name="competency_code" label="Năng lực">
          <EmptyOption />
          {workspace.criteria.map((c) => (
            <option key={c.id} value={c.code}>
              {c.label}
            </option>
          ))}
        </SelectField>
        <TextField name="title" label="Tên bài luyện" maxLength={250} />
        <TextField name="prompt" label="Câu hỏi" maxLength={10000} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="option_0" label="Lựa chọn A" />
          <TextField name="option_1" label="Lựa chọn B" />
        </div>
        <SelectField name="correct_index" label="Đáp án đúng">
          <option value="0">A</option>
          <option value="1">B</option>
        </SelectField>
        <TextField name="explanation" label="Giải thích sau khi làm bài" />
        <SelectField name="support_level" label="Mức hỗ trợ">
          <option value="guided">Có hướng dẫn</option>
          <option value="independent">Độc lập</option>
          <option value="diagnostic">Chẩn đoán</option>
        </SelectField>
        <TextField
          name="estimated_minutes"
          label="Thời lượng ước tính (phút)"
          type="number"
          value="5"
        />
      </ActionForm>
      <Button type="button" variant="outline" className="my-4" onClick={() => setOpened(true)}>
        Mở kho bài luyện
      </Button>
      {opened && (
        <ContentCatalogue revision={revision} filterable>
          {(items, blocked) => (
            <fieldset
              disabled={blocked || created.loading || Boolean(created.error)}
              className="mt-5 flex min-w-0 flex-col gap-3"
            >
              {created.error && <p role="alert">{created.error}</p>}
              {created.data && !items.some((item) => item.id === created.data?.id) && (
                <div data-content-id={created.data.id} className="rounded-lg border p-3">
                  <p className="mb-2 font-medium">{created.data.title}</p>
                  <ContentActions content={created.data} reload={reload} />
                  <ContentRevisionActions content={created.data} reload={reload} />
                </div>
              )}
              {items.map((c) => (
                <div key={c.id} data-content-id={c.id} className="rounded-lg border p-3">
                  <p className="mb-2 font-medium">{c.title}</p>
                  <ContentActions content={c} reload={reload} />
                  <ContentRevisionActions content={c} reload={reload} />
                </div>
              ))}
            </fieldset>
          )}
        </ContentCatalogue>
      )}
    </Panel>
  );
}
function ContentActions({ content, reload }: { content: Content; reload: () => void }) {
  if (content.status !== 'draft')
    return (
      <p className="text-sm">
        {content.status === 'published' ? 'Đã công bố' : 'Đã ngừng sử dụng'}
      </p>
    );
  return (
    <ActionForm
      label="Công bố bài luyện"
      onSuccess={reload}
      action={(_, send) =>
        send(
          'POST',
          `/learning-content/${content.id}/publications`,
          { version: content.version },
          true,
        )
      }
    >
      <p className="text-sm text-muted-foreground">
        Kiểm tra nội dung và đáp án trước khi công bố.
      </p>
    </ActionForm>
  );
}

export function LearnerErrorForm({
  workspace,
  reload,
  revision,
  contentRevision,
}: {
  workspace: Workspace;
  reload: () => void;
  revision: number;
  contentRevision: number;
}) {
  const assignments = useLiveData(
    `/assignments?enrollment_id=${workspace.enrollmentId}&limit=100`,
    parseAssignments,
    revision,
    true,
  );
  const [selected, setSelected] = useState('');
  const submission = useLiveData(
    selected ? `/assignments/${selected}/submission` : null,
    parseSubmission,
    revision,
  );
  const [chosen, setChosen] = useState<Content | null>(null);
  const sourceSelectId = useId();
  return (
    <Panel title="Ghi nhận lỗi cần ôn">
      {assignments.error && <p role="alert">{assignments.error}</p>}
      <div className="mb-3 flex flex-col gap-1.5 text-sm font-medium">
        <label htmlFor={sourceSelectId}>Bài tập nguồn</label>
        <select
          id={sourceSelectId}
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
          className="min-h-11 w-full rounded-lg border bg-background px-2"
        >
          <EmptyOption />
          {assignments.data?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
      </div>
      {submission.loading && <p role="status">Đang tải bài nộp…</p>}
      {submission.error && <p role="alert">{submission.error}</p>}
      {submission.data && !submission.data.reviewed && <p>Bài nộp chưa được chấm.</p>}
      <ActionForm
        label="Lưu lỗi và giao bài ôn"
        onSuccess={reload}
        disabled={!submission.data?.reviewed}
        action={(form, send) => {
          const source = submission.data;
          if (!source?.reviewed) throw new Error('Cần bài nộp đã được chấm.');
          const item = chosen;
          if (!item || item.id !== textValue(form, 'content_id') || item.status !== 'published')
            throw new Error('Cần chọn bài luyện đã công bố.');
          return send(
            'POST',
            `/enrollments/${workspace.enrollmentId}/learning-errors`,
            {
              source_kind: 'submission',
              source_id: source.id,
              source_version: source.version,
              competency_code: item.code,
              excerpt: textValue(form, 'excerpt'),
              correction: textValue(form, 'correction'),
              content_id: item.id,
            },
            true,
          );
        }}
      >
        <TextField name="excerpt" label="Lỗi được ghi nhận" />
        <TextField name="correction" label="Cách sửa và điều cần luyện" />
        <ContentPicker
          name="content_id"
          label="Bài luyện đã công bố"
          status="published"
          revision={contentRevision}
          onSelect={setChosen}
        />
      </ActionForm>
    </Panel>
  );
}
