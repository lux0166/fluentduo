import { useId, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { useConfirmDiscard } from '@/lib/forms/unsaved-context';
import { Button } from '@/components/ui/button';
import { DataStatus } from '@/components/live/data-state';
import { parseJournal } from './journal-model';
import { AgendaSection, PreparationSection, useJournalWindow } from './journal-forms';
import { JournalFollowUps } from './journal-follow-ups';
import { JournalHistory } from './journal-history';
import type { Lesson } from './scheduling-model';

export function LessonJournal({
  lesson,
  user,
  draftScope,
  revision,
}: {
  lesson: Lesson;
  user: SessionUser;
  draftScope: RefObject<HTMLElement | null>;
  revision: number;
}) {
  const [open, setOpen] = useState(false),
    content = useRef<HTMLDivElement>(null),
    id = useId(),
    confirmDiscard = useConfirmDiscard();
  return (
    <section className="flex flex-col gap-4 border-t pt-5">
      <Button
        type="button"
        variant="outline"
        className="self-start"
        aria-controls={id}
        aria-expanded={open}
        onClick={() => {
          if (open) confirmDiscard(() => setOpen(false), content.current);
          else setOpen(true);
        }}
      >
        Phiếu buổi học
      </Button>
      <div id={id} ref={content} hidden={!open}>
        {open && (
          <JournalBody
            key={`${user.id}:${lesson.id}`}
            lesson={lesson}
            user={user}
            draftScope={draftScope}
            parentRevision={revision}
          />
        )}
      </div>
    </section>
  );
}
function JournalBody({
  lesson,
  user,
  draftScope,
  parentRevision,
}: {
  lesson: Lesson;
  user: SessionUser;
  draftScope: RefObject<HTMLElement | null>;
  parentRevision: number;
}) {
  const [revision, setRevision] = useState(0),
    confirmDiscard = useConfirmDiscard();
  const parse = useMemo(
    () => (input: unknown) => {
      const journal = parseJournal(input, lesson.id);
      return {
        ...journal,
        canPrepare: journal.canPrepare && lesson.status === 'scheduled',
        canSetAgenda: journal.canSetAgenda && lesson.status === 'scheduled',
        canCreateFollowUp: journal.canCreateFollowUp && lesson.status === 'completed',
      };
    },
    [lesson.id, lesson.status],
  );
  const data = useLiveData(`/lessons/${lesson.id}/journal`, parse, revision + parentRevision);
  const reload = () => setRevision((value) => value + 1);
  const expired = useJournalWindow(data.data?.serverTime ?? lesson.startsAt, lesson.startsAt);
  const admin = user.roles.includes('admin'),
    teacher = !admin && user.roles.includes('teacher') && user.id === lesson.teacherId,
    student = !admin && user.roles.includes('student') && user.id === lesson.studentId;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <DataStatus
        {...data}
        reload={() => confirmDiscard(reload, draftScope.current, { retainDrafts: true })}
      />
      {data.data && (
        <>
          <PreparationSection
            lessonId={lesson.id}
            journal={data.data}
            canEdit={student && data.data.canPrepare}
            expired={expired}
            loading={data.loading}
            reload={reload}
            draftScope={draftScope}
          />
          <AgendaSection
            lessonId={lesson.id}
            journal={data.data}
            canEdit={teacher && data.data.canSetAgenda}
            expired={expired}
            loading={data.loading}
            reload={reload}
            draftScope={draftScope}
          />
          <JournalFollowUps
            lessonId={lesson.id}
            journal={data.data}
            user={user}
            teacher={teacher}
            reload={reload}
            draftScope={draftScope}
          />
          <JournalHistory lessonId={lesson.id} />
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => confirmDiscard(reload, draftScope.current, { retainDrafts: true })}
          >
            Tải lại phiếu
          </Button>
        </>
      )}
    </div>
  );
}
