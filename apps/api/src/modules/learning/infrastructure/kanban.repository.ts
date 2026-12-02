import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { OnboardingPolicy, OnboardingStatus } from '../../academics/onboarding.policy';
import { ENROLLMENT_COLUMNS, ONBOARDING_STATUS_SQL } from '../../academics/academics.public';
import type { PracticeMode, PracticeSessionStatus } from '../../ai/ai-practice.dto';
import type {
  AssignmentSubmissionState,
  KanbanColumnStatus,
  KanbanOrigin,
  KanbanPriority,
  KanbanSourceRefType,
  StageStatus,
} from '../domain/kanban-policy';
import type { Skill } from '../domain/learning-policy';

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const CARD_COLUMNS = `c.id,c.enrollment_id,c.student_id,c.origin,c.source_ref_type,c.source_ref_id,
  c.column_status,c.position,c.title,c.notes,c.skill,c.priority,
  to_char(c.due_date,'YYYY-MM-DD') AS due_date,
  c.linked_plan_item_id,
  ${TS('c.archived_at', 'archived_at')},
  ${TS('c.dismissed_at', 'dismissed_at')},
  c.version,
  ${TS('c.created_at', 'created_at')},
  ${TS('c.updated_at', 'updated_at')}`;

export interface KanbanCardRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  origin: KanbanOrigin;
  source_ref_type: KanbanSourceRefType | null;
  source_ref_id: string | null;
  column_status: KanbanColumnStatus;
  position: number;
  title: string;
  notes: string;
  skill: Skill | null;
  priority: KanbanPriority;
  due_date: string | null;
  linked_plan_item_id: string | null;
  archived_at: string | null;
  dismissed_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface KanbanSubtaskRow {
  id: string;
  card_id: string;
  title: string;
  is_done: boolean;
  position: number;
  created_at: string;
}

export interface KanbanEnrollmentContextRow {
  id: string;
  student_id: string;
  mentor_id: string;
  course_id: string;
  course_title_snapshot: string;
  course_code: string;
  status: 'active' | 'paused' | 'closed';
  onboarding_policy_snapshot: OnboardingPolicy;
  onboarding_status: OnboardingStatus;
  target_description: string;
}

export interface PublishedPlanContext {
  id: string;
  revision: number;
  goal: string;
  items: Array<{
    id: string;
    sequence_no: number;
    skill: Skill;
    objective: string;
    target_date: string | null;
    source_item_id: string | null;
  }>;
}

export interface RoadmapItemMeta {
  item_id: string;
  stage_status: StageStatus;
  min_evidence_count: number | null;
  evidence_count: number;
}

export interface AssignmentCardMeta {
  assignment_id: string;
  submission_state: AssignmentSubmissionState;
  score: number | null;
}

export interface AiPracticeSessionSummaryRow {
  skill: Skill;
  mode: PracticeMode;
  status: PracticeSessionStatus;
  focus_goal_id: string | null;
  source_lesson_error_id: string | null;
  created_at: string;
}

@Injectable()
export class KanbanRepository {
  async findEnrollmentContext(
    sql: SqlClient,
    enrollmentId: string,
    lock = false,
  ): Promise<KanbanEnrollmentContextRow | null> {
    if (lock) {
      const locked = await sql.query<{ id: string }>(
        'SELECT id FROM enrollments WHERE id=$1 FOR UPDATE',
        [enrollmentId],
      );
      if (!locked.rowCount) return null;
    }
    return (
      (
        await sql.query<KanbanEnrollmentContextRow>(
          `SELECT ${ENROLLMENT_COLUMNS},
                  c.code AS course_code,
                  (${ONBOARDING_STATUS_SQL}) AS onboarding_status,
                  COALESCE(sp.target_description,'') AS target_description
           FROM enrollments e
           JOIN courses c ON c.id=e.course_id
           LEFT JOIN student_profiles sp ON sp.user_id=e.student_id
           WHERE e.id=$1`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async findCard(sql: SqlClient, cardId: string, lock = false): Promise<KanbanCardRow | null> {
    const lockSql = lock ? ' FOR UPDATE' : '';
    return (
      (
        await sql.query<KanbanCardRow>(
          `SELECT ${CARD_COLUMNS} FROM learning_kanban_cards c WHERE c.id=$1${lockSql}`,
          [cardId],
        )
      ).rows[0] ?? null
    );
  }

  async listCardsForEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    includeArchived: boolean,
  ): Promise<KanbanCardRow[]> {
    return (
      await sql.query<KanbanCardRow>(
        `SELECT ${CARD_COLUMNS}
         FROM learning_kanban_cards c
         WHERE c.enrollment_id=$1
           AND c.dismissed_at IS NULL
           AND ($2::boolean OR c.archived_at IS NULL)
         ORDER BY c.position ASC, c.created_at ASC, c.id ASC`,
        [enrollmentId, includeArchived],
      )
    ).rows;
  }

  async listAllCardsByOrigin(
    sql: SqlClient,
    enrollmentId: string,
    origin: KanbanOrigin,
  ): Promise<KanbanCardRow[]> {
    return (
      await sql.query<KanbanCardRow>(
        `SELECT ${CARD_COLUMNS}
         FROM learning_kanban_cards c
         WHERE c.enrollment_id=$1 AND c.origin=$2
         ORDER BY c.position ASC, c.created_at ASC, c.id ASC`,
        [enrollmentId, origin],
      )
    ).rows;
  }

  async countArchivedCards(sql: SqlClient, enrollmentId: string): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM learning_kanban_cards
         WHERE enrollment_id=$1 AND archived_at IS NOT NULL AND dismissed_at IS NULL`,
        [enrollmentId],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async countActiveCardsByOrigin(
    sql: SqlClient,
    enrollmentId: string,
    origin: KanbanOrigin,
  ): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM learning_kanban_cards
         WHERE enrollment_id=$1 AND origin=$2 AND archived_at IS NULL AND dismissed_at IS NULL`,
        [enrollmentId, origin],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async maxColumnPosition(
    sql: SqlClient,
    enrollmentId: string,
    columnStatus: KanbanColumnStatus,
  ): Promise<number | null> {
    const row = (
      await sql.query<{ max_pos: number | null }>(
        `SELECT MAX(position)::int AS max_pos
         FROM learning_kanban_cards
         WHERE enrollment_id=$1 AND column_status=$2 AND archived_at IS NULL AND dismissed_at IS NULL`,
        [enrollmentId, columnStatus],
      )
    ).rows[0];
    return row?.max_pos ?? null;
  }

  async isPublishedPlanItemInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    itemId: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `SELECT 1
           FROM learning_plan_items i
           JOIN learning_plans p ON p.id=i.plan_id
           WHERE i.id=$1 AND p.enrollment_id=$2 AND p.published_at IS NOT NULL
           LIMIT 1`,
          [itemId, enrollmentId],
        )
      ).rowCount === 1
    );
  }

  async insertCard(
    sql: SqlClient,
    data: {
      id?: string;
      enrollment_id: string;
      student_id: string;
      origin: KanbanOrigin;
      source_ref_type: KanbanSourceRefType | null;
      source_ref_id: string | null;
      column_status: KanbanColumnStatus;
      position: number;
      title: string;
      notes: string;
      skill: Skill | null;
      priority: KanbanPriority;
      due_date: string | null;
      linked_plan_item_id: string | null;
      now: Date;
    },
  ): Promise<string | null> {
    const id = data.id ?? randomUUID();
    const res = await sql.query<{ id: string }>(
      `INSERT INTO learning_kanban_cards (
         id,enrollment_id,student_id,origin,source_ref_type,source_ref_id,
         column_status,position,title,notes,skill,priority,due_date,
         linked_plan_item_id,version,created_at,updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,1,$15,$15)
       ON CONFLICT (enrollment_id,origin,source_ref_type,source_ref_id)
         WHERE source_ref_id IS NOT NULL
         DO NOTHING
       RETURNING id`,
      [
        id,
        data.enrollment_id,
        data.student_id,
        data.origin,
        data.source_ref_type,
        data.source_ref_id,
        data.column_status,
        data.position,
        data.title,
        data.notes,
        data.skill,
        data.priority,
        data.due_date,
        data.linked_plan_item_id,
        data.now,
      ],
    );
    return res.rows[0]?.id ?? null;
  }

  async updateCardFields(
    sql: SqlClient,
    cardId: string,
    data: {
      title?: string;
      notes?: string;
      skill?: Skill | null;
      priority?: KanbanPriority;
      due_date?: string | null;
      linked_plan_item_id?: string | null;
      dismissed_at?: Date | null;
      archived_at?: Date | null;
      column_status?: KanbanColumnStatus;
      now: Date;
    },
  ): Promise<void> {
    const sets: string[] = ['updated_at=$2', 'version=version+1'];
    const values: unknown[] = [cardId, data.now];
    const push = (col: string, val: unknown) => {
      values.push(val);
      sets.push(`${col}=$${values.length}`);
    };
    if (data.title !== undefined) push('title', data.title);
    if (data.notes !== undefined) push('notes', data.notes);
    if (data.skill !== undefined) push('skill', data.skill);
    if (data.priority !== undefined) push('priority', data.priority);
    if (data.due_date !== undefined) push('due_date', data.due_date);
    if (data.linked_plan_item_id !== undefined)
      push('linked_plan_item_id', data.linked_plan_item_id);
    if (data.dismissed_at !== undefined) push('dismissed_at', data.dismissed_at);
    if (data.archived_at !== undefined) push('archived_at', data.archived_at);
    if (data.column_status !== undefined) push('column_status', data.column_status);

    await sql.query(`UPDATE learning_kanban_cards SET ${sets.join(',')} WHERE id=$1`, values);
  }

  async moveCard(
    sql: SqlClient,
    cardId: string,
    columnStatus: KanbanColumnStatus,
    position: number,
    now: Date,
  ): Promise<void> {
    await sql.query(
      `UPDATE learning_kanban_cards
       SET column_status=$2,position=$3,updated_at=$4,version=version+1
       WHERE id=$1`,
      [cardId, columnStatus, position, now],
    );
  }

  async rebalanceCardPositions(
    sql: SqlClient,
    updates: ReadonlyArray<{ id: string; position: number }>,
  ): Promise<void> {
    if (!updates.length) return;
    const ids = updates.map((u) => u.id);
    const positions = updates.map((u) => u.position);
    await sql.query(
      `UPDATE learning_kanban_cards AS c
       SET position=t.position
       FROM UNNEST($1::uuid[],$2::integer[]) AS t(id,position)
       WHERE c.id=t.id AND c.position IS DISTINCT FROM t.position`,
      [ids, positions],
    );
  }

  async deleteCard(sql: SqlClient, cardId: string): Promise<boolean> {
    const res = await sql.query('DELETE FROM learning_kanban_cards WHERE id=$1', [cardId]);
    return (res.rowCount ?? 0) > 0;
  }

  async syncAssignmentCardMeta(
    sql: SqlClient,
    enrollmentId: string,
    assignmentId: string,
    title: string,
    skill: Skill | null,
    dueDate: string | null,
    now: Date,
  ): Promise<void> {
    await sql.query(
      `UPDATE learning_kanban_cards
       SET title=$3, skill=$4, due_date=$5, updated_at=$6, version=version+1
       WHERE enrollment_id=$1 AND origin='teacher' AND source_ref_type='assignment' AND source_ref_id=$2`,
      [enrollmentId, assignmentId, title, skill, dueDate, now],
    );
  }

  async deleteAssignmentCard(
    sql: SqlClient,
    enrollmentId: string,
    assignmentId: string,
  ): Promise<void> {
    await sql.query(
      `DELETE FROM learning_kanban_cards
       WHERE enrollment_id=$1 AND origin='teacher' AND source_ref_type='assignment' AND source_ref_id=$2`,
      [enrollmentId, assignmentId],
    );
  }

  async listSubtasksForCards(
    sql: SqlClient,
    cardIds: readonly string[],
  ): Promise<Map<string, KanbanSubtaskRow[]>> {
    const map = new Map<string, KanbanSubtaskRow[]>();
    if (!cardIds.length) return map;
    const rows = (
      await sql.query<KanbanSubtaskRow>(
        `SELECT id,card_id,title,is_done,position,${TS('created_at', 'created_at')}
         FROM learning_kanban_subtasks
         WHERE card_id=ANY($1::uuid[])
         ORDER BY card_id,position ASC,created_at ASC,id ASC`,
        [cardIds],
      )
    ).rows;
    for (const row of rows) {
      const list = map.get(row.card_id) ?? [];
      list.push(row);
      map.set(row.card_id, list);
    }
    return map;
  }

  async countSubtasksForCard(sql: SqlClient, cardId: string): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM learning_kanban_subtasks WHERE card_id=$1',
        [cardId],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async maxSubtaskPosition(sql: SqlClient, cardId: string): Promise<number | null> {
    const row = (
      await sql.query<{ max_pos: number | null }>(
        'SELECT MAX(position)::int AS max_pos FROM learning_kanban_subtasks WHERE card_id=$1',
        [cardId],
      )
    ).rows[0];
    return row?.max_pos ?? null;
  }

  async findSubtask(
    sql: SqlClient,
    cardId: string,
    subtaskId: string,
  ): Promise<KanbanSubtaskRow | null> {
    return (
      (
        await sql.query<KanbanSubtaskRow>(
          `SELECT id,card_id,title,is_done,position,${TS('created_at', 'created_at')}
           FROM learning_kanban_subtasks
           WHERE id=$1 AND card_id=$2`,
          [subtaskId, cardId],
        )
      ).rows[0] ?? null
    );
  }

  async insertSubtask(
    sql: SqlClient,
    data: { card_id: string; title: string; position: number; now: Date },
  ): Promise<KanbanSubtaskRow> {
    const id = randomUUID();
    const res = await sql.query<KanbanSubtaskRow>(
      `INSERT INTO learning_kanban_subtasks(id,card_id,title,is_done,position,created_at)
       VALUES($1,$2,$3,FALSE,$4,$5)
       RETURNING id,card_id,title,is_done,position,${TS('created_at', 'created_at')}`,
      [id, data.card_id, data.title, data.position, data.now],
    );
    const created = res.rows[0];
    if (!created) throw new Error('Inserted subtask missing');
    return created;
  }

  async updateSubtask(
    sql: SqlClient,
    cardId: string,
    subtaskId: string,
    data: { title?: string; is_done?: boolean; position?: number },
  ): Promise<KanbanSubtaskRow | null> {
    const sets: string[] = [];
    const values: unknown[] = [subtaskId, cardId];
    const push = (col: string, val: unknown) => {
      values.push(val);
      sets.push(`${col}=$${values.length}`);
    };
    if (data.title !== undefined) push('title', data.title);
    if (data.is_done !== undefined) push('is_done', data.is_done);
    if (data.position !== undefined) push('position', data.position);
    if (!sets.length) return this.findSubtask(sql, cardId, subtaskId);
    return (
      (
        await sql.query<KanbanSubtaskRow>(
          `UPDATE learning_kanban_subtasks
           SET ${sets.join(',')}
           WHERE id=$1 AND card_id=$2
           RETURNING id,card_id,title,is_done,position,${TS('created_at', 'created_at')}`,
          values,
        )
      ).rows[0] ?? null
    );
  }

  async deleteSubtask(sql: SqlClient, cardId: string, subtaskId: string): Promise<boolean> {
    const res = await sql.query('DELETE FROM learning_kanban_subtasks WHERE id=$1 AND card_id=$2', [
      subtaskId,
      cardId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async moveSubtasksToCard(sql: SqlClient, fromCardId: string, toCardId: string): Promise<void> {
    await sql.query('UPDATE learning_kanban_subtasks SET card_id=$2 WHERE card_id=$1', [
      fromCardId,
      toCardId,
    ]);
  }

  async findPublishedPlanContext(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<PublishedPlanContext | null> {
    const plan = (
      await sql.query<{ id: string; revision: number; goal: string }>(
        `SELECT id,revision,goal FROM learning_plans WHERE enrollment_id=$1 AND status='published' LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];
    if (!plan) return null;

    const items = (
      await sql.query<{
        id: string;
        sequence_no: number;
        skill: Skill;
        objective: string;
        target_date: string | null;
        source_item_id: string | null;
      }>(
        `SELECT i.id,i.sequence_no,i.skill,i.objective,to_char(i.target_date,'YYYY-MM-DD') AS target_date,l.source_item_id
         FROM learning_plan_items i
         LEFT JOIN learning_item_lineage l ON l.item_id=i.id
         WHERE i.plan_id=$1
         ORDER BY i.sequence_no ASC`,
        [plan.id],
      )
    ).rows;

    return {
      ...plan,
      items,
    };
  }

  async loadRoadmapItemMeta(
    sql: SqlClient,
    itemIds: readonly string[],
  ): Promise<Map<string, RoadmapItemMeta>> {
    const map = new Map<string, RoadmapItemMeta>();
    if (!itemIds.length) return map;
    const rows = (
      await sql.query<RoadmapItemMeta>(
        `WITH RECURSIVE plan_items AS (
           SELECT i.id AS root_item_id, i.id AS item_id
           FROM learning_plan_items i
           WHERE i.id = ANY($1::uuid[])
           UNION
           SELECT pi.root_item_id, l.source_item_id AS item_id
           FROM plan_items pi
           JOIN learning_item_lineage l ON l.item_id = pi.item_id
         ),
         evidence_counts AS (
           SELECT pi.root_item_id,
                  COUNT(*) FILTER (
                    WHERE r.item_id IS NULL
                      OR (r.required_attainment = 'independent' AND e.attainment = 'independent')
                      OR (r.required_attainment = 'with_support' AND e.attainment IN ('with_support', 'independent'))
                  )::int AS evidence_count
           FROM plan_items pi
           JOIN learning_goal_evidence e ON e.item_id = pi.item_id
           LEFT JOIN learning_goal_requirements r ON r.item_id = pi.root_item_id
           GROUP BY pi.root_item_id
         )
         SELECT i.id AS item_id,
                COALESCE(sp.status, 'not_started') AS stage_status,
                r.min_evidence_count,
                COALESCE(ec.evidence_count, 0) AS evidence_count
         FROM learning_plan_items i
         LEFT JOIN learning_stage_progress sp ON sp.item_id = i.id
         LEFT JOIN learning_goal_requirements r ON r.item_id = i.id
         LEFT JOIN evidence_counts ec ON ec.root_item_id = i.id
         WHERE i.id = ANY($1::uuid[])`,
        [itemIds],
      )
    ).rows;
    for (const row of rows) {
      map.set(row.item_id, row);
    }
    return map;
  }

  async loadAssignmentCardMeta(
    sql: SqlClient,
    assignmentIds: readonly string[],
    now: Date,
  ): Promise<Map<string, AssignmentCardMeta>> {
    const map = new Map<string, AssignmentCardMeta>();
    if (!assignmentIds.length) return map;
    const rows = (
      await sql.query<AssignmentCardMeta>(
        `SELECT a.id AS assignment_id,
                CASE
                  WHEN s.id IS NULL THEN 'not_submitted'
                  WHEN s.revision_request_id IS NOT NULL THEN
                    CASE WHEN s.revision_due_at > $2::timestamptz THEN 'revision_requested' ELSE 'revision_expired' END
                  WHEN s.reviewed_at IS NOT NULL THEN 'reviewed'
                  ELSE 'submitted'
                END AS submission_state,
                s.score::float8 AS score
         FROM assignment_details a
         LEFT JOIN submission_details s ON s.assignment_id = a.id
         WHERE a.id = ANY($1::uuid[])`,
        [assignmentIds, now],
      )
    ).rows;
    for (const row of rows) {
      map.set(row.assignment_id, row);
    }
    return map;
  }

  async findAssignmentForSync(
    sql: SqlClient,
    assignmentId: string,
  ): Promise<{
    id: string;
    enrollment_id: string;
    title: string;
    focus_skill: Skill | null;
    due_at: Date;
  } | null> {
    return (
      (
        await sql.query<{
          id: string;
          enrollment_id: string;
          title: string;
          focus_skill: Skill | null;
          due_at: Date;
        }>(
          `SELECT a.id,a.enrollment_id,a.title,
                  COALESCE(a.focus_skill,(SELECT CASE WHEN COUNT(DISTINCT i.skill)=1 THEN MIN(i.skill) ELSE NULL END FROM assignment_learning_goals g JOIN learning_plan_items i ON i.id=g.item_id WHERE g.assignment_id=a.id)) AS focus_skill,
                  a.due_at
           FROM assignments a
           WHERE a.id=$1`,
          [assignmentId],
        )
      ).rows[0] ?? null
    );
  }

  async findAiConsentAllowed(
    sql: SqlClient,
    enrollmentId: string,
    defaultAllowed: boolean,
  ): Promise<boolean> {
    const row = (
      await sql.query<{ allowed: boolean }>(
        'SELECT allowed FROM ai_consents WHERE enrollment_id=$1',
        [enrollmentId],
      )
    ).rows[0];
    return row ? row.allowed : defaultAllowed;
  }

  async listAiSessionsForEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    asOf: Date,
  ): Promise<AiPracticeSessionSummaryRow[]> {
    return (
      await sql.query<AiPracticeSessionSummaryRow>(
        `SELECT * FROM (
           SELECT s.skill,
                  s.mode::text AS mode,
                  CASE
                    WHEN s.status IN ('ready','in_progress') AND s.expires_at IS NOT NULL AND s.expires_at <= $2::timestamptz
                      THEN 'expired'
                    ELSE s.status::text
                  END AS status,
                  s.focus_goal_id,
                  s.source_lesson_error_id,
                  ${TS('s.created_at', 'created_at')}
           FROM ai_practice_sessions s
           WHERE s.enrollment_id=$1
           UNION ALL
           SELECT 'speaking' AS skill,
                  'skill_practice' AS mode,
                  CASE
                    WHEN c.status='completed' THEN 'completed'
                    ELSE 'in_progress'
                  END AS status,
                  NULL::uuid AS focus_goal_id,
                  NULL::uuid AS source_lesson_error_id,
                  ${TS('c.created_at', 'created_at')}
           FROM ai_practice_conversations c
           WHERE c.enrollment_id=$1 AND c.status IN ('completed','active')
         ) combined
         ORDER BY combined.created_at DESC
         LIMIT 100`,
        [enrollmentId, asOf],
      )
    ).rows;
  }

  async findMissingAssignmentIdsForBackfill(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<string[]> {
    return (
      await sql.query<{ id: string }>(
        `SELECT a.id
         FROM assignments a
         WHERE a.enrollment_id=$1
           AND a.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1
             FROM learning_kanban_cards c
             WHERE c.enrollment_id=$1
               AND c.origin='teacher'
               AND c.source_ref_type='assignment'
               AND c.source_ref_id=a.id::text
           )
         ORDER BY a.created_at ASC, a.id ASC`,
        [enrollmentId],
      )
    ).rows.map((row) => row.id);
  }

  async listRoadmapSourceIdsForEnrollment(sql: SqlClient, enrollmentId: string): Promise<string[]> {
    return (
      await sql.query<{ source_ref_id: string }>(
        `SELECT DISTINCT source_ref_id
         FROM learning_kanban_cards
         WHERE enrollment_id=$1
           AND origin='roadmap'
           AND source_ref_type='plan_item'
           AND source_ref_id IS NOT NULL`,
        [enrollmentId],
      )
    ).rows.map((row) => row.source_ref_id);
  }

  async countDueReviewCards(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    asOf: Date,
  ): Promise<number> {
    const existingRow = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM ai_practice_review_cards
         WHERE enrollment_id=$1 AND student_id=$2 AND status='active' AND due_at<=$3::timestamptz`,
        [enrollmentId, studentId, asOf],
      )
    ).rows[0];

    const unsyncedErrorsRow = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM lesson_error_items ei
         JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
           AND NOT EXISTS (
             SELECT 1 FROM ai_practice_review_cards c
             WHERE c.enrollment_id=$1 AND c.source_type='lesson_error' AND c.source_id=ei.id
           )`,
        [enrollmentId],
      )
    ).rows[0];

    const unsyncedTakeawaysRow = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM lesson_takeaways lt
         JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
           AND NOT EXISTS (
             SELECT 1 FROM ai_practice_review_cards c
             WHERE c.enrollment_id=$1 AND c.source_type='lesson_takeaway' AND c.source_id=lt.id
           )`,
        [enrollmentId],
      )
    ).rows[0];

    return (
      (existingRow?.count ?? 0) +
      (unsyncedErrorsRow?.count ?? 0) +
      (unsyncedTakeawaysRow?.count ?? 0)
    );
  }

  async loadAiRecommendationSignals(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
  ): Promise<{
    latestAssessmentRubric: string | null;
    assessmentScores: Array<{
      skill: Skill;
      score: number;
      scale_min: number;
      scale_max: number;
      unit_label: string;
    }>;
    recentPracticeScores: Array<{
      skill: Skill;
      score: number;
      scale_min: number;
      scale_max: number;
      unit_label: string;
    }>;
    incompleteGoals: Array<{ id: string; skill: Skill; objective: string }>;
    planGoal: string | null;
    errorCountBySkill: Partial<Record<Skill, number>>;
    latestError: { id: string; category: string; learner_expression: string } | null;
    latestTakeaway: { id: string; phrase: string } | null;
  }> {
    const latestAssessment = (
      await sql.query<{
        id: string;
        rubric_version: string;
        scale_min: number;
        scale_max: number;
        unit_label: string;
      }>(
        `SELECT a.id,a.rubric_version,d.scale_min::float8 AS scale_min,d.scale_max::float8 AS scale_max,d.unit_label
         FROM assessment_details a
         JOIN rubric_definitions d ON d.version=a.rubric_version
         WHERE a.enrollment_id=$1 AND a.status='published'
           AND NOT EXISTS (SELECT 1 FROM assessment_details r WHERE r.supersedes_id=a.id AND r.status='published')
         ORDER BY a.assessed_at DESC,a.id DESC LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    const assessmentScores = latestAssessment
      ? (
          await sql.query<{ skill: Skill; score: number }>(
            'SELECT skill,score::float8 AS score FROM assessment_scores WHERE assessment_id=$1 ORDER BY skill',
            [latestAssessment.id],
          )
        ).rows.map((row) => ({
          skill: row.skill,
          score: row.score,
          scale_min: latestAssessment.scale_min,
          scale_max: latestAssessment.scale_max,
          unit_label: latestAssessment.unit_label,
        }))
      : [];

    const recentPracticeScores = (
      await sql.query<{
        skill: Skill;
        score: number;
        scale_min: number;
        scale_max: number;
        unit_label: string;
      }>(
        `SELECT DISTINCT ON (s.skill)
           s.skill,
           a.overall_band_estimate::float8 AS score,
           d.scale_min::float8 AS scale_min,
           d.scale_max::float8 AS scale_max,
           d.unit_label
         FROM ai_practice_attempts a
         JOIN ai_practice_sessions s ON s.id=a.session_id
         JOIN rubric_definitions d ON d.version=COALESCE(a.rubric_version,s.rubric_version)
         WHERE s.enrollment_id=$1 AND s.student_id=$2
           AND a.status='succeeded' AND a.overall_band_estimate IS NOT NULL
         ORDER BY s.skill,a.completed_at DESC NULLS LAST,a.created_at DESC,a.attempt_number DESC,a.id DESC`,
        [enrollmentId, studentId],
      )
    ).rows;

    const planRow = (
      await sql.query<{ id: string; goal: string }>(
        `SELECT id,goal FROM learning_plans WHERE enrollment_id=$1 AND status='published' LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    const incompleteGoals = planRow
      ? (
          await sql.query<{ id: string; skill: Skill; objective: string }>(
            `SELECT i.id,i.skill,i.objective
             FROM learning_plan_items i
             LEFT JOIN learning_stage_progress sp ON sp.item_id=i.id
             WHERE i.plan_id=$1 AND COALESCE(sp.status,'not_started') <> 'completed'
             ORDER BY i.sequence_no ASC`,
            [planRow.id],
          )
        ).rows
      : [];

    const errorRows = (
      await sql.query<{ id: string; category: string; learner_expression: string }>(
        `SELECT ei.id,ei.category,ei.learner_expression
         FROM lesson_error_items ei
         JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
         ORDER BY ln.updated_at DESC,ei.sequence_no ASC
         LIMIT 50`,
        [enrollmentId],
      )
    ).rows;

    const errorCountBySkill: Partial<Record<Skill, number>> = {};
    for (const err of errorRows) {
      const mappedSkill: Skill =
        err.category === 'pronunciation' || err.category === 'fluency' ? 'speaking' : 'writing';
      errorCountBySkill[mappedSkill] = (errorCountBySkill[mappedSkill] ?? 0) + 1;
    }

    const takeawayRow = (
      await sql.query<{ id: string; phrase: string }>(
        `SELECT lt.id,lt.phrase
         FROM lesson_takeaways lt
         JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
         ORDER BY ln.updated_at DESC,lt.sequence_no ASC
         LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    return {
      latestAssessmentRubric: latestAssessment?.rubric_version ?? null,
      assessmentScores,
      recentPracticeScores,
      incompleteGoals,
      planGoal: planRow?.goal ?? null,
      errorCountBySkill,
      latestError: errorRows[0] ?? null,
      latestTakeaway: takeawayRow ?? null,
    };
  }
}
