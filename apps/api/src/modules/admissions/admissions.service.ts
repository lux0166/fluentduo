import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor, Role } from '../../shared/authorization/actor';
import { requireAnyPermission, requirePermission } from '../../shared/authorization/actor';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { createRoleProfiles } from '../academics/academics.public';
import { inviteFirstConversation } from '../first-conversation/first-conversation.service';
import { deliverAdminNotification } from '../notifications/notifications.public';
import { PasswordHasher } from '../identity/application/password-hasher';
import { UserRepository } from '../identity/infrastructure/user.repository';
import type {
  Admission,
  AdmissionInput,
  AdmissionQuery,
  DecisionInput,
} from './admissions.schemas';

const columns = `id,kind,display_name,email,motivation,availability,specialties,experience_years,
  profile_url,status,review_note,user_id,version,
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
  to_char(reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS reviewed_at`;
function serialize(row: Admission): Admission {
  return {
    ...row,
    created_at: new Date(row.created_at).toISOString(),
    reviewed_at: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
  };
}
@Injectable()
export class AdmissionsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(PasswordHasher) private readonly passwords: PasswordHasher,
    @Inject(UserRepository) private readonly users: UserRepository,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  async submit(input: AdmissionInput, key: string) {
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    try {
      return await this.db.transaction(async (tx) => {
        const existing = (
          await tx.query<{ id: string; status: Admission['status']; request_hash: string }>(
            'SELECT id,status,request_hash FROM admission_requests WHERE request_key=$1 FOR UPDATE',
            [key],
          )
        ).rows[0];
        if (existing) {
          if (existing.request_hash !== hash) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED');
          return { receipt_code: existing.id, status: existing.status };
        }
        const inserted = await tx.query(
          `INSERT INTO admission_requests
          (id,kind,display_name,email,motivation,availability,specialties,experience_years,profile_url,request_key,request_hash)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(request_key) DO NOTHING`,
          [
            randomUUID(),
            input.kind,
            input.display_name,
            input.email,
            input.motivation,
            input.availability,
            input.kind === 'tutor' ? input.specialties : null,
            input.kind === 'tutor' ? input.experience_years : null,
            input.kind === 'tutor' ? (input.profile_url ?? null) : null,
            key,
            hash,
          ],
        );
        const row = required(
          (
            await tx.query<{ id: string; status: Admission['status']; request_hash: string }>(
              'SELECT id,status,request_hash FROM admission_requests WHERE request_key=$1 FOR UPDATE',
              [key],
            )
          ).rows[0],
        );
        if (row.request_hash !== hash) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED');
        if (inserted.rowCount === 1) {
          await deliverAdminNotification(tx, {
            dedupePrefix: `admission:${row.id}:submitted`,
            title:
              input.kind === 'tutor' ? 'Hồ sơ đăng ký giáo viên mới' : 'Hồ sơ đăng ký học viên mới',
            body: 'Có hồ sơ đăng ký mới vừa được gửi. Hãy kiểm tra và xử lý trong mục Hồ sơ đăng ký.',
            now: new Date(),
          });
        }
        return { receipt_code: row.id, status: row.status };
      });
    } catch (error) {
      const pgError = error as { code?: string; constraint?: string } | null;
      if (pgError?.code === '23505') {
        const replay = (
          await this.db.query<{ id: string; status: Admission['status']; request_hash: string }>(
            'SELECT id,status,request_hash FROM admission_requests WHERE request_key=$1',
            [key],
          )
        ).rows[0];
        if (replay) {
          if (replay.request_hash !== hash) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED');
          return { receipt_code: replay.id, status: replay.status };
        }
        if (pgError.constraint === 'admission_requests_active_email_idx') {
          throw new AppError(409, 'ADMISSION_ALREADY_PENDING');
        }
      }
      throw error;
    }
  }

  async list(actor: Actor, query: AdmissionQuery) {
    requireAnyPermission(actor, 'admissions.view', 'admissions.manage');
    const scope = `admissions:${query.kind ?? ''}:${query.status ?? ''}:${query.q ?? ''}`;
    const cursor = this.pagination.read(query.cursor, scope);
    const pattern = query.q ? `%${query.q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const result = await this.db.query<Admission>(
      `SELECT ${columns} FROM admission_requests
      WHERE ($1::text IS NULL OR kind=$1) AND ($2::text IS NULL OR status=$2)
      AND ($3::timestamptz IS NULL OR (created_at,id)<($3::timestamptz,$4::uuid))
      AND ($6::text IS NULL OR display_name ILIKE $6 ESCAPE '\\' OR email ILIKE $6 ESCAPE '\\')
      ORDER BY created_at DESC,id DESC LIMIT $5`,
      [
        query.kind ?? null,
        query.status ?? null,
        cursor?.created_at ?? null,
        cursor?.id ?? null,
        query.limit + 1,
        pattern,
      ],
    );
    const page = this.pagination.page(result.rows, query.limit, scope);
    return { ...page, items: page.items.map(serialize) };
  }

  async decide(actor: Actor, admissionId: string, input: DecisionInput) {
    requirePermission(actor, 'admissions.manage');
    const precheck = required(
      (
        await this.db.query<{ status: Admission['status']; version: number }>(
          'SELECT status,version FROM admission_requests WHERE id=$1',
          [admissionId],
        )
      ).rows[0],
    );
    checkVersion(precheck.version, input.version);
    if (precheck.status === 'accepted' || precheck.status === 'rejected')
      throw new AppError(409, 'ADMISSION_CLOSED');
    const hash =
      input.status === 'accepted' ? await this.passwords.hash(input.temporary_password) : null;
    try {
      return await this.db.transaction(async (tx) => {
        const current = required(
          (
            await tx.query<Admission>(
              `SELECT ${columns} FROM admission_requests WHERE id=$1 FOR UPDATE`,
              [admissionId],
            )
          ).rows[0],
        );
        checkVersion(current.version, input.version);
        if (current.status === 'accepted' || current.status === 'rejected')
          throw new AppError(409, 'ADMISSION_CLOSED');
        let userId: string | null = null;
        if (hash) {
          userId = randomUUID();
          const roles: Role[] = [current.kind === 'tutor' ? 'teacher' : 'student'];
          await this.users.create(tx, userId, current.email, current.display_name, hash, roles);
          await createRoleProfiles(tx, userId, roles);
          if (current.kind === 'tutor')
            await tx.query('UPDATE teacher_profiles SET bio=$2 WHERE user_id=$1', [
              userId,
              current.specialties,
            ]);
          else
            await tx.query(
              'UPDATE student_profiles SET contact=$2,target_description=$3 WHERE user_id=$1',
              [userId, current.email, current.motivation],
            );
        }
        const updated = required(
          (
            await tx.query<Admission>(
              `UPDATE admission_requests
          SET status=$2,review_note=$3,user_id=$4,reviewed_by=$5,reviewed_at=CURRENT_TIMESTAMP,version=version+1
          WHERE id=$1 RETURNING ${columns}`,
              [admissionId, input.status, input.note, userId, actor.id],
            )
          ).rows[0],
        );
        if (userId && current.kind === 'student' && this.config.env.FIRST_CONVERSATION_ENABLED) {
          await inviteFirstConversation(tx, userId, current.id);
        }
        await appendAudit(tx, actor, 'admission_reviewed', 'admission', admissionId, {
          status: input.status,
          kind: current.kind,
        });
        if (userId)
          await appendAudit(tx, actor, 'user_created', 'user', userId, {
            roles: current.kind === 'tutor' ? 'teacher' : 'student',
          });
        return serialize(updated);
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        Reflect.get(error, 'code') === '23505' &&
        Reflect.get(error, 'constraint') === 'users_email_key'
      )
        throw new AppError(409, 'EMAIL_EXISTS');
      throw error;
    }
  }
}
