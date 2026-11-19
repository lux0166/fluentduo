import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { enrollmentFor } from '../../academics/academics.public';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { ProgressRepository } from '../infrastructure/progress.repository';
import { compareMeasurements } from '../domain/learning-policy';

@Injectable()
export class ProgressService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AssessmentsRepository) private readonly assessments: AssessmentsRepository,
    @Inject(ProgressRepository) private readonly progress: ProgressRepository,
  ) {}
  async get(actor: Actor, enrollmentId: string, rubric: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await enrollmentFor(tx, actor, enrollmentId);
      const effective = await this.assessments.effective(tx, enrollmentId, rubric);
      const scores = await this.assessments.scoresFor(
        tx,
        effective.map((row) => row.id),
      );
      const measurements = effective.map((row) => ({
        id: row.id,
        assessed_at: row.assessed_at,
        scores: scores.get(row.id) ?? [],
      }));
      return {
        enrollment_id: enrollmentId,
        rubric_version: rubric,
        ...compareMeasurements(measurements),
        ...(await this.progress.totals(tx, enrollmentId)),
      };
    });
  }
}
