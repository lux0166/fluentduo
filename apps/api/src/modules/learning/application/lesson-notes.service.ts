import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { Transaction } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { checkVersion, required } from '../../../shared/errors/app-error';
import { lessonFor } from '../../scheduling/scheduling.public';
import { appendAudit } from '../../audit/audit.public';
import { NotesRepository } from '../infrastructure/notes.repository';
import type { NoteInput } from '../presentation/learning-input';

@Injectable()
export class LessonNotesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(NotesRepository) private readonly notes: NotesRepository,
  ) {}
  async get(actor: Actor, lessonId: string) {
    await lessonFor(this.db, actor, lessonId, 'read');
    return required(await this.notes.find(this.db, lessonId));
  }
  async put(actor: Actor, lessonId: string, input: NoteInput) {
    return this.db.transaction(async (tx) => {
      await lessonFor(tx, actor, lessonId, 'teach', true);
      const current = await this.notes.find(tx, lessonId, true);
      checkVersion(current?.version ?? 0, input.version);
      const note = await this.notes.put(
        tx,
        lessonId,
        input.summary,
        input.strengths,
        input.improvements,
        this.clock.now(),
      );
      await appendAudit(tx, actor, 'lesson_note.updated', 'lesson', lessonId, {
        previous_version: current?.version ?? 0,
        version: note.version,
      });
      return note;
    });
  }
  async complete(tx: Transaction, actor: Actor, lessonId: string, summary: string): Promise<void> {
    await lessonFor(tx, actor, lessonId, 'teach');
    const current = await this.notes.find(tx, lessonId, true);
    const note = await this.notes.put(
      tx,
      lessonId,
      summary,
      current?.strengths ?? '',
      current?.improvements ?? '',
      this.clock.now(),
    );
    await appendAudit(tx, actor, 'lesson_note.completed', 'lesson', lessonId, {
      previous_version: current?.version ?? 0,
      version: note.version,
    });
  }
}
