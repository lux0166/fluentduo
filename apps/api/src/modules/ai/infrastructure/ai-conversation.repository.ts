import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { DifficultyBand } from '../ai-practice.dto';
import type { AiProviderName } from '../ai.dto';
import type {
  ConversationCefrSpeed,
  ConversationInputModality,
  ConversationScenarioKind,
  ConversationSpeaker,
  ConversationStatus,
  ConversationSummaryPayload,
  MicroCorrectionPayload,
} from '../ai-conversation.dto';

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${alias}`;

export interface ConversationRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  scenario_kind: ConversationScenarioKind;
  topic_title: string;
  persona_name: string;
  difficulty_band: DifficultyBand;
  cefr_speed?: ConversationCefrSpeed | null;
  role_description?: string | null;
  shared_with_teacher_at?: string | null;
  target_phrases: string[];
  status: ConversationStatus;
  turn_count: number;
  summary_payload: ConversationSummaryPayload | null;
  provider_name: AiProviderName;
  model_name: string;
  version: number;
  created_at: string;
  completed_at: string | null;
}

export interface ConversationTurnRow {
  id: string;
  conversation_id: string;
  turn_number: number;
  speaker: ConversationSpeaker;
  content_text: string;
  input_modality: ConversationInputModality | null;
  micro_correction: MicroCorrectionPayload | null;
  vietnamese_hint: string | null;
  suggested_replies: string[];
  created_at: string;
}

const CONVERSATION_COLUMNS = `id,enrollment_id,student_id,scenario_kind,topic_title,persona_name,difficulty_band,cefr_speed,role_description,${TS('shared_with_teacher_at', 'shared_with_teacher_at')},target_phrases,status,turn_count,summary_payload,provider_name,model_name,version,${TS('created_at', 'created_at')},${TS('completed_at', 'completed_at')}`;
const TURN_COLUMNS = `id,conversation_id,turn_number,speaker,content_text,input_modality,micro_correction,vietnamese_hint,suggested_replies,${TS('created_at', 'created_at')}`;

@Injectable()
export class AiConversationRepository {
  async countStudentConversationsSince(
    sql: SqlClient,
    studentId: string,
    sinceIso: string,
  ): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM ai_practice_conversations
         WHERE student_id=$1 AND created_at>=$2::timestamptz`,
        [studentId, sinceIso],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async insertConversation(
    sql: SqlClient,
    data: {
      id: string;
      enrollment_id: string;
      student_id: string;
      scenario_kind: ConversationScenarioKind;
      topic_title: string;
      persona_name: string;
      difficulty_band: DifficultyBand;
      cefr_speed?: ConversationCefrSpeed | null | undefined;
      role_description?: string | null | undefined;
      target_phrases: readonly string[];
      provider_name: AiProviderName;
      model_name: string;
      created_at: Date;
    },
  ): Promise<ConversationRow> {
    const row = (
      await sql.query<ConversationRow>(
        `INSERT INTO ai_practice_conversations (
           id,enrollment_id,student_id,scenario_kind,topic_title,persona_name,
           difficulty_band,cefr_speed,role_description,target_phrases,status,turn_count,summary_payload,
           provider_name,model_name,version,created_at,completed_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$12,$13,$8,'active',0,NULL,$9,$10,1,$11,NULL)
         RETURNING ${CONVERSATION_COLUMNS}`,
        [
          data.id,
          data.enrollment_id,
          data.student_id,
          data.scenario_kind,
          data.topic_title,
          data.persona_name,
          data.difficulty_band,
          [...data.target_phrases],
          data.provider_name,
          data.model_name,
          data.created_at,
          data.cefr_speed ?? null,
          data.role_description ?? null,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to insert ai_practice_conversation');
    return row;
  }

  async insertTurn(
    sql: SqlClient,
    data: {
      id: string;
      conversation_id: string;
      turn_number: number;
      speaker: ConversationSpeaker;
      content_text: string;
      input_modality: ConversationInputModality | null;
      micro_correction: MicroCorrectionPayload | null;
      vietnamese_hint: string | null;
      suggested_replies: readonly string[];
      created_at: Date;
    },
  ): Promise<ConversationTurnRow> {
    const row = (
      await sql.query<ConversationTurnRow>(
        `INSERT INTO ai_practice_conversation_turns (
           id,conversation_id,turn_number,speaker,content_text,input_modality,
           micro_correction,vietnamese_hint,suggested_replies,created_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING ${TURN_COLUMNS}`,
        [
          data.id,
          data.conversation_id,
          data.turn_number,
          data.speaker,
          data.content_text,
          data.input_modality,
          data.micro_correction ? JSON.stringify(data.micro_correction) : null,
          data.vietnamese_hint,
          [...data.suggested_replies],
          data.created_at,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to insert ai_practice_conversation_turn');
    return row;
  }

  async updateTurnCount(
    sql: SqlClient,
    conversationId: string,
    turnCount: number,
  ): Promise<ConversationRow | null> {
    return (
      (
        await sql.query<ConversationRow>(
          `UPDATE ai_practice_conversations
           SET turn_count=$2, version=version+1
           WHERE id=$1 AND status='active'
           RETURNING ${CONVERSATION_COLUMNS}`,
          [conversationId, turnCount],
        )
      ).rows[0] ?? null
    );
  }

  async finishConversation(
    sql: SqlClient,
    params: {
      id: string;
      status: 'completed' | 'abandoned';
      summary_payload: ConversationSummaryPayload | null;
      completed_at: Date;
    },
  ): Promise<ConversationRow | null> {
    return (
      (
        await sql.query<ConversationRow>(
          `UPDATE ai_practice_conversations
           SET status=$2,
               summary_payload=$3,
               completed_at=$4,
               version=version+1
           WHERE id=$1 AND status='active'
           RETURNING ${CONVERSATION_COLUMNS}`,
          [
            params.id,
            params.status,
            params.summary_payload ? JSON.stringify(params.summary_payload) : null,
            params.completed_at,
          ],
        )
      ).rows[0] ?? null
    );
  }

  async markSharedWithTeacher(
    sql: SqlClient,
    conversationId: string,
    sharedAt: Date,
  ): Promise<ConversationRow | null> {
    return (
      (
        await sql.query<ConversationRow>(
          `UPDATE ai_practice_conversations
           SET shared_with_teacher_at = COALESCE(shared_with_teacher_at, $2),
               version = version + 1
           WHERE id = $1
           RETURNING ${CONVERSATION_COLUMNS}`,
          [conversationId, sharedAt],
        )
      ).rows[0] ?? null
    );
  }

  async findById(
    sql: SqlClient,
    conversationId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<ConversationRow | null> {
    const suffix = lockMode === 'update' ? ' FOR UPDATE' : lockMode === 'share' ? ' FOR SHARE' : '';
    return (
      (
        await sql.query<ConversationRow>(
          `SELECT ${CONVERSATION_COLUMNS} FROM ai_practice_conversations WHERE id=$1${suffix}`,
          [conversationId],
        )
      ).rows[0] ?? null
    );
  }

  async listTurns(
    sql: SqlClient,
    conversationIds: readonly string[],
  ): Promise<Map<string, ConversationTurnRow[]>> {
    const map = new Map<string, ConversationTurnRow[]>();
    if (conversationIds.length === 0) return map;
    const rows = (
      await sql.query<ConversationTurnRow>(
        `SELECT ${TURN_COLUMNS}
         FROM ai_practice_conversation_turns
         WHERE conversation_id=ANY($1::uuid[])
         ORDER BY turn_number ASC`,
        [[...conversationIds]],
      )
    ).rows;
    for (const row of rows) {
      const arr = map.get(row.conversation_id) ?? [];
      arr.push(row);
      map.set(row.conversation_id, arr);
    }
    return map;
  }

  async findTurnById(
    sql: SqlClient,
    conversationId: string,
    turnId: string,
  ): Promise<ConversationTurnRow | null> {
    return (
      (
        await sql.query<ConversationTurnRow>(
          `SELECT ${TURN_COLUMNS}
           FROM ai_practice_conversation_turns
           WHERE id=$1 AND conversation_id=$2`,
          [turnId, conversationId],
        )
      ).rows[0] ?? null
    );
  }

  async listForStudent(
    sql: SqlClient,
    params: {
      studentId: string;
      enrollmentId: string;
      status?: ConversationStatus | undefined;
      cursor?: { created_at: string; id: string } | null;
      limit: number;
    },
  ): Promise<ConversationRow[]> {
    const values: unknown[] = [params.studentId, params.enrollmentId];
    let idx = 3;
    const where: string[] = ['student_id=$1', 'enrollment_id=$2'];
    if (params.status) {
      where.push(`status=$${idx}`);
      values.push(params.status);
      idx += 1;
    }
    if (params.cursor) {
      where.push(`(created_at, id) < ($${idx}::timestamptz, $${idx + 1}::uuid)`);
      values.push(params.cursor.created_at, params.cursor.id);
      idx += 2;
    }
    values.push(params.limit + 1);
    return (
      await sql.query<ConversationRow>(
        `SELECT ${CONVERSATION_COLUMNS}
         FROM ai_practice_conversations
         WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id DESC
         LIMIT $${idx}`,
        values,
      )
    ).rows;
  }
}
