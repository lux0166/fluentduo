import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin, requireRole } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { AppError, checkVersion } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { enrollmentFor } from './academics.public';
import { AcademicsRepository } from './academics.repository';
import type {
  courseInput,
  coursePatch,
  courseQuery,
  enrollmentInput,
  enrollmentPatch,
  enrollmentQuery,
  studentPatch,
} from './academics.dto';

@Injectable()
export class AcademicsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AcademicsRepository) private readonly repo: AcademicsRepository,
  ) {}
  createCourse(actor: Actor, input: z.input<typeof courseInput>) {
    requireRole(actor, 'admin');
    return this.db.transaction((tx) => this.repo.createCourse(tx, actor, input));
  }
  patchCourse(actor: Actor, id: string, input: z.infer<typeof coursePatch>) {
    requireRole(actor, 'admin');
    return this.db.transaction(async (tx) => {
      const row = await this.repo.course(tx, id, true);
      checkVersion(row.version, input.version);
      const updated = await this.repo.updateCourse(tx, id, input);
      await appendAudit(tx, actor, 'course.updated', 'course', id, {
        reason: input.reason,
        version: updated.version,
      });
      return updated;
    });
  }
  courses(input: z.infer<typeof courseQuery>) {
    return this.repo.courses(input);
  }
  createEnrollment(actor: Actor, input: z.infer<typeof enrollmentInput>) {
    requireRole(actor, 'admin');
    return this.db.transaction((tx) => this.repo.createEnrollment(tx, actor, input));
  }
  async enrollments(actor: Actor, input: z.infer<typeof enrollmentQuery>) {
    const page = await this.repo.enrollments(actor, input);
    return {
      ...page,
      items: page.items.map((row) => {
        const { agreed_price_vnd: price, ...educational } = row;
        const ownsPayment = actor.roles.includes('student') && actor.id === row.student_id;
        return isAdmin(actor) || ownsPayment
          ? { ...educational, agreed_price_vnd: price }
          : educational;
      }),
    };
  }
  patchEnrollment(actor: Actor, id: string, input: z.infer<typeof enrollmentPatch>) {
    requireRole(actor, 'admin');
    return this.db.transaction(async (tx) => {
      const row = await enrollmentFor(tx, actor, id, 'read', true);
      checkVersion(row.version, input.version);
      if (input.status === 'closed' && (await this.repo.hasOutstandingLessons(tx, id)))
        throw new AppError(409, 'ACTIVE_LESSONS');
      if (input.mentor_id && !(await this.repo.isActiveTeacher(tx, input.mentor_id)))
        throw new AppError(404, 'NOT_FOUND');
      const updated = await this.repo.updateEnrollment(tx, id, input);
      await appendAudit(tx, actor, 'enrollment.updated', 'enrollment', id, {
        reason: input.reason,
      });
      return updated;
    });
  }
  student(actor: Actor, id: string) {
    return this.repo.student(this.db, actor, id);
  }
  patchStudent(actor: Actor, id: string, input: z.infer<typeof studentPatch>) {
    return this.db.transaction((tx) => this.repo.patchStudent(tx, actor, id, input));
  }
  teachers(input: { limit: number; cursor?: string | undefined }) {
    return this.repo.teachers(input);
  }
}
