import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin, requireRole } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { AcademicsRepository } from './academics.repository';
import type {
  courseInput,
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
  createCourse(actor: Actor, input: z.infer<typeof courseInput>) {
    requireRole(actor, 'admin');
    return this.db.transaction((tx) => this.repo.createCourse(tx, actor, input));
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
    return this.db.transaction((tx) => this.repo.patchEnrollment(tx, actor, id, input));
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
