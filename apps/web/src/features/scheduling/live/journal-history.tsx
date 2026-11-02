import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DataStatus } from '@/components/live/data-state';
import { PageControls } from '@/components/live/page-controls';
import { useLiveData } from '@/lib/http/use-api-data';
import { usePageCursor } from '@/lib/http/use-page-cursor';
import { parseRevisionPage } from './journal-model';
import { dateTime } from './scheduling-model';

export function JournalHistory({ lessonId }: { lessonId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-3">
      <Button
        type="button"
        variant="outline"
        className="self-start"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        Lịch sử phiếu
      </Button>
      {open && <HistoryPages lessonId={lessonId} />}
    </section>
  );
}
function HistoryPages({ lessonId }: { lessonId: string }) {
  const [kind, setKind] = useState<'preparation' | 'agenda'>('preparation'),
    [revision, setRevision] = useState(0);
  const page = usePageCursor(),
    id = useId();
  const parse = useMemo(
    () => (input: unknown) => parseRevisionPage(input, lessonId, kind),
    [lessonId, kind],
  );
  const data = useLiveData(
    `/lessons/${lessonId}/journal-revisions?kind=${kind}&limit=20${page.query}`,
    parse,
    revision,
  );
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <label htmlFor={id}>Loại lịch sử</label>
      <select
        id={id}
        className="min-h-11 rounded-lg border border-input bg-background px-3"
        value={kind}
        onChange={(event) => {
          setKind(event.target.value === 'agenda' ? 'agenda' : 'preparation');
          page.reset();
        }}
      >
        <option value="preparation">Chuẩn bị</option>
        <option value="agenda">Nội dung buổi học</option>
      </select>
      <DataStatus {...data} reload={() => setRevision((value) => value + 1)} />
      {data.data?.items.length === 0 && <p>Chưa có bản lưu.</p>}
      {data.data?.items.map((item) => (
        <article key={`${item.kind}:${item.version}`} className="flex flex-col gap-2 border-t pt-3">
          <p className="font-medium">
            Bản {item.version} · {dateTime(item.createdAt)}
          </p>
          {item.kind === 'preparation' ? (
            <>
              <p className="whitespace-pre-wrap">Điều cần hỗ trợ: {item.needsHelpWith}</p>
              <p className="whitespace-pre-wrap">Mong muốn sau buổi học: {item.desiredOutcome}</p>
            </>
          ) : (
            <>
              <p className="whitespace-pre-wrap">{item.focus}</p>
              <p className="text-sm text-muted-foreground">
                {item.preparationVersion
                  ? `Dựa trên chuẩn bị bản ${item.preparationVersion}`
                  : 'Chưa có chuẩn bị khi lưu bản này.'}
              </p>
              {item.sources.map((source) => (
                <p key={source.kind} className="text-sm break-words">
                  {source.label} · Bản {source.version}
                  {!source.isCurrent && (
                    <span className="block text-muted-foreground">Nguồn không còn hiện hành</span>
                  )}
                </p>
              ))}
            </>
          )}
        </article>
      ))}
      <PageControls page={page} nextCursor={data.data?.nextCursor} loading={data.loading} />
    </div>
  );
}
