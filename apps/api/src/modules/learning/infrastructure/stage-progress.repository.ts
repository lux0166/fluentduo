import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { StageProgress, StageRow } from '../domain/stage-model';
@Injectable()
export class StageProgressRepository {
  async list(sql: SqlClient, planId: string) {
    return (
      await sql.query<StageRow>(
        `SELECT i.id AS item_id,i.sequence_no,i.objective,to_char(i.target_date,'YYYY-MM-DD') AS target_date,
      COALESCE(p.status,'not_started') AS status,COALESCE(p.reason,'') AS reason,p.updated_by,p.updated_at,COALESCE(p.version,0) AS version
      FROM learning_plan_items i LEFT JOIN learning_stage_progress p ON p.item_id=i.id
      WHERE i.plan_id=$1 ORDER BY i.sequence_no`,
        [planId],
      )
    ).rows;
  }
  async put(
    sql: SqlClient,
    itemId: string,
    status: StageProgress['status'],
    reason: string,
    actorId: string,
    now: Date,
  ) {
    return (
      await sql.query<StageProgress>(
        `INSERT INTO learning_stage_progress(item_id,status,reason,updated_by,updated_at,version) VALUES($1,$2,$3,$4,$5,1)
      ON CONFLICT(item_id) DO UPDATE SET status=$2,reason=$3,updated_by=$4,updated_at=$5,version=learning_stage_progress.version+1
      RETURNING item_id,status,reason,updated_by,updated_at,version`,
        [itemId, status, reason, actorId, now],
      )
    ).rows[0];
  }
}
