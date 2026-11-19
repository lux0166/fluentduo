import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { Transaction } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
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
      const prior = await lessonFor(tx, actor, lessonId, 'teach');
      const enrollment = required(
        (
          await tx.query<{ status: string }>(
            'SELECT status FROM enrollments WHERE id=$1 FOR UPDATE',
            [prior.enrollment_id],
          )
        ).rows[0],
      );
      const lesson = await lessonFor(tx, actor, lessonId, 'teach', true);
      if (enrollment.status === 'closed' || lesson.status === 'cancelled')
        throw new AppError(409, 'INVALID_STATE');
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
