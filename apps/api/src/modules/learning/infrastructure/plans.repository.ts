import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { Skill } from '../domain/learning-policy';

export interface LearningPlan {
  id: string;
  enrollment_id: string;
  author_id: string;
  revision: number;
  goal: string;
  status: 'draft' | 'published' | 'retired';
  version: number;
  published_at: Date | null;
  created_at: Date;
}
export interface PlanItem {
  skill: Skill;
  objective: string;
  target_score: number | null;
  target_date: string | null;
}
export interface StoredPlanItem extends PlanItem {
  id: string;
  sequence_no: number;
}
const COLUMNS = 'id,enrollment_id,author_id,revision,goal,status,version,published_at,created_at';
@Injectable()
export class PlansRepository {
  async find(sql: SqlClient, id: string, lock = false) {
    return (
      (
        await sql.query<LearningPlan>(
          `SELECT ${COLUMNS} FROM learning_plans WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`,
          [id],
        )
      ).rows[0] ?? null
    );
  }
  async latest(sql: SqlClient, enrollmentId: string) {
    return (
      (
        await sql.query<LearningPlan>(
          `SELECT ${COLUMNS} FROM learning_plans WHERE enrollment_id=$1 ORDER BY revision DESC LIMIT 1`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }
  async list(
    sql: SqlClient,
    enrollmentId: string,
    status: string | null,
    publicOnly: boolean,
    limit: number,
    beforeId?: string,
  ) {
    return (
      await sql.query<LearningPlan>(
        `SELECT ${COLUMNS} FROM learning_plans WHERE enrollment_id=$1 AND ($2::text IS NULL OR status=$2) AND (NOT $3 OR (status IN ('published','retired') AND published_at IS NOT NULL)) AND ($4::uuid IS NULL OR revision < (SELECT revision FROM learning_plans WHERE id=$4 AND enrollment_id=$1)) ORDER BY revision DESC LIMIT $5`,
        [enrollmentId, status, publicOnly, beforeId ?? null, limit],
      )
    ).rows;
  }
  async items(sql: SqlClient, id: string) {
    return (await this.itemsFor(sql, [id])).get(id) ?? [];
  }
  async itemsFor(sql: SqlClient, ids: readonly string[]): Promise<Map<string, StoredPlanItem[]>> {
    const grouped = new Map<string, StoredPlanItem[]>();
    if (!ids.length) return grouped;
    const rows = await sql.query<StoredPlanItem & { plan_id: string }>(
      `SELECT plan_id,id,sequence_no,skill,objective,target_score::float8 AS target_score,to_char(target_date,'YYYY-MM-DD') AS target_date FROM learning_plan_items WHERE plan_id=ANY($1::uuid[]) ORDER BY plan_id,sequence_no`,
      [ids],
    );
    for (const { plan_id, ...item } of rows.rows) {
      const items = grouped.get(plan_id) ?? [];
      items.push(item);
      grouped.set(plan_id, items);
    }
    return grouped;
  }
  async create(
    sql: SqlClient,
    enrollmentId: string,
    actorId: string,
    revision: number,
    goal: string,
  ) {
    const id = randomUUID();
    await sql.query(
      'INSERT INTO learning_plans (id,enrollment_id,author_id,revision,goal) VALUES ($1,$2,$3,$4,$5)',
      [id, enrollmentId, actorId, revision, goal],
    );
    return id;
  }
  async replaceItems(sql: SqlClient, id: string, items: readonly PlanItem[]) {
    await sql.query('DELETE FROM learning_plan_items WHERE plan_id=$1', [id]);
    for (const [index, item] of items.entries())
      await sql.query(
        'INSERT INTO learning_plan_items (id,plan_id,sequence_no,skill,objective,target_score,target_date) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [
          randomUUID(),
          id,
          index + 1,
          item.skill,
          item.objective,
          item.target_score,
          item.target_date,
        ],
      );
  }
  async edit(sql: SqlClient, id: string, goal: string) {
    await sql.query('UPDATE learning_plans SET goal=$2,version=version+1 WHERE id=$1', [id, goal]);
  }
  async publish(sql: SqlClient, id: string, enrollmentId: string, now: Date) {
    const retired = await sql.query<{ id: string; version: number; revision: number }>(
      "UPDATE learning_plans SET status='retired',version=version+1 WHERE enrollment_id=$1 AND status='published' RETURNING id,version,revision",
      [enrollmentId],
    );
    await sql.query(
      "UPDATE learning_plans SET status='published',published_at=$2,version=version+1 WHERE id=$1",
      [id, now],
    );
    return retired.rows;
  }
}
