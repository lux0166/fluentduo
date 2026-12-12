import { createHash, createHmac, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor, Role } from '../../shared/authorization/actor';
import { requireAnyPermission, requirePermission } from '../../shared/authorization/actor';
import { AppConfig } from '../../shared/config/app-config';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import type { ValidationIssue } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { createRoleProfiles } from '../academics/academics.public';
import { inviteFirstConversation } from '../first-conversation/first-conversation.service';
import { EmailOutboxService } from '../notifications/email-outbox.service';
import { enqueueEmailOutboxRow } from '../notifications/infrastructure/email-outbox.repository';
import { deliverAdminNotification } from '../notifications/notifications.public';
import { PasswordHasher } from '../identity/application/password-hasher';
import { UserRepository } from '../identity/infrastructure/user.repository';
import { hashToken, newToken, sameToken } from '../identity/domain/session-tokens';
import { deliverSignupEmail } from './signup-email';
import {
  DEFAULT_STUDENT_AVAILABILITY,
  DEFAULT_STUDENT_MOTIVATION,
  PLACEHOLDER_STUDENT_MOTIVATIONS,
} from './admissions.schemas';
import type {
  Admission,
  AdmissionInput,
  AdmissionQuery,
  DecisionInput,
  ResubmitInfo,
  ResubmitInput,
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
const RESUBMIT_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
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
type ResubmitRow = {
  id: string;
  kind: 'student' | 'tutor';
  display_name: string;
  review_note: string | null;
  motivation: string;
  availability: string;
  specialties: string | null;
  experience_years: number | null;
  profile_url: string | null;
  status: Admission['status'];
  resubmit_token_hash: string | null;
  resubmit_expires_at: Date | null;
};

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
    @Optional() @Inject(EmailOutboxService) private readonly outbox?: EmailOutboxService,
  ) {}

  private async enqueueDecisionEmail(
    tx: SqlClient,
    input: {
      userId: string | null;
      toEmail: string;
      templateKey: string;
      subject: string;
      payload: Record<string, unknown>;
      dedupeKey: string;
    },
  ): Promise<void> {
    if (this.outbox) {
      await this.outbox.enqueue(tx, {
        userId: input.userId,
        toEmail: input.toEmail,
        templateKey: input.templateKey,
        subject: input.subject,
        payload: input.payload,
        dedupeKey: input.dedupeKey,
        category: 'booking',
        bypassPrefs: true,
      });
      return;
    }
    await enqueueEmailOutboxRow(tx, {
      userId: input.userId,
      toEmail: input.toEmail,
      templateKey: input.templateKey,
      subject: input.subject,
      payload: input.payload,
      dedupeKey: input.dedupeKey,
      now: this.clock.now(),
    });
  }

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
            input.motivation ?? DEFAULT_STUDENT_MOTIVATION,
            input.availability ?? DEFAULT_STUDENT_AVAILABILITY,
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
            permissions: ['admissions.view', 'admissions.manage'],
            actionUrl: '/admin/dang-ky',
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

  async verifyEmail(token: string) {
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
    if (!hash) throw new AppError(422, 'SIGNUP_VERIFICATION_INVALID');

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
        return { email: current.email, userId };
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
    const [result, countsResult] = await Promise.all([
      this.db.query<Admission>(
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
      ),
      this.db.query<{ status: Admission['status']; count: number }>(
        `SELECT status, COUNT(*)::int AS count
         FROM admission_requests
         WHERE email_verification_expires_at IS NULL
           AND ($1::text IS NULL OR kind=$1)
           AND ($2::text IS NULL OR display_name ILIKE $2 ESCAPE '\\' OR email ILIKE $2 ESCAPE '\\')
         GROUP BY status`,
        [query.kind ?? null, pattern],
      ),
    ]);
    const countsByStatus: Record<Admission['status'], number> = {
      pending: 0,
      needs_information: 0,
      accepted: 0,
      rejected: 0,
    };
    for (const row of countsResult.rows) {
      if (Object.hasOwn(countsByStatus, row.status)) {
        countsByStatus[row.status] = Number(row.count) || 0;
      }
    }
    const page = this.pagination.page(result.rows, query.limit, scope);
    return { ...page, items: page.items.map(serialize), counts_by_status: countsByStatus };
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
      const targetDescription = PLACEHOLDER_STUDENT_MOTIVATIONS.includes(application.motivation)
        ? ''
        : application.motivation;
      await tx.query(
        'UPDATE student_profiles SET contact=$2,target_description=$3 WHERE user_id=$1',
        [userId, application.email, targetDescription],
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
        const now = this.clock.now();
        const rawResubmitToken = input.status === 'needs_information' ? newToken() : null;
        const resubmitTokenHash = rawResubmitToken ? hashToken(rawResubmitToken) : null;
        const resubmitExpiresAt = rawResubmitToken
          ? new Date(now.getTime() + RESUBMIT_TOKEN_TTL_MS)
          : null;
        const updated = required(
          (
            await tx.query<Admission>(
              `UPDATE admission_requests
          SET status=$2,review_note=$3,user_id=$4,reviewed_by=$5,reviewed_at=CURRENT_TIMESTAMP,version=version+1,
              applicant_password_hash=CASE WHEN $2 IN ('accepted','rejected') THEN NULL ELSE applicant_password_hash END,
              resubmit_token_hash=$6,resubmit_expires_at=$7
          WHERE id=$1 RETURNING ${columns}`,
              [
                admissionId,
                input.status,
                input.note,
                userId,
                actor.id,
                resubmitTokenHash,
                resubmitExpiresAt,
              ],
            )
          ).rows[0],
        );
        if (userId && current.kind === 'student' && this.config.env.FIRST_CONVERSATION_ENABLED) {
          await inviteFirstConversation(tx, userId, current.id);
        }
        if (input.status === 'accepted') {
          const loginUrl = new URL('/dang-nhap', this.config.env.APP_ORIGIN).href;
          const subject = 'Hồ sơ đăng ký FluentDuo đã được duyệt';
          const body = current.has_applicant_password
            ? `Hồ sơ của bạn đã được chấp nhận. Bạn có thể đăng nhập vào FluentDuo tại ${loginUrl} bằng email và mật khẩu đã đăng ký.`
            : `Hồ sơ của bạn đã được chấp nhận. Hãy đăng nhập tại ${loginUrl} bằng mật khẩu tạm được cấp và đổi mật khẩu ở lần đăng nhập đầu tiên.`;
          await this.enqueueDecisionEmail(tx, {
            userId,
            toEmail: updated.email,
            templateKey: 'admission.accepted',
            subject,
            payload: {
              title: subject,
              body,
              action_url: loginUrl,
              admission_id: updated.id,
              kind: updated.kind,
            },
            dedupeKey: `admission:${updated.id}:decision:v${updated.version}:accepted`,
          });
        } else if (input.status === 'rejected') {
          const subject = 'Kết quả xét duyệt hồ sơ FluentDuo';
          await this.enqueueDecisionEmail(tx, {
            userId: null,
            toEmail: updated.email,
            templateKey: 'admission.rejected',
            subject,
            payload: {
              title: subject,
              body: `Rất tiếc, hồ sơ đăng ký của bạn chưa được tiếp nhận. Lý do: ${input.note}`,
              reason: input.note,
              admission_id: updated.id,
              kind: updated.kind,
            },
            dedupeKey: `admission:${updated.id}:decision:v${updated.version}:rejected`,
          });
        } else if (rawResubmitToken && resubmitExpiresAt) {
          const resubmitUrl = new URL('/bo-sung-ho-so', this.config.env.APP_ORIGIN);
          resubmitUrl.hash = new URLSearchParams({ token: rawResubmitToken }).toString();
          const subject = 'Yêu cầu bổ sung thông tin hồ sơ FluentDuo';
          await this.enqueueDecisionEmail(tx, {
            userId: null,
            toEmail: updated.email,
            templateKey: 'admission.needs_information',
            subject,
            payload: {
              title: subject,
              body: `Hồ sơ đăng ký của bạn cần bổ sung thông tin: ${input.note}. Vui lòng hoàn tất trong vòng 7 ngày qua liên kết bên dưới.`,
              note: input.note,
              action_url: resubmitUrl.href,
              admission_id: updated.id,
              kind: updated.kind,
              expires_at: resubmitExpiresAt.toISOString(),
            },
            dedupeKey: `admission:${updated.id}:decision:v${updated.version}:needs_information`,
          });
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

  private assertValidResubmitRow(
    row: ResubmitRow | undefined,
    tokenHash: string,
    now: Date,
  ): ResubmitRow & { resubmit_token_hash: string; resubmit_expires_at: Date } {
    if (
      !row ||
      !row.resubmit_token_hash ||
      !sameToken(row.resubmit_token_hash, tokenHash) ||
      row.status !== 'needs_information' ||
      !row.resubmit_expires_at ||
      row.resubmit_expires_at <= now
    ) {
      throw new AppError(422, 'RESUBMIT_TOKEN_INVALID_OR_EXPIRED');
    }
    return {
      ...row,
      resubmit_token_hash: row.resubmit_token_hash,
      resubmit_expires_at: row.resubmit_expires_at,
    };
  }

  async getResubmission(rawToken: string): Promise<ResubmitInfo> {
    const tokenHash = hashToken(rawToken);
    const now = this.clock.now();
    const row = this.assertValidResubmitRow(
      (
        await this.db.query<ResubmitRow>(
          `SELECT id,kind,display_name,review_note,motivation,availability,specialties,
                  experience_years,profile_url,status,resubmit_token_hash,resubmit_expires_at
           FROM admission_requests
           WHERE resubmit_token_hash=$1`,
          [tokenHash],
        )
      ).rows[0],
      tokenHash,
      now,
    );
    return {
      id: row.id,
      kind: row.kind,
      display_name: row.display_name,
      review_note: row.review_note,
      motivation: row.motivation,
      availability: row.availability,
      specialties: row.specialties,
      experience_years: row.experience_years,
      profile_url: row.profile_url,
      expires_at: row.resubmit_expires_at.toISOString(),
    };
  }

  async resubmit(input: ResubmitInput) {
    const tokenHash = hashToken(input.token);
    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      const row = this.assertValidResubmitRow(
        (
          await tx.query<ResubmitRow>(
            `SELECT id,kind,display_name,review_note,motivation,availability,specialties,
                    experience_years,profile_url,status,resubmit_token_hash,resubmit_expires_at
             FROM admission_requests
             WHERE resubmit_token_hash=$1
             FOR UPDATE`,
            [tokenHash],
          )
        ).rows[0],
        tokenHash,
        now,
      );

      let specialties: string | null = null;
      let experienceYears: number | null = null;
      let profileUrl: string | null = null;

      if (row.kind === 'tutor') {
        const issues: ValidationIssue[] = [];
        if (!input.specialties) issues.push({ path: ['specialties'], code: 'TOO_SMALL' });
        if (input.experience_years === undefined) {
          issues.push({ path: ['experience_years'], code: 'INVALID_TYPE' });
        }
        if (issues.length > 0 || !input.specialties || input.experience_years === undefined) {
          throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', issues);
        }
        specialties = input.specialties;
        experienceYears = input.experience_years;
        profileUrl = input.profile_url === undefined ? row.profile_url : input.profile_url;
      } else {
        const issues: ValidationIssue[] = [];
        if (input.specialties !== undefined) {
          issues.push({ path: ['specialties'], code: 'INVALID_INPUT' });
        }
        if (input.experience_years !== undefined) {
          issues.push({ path: ['experience_years'], code: 'INVALID_INPUT' });
        }
        if (input.profile_url !== undefined && input.profile_url !== null) {
          issues.push({ path: ['profile_url'], code: 'INVALID_INPUT' });
        }
        if (issues.length > 0) {
          throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', issues);
        }
      }

      const updated = required(
        (
          await tx.query<{ id: string; status: Admission['status']; version: number }>(
            `UPDATE admission_requests
             SET motivation=$2,
                 availability=$3,
                 specialties=$4,
                 experience_years=$5,
                 profile_url=$6,
                 status='pending',
                 resubmit_token_hash=NULL,
                 resubmit_expires_at=NULL,
                 version=version+1
             WHERE id=$1
             RETURNING id, status, version`,
            [
              row.id,
              input.motivation,
              input.availability,
              specialties,
              experienceYears,
              profileUrl,
            ],
          )
        ).rows[0],
      );

      await deliverAdminNotification(tx, {
        dedupePrefix: `admission:${row.id}:resubmitted:v${updated.version}`,
        title:
          row.kind === 'tutor'
            ? 'Hồ sơ giáo viên đã được bổ sung'
            : 'Hồ sơ học viên đã được bổ sung',
        body: 'Ứng viên vừa bổ sung thông tin hồ sơ và gửi lại để xem xét.',
        now,
        permissions: ['admissions.view', 'admissions.manage'],
        actionUrl: '/admin/dang-ky',
      });
      await appendAudit(tx, null, 'admission_resubmitted', 'admission', row.id, {
        status: updated.status,
        version: updated.version,
        kind: row.kind,
      });

      return { receipt_code: updated.id, status: updated.status };
    });
  }
}
