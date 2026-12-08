import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { AiProviderName } from '../ai.dto';
import type { CoachRouteContext } from '../ai-practice.dto';
import type { CoachActionCardPayload } from '../domain/coach-policy';
import type { CoachEntityType, CoachToolCall, CoachToolResult } from '../domain/coach-tools.policy';

export interface CoachThreadRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  title: string;
  route_context: CoachRouteContext;
  entity_type: CoachEntityType | null;
  entity_id: string | null;
  message_count: number;
  last_message_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface CoachMessageRow {
  id: string;
  thread_id: string;
  role: 'user' | 'assistant';
  content: string;
  thought_summary: string | null;
  action_card: CoachActionCardPayload | null;
  tool_calls: CoachToolCall[] | null;
  tool_results: CoachToolResult[] | null;
  provider_name: AiProviderName | null;
  model_name: string | null;
  created_at: Date;
}

@Injectable()
export class AiCoachRepository {
  async listThreads(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    limit = 20,
  ): Promise<CoachThreadRow[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
    return (
      await sql.query<CoachThreadRow>(
        `SELECT id, enrollment_id, student_id, title, route_context, entity_type, entity_id,
                message_count, last_message_at, created_at, updated_at
         FROM ai_coach_threads
         WHERE enrollment_id = $1 AND student_id = $2
         ORDER BY last_message_at DESC, id DESC
         LIMIT $3`,
        [enrollmentId, studentId, safeLimit],
      )
    ).rows;
  }

  async findThreadOwned(
    sql: SqlClient,
    threadId: string,
    studentId: string,
  ): Promise<CoachThreadRow | null> {
    const row = (
      await sql.query<CoachThreadRow>(
        `SELECT id, enrollment_id, student_id, title, route_context, entity_type, entity_id,
                message_count, last_message_at, created_at, updated_at
         FROM ai_coach_threads
         WHERE id = $1 AND student_id = $2
         LIMIT 1`,
        [threadId, studentId],
      )
    ).rows[0];
    return row ?? null;
  }

  async createThread(
    sql: SqlClient,
    input: {
      id?: string;
      enrollment_id: string;
      student_id: string;
      title?: string;
      route_context: CoachRouteContext;
      entity_type?: CoachEntityType | null;
      entity_id?: string | null;
      now: Date;
    },
  ): Promise<CoachThreadRow> {
    const threadId = input.id ?? randomUUID();
    const title = (input.title ?? '').trim().slice(0, 120) || 'Hội thoại với Alex';
    const row = (
      await sql.query<CoachThreadRow>(
        `INSERT INTO ai_coach_threads (
           id, enrollment_id, student_id, title, route_context, entity_type, entity_id,
           message_count, last_message_at, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,$8,$8)
         RETURNING id, enrollment_id, student_id, title, route_context, entity_type, entity_id,
                   message_count, last_message_at, created_at, updated_at`,
        [
          threadId,
          input.enrollment_id,
          input.student_id,
          title,
          input.route_context,
          input.entity_type ?? null,
          input.entity_id ?? null,
          input.now,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to create coach thread');
    return row;
  }

  async deleteThreadOwned(sql: SqlClient, threadId: string, studentId: string): Promise<boolean> {
    const res = await sql.query('DELETE FROM ai_coach_threads WHERE id = $1 AND student_id = $2', [
      threadId,
      studentId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async listMessages(sql: SqlClient, threadId: string, limit = 50): Promise<CoachMessageRow[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    return (
      await sql.query<CoachMessageRow>(
        `SELECT id, thread_id, role, content, thought_summary, action_card,
                tool_calls, tool_results, provider_name, model_name, created_at
         FROM ai_coach_messages
         WHERE thread_id = $1
         ORDER BY created_at ASC, id ASC
         LIMIT $2`,
        [threadId, safeLimit],
      )
    ).rows;
  }

  async listRecentHistory(
    sql: SqlClient,
    threadId: string,
    maxTurns = 8,
  ): Promise<CoachMessageRow[]> {
    const maxMessages = Math.max(2, Math.min(32, maxTurns * 2));
    const rows = (
      await sql.query<CoachMessageRow>(
        `SELECT id, thread_id, role, content, thought_summary, action_card,
                tool_calls, tool_results, provider_name, model_name, created_at
         FROM (
           SELECT id, thread_id, role, content, thought_summary, action_card,
                  tool_calls, tool_results, provider_name, model_name, created_at
           FROM ai_coach_messages
           WHERE thread_id = $1
           ORDER BY created_at DESC, id DESC
           LIMIT $2
         ) recent
         ORDER BY recent.created_at ASC, recent.id ASC`,
        [threadId, maxMessages],
      )
    ).rows;
    return rows;
  }

  async insertMessage(
    sql: SqlClient,
    input: {
      id?: string;
      thread_id: string;
      role: 'user' | 'assistant';
      content: string;
      thought_summary?: string | null;
      action_card?: CoachActionCardPayload | null;
      tool_calls?: readonly CoachToolCall[] | null;
      tool_results?: readonly CoachToolResult[] | null;
      provider_name?: AiProviderName | null;
      model_name?: string | null;
      now: Date;
    },
  ): Promise<CoachMessageRow> {
    const messageId = input.id ?? randomUUID();
    const row = (
      await sql.query<CoachMessageRow>(
        `INSERT INTO ai_coach_messages (
           id, thread_id, role, content, thought_summary, action_card,
           tool_calls, tool_results, provider_name, model_name, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11)
         RETURNING id, thread_id, role, content, thought_summary, action_card,
                   tool_calls, tool_results, provider_name, model_name, created_at`,
        [
          messageId,
          input.thread_id,
          input.role,
          input.content,
          input.thought_summary ?? null,
          input.action_card ? JSON.stringify(input.action_card) : null,
          input.tool_calls ? JSON.stringify(input.tool_calls) : null,
          input.tool_results ? JSON.stringify(input.tool_results) : null,
          input.provider_name ?? null,
          input.model_name ?? null,
          input.now,
        ],
      )
    ).rows[0];

    const autoTitle =
      input.role === 'user' ? input.content.replace(/\s+/g, ' ').trim().slice(0, 72) : null;

    await sql.query(
      `UPDATE ai_coach_threads
       SET message_count = message_count + 1,
           last_message_at = $2,
           updated_at = $2,
           title = CASE
             WHEN $3::text IS NOT NULL AND (title = 'Hội thoại với Alex' OR message_count = 0)
             THEN $3
             ELSE title
           END
       WHERE id = $1`,
      [input.thread_id, input.now, autoTitle],
    );

    if (!row) throw new Error('Failed to insert coach message');
    return row;
  }
}
