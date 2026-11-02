import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { ActionForm, textValue } from '@/components/live/action-form';
import { JournalText } from './journal-fields';
import { JournalSourcePicker } from './journal-source-picker';
import { sourceKinds, sourceLabels } from './journal-model';
import type { Journal, JournalSource } from './journal-model';

export function useJournalWindow(serverTime: string, startsAt: string) {
  const [expired, setExpired] = useState(() => Date.parse(startsAt) <= Date.parse(serverTime));
  useEffect(() => {
    const remaining = Date.parse(startsAt) - Date.parse(serverTime);
    setExpired(remaining <= 0);
    if (remaining <= 0) return;
    // Keep browser timer limits separate from the server's booking time policy.
    const receivedAt = performance.now();
    let timer: number;
    const check = () => {
      const left = remaining - (performance.now() - receivedAt);
      if (left <= 0) setExpired(true);
      else timer = window.setTimeout(check, Math.min(left, 2147483647));
    };
    check();
    return () => window.clearTimeout(timer);
  }, [serverTime, startsAt]);
  return expired;
}
export function PreparationSection({
  lessonId,
  journal,
  canEdit,
  expired,
  reload,
  draftScope,
  loading,
}: {
  lessonId: string;
  journal: Journal;
  canEdit: boolean;
  expired: boolean;
  reload: () => void;
  draftScope: RefObject<HTMLElement | null>;
  loading: boolean;
}) {
  const [wasEditable] = useState(canEdit);
  return (
    <section className="flex flex-col gap-3" aria-label="Chuẩn bị trước buổi học">
      <h3 className="font-semibold">Chuẩn bị</h3>
      {wasEditable ? (
        <>
          {(!canEdit || expired) && (
            <p className="text-sm text-muted-foreground">Đã hết thời gian sửa chuẩn bị.</p>
          )}
          <ActionForm
            key={`preparation:${lessonId}:${journal.preparation?.version ?? 0}`}
            label="Lưu chuẩn bị"
            disabled={loading || !canEdit || expired}
            draftScope={draftScope}
            onSuccess={reload}
            action={(form, send) =>
              send(
                'PUT',
                `/lessons/${lessonId}/preparation`,
                {
                  needs_help_with: textValue(form, 'needs_help_with'),
                  desired_outcome: textValue(form, 'desired_outcome'),
                  version: journal.preparation?.version ?? 0,
                },
                true,
              )
            }
          >
            <JournalText
              name="needs_help_with"
              label="Điều cần hỗ trợ"
              value={journal.preparation?.needsHelpWith}
              maxLength={3000}
            />
            <JournalText
              name="desired_outcome"
              label="Mong muốn sau buổi học"
              value={journal.preparation?.desiredOutcome}
              maxLength={2000}
            />
          </ActionForm>
        </>
      ) : journal.preparation ? (
        <PreparationText preparation={journal.preparation} />
      ) : (
        <p className="text-sm text-muted-foreground">Học viên chưa gửi chuẩn bị.</p>
      )}
    </section>
  );
}
function PreparationText({ preparation }: { preparation: NonNullable<Journal['preparation']> }) {
  return (
    <dl className="flex flex-col gap-2 whitespace-pre-wrap">
      <dt className="text-sm text-muted-foreground">Điều cần hỗ trợ</dt>
      <dd>{preparation.needsHelpWith}</dd>
      <dt className="text-sm text-muted-foreground">Mong muốn sau buổi học</dt>
      <dd>{preparation.desiredOutcome}</dd>
    </dl>
  );
}
export function AgendaSection({
  lessonId,
  journal,
  canEdit,
  expired,
  reload,
  draftScope,
  loading,
}: {
  lessonId: string;
  journal: Journal;
  canEdit: boolean;
  expired: boolean;
  reload: () => void;
  draftScope: RefObject<HTMLElement | null>;
  loading: boolean;
}) {
  const [wasEditable] = useState(canEdit);
  return (
    <section className="flex flex-col gap-3 border-t pt-4" aria-label="Nội dung buổi học">
      <h3 className="font-semibold">Nội dung buổi học</h3>
      {journal.preparationChanged && (
        <div role="status" className="flex flex-col gap-2 rounded-lg border p-3">
          <p>Học viên đã cập nhật chuẩn bị sau khi giáo viên chốt nội dung.</p>
          {journal.preparationUsed ? (
            <>
              <p className="text-sm font-medium">
                Chuẩn bị đã dùng · Bản {journal.preparationUsed.version}
              </p>
              <PreparationText preparation={journal.preparationUsed} />
            </>
          ) : (
            <p className="text-sm">Chưa có chuẩn bị khi chốt nội dung này.</p>
          )}
        </div>
      )}
      {wasEditable ? (
        <>
          {(!canEdit || expired) && (
            <p className="text-sm text-muted-foreground">Đã hết thời gian sửa nội dung buổi học.</p>
          )}
          <AgendaForm
            key={`agenda:${lessonId}:${journal.agenda?.version ?? 0}`}
            lessonId={lessonId}
            journal={journal}
            disabled={loading || !canEdit || expired}
            reload={reload}
            draftScope={draftScope}
          />
        </>
      ) : journal.agenda ? (
        <>
          <p className="whitespace-pre-wrap">{journal.agenda.focus}</p>
          {journal.agenda.sources.map((source) => (
            <p key={source.kind} className="text-sm break-words">
              {sourceLabels[source.kind]}: {source.label} · Bản {source.version}
              {!source.isCurrent && (
                <span className="block text-muted-foreground">Nguồn không còn hiện hành</span>
              )}
            </p>
          ))}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Giáo viên chưa chốt nội dung.</p>
      )}
    </section>
  );
}
function AgendaForm({
  lessonId,
  journal,
  disabled,
  reload,
  draftScope,
}: {
  lessonId: string;
  journal: Journal;
  disabled: boolean;
  reload: () => void;
  draftScope: RefObject<HTMLElement | null>;
}) {
  const [selected, setSelected] = useState<JournalSource[]>(journal.agenda?.sources ?? []);
  const displayedSources = selected.map((source) => {
    const saved = journal.agenda?.sources.find(
      (item) =>
        item.kind === source.kind && item.id === source.id && item.version === source.version,
    );
    return saved ? { ...source, isCurrent: saved.isCurrent } : source;
  });
  return (
    <ActionForm
      label="Lưu nội dung buổi học"
      disabled={disabled}
      draftScope={draftScope}
      onSuccess={reload}
      action={(form, send) =>
        send(
          'PUT',
          `/lessons/${lessonId}/agenda`,
          {
            focus: textValue(form, 'focus'),
            preparation_version: journal.preparation?.version ?? null,
            sources: selected.map(({ kind, id, version }) => ({ kind, id, version })),
            version: journal.agenda?.version ?? 0,
          },
          true,
        )
      }
    >
      <JournalText
        name="focus"
        label="Nội dung cần tập trung"
        value={journal.agenda?.focus}
        maxLength={4000}
      />
      <input
        type="hidden"
        name="sources"
        value={JSON.stringify(selected.map(({ kind, id, version }) => ({ kind, id, version })))}
      />
      {sourceKinds
        .filter(
          (kind) =>
            journal.canLinkLearningSources ||
            kind === 'assignment' ||
            selected.some((source) => source.kind === kind),
        )
        .map((kind) => (
          <JournalSourcePicker
            key={kind}
            lessonId={lessonId}
            kind={kind}
            selected={displayedSources.find((source) => source.kind === kind) ?? null}
            canChoose={journal.canLinkLearningSources || kind === 'assignment'}
            onChange={(source) =>
              setSelected((previous) => [
                ...previous.filter((item) => item.kind !== kind),
                ...(source ? [source] : []),
              ])
            }
          />
        ))}
    </ActionForm>
  );
}
