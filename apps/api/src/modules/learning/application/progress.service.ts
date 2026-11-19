import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { enrollmentFor } from '../../academics/academics.public';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { ProgressRepository } from '../infrastructure/progress.repository';
import { RubricsRepository } from '../infrastructure/rubrics.repository';
import { compareMeasurements } from '../domain/learning-policy';
import { toRubricMetadata } from '../domain/rubrics';

@Injectable()
export class ProgressService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AssessmentsRepository) private readonly assessments: AssessmentsRepository,
    @Inject(ProgressRepository) private readonly progress: ProgressRepository,
    @Inject(RubricsRepository)
    private readonly rubrics: RubricsRepository = new RubricsRepository(),
  ) {}
  async get(actor: Actor, enrollmentId: string, rubricVersion: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await enrollmentFor(tx, actor, enrollmentId);
      const rubric = await this.rubrics.find(tx, rubricVersion);
      if (!rubric) throw new AppError(422, 'INVALID_RUBRIC');
      const effective = await this.assessments.effective(tx, enrollmentId, rubricVersion);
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
        rubric_version: rubricVersion,
        rubric: toRubricMetadata(rubric),
        ...compareMeasurements(measurements, rubric.aggregation_rule),
        ...(await this.progress.totals(tx, enrollmentId)),
      };
    });
  }
}
