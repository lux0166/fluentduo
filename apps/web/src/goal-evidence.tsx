import { useEffect, useId, useState } from 'react';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { errorCode } from './copy';
import { fullDay, timeLabel } from './dates';
import { formatScoreWithUnit, resolveRubricMetadata } from './rubric-catalog';
import { Empty, Field, LoadState, Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import './goal-evidence.css';

export type Evidence = Output<'/api/v1/learning-plan-items/{itemId}/evidence'>;
export type Source = Evidence['source_options'][number] & {
  source_rubric_version?: string | null;
  source_unit_label?: string | null;
};
export type Observation = Evidence['items'][number] & {
  source_rubric_version?: string | null;
  source_unit_label?: string | null;
};
type Body = Input<'/api/v1/learning-plan-items/{itemId}/evidence'>;
export const attainmentNames = {
  needs_practice: 'Cần luyện thêm',
  with_support: 'Thực hiện khi có hỗ trợ',
  independent: 'Tự thực hiện',
};
export const evidenceNames = {
  lesson: 'Buổi học đã hoàn thành',
  submission: 'Bài nộp đã chấm',
  assessment: 'Đánh giá năng lực',
};
const sourceKey = (source: Source) => source.source_kind + ':' + source.source_id;
const path = (itemId: string) => '/learning-plan-items/' + itemId + '/evidence';

function formatEvidenceScore(
  score: number,
  source: { source_rubric_version?: string | null; source_unit_label?: string | null },
) {
  if (source.source_rubric_version && source.source_unit_label === 'band') {
    return formatScoreWithUnit(score, resolveRubricMetadata(source.source_rubric_version));
  }
  return score + '/100';
}

export function EvidenceContent({ evidence }: { evidence: Observation }) {
  return (
    <article className="goal-evidence-entry">
      <div className="goal-evidence-heading">
        <strong>{attainmentNames[evidence.attainment]}</strong>
        {evidence.source_score !== null && (
          <Badge variant="outline">{formatEvidenceScore(evidence.source_score, evidence)}</Badge>
        )}
      </div>
      <p className="prose">{evidence.comment}</p>
      <p className="muted">
        {evidence.recorded_by_name} · {fullDay(evidence.created_at)} ·{' '}
        {timeLabel(evidence.created_at)}
      </p>
      <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          {evidenceNames[evidence.source_kind]}
          {evidence.submission_attempt_no !== null
            ? ' · Bản nộp ' + evidence.submission_attempt_no
            : ''}
        </summary>
        <p className="prose">{evidence.source_excerpt}</p>
        <p className="muted">Trích nội dung nguồn tại thời điểm ghi bằng chứng.</p>
      </details>
    </article>
  );
}

export function EvidenceForm({
  itemId,
  sources: initial,
  refresh,
  saved,
  cancel,
  busyChanged,
}: {
  busyChanged?: ((busy: boolean) => void) | undefined;
  itemId: string;
  sources: Source[];
  refresh: () => Promise<Source[]>;
  saved: () => void;
  cancel: () => void;
}) {
  const id = useId();
  const [sources, setSources] = useState(initial);
  const [selected, setSelected] = useState(initial[0] ? sourceKey(initial[0]) : '');
  const [attainment, setAttainment] = useState<Body['attainment']>('needs_practice');
  const [comment, setComment] = useState('');
  const [stale, setStale] = useState(false);
  const [message, setMessage] = useState('');
  const action = useAction();
  useEffect(() => {
    busyChanged?.(action.busy);
  }, [action.busy, busyChanged]);
  const source = sources.find((row) => sourceKey(row) === selected);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!source || stale || !comment.trim()) return;
        void action.run(async () => {
          try {
            await action.send(
              path(itemId),
              {
                method: 'POST',
                body: {
                  source_kind: source.source_kind,
                  source_id: source.source_id,
                  source_version: source.source_version,
                  attainment,
                  comment: comment.trim(),
                } satisfies Body,
              },
              true,
            );
            saved();
          } catch (error) {
            if (['VERSION_CONFLICT', 'EVIDENCE_SOURCE_NOT_READY'].includes(errorCode(error)))
              setStale(true);
            throw error;
          }
        });
      }}
    >
      <Field id={id + '-source'} label="Nguồn bằng chứng">
        <NativeSelect
          id={id + '-source'}
          value={selected}
          required
          disabled={action.busy || stale}
          onChange={(event) => setSelected(event.target.value)}
        >
          <option value="">Chọn nguồn</option>
          {sources.map((row) => (
            <option key={sourceKey(row)} value={sourceKey(row)}>
              {evidenceNames[row.source_kind]} · {row.title.slice(0, 90)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {source && (
        <details open>
          <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Trích nội dung nguồn
          </summary>
          {source.source_score !== null && (
            <p>
              <strong>{formatEvidenceScore(source.source_score, source)}</strong>
            </p>
          )}
          <p className="prose">{source.source_excerpt}</p>
        </details>
      )}
      <Field id={id + '-attainment'} label="Mức đạt quan sát được">
        <NativeSelect
          id={id + '-attainment'}
          value={attainment}
          disabled={action.busy}
          onChange={(event) => setAttainment(event.target.value as Body['attainment'])}
        >
          {Object.entries(attainmentNames).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field id={id + '-comment'} label="Nhận xét dựa trên nguồn">
        <Textarea
          id={id + '-comment'}
          rows={3}
          required
          maxLength={2000}
          value={comment}
          disabled={action.busy}
          onChange={(event) => setComment(event.target.value)}
        />
      </Field>
      {message && <Notice>{message}</Notice>}
      {action.error && <Notice error>{action.error}</Notice>}
      {stale && (
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          disabled={action.busy}
          onClick={() => {
            void action.run(async () => {
              const updated = await refresh();
              setSources(updated);
              setStale(false);
              setMessage('Nguồn đã cập nhật. Kiểm tra lại trước khi ghi bằng chứng.');
            });
          }}
        >
          Tải lại nguồn
        </Button>
      )}
      <div className="form-actions flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={action.busy} onClick={cancel}>
          Quay lại
        </Button>
        <Button type="submit" disabled={action.busy || stale || !source || !comment.trim()}>
          {action.busy ? 'Đang ghi…' : 'Ghi bằng chứng'}
        </Button>
      </div>
    </form>
  );
}

export function GoalEvidence({
  itemId,
  editable = false,
  busyChanged,
}: {
  itemId: string;
  editable?: boolean;
  busyChanged?: ((busy: boolean) => void) | undefined;
}) {
  const [cursor, setCursor] = useState('');
  const [previous, setPrevious] = useState<string[]>([]);
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState('');
  const { result, reload } = useLoad(itemId + ':' + cursor, (signal) =>
    request<Evidence>(
      path(itemId) + '?limit=20' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      { signal },
    ),
  );
  if (result.state !== 'ready')
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  const data = result.data;
  return (
    <div className="goal-evidence">
      {message && <Notice>{message}</Notice>}
      {data.lineage.length > 1 && (
        <details>
          <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md font-medium text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Các phiên bản của mục tiêu
          </summary>
          <ol>
            {data.lineage.map((row) => (
              <li key={row.item_id}>
                Phiên bản {row.revision} · {row.objective}
              </li>
            ))}
          </ol>
          {data.lineage_truncated && <p className="muted">Đang hiển thị 100 phiên bản gần nhất.</p>}
        </details>
      )}
      {data.items.length ? (
        data.items.map((row) => <EvidenceContent evidence={row} key={row.id} />)
      ) : (
        <Empty>Chưa có bằng chứng được ghi cho mục tiêu này.</Empty>
      )}
      {(previous.length > 0 || data.next_cursor) && (
        <div className="form-actions flex flex-wrap gap-2">
          {previous.length > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCursor(previous.at(-1) ?? '');
                setPrevious(previous.slice(0, -1));
              }}
            >
              Bằng chứng mới hơn
            </Button>
          )}
          {data.next_cursor && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPrevious([...previous, cursor]);
                setCursor(data.next_cursor ?? '');
              }}
            >
              Bằng chứng trước đó
            </Button>
          )}
        </div>
      )}
      {editable && !writing && (
        <div className="form-actions flex flex-wrap gap-2">
          {data.source_options.length ? (
            <Button type="button" variant="outline" onClick={() => setWriting(true)}>
              Ghi bằng chứng
            </Button>
          ) : (
            <p className="muted">
              Có thể ghi bằng chứng khi buổi gắn mục tiêu đã hoàn thành, bài đã chấm hoặc đánh giá
              đã công bố.
            </p>
          )}
        </div>
      )}
      {writing && (
        <EvidenceForm
          busyChanged={busyChanged}
          itemId={itemId}
          sources={data.source_options}
          refresh={async () =>
            (await request<Evidence>(path(itemId), { signal: timeoutSignal() })).source_options
          }
          saved={() => {
            setWriting(false);
            setMessage('Đã ghi bằng chứng học tập.');
            reload();
          }}
          cancel={() => setWriting(false)}
        />
      )}
    </div>
  );
}
