import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requirePermission } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { toHundredths, type AggregationRule, type RubricDefinition } from '../domain/rubrics';
import { RubricsRepository } from '../infrastructure/rubrics.repository';
import type {
  CreateRubricInput,
  RubricCriterionInput,
  UpdateRubricInput,
} from '../presentation/rubric.contract';

function assertValidRubricScale(scaleMin: number, scaleMax: number, step: number): void {
  const minH = toHundredths(scaleMin);
  const maxH = toHundredths(scaleMax);
  const stepH = toHundredths(step);
  if (
    minH === null ||
    maxH === null ||
    stepH === null ||
    stepH <= 0 ||
    maxH <= minH ||
    (maxH - minH) % stepH !== 0
  ) {
    throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
      { path: ['step'], code: 'INVALID_VALUE' },
    ]);
  }
}

function assertValidRubricCriteria(
  aggregationRule: AggregationRule,
  criteria: readonly RubricCriterionInput[],
): void {
  if (aggregationRule === 'direct_skill' && criteria.length > 0) {
    throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
      { path: ['criteria'], code: 'INVALID_VALUE' },
    ]);
  }
  const codeKeys = new Set<string>();
  const orderKeys = new Set<string>();
  for (const criterion of criteria) {
    const codeKey = `${criterion.task_code}::${criterion.criterion_code}`;
    if (codeKeys.has(codeKey)) {
      throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
        { path: ['criteria'], code: 'INVALID_VALUE' },
      ]);
    }
    codeKeys.add(codeKey);
    const orderKey = `${criterion.task_code}::${criterion.display_order}`;
    if (orderKeys.has(orderKey)) {
      throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
        { path: ['criteria'], code: 'INVALID_VALUE' },
      ]);
    }
    orderKeys.add(orderKey);
  }
}

@Injectable()
export class RubricsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(RubricsRepository) private readonly repo: RubricsRepository = new RubricsRepository(),
  ) {}

  async list(includeInactive = false) {
    return {
      items: await this.repo.list(this.db, includeInactive),
    };
  }

  async find(version: string, sql: SqlClient = this.db) {
    return this.repo.find(sql, version);
  }

  async create(actor: Actor, input: CreateRubricInput): Promise<RubricDefinition> {
    requirePermission(actor, 'academics.manage');
    assertValidRubricScale(input.scale_min, input.scale_max, input.step);

    return this.db.transaction(async (tx) => {
      const existing = await this.repo.find(tx, input.version, true);
      if (existing) {
        throw new AppError(409, 'RUBRIC_VERSION_EXISTS');
      }

      let criteria: RubricCriterionInput[];
      if (input.criteria !== undefined) {
        criteria = input.criteria;
      } else if (input.clone_from_version) {
        const source = await this.repo.find(tx, input.clone_from_version);
        if (!source) {
          throw new AppError(404, 'NOT_FOUND');
        }
        criteria = source.criteria.map((c) => ({
          skill: c.skill,
          task_code: c.task_code,
          criterion_code: c.criterion_code,
          title: c.title,
          description: c.description,
          display_order: c.display_order,
          weight: c.weight,
        }));
      } else {
        criteria = [];
      }

      assertValidRubricCriteria(input.aggregation_rule, criteria);

      const created = await this.repo.create(tx, {
        version: input.version,
        program: input.program,
        title: input.title,
        scale_min: input.scale_min,
        scale_max: input.scale_max,
        step: input.step,
        unit_label: input.unit_label,
        aggregation_rule: input.aggregation_rule,
        source_reference: input.source_reference,
        review_status: input.review_status,
        active: input.active,
        criteria,
      });

      await appendAudit(tx, actor, 'rubric.created', 'rubric', null, {
        rubric_version: created.version,
        cloned_from: input.clone_from_version ?? null,
        criteria_count: created.criteria.length,
      });

      return created;
    });
  }

  async update(actor: Actor, version: string, input: UpdateRubricInput): Promise<RubricDefinition> {
    requirePermission(actor, 'academics.manage');
    if (
      input.title === undefined &&
      input.scale_min === undefined &&
      input.scale_max === undefined &&
      input.step === undefined &&
      input.unit_label === undefined &&
      input.aggregation_rule === undefined &&
      input.source_reference === undefined &&
      input.review_status === undefined &&
      input.criteria === undefined
    ) {
      throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
        { path: ['body'], code: 'INVALID_INPUT' },
      ]);
    }

    return this.db.transaction(async (tx) => {
      const existing = await this.repo.find(tx, version, true);
      if (!existing) throw new AppError(404, 'NOT_FOUND');

      if (await this.repo.isInUse(tx, version, input.criteria !== undefined)) {
        throw new AppError(409, 'RUBRIC_IN_USE');
      }

      const nextScaleMin = input.scale_min ?? existing.scale_min;
      const nextScaleMax = input.scale_max ?? existing.scale_max;
      const nextStep = input.step ?? existing.step;
      const nextRule = input.aggregation_rule ?? existing.aggregation_rule;
      assertValidRubricScale(nextScaleMin, nextScaleMax, nextStep);

      const criteriaToValidate: RubricCriterionInput[] =
        input.criteria !== undefined
          ? input.criteria
          : existing.criteria.map((c) => ({
              skill: c.skill,
              task_code: c.task_code,
              criterion_code: c.criterion_code,
              title: c.title,
              description: c.description,
              display_order: c.display_order,
              weight: c.weight,
            }));
      assertValidRubricCriteria(nextRule, criteriaToValidate);

      const updated = await this.repo.update(tx, version, {
        title: input.title ?? existing.title,
        scale_min: nextScaleMin,
        scale_max: nextScaleMax,
        step: nextStep,
        unit_label: input.unit_label ?? existing.unit_label,
        aggregation_rule: nextRule,
        source_reference: input.source_reference ?? existing.source_reference,
        review_status: input.review_status ?? existing.review_status,
        ...(input.criteria !== undefined ? { criteria: input.criteria } : {}),
      });

      await appendAudit(tx, actor, 'rubric.updated', 'rubric', null, {
        rubric_version: version,
        updated_criteria: input.criteria !== undefined,
        criteria_count: updated.criteria.length,
      });

      return updated;
    });
  }

  async archive(actor: Actor, version: string): Promise<RubricDefinition> {
    requirePermission(actor, 'academics.manage');
    return this.db.transaction(async (tx) => {
      const existing = await this.repo.find(tx, version, true);
      if (!existing) throw new AppError(404, 'NOT_FOUND');
      if (!existing.active) throw new AppError(409, 'INVALID_STATE');
      const archived = await this.repo.archive(tx, version);
      await appendAudit(tx, actor, 'rubric.archived', 'rubric', null, {
        rubric_version: version,
      });
      return archived;
    });
  }

  async approve(actor: Actor, version: string): Promise<RubricDefinition> {
    requirePermission(actor, 'academics.manage');
    return this.db.transaction(async (tx) => {
      const existing = await this.repo.find(tx, version);
      if (!existing) throw new AppError(404, 'NOT_FOUND');
      if (existing.review_status !== 'pending_specialist_review') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const updated = await this.repo.approve(tx, version);
      if (!updated) throw new AppError(409, 'INVALID_STATE');
      await appendAudit(tx, actor, 'rubric.approved', 'rubric', null, {
        rubric_version: version,
        previous_review_status: existing.review_status,
        review_status: updated.review_status,
      });
      return updated;
    });
  }
}
