import { createHash, createHmac, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor, Role } from '../../shared/authorization/actor';
import { requireAnyPermission, requirePermission } from '../../shared/authorization/actor';
import { AppConfig } from '../../shared/config/app-config';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { createRoleProfiles } from '../academics/academics.public';
import { inviteFirstConversation } from '../first-conversation/first-conversation.service';
import { deliverAdminNotification } from '../notifications/notifications.public';
import { PasswordHasher } from '../identity/application/password-hasher';
import { UserRepository } from '../identity/infrastructure/user.repository';
import { sameToken } from '../identity/domain/session-tokens';
import { deliverSignupEmail } from './signup-email';
import type {
  Admission,
  AdmissionInput,
  AdmissionQuery,
  DecisionInput,
} from './admissions.schemas';

const columns = `id,kind,display_name,email,motivation,availability,specialties,experience_years,
  profile_url,status,review_note,user_id,version,(applicant_password_hash IS NOT NULL) AS has_applicant_password,
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
  to_char(reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS reviewed_at`;
function serialize(row: Admission): Admission {
  return {
    ...row,
    created_at: new Date(row.created_at).toISOString(),
    reviewed_at: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
  };
}
const VERIFICATION_MS = 60 * 60 * 1000;
const submissionColumns =
  'id,status,email,request_hash,applicant_password_hash,email_verification_expires_at';
type Submission = Pick<Admission, 'id' | 'status' | 'email'> & {
  request_hash: string;
  applicant_password_hash: string | null;
  email_verification_expires_at: Date | null;
};
type Activation = Submission &
  Pick<
    Admission,
    'kind' | 'display_name' | 'motivation' | 'specialties' | 'experience_years' | 'profile_url'
  >;

function isExistingUserEmail(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    Reflect.get(error, 'code') === '23505' &&
    Reflect.get(error, 'constraint') === 'users_email_key'
  );
}

@Injectable()
export class AdmissionsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(PasswordHasher) private readonly passwords: PasswordHasher,
    @Inject(UserRepository) private readonly users: UserRepository,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock = new Clock(),
  ) {}

  private async findSubmission(key: string) {
    const result = await this.db.query<Submission>(
      `SELECT ${submissionColumns} FROM admission_requests WHERE request_key=$1`,
      [key],
    );
    return result.rows[0];
  }

  private async replay(row: Submission, hash: string, password: string | undefined) {
    if (row.request_hash !== hash) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED');
    if (row.status === 'pending' || row.status === 'needs_information') {
      const saved = row.applicant_password_hash;
      if (
        saved
          ? !password || !(await this.passwords.verify(saved, password))
          : password !== undefined
      )
        throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED');
    }
    return this.completeSubmission(row);
  }

  private verificationToken(row: Pick<Submission, 'id' | 'email'>, expires: Date) {
    const signature = createHmac('sha256', this.config.env.CSRF_SECRET)
      .update(`signup-email:${row.id}:${expires.getTime()}:${row.email}`)
      .digest('hex');
    return `${row.id}.${signature}`;
  }

  private async sendVerification(row: Submission, expires: Date, deliveryKey: string) {
    await deliverSignupEmail(this.config.env, {
      admissionId: row.id,
      to: row.email,
      token: this.verificationToken(row, expires),
      deliveryKey,
    });
  }

  private async completeSubmission(row: Submission) {
    const expires = row.email_verification_expires_at;
    if (expires) {
      if (expires <= this.clock.now()) throw new AppError(422, 'SIGNUP_VERIFICATION_EXPIRED');
      await this.assertEmailAvailable(row.email);
      await this.sendVerification(row, expires, 'initial-' + expires.getTime());
    }
    return { receipt_code: row.id, status: row.status };
  }

  async assertEmailAvailable(email: string): Promise<void> {
    if (await this.users.existsByEmail(email)) throw new AppError(409, 'EMAIL_EXISTS');
  }

  async submit(input: AdmissionInput, key: string) {
    const { password, ...details } =
      input.kind === 'student' ? input : { ...input, password: undefined };
    // Credentials only belong in the password hash, including on idempotent retries.
    const hash = createHash('sha256').update(JSON.stringify(details)).digest('hex');
    const existing = await this.findSubmission(key);
    if (existing) return this.replay(existing, hash, password);
    if (password) await this.assertEmailAvailable(input.email);
    if (password && this.config.env.SIGNUP_EMAIL_TRANSPORT === 'disabled')
      throw new AppError(503, 'SIGNUP_EMAIL_UNAVAILABLE');
    const applicantHash = password ? await this.passwords.hash(password) : null;
    const now = this.clock.now();
    const expires = applicantHash ? new Date(now.getTime() + VERIFICATION_MS) : null;
    let row: Submission;
    try {
      row = await this.db.transaction(async (tx) => {
        if (expires) {
          await tx.query(
            `UPDATE admission_requests
             SET status='rejected',review_note='Đăng ký mới thay thế hồ sơ hết hạn xác minh.',reviewed_at=$2,
                 applicant_password_hash=NULL,email_verification_expires_at=NULL,version=version+1
             WHERE email=$1 AND email_verification_expires_at <= $2 AND request_key<>$3`,
            [input.email, now, key],
          );
        }
        const inserted = await tx.query<Submission>(
          `INSERT INTO admission_requests
          (id,kind,display_name,email,motivation,availability,specialties,experience_years,profile_url,request_key,request_hash,applicant_password_hash,email_verification_expires_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
          RETURNING ${submissionColumns}`,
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
            applicantHash,
            expires,
          ],
        );
        const row = required(inserted.rows[0]);
        if (!expires)
          await deliverAdminNotification(tx, {
            dedupePrefix: `admission:${row.id}:submitted`,
            title:
              input.kind === 'tutor' ? 'Hồ sơ đăng ký giáo viên mới' : 'Hồ sơ đăng ký học viên mới',
            body: 'Có hồ sơ đăng ký mới vừa được gửi. Hãy kiểm tra và xử lý trong mục Hồ sơ đăng ký.',
            now,
          });
        return row;
      });
    } catch (error) {
      const pgError = error as { code?: string; constraint?: string } | null;
      if (pgError?.code === '23505') {
        const replay = await this.findSubmission(key);
        if (replay) return this.replay(replay, hash, password);
        if (pgError.constraint === 'admission_requests_active_email_idx') {
          throw new AppError(409, 'ADMISSION_ALREADY_PENDING');
        }
      }
      throw error;
    }
    return this.completeSubmission(row);
  }

  async resendVerification(email: string, password: string) {
    const row = (
      await this.db.query<Submission>(
        `SELECT ${submissionColumns} FROM admission_requests WHERE email=$1 AND email_verification_expires_at IS NOT NULL`,
        [email],
      )
    ).rows[0];
    const matched = await this.passwords.verify(
      row?.applicant_password_hash ?? undefined,
      password,
    );
    if (!row || !matched || !row.email_verification_expires_at) return;
    if (await this.users.existsByEmail(email)) return;
    const now = this.clock.now();
    const expires = row.email_verification_expires_at;
    const refreshed =
      expires > now
        ? expires
        : (
            await this.db.query<{ email_verification_expires_at: Date }>(
              `UPDATE admission_requests
       SET email_verification_expires_at=CASE WHEN email_verification_expires_at <= $3
                                              THEN $2 ELSE email_verification_expires_at END
       WHERE id=$1 AND email_verification_expires_at IS NOT NULL
       RETURNING email_verification_expires_at`,
              [row.id, new Date(now.getTime() + VERIFICATION_MS), now],
            )
          ).rows[0]?.email_verification_expires_at;
    if (refreshed) await this.sendVerification(row, refreshed, randomUUID());
  }

  async verifyEmail(token: string, password: string) {
    const admissionId = token.slice(0, 36);
    const row = (
      await this.db.query<Submission>(
        `SELECT ${submissionColumns} FROM admission_requests WHERE id=$1`,
        [admissionId],
      )
    ).rows[0];
    const expires = row?.email_verification_expires_at;
    if (!row || !expires || !sameToken(this.verificationToken(row, expires), token))
      throw new AppError(422, 'SIGNUP_VERIFICATION_INVALID');
    if (expires <= this.clock.now()) throw new AppError(422, 'SIGNUP_VERIFICATION_EXPIRED');
    const hash = row.applicant_password_hash;
    if (!hash || !(await this.passwords.verify(hash, password)))
      throw new AppError(422, 'SIGNUP_VERIFICATION_PASSWORD_INVALID');

    try {
      return await this.db.transaction(async (tx) => {
        const current = (
          await tx.query<Activation>(
            `SELECT ${submissionColumns},kind,display_name,motivation,specialties FROM admission_requests WHERE id=$1 FOR UPDATE`,
            [admissionId],
          )
        ).rows[0];
        const now = this.clock.now();
        if (
          !current ||
          current.email_verification_expires_at?.getTime() !== expires.getTime() ||
          current.applicant_password_hash !== hash
        )
          throw new AppError(422, 'SIGNUP_VERIFICATION_INVALID');
        if (expires <= now) throw new AppError(422, 'SIGNUP_VERIFICATION_EXPIRED');
        const userId = await this.createAccount(tx, current, hash, false);
        await tx.query(
          `UPDATE admission_requests
           SET status='accepted',review_note='Email đã xác minh tự động.',reviewed_at=$3,user_id=$2,version=version+1,
               applicant_password_hash=NULL,email_verification_expires_at=NULL
           WHERE id=$1`,
          [current.id, userId, now],
        );
        if (this.config.env.FIRST_CONVERSATION_ENABLED)
          await inviteFirstConversation(tx, userId, current.id);
        await appendAudit(tx, null, 'admission_email_verified', 'admission', current.id);
        await appendAudit(tx, null, 'user_created', 'user', userId, { roles: 'student' });
        return { email: current.email };
      });
    } catch (error) {
      if (isExistingUserEmail(error)) throw new AppError(409, 'EMAIL_EXISTS');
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
      WHERE email_verification_expires_at IS NULL
      AND ($1::text IS NULL OR kind=$1) AND ($2::text IS NULL OR status=$2)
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

  private async createAccount(
    tx: SqlClient,
    application: Pick<
      Admission,
      | 'kind'
      | 'email'
      | 'display_name'
      | 'motivation'
      | 'specialties'
      | 'experience_years'
      | 'profile_url'
    >,
    hash: string,
    mustChangePassword: boolean,
  ) {
    const userId = randomUUID();
    const roles: Role[] = [application.kind === 'tutor' ? 'teacher' : 'student'];
    await this.users.create(tx, userId, application.email, application.display_name, hash, roles, {
      mustChangePassword,
    });
    await createRoleProfiles(tx, userId, roles);
    if (application.kind === 'tutor') {
      await tx.query(
        'UPDATE teacher_profiles SET bio=$2,specialties=$3,experience_years=$4,profile_url=$5 WHERE user_id=$1',
        [
          userId,
          application.specialties ?? '',
          application.specialties ?? '',
          application.experience_years ?? 0,
          application.profile_url ?? null,
        ],
      );
    } else {
      await tx.query(
        'UPDATE student_profiles SET contact=$2,target_description=$3 WHERE user_id=$1',
        [userId, application.email, application.motivation],
      );
    }
    return userId;
  }

  async decide(actor: Actor, admissionId: string, input: DecisionInput) {
    requirePermission(actor, 'admissions.manage');
    const precheck = required(
      (
        await this.db.query<
          Pick<Admission, 'status' | 'version' | 'has_applicant_password'> &
            Pick<Submission, 'email_verification_expires_at'>
        >(
          'SELECT status,version,(applicant_password_hash IS NOT NULL) AS has_applicant_password,email_verification_expires_at FROM admission_requests WHERE id=$1',
          [admissionId],
        )
      ).rows[0],
    );
    checkVersion(precheck.version, input.version);
    if (precheck.email_verification_expires_at)
      throw new AppError(409, 'SIGNUP_EMAIL_VERIFICATION_PENDING');
    if (precheck.status === 'accepted' || precheck.status === 'rejected')
      throw new AppError(409, 'ADMISSION_CLOSED');
    let temporaryHash: string | undefined;
    if (input.status === 'accepted') {
      if (precheck.has_applicant_password) {
        if (!('email_verified' in input))
          throw new AppError(422, 'ADMISSION_EMAIL_VERIFICATION_REQUIRED');
      } else {
        if (!('temporary_password' in input))
          throw new AppError(422, 'ADMISSION_TEMP_PASSWORD_REQUIRED');
        temporaryHash = await this.passwords.hash(input.temporary_password);
      }
    }
    try {
      return await this.db.transaction(async (tx) => {
        const current = required(
          (
            await tx.query<Admission & { applicant_password_hash: string | null }>(
              `SELECT ${columns},applicant_password_hash FROM admission_requests WHERE id=$1 FOR UPDATE`,
              [admissionId],
            )
          ).rows[0],
        );
        checkVersion(current.version, input.version);
        if (current.status === 'accepted' || current.status === 'rejected')
          throw new AppError(409, 'ADMISSION_CLOSED');
        let userId: string | null = null;
        if (input.status === 'accepted') {
          const hash = current.applicant_password_hash ?? temporaryHash;
          if (!hash) throw new AppError(422, 'ADMISSION_TEMP_PASSWORD_REQUIRED');
          userId = await this.createAccount(tx, current, hash, !current.has_applicant_password);
        }
        const updated = required(
          (
            await tx.query<Admission>(
              `UPDATE admission_requests
          SET status=$2,review_note=$3,user_id=$4,reviewed_by=$5,reviewed_at=CURRENT_TIMESTAMP,version=version+1,
              applicant_password_hash=CASE WHEN $2 IN ('accepted','rejected') THEN NULL ELSE applicant_password_hash END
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
          ...(userId && current.has_applicant_password && { email_verified: true }),
        });
        if (userId)
          await appendAudit(tx, actor, 'user_created', 'user', userId, {
            roles: current.kind === 'tutor' ? 'teacher' : 'student',
          });
        return serialize(updated);
      });
    } catch (error) {
      if (isExistingUserEmail(error)) throw new AppError(409, 'EMAIL_EXISTS');
      throw error;
    }
  }
}
