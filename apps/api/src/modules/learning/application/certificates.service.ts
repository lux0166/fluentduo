import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
} from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { AppError, required } from '../../../shared/errors/app-error';
import { R2StorageService } from '../../../shared/storage/r2-storage.service';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { deliverNotification } from '../../notifications/notifications.public';
import { CEFR_LEVELS, computeAssessmentOverallSummary } from '../domain/rubrics';
import type { CefrLevel } from '../domain/rubrics';
import type { SkillScore } from '../domain/learning-policy';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { RubricsRepository } from '../infrastructure/rubrics.repository';

export interface CourseCertificateRow {
  id: string;
  certificate_code: string;
  enrollment_id: string;
  student_id: string;
  student_name_snapshot: string;
  course_title_snapshot: string;
  cefr_achieved: CefrLevel | null;
  issued_at: string;
  r2_pdf_key: string | null;
  revoked_at: string | null;
}

export interface CertificateEligibility {
  eligible: boolean;
  stages_completed: number;
  stages_total: number;
  has_completed_reassessment: boolean;
  achieved_cefr: CefrLevel | null;
  target_cefr: CefrLevel | null;
  reasons: string[];
}

export interface PublicCertificateVerification {
  id: string;
  certificate_code: string;
  student_name_snapshot: string;
  course_title_snapshot: string;
  cefr_achieved: CefrLevel | null;
  issued_at: string;
  revoked_at: string | null;
  valid: boolean;
}

function toAsciiPdfText(value: string): string {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, ' ');
  return normalized.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Pure TypeScript PDF-1.4 course completion certificate generator with exact xref byte offsets and zero external dependencies. */
export function buildCertificatePdfBuffer(data: {
  certificateCode: string;
  studentName: string;
  courseTitle: string;
  cefrAchieved: string | null;
  issuedAt: string;
}): Buffer {
  const lines: Array<{ size: number; y: number; text: string }> = [
    { size: 22, y: 740, text: 'FLUENTDUO CERTIFICATE OF COMPLETION' },
    { size: 11, y: 705, text: `Certificate Code: ${data.certificateCode}` },
    { size: 12, y: 655, text: 'This certifies that' },
    { size: 20, y: 622, text: data.studentName },
    { size: 12, y: 584, text: 'has successfully completed the 1-on-1 course' },
    { size: 16, y: 552, text: data.courseTitle },
  ];
  if (data.cefrAchieved) {
    lines.push({ size: 13, y: 514, text: `CEFR Level Achieved: ${data.cefrAchieved}` });
  }
  lines.push({ size: 11, y: 472, text: `Issued At: ${data.issuedAt}` });
  lines.push({
    size: 9,
    y: 120,
    text: 'Verify authenticity online using the certificate code above.',
  });

  const streamBody = lines
    .map((line) => `BT /F1 ${line.size} Tf 60 ${line.y} Td (${toAsciiPdfText(line.text)}) Tj ET`)
    .join('\n');
  const streamBytes = Buffer.byteLength(streamBody, 'latin1');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamBytes} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const CERT_SELECT = `id, certificate_code, enrollment_id, student_id, student_name_snapshot, course_title_snapshot, cefr_achieved, ${TS('issued_at', 'issued_at')}, r2_pdf_key, CASE WHEN revoked_at IS NULL THEN NULL ELSE ${TS('revoked_at', 'revoked_at').replace(' AS revoked_at', '')} END AS revoked_at`;

@Injectable()
export class CertificatesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AssessmentsRepository) private readonly assessments: AssessmentsRepository,
    @Inject(RubricsRepository) private readonly rubrics: RubricsRepository,
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
  ) {}

  private async evaluateEligibility(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    eligibility: CertificateEligibility;
    studentName: string;
    courseTitle: string;
  }> {
    const info = required(
      (
        await sql.query<{
          student_name: string;
          course_title: string;
          student_cefr_target: CefrLevel | null;
          pce_target_cefr: CefrLevel | null;
          course_cefr_to: CefrLevel | null;
        }>(
          `SELECT u.display_name AS student_name,
                  e.course_title_snapshot AS course_title,
                  sp.cefr_target AS student_cefr_target,
                  (
                    SELECT cf.target_cefr
                    FROM curriculum_frameworks cf
                    WHERE (cf.enrollment_id = e.id OR cf.student_id = e.student_id)
                      AND cf.status <> 'superseded'
                    ORDER BY CASE
                               WHEN cf.enrollment_id = e.id THEN 0
                               WHEN cf.enrollment_id IS NULL THEN 1
                               ELSE 2
                             END,
                             cf.created_at DESC,
                             cf.id DESC
                    LIMIT 1
                  ) AS pce_target_cefr,
                  c.cefr_to AS course_cefr_to
           FROM enrollments e
           JOIN users u ON u.id = e.student_id
           LEFT JOIN student_profiles sp ON sp.user_id = e.student_id
           LEFT JOIN courses c ON c.id = e.course_id
           WHERE e.id = $1`,
          [enrollmentId],
        )
      ).rows[0],
    );

    const planRow = (
      await sql.query<{ id: string }>(
        `SELECT id FROM learning_plans
         WHERE enrollment_id = $1 AND status = 'published'
         ORDER BY revision DESC LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    let stagesTotal = 0;
    let stagesCompleted = 0;
    if (planRow) {
      const stageCounts = (
        await sql.query<{ total: number; completed: number }>(
          `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE g.status = 'completed')::int AS completed
           FROM learning_plan_items i
           LEFT JOIN learning_stage_progress g ON g.item_id = i.id
           WHERE i.plan_id = $1`,
          [planRow.id],
        )
      ).rows[0];
      stagesTotal = stageCounts?.total ?? 0;
      stagesCompleted = stageCounts?.completed ?? 0;
    }

    const reassessmentRow = (
      await sql.query<{ count: number; latest_assessment_id: string | null }>(
        `SELECT COUNT(*)::int AS count,
                (
                  SELECT o2.assessment_id
                  FROM reassessment_checkpoint_outcomes o2
                  JOIN reassessment_checkpoints c2 ON c2.id = o2.checkpoint_id
                  WHERE c2.enrollment_id = $1
                  ORDER BY o2.created_at DESC
                  LIMIT 1
                ) AS latest_assessment_id
         FROM reassessment_checkpoint_outcomes o
         JOIN reassessment_checkpoints c ON c.id = o.checkpoint_id
         WHERE c.enrollment_id = $1`,
        [enrollmentId],
      )
    ).rows[0];
    const hasCompletedReassessment = (reassessmentRow?.count ?? 0) > 0;

    let achievedCefr: CefrLevel | null = null;
    const latestAssessment = reassessmentRow?.latest_assessment_id
      ? (
          await sql.query<{ id: string; rubric_version: string }>(
            `SELECT id, rubric_version FROM assessments WHERE id = $1`,
            [reassessmentRow.latest_assessment_id],
          )
        ).rows[0]
      : (
          await sql.query<{ id: string; rubric_version: string }>(
            `SELECT a.id, a.rubric_version
             FROM assessments a
             WHERE a.enrollment_id = $1
               AND a.status = 'published'
               AND NOT EXISTS (SELECT 1 FROM assessment_corrections c WHERE c.supersedes_id = a.id)
             ORDER BY a.assessed_at DESC, a.id DESC
             LIMIT 1`,
            [enrollmentId],
          )
        ).rows[0];

    if (latestAssessment) {
      const rubric = await this.rubrics.find(sql, latestAssessment.rubric_version);
      const scoresMap = await this.assessments.scoresFor(sql, [latestAssessment.id]);
      const scores: SkillScore[] = scoresMap.get(latestAssessment.id) ?? [];
      if (rubric && scores.length > 0) {
        achievedCefr = computeAssessmentOverallSummary(rubric, scores)?.cefr_level ?? null;
      }
    }

    const targetCefr =
      info.student_cefr_target ?? info.pce_target_cefr ?? info.course_cefr_to ?? null;
    const reasons: string[] = [];
    if (stagesTotal === 0 || stagesCompleted < stagesTotal) {
      reasons.push('CERTIFICATE_STAGES_INCOMPLETE');
    }
    if (!hasCompletedReassessment) {
      reasons.push('CERTIFICATE_REASSESSMENT_REQUIRED');
    }
    if (
      targetCefr &&
      (!achievedCefr || CEFR_LEVELS.indexOf(achievedCefr) < CEFR_LEVELS.indexOf(targetCefr))
    ) {
      reasons.push('CERTIFICATE_TARGET_NOT_MET');
    }

    return {
      eligibility: {
        eligible: reasons.length === 0,
        stages_completed: stagesCompleted,
        stages_total: stagesTotal,
        has_completed_reassessment: hasCompletedReassessment,
        achieved_cefr: achievedCefr,
        target_cefr: targetCefr,
        reasons,
      },
      studentName: info.student_name,
      courseTitle: info.course_title,
    };
  }

  async getForEnrollment(actor: Actor, enrollmentId: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await enrollmentFor(tx, actor, enrollmentId);
      const certificate =
        (
          await tx.query<CourseCertificateRow>(
            `SELECT ${CERT_SELECT} FROM course_certificates WHERE enrollment_id = $1`,
            [enrollmentId],
          )
        ).rows[0] ?? null;
      const { eligibility } = await this.evaluateEligibility(tx, enrollmentId);
      return { certificate, eligibility };
    });
  }

  async issueForEnrollment(
    actor: Actor,
    enrollmentId: string,
    input: { cefr_achieved?: CefrLevel | null | undefined } = {},
  ): Promise<{ created: boolean; certificate: CourseCertificateRow }> {
    const isAdmin = isAdminWithPermission(actor, 'academics.manage');
    const now = this.clock.now();

    const issued = await this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(
        tx,
        actor,
        enrollmentId,
        isAdmin ? 'academics_read' : 'read',
        true,
      );
      const isStudent = actor.roles.includes('student') && actor.id === enrollment.student_id;
      const isMentor =
        actor.roles.includes('teacher') &&
        actor.id === enrollment.mentor_id &&
        actor.id !== enrollment.student_id;
      if (!isAdmin && !isStudent && !isMentor) {
        throw new AppError(403, 'FORBIDDEN');
      }

      const existing = (
        await tx.query<CourseCertificateRow>(
          `SELECT ${CERT_SELECT} FROM course_certificates WHERE enrollment_id = $1 FOR UPDATE`,
          [enrollmentId],
        )
      ).rows[0];
      if (existing && !existing.revoked_at) {
        return { created: false, certificate: existing };
      }

      const { eligibility, studentName, courseTitle } = await this.evaluateEligibility(
        tx,
        enrollmentId,
      );
      const firstReason = eligibility.reasons[0];
      if (!isAdmin && firstReason) {
        throw new AppError(409, firstReason);
      }

      const certId = existing?.id ?? randomUUID();
      const year = now.getUTCFullYear();
      const certificateCode = `FD-${year}-${randomBytes(4).toString('hex').toUpperCase()}`;
      const cefrAchieved =
        input.cefr_achieved !== undefined
          ? input.cefr_achieved
          : (eligibility.achieved_cefr ?? eligibility.target_cefr);

      let row: CourseCertificateRow;
      if (existing) {
        row = required(
          (
            await tx.query<CourseCertificateRow>(
              `UPDATE course_certificates
               SET certificate_code = $2,
                   student_name_snapshot = $3,
                   course_title_snapshot = $4,
                   cefr_achieved = $5,
                   issued_at = $6,
                   issued_by = $7,
                   revoked_at = NULL,
                   r2_pdf_key = NULL
               WHERE id = $1
               RETURNING ${CERT_SELECT}`,
              [
                certId,
                certificateCode,
                studentName.slice(0, 120),
                courseTitle.slice(0, 200),
                cefrAchieved ?? null,
                now,
                actor.id,
              ],
            )
          ).rows[0],
        );
      } else {
        row = required(
          (
            await tx.query<CourseCertificateRow>(
              `INSERT INTO course_certificates (
                 id, certificate_code, enrollment_id, student_id,
                 student_name_snapshot, course_title_snapshot, cefr_achieved,
                 issued_at, issued_by
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               RETURNING ${CERT_SELECT}`,
              [
                certId,
                certificateCode,
                enrollmentId,
                enrollment.student_id,
                studentName.slice(0, 120),
                courseTitle.slice(0, 200),
                cefrAchieved ?? null,
                now,
                actor.id,
              ],
            )
          ).rows[0],
        );
      }

      await appendAudit(tx, actor, 'certificate.issued', 'course_certificate', row.id, {
        enrollment_id: enrollmentId,
        cefr_achieved: row.cefr_achieved,
      });

      await deliverNotification(tx, {
        userId: enrollment.student_id,
        dedupeKey: `certificate:${row.id}:issued`,
        title: 'Chứng chỉ hoàn thành khóa học đã sẵn sàng',
        body: `Chúc mừng bạn đã nhận chứng chỉ hoàn thành khóa "${row.course_title_snapshot}" (Mã: ${row.certificate_code}).`,
        now,
      });

      return { created: true, certificate: row };
    });

    if (issued.created && this.storage?.isEnabled() && !issued.certificate.r2_pdf_key) {
      const pdfBuffer = buildCertificatePdfBuffer({
        certificateCode: issued.certificate.certificate_code,
        studentName: issued.certificate.student_name_snapshot,
        courseTitle: issued.certificate.course_title_snapshot,
        cefrAchieved: issued.certificate.cefr_achieved,
        issuedAt: issued.certificate.issued_at,
      });
      const stored = await this.storage.putObject({
        relativeKey: `certificates/${issued.certificate.id}/${issued.certificate.certificate_code}.pdf`,
        body: pdfBuffer,
        contentType: 'application/pdf',
      });
      await this.db.query(`UPDATE course_certificates SET r2_pdf_key = $2 WHERE id = $1`, [
        issued.certificate.id,
        stored.key,
      ]);
      issued.certificate = { ...issued.certificate, r2_pdf_key: stored.key };
    }

    return issued;
  }

  async verifyPublicByCode(code: string): Promise<PublicCertificateVerification> {
    const trimmed = code.trim();
    if (!trimmed) throw new AppError(404, 'NOT_FOUND');
    const row = required(
      (
        await this.db.query<CourseCertificateRow>(
          `SELECT ${CERT_SELECT}
           FROM course_certificates
           WHERE UPPER(BTRIM(certificate_code)) = UPPER(BTRIM($1))`,
          [trimmed],
        )
      ).rows[0],
    );
    return {
      id: row.id,
      certificate_code: row.certificate_code,
      student_name_snapshot: row.student_name_snapshot,
      course_title_snapshot: row.course_title_snapshot,
      cefr_achieved: row.cefr_achieved,
      issued_at: row.issued_at,
      revoked_at: row.revoked_at,
      valid: row.revoked_at === null,
    };
  }

  async downloadPdf(
    actor: Actor,
    certificateId: string,
  ): Promise<{ filename: string; pdfBuffer: Buffer }> {
    const row = required(
      (
        await this.db.query<CourseCertificateRow & { mentor_id: string }>(
          `SELECT c.id, c.certificate_code, c.enrollment_id, c.student_id,
                  c.student_name_snapshot, c.course_title_snapshot, c.cefr_achieved,
                  ${TS('c.issued_at', 'issued_at')}, c.r2_pdf_key,
                  CASE WHEN c.revoked_at IS NULL THEN NULL ELSE ${TS('c.revoked_at', 'revoked_at').replace(' AS revoked_at', '')} END AS revoked_at,
                  e.mentor_id
           FROM course_certificates c
           JOIN enrollments e ON e.id = c.enrollment_id
           WHERE c.id = $1`,
          [certificateId],
        )
      ).rows[0],
    );

    const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const isStudent = actor.roles.includes('student') && actor.id === row.student_id;
    const isMentor =
      actor.roles.includes('teacher') && actor.id === row.mentor_id && actor.id !== row.student_id;
    if (!isAdmin && !isStudent && !isMentor) {
      throw new AppError(404, 'NOT_FOUND');
    }
    if (row.revoked_at) {
      throw new AppError(409, 'CERTIFICATE_REVOKED');
    }

    let pdfBuffer: Buffer | null = null;
    if (row.r2_pdf_key && this.storage?.isEnabled()) {
      try {
        const stored = await this.storage.getObject(row.r2_pdf_key);
        pdfBuffer = stored.body;
      } catch {
        pdfBuffer = null;
      }
    }
    if (!pdfBuffer) {
      pdfBuffer = buildCertificatePdfBuffer({
        certificateCode: row.certificate_code,
        studentName: row.student_name_snapshot,
        courseTitle: row.course_title_snapshot,
        cefrAchieved: row.cefr_achieved,
        issuedAt: row.issued_at,
      });
    }

    return {
      filename: `${row.certificate_code}.pdf`,
      pdfBuffer,
    };
  }
}
