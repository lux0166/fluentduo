import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { ContentInput, ContentQuery } from './content.contract';
export interface LearningContent extends ContentInput {
  id: string;
  author_id: string;
  status: 'draft' | 'published' | 'retired';
  version: number;
  created_at: string;
}
const CONTENT_COLUMNS = `id,author_id,competency_code,title,prompt,options,correct_index,explanation,support_level,estimated_minutes,status,version,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
@Injectable()
export class ContentRepository {
  async find(sql: SqlClient, id: string, lock = false) {
    return (
      await sql.query<LearningContent>(
        `SELECT ${CONTENT_COLUMNS} FROM learning_content WHERE id=$1${lock ? ' FOR UPDATE' : ''}`,
        [id],
      )
    ).rows[0];
  }
  async competencyExists(sql: SqlClient, code: string) {
    return (
      (await sql.query('SELECT code FROM learning_competencies WHERE code=$1', [code])).rowCount ===
      1
    );
  }
  async create(sql: SqlClient, actorId: string, input: ContentInput, now: Date) {
    const id = randomUUID();
    await sql.query(
      `INSERT INTO learning_content(id,author_id,competency_code,title,prompt,options,correct_index,explanation,support_level,estimated_minutes,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        id,
        actorId,
        input.competency_code,
        input.title,
        input.prompt,
        JSON.stringify(input.options),
        input.correct_index,
        input.explanation,
        input.support_level,
        input.estimated_minutes,
        now,
      ],
    );
    return this.find(sql, id);
  }
  async edit(sql: SqlClient, id: string, input: ContentInput) {
    await sql.query(
      `UPDATE learning_content SET competency_code=$2,title=$3,prompt=$4,options=$5,correct_index=$6,explanation=$7,support_level=$8,estimated_minutes=$9,version=version+1 WHERE id=$1`,
      [
        id,
        input.competency_code,
        input.title,
        input.prompt,
        JSON.stringify(input.options),
        input.correct_index,
        input.explanation,
        input.support_level,
        input.estimated_minutes,
      ],
    );
    return this.find(sql, id);
  }
  async state(sql: SqlClient, id: string, status: 'published' | 'retired') {
    await sql.query('UPDATE learning_content SET status=$2,version=version+1 WHERE id=$1', [
      id,
      status,
    ]);
    return this.find(sql, id);
  }
  async list(
    sql: SqlClient,
    actorId: string,
    filters: Pick<ContentQuery, 'competency_code' | 'q' | 'status' | 'support_level'>,
    limit: number,
    cursor: { id: string; created_at: string } | null,
  ) {
    return (
      await sql.query<LearningContent>(
        `SELECT ${CONTENT_COLUMNS} FROM learning_content
      WHERE (author_id=$1 OR status='published') AND ($2::text IS NULL OR competency_code=$2)
      AND ($3::timestamptz IS NULL OR (created_at,id)<($3,$4::uuid))
      AND ($6::text IS NULL OR position(lower($6) in lower(title))>0)
      AND ($7::text IS NULL OR status=$7)
      AND ($8::text IS NULL OR support_level=$8)
      ORDER BY created_at DESC,id DESC LIMIT $5`,
        [
          actorId,
          filters.competency_code ?? null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          limit,
          filters.q ?? null,
          filters.status ?? null,
          filters.support_level ?? null,
        ],
      )
    ).rows;
  }
}
