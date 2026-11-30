import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { RubricCriterion, RubricDefinition, RubricMetadata } from '../domain/rubrics';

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

  async find(sql: SqlClient, version: string): Promise<RubricDefinition | null> {
    const row = (
      await sql.query<RubricRow>(
        `SELECT ${RUBRIC_COLUMNS} FROM rubric_definitions WHERE version = $1`,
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
}
