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
import { SKILLS, type SkillScore, type Skill } from '../domain/learning-policy';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { RubricsRepository } from '../infrastructure/rubrics.repository';
import {
  buildCertificatePdfBuffer,
  extractCertificatePdfActualText,
  type CertificatePdfData,
} from './certificates-pdf';

export { buildCertificatePdfBuffer, extractCertificatePdfActualText, type CertificatePdfData };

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

export interface CertificateEligibilityInput {
  legacyStagesTotal: number;
  legacyStagesCompleted: number;
  hasLegacyReassessment: boolean;
  pceHasCompletedFramework: boolean;
  pceModulesCompleted: number;
  pceModulesTotal: number;
  pceHasGradedStage5: boolean;
  pceHasFinalStage6Report: boolean;
  achievedCefr: CefrLevel | null;
  targetCefr: CefrLevel | null;
}

/**
 * Pure certificate eligibility evaluator recognizing BOTH legacy course completion
 * (`learning_stage_progress` + `reassessment_checkpoint_outcomes`) AND PCE Stage 5/6 completion.
 */
export function resolveCertificateEligibilityOutcome(
  input: CertificateEligibilityInput,
): CertificateEligibility & { completion_path: 'legacy' | 'pce' | 'hybrid' } {
  const legacyStagesComplete =
    input.legacyStagesTotal > 0 && input.legacyStagesCompleted >= input.legacyStagesTotal;
  const pceStagesComplete =
    input.pceHasCompletedFramework ||
    input.pceHasFinalStage6Report ||
    (input.pceModulesTotal > 0 && input.pceModulesCompleted >= input.pceModulesTotal);

  const stagesComplete = legacyStagesComplete || pceStagesComplete;
  const hasCompletedReassessment =
    input.hasLegacyReassessment || input.pceHasGradedStage5 || input.pceHasFinalStage6Report;

  const reasons: string[] = [];
  if (!stagesComplete) {
    reasons.push('CERTIFICATE_STAGES_INCOMPLETE');
  }
  if (!hasCompletedReassessment) {
    reasons.push('CERTIFICATE_REASSESSMENT_REQUIRED');
  }
  if (
    input.targetCefr &&
    (!input.achievedCefr ||
      CEFR_LEVELS.indexOf(input.achievedCefr) < CEFR_LEVELS.indexOf(input.targetCefr))
  ) {
    reasons.push('CERTIFICATE_TARGET_NOT_MET');
  }

  const usePceCounts = pceStagesComplete && !legacyStagesComplete;
  const stagesCompleted = usePceCounts
    ? Math.max(input.pceModulesCompleted, input.pceHasFinalStage6Report ? 1 : 0)
    : input.legacyStagesTotal > 0
      ? input.legacyStagesCompleted
      : input.pceModulesCompleted;
  const stagesTotal = usePceCounts
    ? Math.max(input.pceModulesTotal, input.pceHasFinalStage6Report ? 1 : 0)
    : input.legacyStagesTotal > 0
      ? input.legacyStagesTotal
      : input.pceModulesTotal;

  const completionPath: 'legacy' | 'pce' | 'hybrid' =
    legacyStagesComplete && pceStagesComplete ? 'hybrid' : pceStagesComplete ? 'pce' : 'legacy';

  return {
    eligible: reasons.length === 0,
    stages_completed: stagesCompleted,
    stages_total: stagesTotal,
    has_completed_reassessment: hasCompletedReassessment,
    achieved_cefr: input.achievedCefr,
    target_cefr: input.targetCefr,
    reasons,
    completion_path: completionPath,
  };
}

const VALID_CEFR_SET = new Set<string>(CEFR_LEVELS);
function parseCefrLevel(raw: unknown): CefrLevel | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return VALID_CEFR_SET.has(trimmed) ? (trimmed as CefrLevel) : null;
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
    skillScores: Partial<Record<Skill, number>>;
    totalStudyHours: number;
    completionPath: 'legacy' | 'pce' | 'hybrid';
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
          await sql.query<{
            id: string;
            rubric_version: string;
            source_kind: string | null;
            assessed_at: Date | string | null;
          }>(`SELECT id, rubric_version, source_kind, assessed_at FROM assessments WHERE id = $1`, [
            reassessmentRow.latest_assessment_id,
          ])
        ).rows[0]
      : (
          await sql.query<{
            id: string;
            rubric_version: string;
            source_kind: string | null;
            assessed_at: Date | string | null;
          }>(
            `SELECT a.id, a.rubric_version, a.source_kind, a.assessed_at
             FROM assessments a
             WHERE a.enrollment_id = $1
               AND a.status = 'published'
               AND NOT EXISTS (SELECT 1 FROM assessment_corrections c WHERE c.supersedes_id = a.id)
             ORDER BY (a.source_kind = 'placement_auto') ASC, a.assessed_at DESC, a.id DESC
             LIMIT 1`,
            [enrollmentId],
          )
        ).rows[0];

    const skillScores: Partial<Record<Skill, number>> = {};
    if (latestAssessment) {
      const rubric = await this.rubrics.find(sql, latestAssessment.rubric_version);
      const scoresMap = await this.assessments.scoresFor(sql, [latestAssessment.id]);
      const scores: SkillScore[] = scoresMap.get(latestAssessment.id) ?? [];
      if (rubric && scores.length > 0) {
        achievedCefr = computeAssessmentOverallSummary(rubric, scores)?.cefr_level ?? null;
        for (const s of scores) {
          skillScores[s.skill] = s.score;
        }
      }
    }
    const latestAssessmentMs = latestAssessment?.assessed_at
      ? new Date(latestAssessment.assessed_at).getTime()
      : Number.NEGATIVE_INFINITY;
    const latestIsPlacementAuto = latestAssessment?.source_kind === 'placement_auto';

    // Evaluate PCE Stage 5/6 framework completion & competency alongside legacy stages.
    const pceFramework = (
      await sql.query<{
        id: string;
        status: string;
        final_report_package_id: string | null;
      }>(
        `SELECT cf.id, cf.status, cf.final_report_package_id
         FROM curriculum_frameworks cf
         WHERE cf.enrollment_id = $1 AND cf.status <> 'superseded'
         ORDER BY cf.created_at DESC, cf.id DESC
         LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    let pceModulesTotal = 0;
    let pceModulesCompleted = 0;
    let pceHasGradedStage5 = false;
    let pceHasFinalStage6Report = false;

    if (pceFramework) {
      const modCounts = (
        await sql.query<{ total: number; completed: number }>(
          `SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE status = 'completed')::int AS completed
           FROM curriculum_modules
           WHERE framework_id = $1`,
          [pceFramework.id],
        )
      ).rows[0];
      pceModulesTotal = modCounts?.total ?? 0;
      pceModulesCompleted = modCounts?.completed ?? 0;

      const latestPceEval = (
        await sql.query<{
          achieved_cefr: string | null;
          skill_scores_json: Record<string, unknown> | null;
          graded_at: Date | string | null;
        }>(
          `SELECT achieved_cefr, skill_scores_json, graded_at
           FROM pce_module_evaluations
           WHERE enrollment_id = $1 AND status = 'graded'
           ORDER BY graded_at DESC NULLS LAST, created_at DESC
           LIMIT 1`,
          [enrollmentId],
        )
      ).rows[0];

      if (latestPceEval) {
        pceHasGradedStage5 = true;
        const pceEvalMs = latestPceEval.graded_at
          ? new Date(latestPceEval.graded_at).getTime()
          : Number.POSITIVE_INFINITY;
        const pceSupersedesAssessment =
          !achievedCefr || latestIsPlacementAuto || pceEvalMs >= latestAssessmentMs;
        const parsedEvalCefr = parseCefrLevel(latestPceEval.achieved_cefr);
        if (parsedEvalCefr && pceSupersedesAssessment) {
          achievedCefr = parsedEvalCefr;
        }
        if (
          (Object.keys(skillScores).length === 0 || pceSupersedesAssessment) &&
          latestPceEval.skill_scores_json &&
          typeof latestPceEval.skill_scores_json === 'object'
        ) {
          for (const skill of SKILLS) {
            const val = latestPceEval.skill_scores_json[skill];
            if (typeof val === 'number' && Number.isFinite(val)) {
              skillScores[skill] = Math.round(val * 10) / 10;
            }
          }
        }
      }

      if (pceFramework.final_report_package_id) {
        const finalPkg = (
          await sql.query<{ review_status: string; content_json: Record<string, unknown> | null }>(
            `SELECT review_status, content_json
             FROM learning_packages
             WHERE id = $1`,
            [pceFramework.final_report_package_id],
          )
        ).rows[0];
        if (
          finalPkg &&
          (finalPkg.review_status === 'approved' || finalPkg.review_status === 'auto_released')
        ) {
          pceHasFinalStage6Report = true;
          const stage6Cefr =
            parseCefrLevel(finalPkg.content_json?.['exit_cefr']) ??
            parseCefrLevel(finalPkg.content_json?.['achieved_cefr']);
          if (
            stage6Cefr &&
            (!achievedCefr || latestIsPlacementAuto || !reassessmentRow?.latest_assessment_id)
          ) {
            achievedCefr = stage6Cefr;
          }
        }
      }
    }

    const studyHoursRow = (
      await sql.query<{ total_study_hours: number }>(
        `SELECT ROUND(
           COALESCE(
             SUM(EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 3600.0) FILTER (WHERE l.status = 'completed'),
             0
           )::numeric,
           1
         )::float8 AS total_study_hours
         FROM lesson_details l
         WHERE l.enrollment_id = $1`,
        [enrollmentId],
      )
    ).rows[0];
    const totalStudyHours = Number(studyHoursRow?.total_study_hours ?? 0);

    const targetCefr =
      info.student_cefr_target ?? info.pce_target_cefr ?? info.course_cefr_to ?? null;

    const resolved = resolveCertificateEligibilityOutcome({
      legacyStagesTotal: stagesTotal,
      legacyStagesCompleted: stagesCompleted,
      hasLegacyReassessment: hasCompletedReassessment,
      pceHasCompletedFramework:
        Boolean(pceFramework) &&
        (pceHasFinalStage6Report ||
          (pceModulesTotal > 0 && pceModulesCompleted >= pceModulesTotal)),
      pceModulesCompleted,
      pceModulesTotal,
      pceHasGradedStage5,
      pceHasFinalStage6Report,
      achievedCefr,
      targetCefr,
    });

    const { completion_path: completionPath, ...eligibility } = resolved;

    return {
      eligibility,
      studentName: info.student_name,
      courseTitle: info.course_title,
      skillScores,
      totalStudyHours,
      completionPath,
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
        return {
          created: false,
          certificate: existing,
          skillScores: {} as Partial<Record<Skill, number>>,
          totalStudyHours: 0,
          completionPath: 'legacy' as const,
        };
      }

      const {
        eligibility,
        studentName,
        courseTitle,
        skillScores,
        totalStudyHours,
        completionPath,
      } = await this.evaluateEligibility(tx, enrollmentId);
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
      const metadataSnapshot = {
        skill_scores: skillScores,
        total_study_hours: totalStudyHours,
        completion_path: completionPath,
      };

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
                   r2_pdf_key = NULL,
                   metadata_json = $8::jsonb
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
                JSON.stringify(metadataSnapshot),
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
                 issued_at, issued_by, metadata_json
               ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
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
                JSON.stringify(metadataSnapshot),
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
        actionUrl: `/chung-chi/${row.certificate_code}`,
        entityType: 'enrollment',
        entityId: enrollmentId,
        now,
      });

      return { created: true, certificate: row, skillScores, totalStudyHours, completionPath };
    });

    if (issued.created && this.storage?.isEnabled() && !issued.certificate.r2_pdf_key) {
      const pdfBuffer = buildCertificatePdfBuffer({
        certificateCode: issued.certificate.certificate_code,
        studentName: issued.certificate.student_name_snapshot,
        courseTitle: issued.certificate.course_title_snapshot,
        cefrAchieved: issued.certificate.cefr_achieved,
        issuedAt: issued.certificate.issued_at,
        skillScores: issued.skillScores,
        totalStudyHours: issued.totalStudyHours,
        completionPath: issued.completionPath,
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

    return { created: issued.created, certificate: issued.certificate };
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
        await this.db.query<
          CourseCertificateRow & {
            mentor_id: string;
            metadata_json?: Record<string, unknown> | null;
          }
        >(
          `SELECT c.id, c.certificate_code, c.enrollment_id, c.student_id,
                  c.student_name_snapshot, c.course_title_snapshot, c.cefr_achieved,
                  ${TS('c.issued_at', 'issued_at')}, c.r2_pdf_key,
                  c.metadata_json,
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
      const meta = row.metadata_json ?? {};
      let skillScores =
        meta['skill_scores'] && typeof meta['skill_scores'] === 'object'
          ? (meta['skill_scores'] as Partial<Record<Skill, number>>)
          : null;
      let totalStudyHours =
        typeof meta['total_study_hours'] === 'number' && Number.isFinite(meta['total_study_hours'])
          ? meta['total_study_hours']
          : null;
      const completionPath =
        meta['completion_path'] === 'pce' ||
        meta['completion_path'] === 'hybrid' ||
        meta['completion_path'] === 'legacy'
          ? meta['completion_path']
          : null;

      if (!skillScores || totalStudyHours === null) {
        const live = await this.evaluateEligibility(this.db, row.enrollment_id).catch(() => null);
        if (live) {
          skillScores = skillScores ?? live.skillScores;
          totalStudyHours = totalStudyHours ?? live.totalStudyHours;
        }
      }

      pdfBuffer = buildCertificatePdfBuffer({
        certificateCode: row.certificate_code,
        studentName: row.student_name_snapshot,
        courseTitle: row.course_title_snapshot,
        cefrAchieved: row.cefr_achieved,
        issuedAt: row.issued_at,
        skillScores,
        totalStudyHours,
        completionPath,
      });
    }

    return {
      filename: `${row.certificate_code}.pdf`,
      pdfBuffer,
    };
  }
}
