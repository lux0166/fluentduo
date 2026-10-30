import { ActionForm, intValue, TextField } from '@/components/live/action-form';
import { list, number, record, string } from './live-model';
import { useLiveData } from '@/lib/http/use-api-data';
const skills = [
  ['listening', 'Nghe'],
  ['speaking', 'Nói'],
  ['reading', 'Đọc'],
  ['writing', 'Viết'],
] as const;
const parseAssessments = (input: unknown) =>
  list(record(input)['items']).map((input) => {
    const r = record(input);
    return {
      id: string(r['id']),
      version: number(r['version']),
      status: string(r['status']),
      comment: string(r['comment']),
    };
  });
export function AssessmentForm({
  enrollmentId,
  revision,
  reload,
}: {
  enrollmentId: string;
  revision: number;
  reload: () => void;
}) {
  const data = useLiveData(
    `/assessments?enrollment_id=${enrollmentId}&limit=100`,
    parseAssessments,
    revision,
    true,
  );
  return (
    <div className="flex flex-col gap-4">
      <ActionForm
        label="Tạo đánh giá nháp"
        onSuccess={reload}
        action={(form, send) =>
          send('POST', '/assessments', {
            enrollment_id: enrollmentId,
            rubric_version: 'internal-v1',
            scores: skills.map(([skill]) => ({
              skill,
              score: intValue(form, skill, 0, 100),
              rationale: '',
            })),
            comment: form.get('comment') ?? '',
          })
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {skills.map(([skill, label]) => (
            <TextField key={skill} name={skill} label={`${label} (0–100)`} type="number" />
          ))}
        </div>
        <TextField name="comment" label="Nhận xét đánh giá" maxLength={5000} />
      </ActionForm>
      {data.error && <p role="alert">{data.error}</p>}
      {data.data
        ?.filter((row) => row.status === 'draft')
        .map((row) => (
          <div key={row.id} className="rounded-lg border p-3">
            <p className="mb-2">{row.comment}</p>
            <ActionForm
              label="Công bố đánh giá"
              onSuccess={reload}
              action={(_, send) =>
                send('POST', `/assessments/${row.id}/publications`, { version: row.version }, true)
              }
            >
              <p className="text-sm text-muted-foreground">
                Đánh giá được dùng làm bằng chứng sau khi công bố.
              </p>
            </ActionForm>
          </div>
        ))}
    </div>
  );
}
