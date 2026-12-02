import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type {
  AggregationRule,
  ReviewStatus,
  RubricCriterion,
  RubricDefinition,
  RubricMetadata,
  RubricProgram,
} from '../domain/rubrics';
import type { RubricCriterionInput } from '../presentation/rubric.contract';

interface RubricRow extends RubricMetadata {
  source_reference: string;
  active: boolean;
}

const RUBRIC_COLUMNS = `version, program, title, scale_min::float8 AS scale_min, scale_max::float8 AS scale_max, step::float8 AS step, unit_label, aggregation_rule, source_reference, review_status, active`;
const CRITERION_COLUMNS = `id, rubric_version, skill, task_code, criterion_code, title, description, display_order, weight::float8 AS weight`;

@Injectable()
export class RubricsRepository {
  async list(sql: SqlClient, includeInactive = false): Promise<RubricDefinition[]> {
    const definitions = (
      await sql.query<RubricRow>(
        `SELECT ${RUBRIC_COLUMNS}
         FROM rubric_definitions
         WHERE ($1 OR active = TRUE)
         ORDER BY CASE version
           WHEN 'internal-v1' THEN 1
           WHEN 'general-comm-v1' THEN 2
           WHEN 'ielts-academic-v1' THEN 3
           ELSE 4
         END, created_at ASC, version ASC`,
        [includeInactive],
      )
    ).rows;
    if (!definitions.length) return [];
    const versions = definitions.map((row) => row.version);
    const criteriaRows = (
      await sql.query<RubricCriterion>(
        `SELECT ${CRITERION_COLUMNS}
         FROM rubric_criteria
         WHERE rubric_version = ANY($1::text[])
         ORDER BY rubric_version,
           CASE skill
             WHEN 'listening' THEN 1
             WHEN 'speaking' THEN 2
             WHEN 'reading' THEN 3
             WHEN 'writing' THEN 4
             ELSE 5
           END,
           task_code ASC,
           display_order ASC`,
        [versions],
      )
    ).rows;
    const grouped = new Map<string, RubricCriterion[]>();
    for (const row of criteriaRows) {
      const list = grouped.get(row.rubric_version) ?? [];
      list.push(row);
      grouped.set(row.rubric_version, list);
    }
    return definitions.map((row) => ({
      ...row,
      criteria: grouped.get(row.version) ?? [],
    }));
  }

  async find(sql: SqlClient, version: string, lock = false): Promise<RubricDefinition | null> {
    const row = (
      await sql.query<RubricRow>(
        `SELECT ${RUBRIC_COLUMNS} FROM rubric_definitions WHERE version = $1${lock ? ' FOR UPDATE' : ''}`,
        [version],
      )
    ).rows[0];
    if (!row) return null;
    const criteria = (
      await sql.query<RubricCriterion>(
        `SELECT ${CRITERION_COLUMNS}
         FROM rubric_criteria
         WHERE rubric_version = $1
         ORDER BY CASE skill
             WHEN 'listening' THEN 1
             WHEN 'speaking' THEN 2
             WHEN 'reading' THEN 3
             WHEN 'writing' THEN 4
             ELSE 5
           END,
           task_code ASC,
           display_order ASC`,
        [version],
      )
    ).rows;
    return { ...row, criteria };
  }

  async findMany(
    sql: SqlClient,
    versions: readonly string[],
  ): Promise<Map<string, RubricMetadata>> {
    const map = new Map<string, RubricMetadata>();
    const unique = [...new Set(versions)];
    if (!unique.length) return map;
    const rows = (
      await sql.query<RubricMetadata>(
        `SELECT version, program, title, scale_min::float8 AS scale_min, scale_max::float8 AS scale_max, step::float8 AS step, unit_label, aggregation_rule, review_status
         FROM rubric_definitions
         WHERE version = ANY($1::text[])`,
        [unique],
      )
    ).rows;
    for (const row of rows) {
      map.set(row.version, row);
    }
    return map;
  }

  async approve(sql: SqlClient, version: string): Promise<RubricDefinition | null> {
    const res = await sql.query(
      `UPDATE rubric_definitions
       SET review_status = 'approved'
       WHERE version = $1 AND review_status = 'pending_specialist_review'`,
      [version],
    );
    if (res.rowCount !== 1) return null;
    return this.find(sql, version);
  }

  async isInUse(
    sql: SqlClient,
    version: string,
    checkingCriteriaReplacement: boolean,
  ): Promise<boolean> {
    const row = (
      await sql.query<{
        has_published: boolean;
        has_criterion_scores: boolean;
      }>(
        `SELECT
           (
             EXISTS (
               SELECT 1 FROM assessments a
               WHERE a.rubric_version = $1 AND a.status = 'published'
             )
             OR EXISTS (
               SELECT 1
               FROM assessment_scores s
               JOIN assessments a ON a.id = s.assessment_id
               WHERE a.rubric_version = $1 AND a.status = 'published'
             )
           ) AS has_published,
           EXISTS (
             SELECT 1
             FROM assessment_criterion_scores acs
             JOIN rubric_criteria rc ON rc.id = acs.criterion_id
             WHERE rc.rubric_version = $1
           ) AS has_criterion_scores`,
        [version],
      )
    ).rows[0];
    if (!row) return false;
    return row.has_published || (checkingCriteriaReplacement && row.has_criterion_scores);
  }

  private async insertCriteria(
    sql: SqlClient,
    version: string,
    criteria: readonly RubricCriterionInput[],
  ): Promise<void> {
    for (const criterion of criteria) {
      await sql.query(
        `INSERT INTO rubric_criteria (
           id, rubric_version, skill, task_code, criterion_code, title, description, display_order, weight
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          randomUUID(),
          version,
          criterion.skill,
          criterion.task_code,
          criterion.criterion_code,
          criterion.title,
          criterion.description,
          criterion.display_order,
          criterion.weight,
        ],
      );
    }
  }

  async create(
    sql: SqlClient,
    input: {
      version: string;
      program: RubricProgram;
      title: string;
      scale_min: number;
      scale_max: number;
      step: number;
      unit_label: string;
      aggregation_rule: AggregationRule;
      source_reference: string;
      review_status: ReviewStatus;
      active: boolean;
      criteria: readonly RubricCriterionInput[];
    },
  ): Promise<RubricDefinition> {
    await sql.query(
      `INSERT INTO rubric_definitions (
         version, program, title, scale_min, scale_max, step, unit_label,
         aggregation_rule, source_reference, review_status, active
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        input.version,
        input.program,
        input.title,
        input.scale_min,
        input.scale_max,
        input.step,
        input.unit_label,
        input.aggregation_rule,
        input.source_reference,
        input.review_status,
        input.active,
      ],
    );
    await this.insertCriteria(sql, input.version, input.criteria);
    const created = await this.find(sql, input.version);
    if (!created) throw new Error(`Created rubric ${input.version} missing`);
    return created;
  }

  async update(
    sql: SqlClient,
    version: string,
    input: {
      title: string;
      scale_min: number;
      scale_max: number;
      step: number;
      unit_label: string;
      aggregation_rule: AggregationRule;
      source_reference: string;
      review_status: ReviewStatus;
      criteria?: readonly RubricCriterionInput[];
    },
  ): Promise<RubricDefinition> {
    await sql.query(
      `UPDATE rubric_definitions
       SET title = $2,
           scale_min = $3,
           scale_max = $4,
           step = $5,
           unit_label = $6,
           aggregation_rule = $7,
           source_reference = $8,
           review_status = $9
       WHERE version = $1`,
      [
        version,
        input.title,
        input.scale_min,
        input.scale_max,
        input.step,
        input.unit_label,
        input.aggregation_rule,
        input.source_reference,
        input.review_status,
      ],
    );
    if (input.criteria !== undefined) {
      await sql.query('DELETE FROM rubric_criteria WHERE rubric_version = $1', [version]);
      await this.insertCriteria(sql, version, input.criteria);
    }
    const updated = await this.find(sql, version);
    if (!updated) throw new Error(`Updated rubric ${version} missing`);
    return updated;
  }

  async archive(sql: SqlClient, version: string): Promise<RubricDefinition> {
    await sql.query('UPDATE rubric_definitions SET active = FALSE WHERE version = $1', [version]);
    const archived = await this.find(sql, version);
    if (!archived) throw new Error(`Archived rubric ${version} missing`);
    return archived;
  }
}
