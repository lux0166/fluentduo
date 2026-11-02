import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type {
  PreparationInput,
  AgendaInput,
  JournalSource,
  FollowUpInput,
} from './journal.contract';
import { LEARNING_ERROR_SOURCE_VALID_SQL } from '../path/path-access';

const timestamp = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const PREPARATION_FIELDS = `id,lesson_id,version,needs_help_with,desired_outcome,${timestamp('created_at')} AS created_at`;
const AGENDA_FIELDS = `id,lesson_id,version,preparation_version,focus,${timestamp('created_at')} AS created_at`;
const FOLLOW_UP_FIELDS = `id,lesson_id,sequence_no,owner_role,task,${timestamp('due_at')} AS due_at,status,result_text,cancellation_reason,version,${timestamp('created_at')} AS created_at,${timestamp('closed_at')} AS closed_at`;
export interface Preparation {
  id: string;
  lesson_id: string;
  version: number;
  needs_help_with: string;
  desired_outcome: string;
  created_at: string;
}
export interface Agenda {
  id: string;
  lesson_id: string;
  version: number;
  preparation_version: number | null;
  focus: string;
  created_at: string;
}
export interface FollowUp {
  id: string;
  lesson_id: string;
  sequence_no: number;
  owner_role: 'student' | 'teacher';
  task: string;
  due_at: string;
  status: 'open' | 'completed' | 'cancelled';
  result_text: string | null;
  cancellation_reason: string | null;
  version: number;
  created_at: string;
  closed_at: string | null;
}
type Cursor = { id: string; created_at: string } | null;
@Injectable()
export class JournalRepository {
  async preparation(sql: SqlClient, lessonId: string, revision?: number) {
    return (
      (
        await sql.query<Preparation>(
          `SELECT ${PREPARATION_FIELDS} FROM lesson_preparations WHERE lesson_id=$1 AND ($2::integer IS NULL OR version=$2) ORDER BY version DESC LIMIT 1`,
          [lessonId, revision ?? null],
        )
      ).rows[0] ?? null
    );
  }
  async agenda(sql: SqlClient, lessonId: string) {
    return (
      (
        await sql.query<Agenda>(
          `SELECT ${AGENDA_FIELDS} FROM lesson_agendas WHERE lesson_id=$1 ORDER BY version DESC LIMIT 1`,
          [lessonId],
        )
      ).rows[0] ?? null
    );
  }
  async sources(sql: SqlClient, lessonId: string, revisions: number[]) {
    return (
      await sql.query<JournalSource & { agenda_version: number }>(
        `SELECT source.kind,source.id,source.version,source.label,a.version AS agenda_version,
      CASE source.kind WHEN 'criterion' THEN EXISTS(SELECT 1 FROM learning_criteria c JOIN learning_plans p ON p.id=c.plan_id WHERE c.id=source.id AND p.version=source.version AND p.status='published')
      WHEN 'error' THEN EXISTS(SELECT 1 FROM learning_error_details e WHERE e.id=source.id AND e.version=source.version AND e.status='active' AND ${LEARNING_ERROR_SOURCE_VALID_SQL})
      ELSE EXISTS(SELECT 1 FROM assignments task WHERE task.id=source.id AND task.version=source.version) END AS is_current
      FROM lesson_agendas a
      CROSS JOIN LATERAL (VALUES ('criterion',a.criterion_id,a.criterion_version,a.criterion_label),('error',a.error_id,a.error_version,a.error_label),('assignment',a.assignment_id,a.assignment_version,a.assignment_label)) AS source(kind,id,version,label)
      WHERE a.lesson_id=$1 AND a.version=ANY($2::integer[]) AND source.id IS NOT NULL ORDER BY a.version,source.kind`,
        [lessonId, revisions],
      )
    ).rows;
  }
  async createPreparation(sql: SqlClient, lessonId: string, input: PreparationInput, now: Date) {
    return (
      await sql.query<Preparation>(
        `INSERT INTO lesson_preparations(id,lesson_id,version,needs_help_with,desired_outcome,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING ${PREPARATION_FIELDS}`,
        [
          randomUUID(),
          lessonId,
          input.version + 1,
          input.needs_help_with,
          input.desired_outcome,
          now,
        ],
      )
    ).rows[0];
  }
  async createAgenda(
    sql: SqlClient,
    lessonId: string,
    input: AgendaInput,
    sources: JournalSource[],
    now: Date,
  ) {
    const criterion = sources.find((source) => source.kind === 'criterion'),
      error = sources.find((source) => source.kind === 'error'),
      assignment = sources.find((source) => source.kind === 'assignment');
    return (
      await sql.query<Agenda>(
        `INSERT INTO lesson_agendas(id,lesson_id,version,preparation_version,focus,created_at,criterion_id,criterion_version,criterion_label,error_id,error_version,error_label,assignment_id,assignment_version,assignment_label)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING ${AGENDA_FIELDS}`,
        [
          randomUUID(),
          lessonId,
          input.version + 1,
          input.preparation_version,
          input.focus,
          now,
          criterion?.id ?? null,
          criterion?.version ?? null,
          criterion?.label ?? null,
          error?.id ?? null,
          error?.version ?? null,
          error?.label ?? null,
          assignment?.id ?? null,
          assignment?.version ?? null,
          assignment?.label ?? null,
        ],
      )
    ).rows[0];
  }
  async revisions(
    sql: SqlClient,
    lessonId: string,
    kind: 'preparation' | 'agenda',
    limit: number,
    cursor: Cursor,
  ) {
    const table = kind === 'preparation' ? 'lesson_preparations' : 'lesson_agendas';
    const fields = kind === 'preparation' ? PREPARATION_FIELDS : AGENDA_FIELDS;
    return (
      await sql.query<Preparation | Agenda>(
        `SELECT ${fields} FROM ${table} WHERE lesson_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT $4`,
        [lessonId, cursor?.created_at ?? null, cursor?.id ?? null, limit],
      )
    ).rows;
  }
  async actions(sql: SqlClient, lessonId: string) {
    return (
      await sql.query<FollowUp>(
        `SELECT ${FOLLOW_UP_FIELDS} FROM lesson_follow_up_actions WHERE lesson_id=$1 ORDER BY sequence_no`,
        [lessonId],
      )
    ).rows;
  }
  async action(sql: SqlClient, lessonId: string, actionId: string, lock = false) {
    return (
      (
        await sql.query<FollowUp>(
          `SELECT ${FOLLOW_UP_FIELDS} FROM lesson_follow_up_actions WHERE lesson_id=$1 AND id=$2${lock ? ' FOR UPDATE' : ''}`,
          [lessonId, actionId],
        )
      ).rows[0] ?? null
    );
  }
  async createAction(
    sql: SqlClient,
    lessonId: string,
    sequence: number,
    input: FollowUpInput,
    now: Date,
  ) {
    return (
      await sql.query<FollowUp>(
        `INSERT INTO lesson_follow_up_actions(id,lesson_id,sequence_no,owner_role,task,due_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${FOLLOW_UP_FIELDS}`,
        [randomUUID(), lessonId, sequence, input.owner_role, input.task, input.due_at, now],
      )
    ).rows[0];
  }
  async closeAction(
    sql: SqlClient,
    row: FollowUp,
    status: 'completed' | 'cancelled',
    note: string,
    now: Date,
  ) {
    return (
      await sql.query<FollowUp>(
        `UPDATE lesson_follow_up_actions SET status=$2,result_text=$3,cancellation_reason=$4,closed_at=$5,version=version+1 WHERE id=$1 RETURNING ${FOLLOW_UP_FIELDS}`,
        [
          row.id,
          status,
          status === 'completed' ? note : null,
          status === 'cancelled' ? note : null,
          now,
        ],
      )
    ).rows[0];
  }
}
