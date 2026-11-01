import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
const OBSERVATION_VALID_SQL = `((s.id IS NOT NULL AND s.version=o.source_version AND s.reviewed_at IS NOT NULL) OR
    (a.id IS NOT NULL AND a.version=o.source_version AND a.status='published' AND NOT EXISTS(SELECT 1 FROM assessment_corrections ac JOIN assessments successor ON successor.id=ac.assessment_id WHERE ac.supersedes_id=a.id AND successor.status='published')))
    AND NOT EXISTS(SELECT 1 FROM criterion_observations replacement WHERE replacement.supersedes_id=o.id)`;
const OBSERVATION_FIELDS = `o.id,o.criterion_id,o.outcome,o.reason,CASE WHEN o.submission_id IS NOT NULL THEN 'submission' ELSE 'assessment' END AS source_kind,
    COALESCE(o.submission_id,o.assessment_id) AS source_id,o.source_version,
    ${OBSERVATION_VALID_SQL} AS valid,
    to_char(o.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
export interface Criterion {
  id: string;
  plan_id: string;
  competency_code: string;
  label: string;
  skill: string;
}
export interface Observation {
  id: string;
  criterion_id: string;
  outcome: 'needs_practice' | 'with_support' | 'independent';
  reason: string;
  source_kind: 'submission' | 'assessment';
  source_id: string;
  source_version: number;
  valid: boolean;
  created_at: string;
}
export interface Recommendation {
  id: string;
  base_plan_id: string;
  kind: 'task' | 'plan';
  criterion_id: string | null;
  content_id: string | null;
  fingerprint: string;
  reason_code: string;
  evidence_snapshot: unknown;
  proposed_items: unknown;
  status: 'pending' | 'approved' | 'rejected';
  version: number;
  assignment_id: string | null;
  draft_plan_id: string | null;
  created_at: Date;
}
export interface PublishedContent {
  id: string;
  competency_code: string;
  title: string;
  prompt: string;
  options: unknown;
  support_level: string;
  estimated_minutes: number;
  version: number;
  status: string;
}
@Injectable()
export class PathRepository {
  async criteria(sql: SqlClient, planId: string) {
    return (
      await sql.query<Criterion>(
        `SELECT c.id,c.plan_id,c.competency_code,c.label,k.skill FROM learning_criteria c JOIN learning_competencies k ON k.code=c.competency_code WHERE c.plan_id=$1 ORDER BY c.competency_code,c.id`,
        [planId],
      )
    ).rows;
  }
  async criterion(sql: SqlClient, id: string) {
    return (
      await sql.query<Criterion>(
        `SELECT c.id,c.plan_id,c.competency_code,c.label,k.skill FROM learning_criteria c JOIN learning_competencies k ON k.code=c.competency_code WHERE c.id=$1`,
        [id],
      )
    ).rows[0];
  }
  async observations(sql: SqlClient, planId: string) {
    return (
      await sql.query<Observation>(
        `WITH ranked AS (
    SELECT ${OBSERVATION_FIELDS},
    row_number() OVER(PARTITION BY o.criterion_id ORDER BY o.created_at DESC,o.id DESC) AS position
    FROM criterion_observations o JOIN learning_criteria c ON c.id=o.criterion_id
    LEFT JOIN submissions s ON s.id=o.submission_id LEFT JOIN assessments a ON a.id=o.assessment_id WHERE c.plan_id=$1)
    SELECT id,criterion_id,outcome,reason,source_kind,source_id,source_version,valid,created_at FROM ranked WHERE position<=20 ORDER BY created_at DESC,id DESC`,
        [planId],
      )
    ).rows;
  }
  async observationsByIds(sql: SqlClient, ids: readonly string[]) {
    return (
      await sql.query<Observation>(
        `SELECT ${OBSERVATION_FIELDS} FROM criterion_observations o
       LEFT JOIN submissions s ON s.id=o.submission_id LEFT JOIN assessments a ON a.id=o.assessment_id
       WHERE o.id=ANY($1::uuid[]) ORDER BY o.id`,
        [ids],
      )
    ).rows;
  }
  async recommendations(sql: SqlClient, planId: string, staff: boolean) {
    return (
      await sql.query<Recommendation>(
        `SELECT id,base_plan_id,kind,criterion_id,content_id,fingerprint,reason_code,evidence_snapshot,proposed_items,status,version,assignment_id,draft_plan_id,created_at FROM learning_recommendations WHERE base_plan_id=$1 AND ($2 OR status='approved') ORDER BY created_at DESC,id DESC LIMIT 100`,
        [planId, staff],
      )
    ).rows;
  }
  async recommendation(sql: SqlClient, id: string, lock = false) {
    return (
      await sql.query<Recommendation>(
        `SELECT id,base_plan_id,kind,criterion_id,content_id,fingerprint,reason_code,evidence_snapshot,proposed_items,status,version,assignment_id,draft_plan_id,created_at FROM learning_recommendations WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`,
        [id],
      )
    ).rows[0];
  }
  async contents(sql: SqlClient, codes: readonly string[]) {
    return (
      await sql.query<PublishedContent>(
        `SELECT DISTINCT ON(competency_code,support_level) id,competency_code,title,prompt,options,support_level,estimated_minutes,version,status FROM learning_content WHERE status='published' AND competency_code=ANY($1::text[]) ORDER BY competency_code,support_level,id`,
        [codes],
      )
    ).rows;
  }
  async content(sql: SqlClient, id: string) {
    return (
      await sql.query<PublishedContent>(
        `SELECT id,competency_code,title,prompt,options,support_level,estimated_minutes,version,status FROM learning_content WHERE id=$1 FOR SHARE`,
        [id],
      )
    ).rows[0];
  }
  async decisions(sql: SqlClient, planId: string) {
    return (
      await sql.query<{ criterion_id: string; fingerprint: string }>(
        `SELECT DISTINCT ON(d.criterion_id) d.criterion_id,d.fingerprint FROM criterion_decisions d JOIN learning_criteria c ON c.id=d.criterion_id WHERE c.plan_id=$1 ORDER BY d.criterion_id,d.created_at DESC,d.id DESC`,
        [planId],
      )
    ).rows;
  }
}
