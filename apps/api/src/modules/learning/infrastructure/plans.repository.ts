import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError, required } from '../../../shared/errors/app-error';
import type { SqlClient } from '../../../shared/database/database';
import type { Skill } from '../domain/learning-policy';
import type { AdaptationMode } from '../domain/adaptive-plan-policy';
import type { GoalRequirement } from '../domain/rubrics';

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
  source_item_id?: string | null | undefined;
  skill: Skill;
  objective: string;
  target_score: number | null;
  target_date: string | null;
  goal_requirement?: GoalRequirement | null | undefined;
}
export interface StoredPlanItem extends PlanItem {
  source_item_id: string | null;
  goal_requirement: GoalRequirement | null;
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
    const rows = await sql.query<
      Omit<StoredPlanItem, 'goal_requirement'> & {
        plan_id: string;
        min_evidence_count: number | null;
        required_attainment: GoalRequirement['required_attainment'] | null;
      }
    >(
      `SELECT i.plan_id,i.id,i.sequence_no,i.skill,i.objective,i.target_score::float8 AS target_score,to_char(i.target_date,'YYYY-MM-DD') AS target_date,l.source_item_id,r.min_evidence_count,r.required_attainment
       FROM learning_plan_items i
       LEFT JOIN learning_item_lineage l ON l.item_id=i.id
       LEFT JOIN learning_goal_requirements r ON r.item_id=i.id
       WHERE i.plan_id=ANY($1::uuid[]) ORDER BY i.plan_id,i.sequence_no`,
      [ids],
    );
    for (const { plan_id, min_evidence_count, required_attainment, ...item } of rows.rows) {
      const items = grouped.get(plan_id) ?? [];
      items.push({
        ...item,
        goal_requirement:
          min_evidence_count !== null && required_attainment !== null
            ? { min_evidence_count, required_attainment }
            : null,
      });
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
    const plan = required(await this.find(sql, id));
    const sourceIds = items.flatMap((item) => (item.source_item_id ? [item.source_item_id] : []));
    const sources = sourceIds.length
      ? (
          await sql.query<{
            id: string;
            enrollment_id: string;
            revision: number;
            skill: Skill;
            published_at: Date | null;
          }>(
            `SELECT i.id,p.enrollment_id,p.revision,i.skill,p.published_at FROM learning_plan_items i JOIN learning_plans p ON p.id=i.plan_id WHERE i.id=ANY($1::uuid[]) AND p.enrollment_id=$2`,
            [sourceIds, plan.enrollment_id],
          )
        ).rows
      : [];
    for (const item of items)
      if (item.source_item_id) {
        const source = sources.find((row) => row.id === item.source_item_id);
        if (
          !source ||
          source.enrollment_id !== plan.enrollment_id ||
          !source.published_at ||
          source.revision >= plan.revision ||
          source.skill !== item.skill
        )
          throw new AppError(422, 'INVALID_GOAL_SOURCE');
      }
    await sql.query('DELETE FROM learning_plan_items WHERE plan_id=$1', [id]);
    for (const [index, item] of items.entries()) {
      const itemId = randomUUID();
      await sql.query(
        'INSERT INTO learning_plan_items (id,plan_id,sequence_no,skill,objective,target_score,target_date) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [itemId, id, index + 1, item.skill, item.objective, item.target_score, item.target_date],
      );
      if (item.source_item_id)
        await sql.query('INSERT INTO learning_item_lineage(item_id,source_item_id) VALUES($1,$2)', [
          itemId,
          item.source_item_id,
        ]);
      if (item.goal_requirement)
        await sql.query(
          'INSERT INTO learning_goal_requirements(item_id,min_evidence_count,required_attainment) VALUES($1,$2,$3)',
          [
            itemId,
            item.goal_requirement.min_evidence_count,
            item.goal_requirement.required_attainment,
          ],
        );
    }
  }
  async edit(sql: SqlClient, id: string, authorId: string, goal: string) {
    await sql.query(
      'UPDATE learning_plans SET author_id=$2,goal=$3,version=version+1 WHERE id=$1',
      [id, authorId, goal],
    );
  }
  async publish(sql: SqlClient, id: string, enrollmentId: string, authorId: string, now: Date) {
    const retired = await sql.query<{ id: string; version: number; revision: number }>(
      "UPDATE learning_plans SET status='retired',version=version+1 WHERE enrollment_id=$1 AND status='published' RETURNING id,version,revision",
      [enrollmentId],
    );
    await sql.query(
      "UPDATE learning_plans SET author_id=$2,status='published',published_at=$3,version=version+1 WHERE id=$1",
      [id, authorId, now],
    );
    return retired.rows;
  }
  async recordAdaptation(
    sql: SqlClient,
    input: {
      planId: string;
      sourcePlanId: string;
      mode: AdaptationMode;
      shiftDays: number;
      focusSkill: Skill | null;
      reason: string;
      createdBy: string;
      createdAt: Date;
    },
  ) {
    await sql.query(
      'INSERT INTO learning_plan_adaptations (plan_id,source_plan_id,mode,shift_days,focus_skill,reason,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        input.planId,
        input.sourcePlanId,
        input.mode,
        input.shiftDays,
        input.focusSkill,
        input.reason,
        input.createdBy,
        input.createdAt,
      ],
    );
  }
}
