import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../../shared/authorization/actor';
import { runBestEffortWithSavepoint, type SqlClient } from '../../../shared/database/database';
import type { AiEvaluationResult } from '../../first-conversation/ai-assessment.types';
import type { ListeningResult, SpeakingResult } from '../../first-conversation/assessment.schemas';
import type { DeepDiagnosticResult } from '../../first-conversation/deep-assessment.types';
import { SKILLS } from '../../learning/learning.public';
import type { AttainmentLevel, RubricMetadata, Skill } from '../../learning/learning.public';
import { analyzeLearnerGaps } from '../../pce/domain/knowledge-gap-analyzer.policy';
import type { KgSeedNode } from '../../pce/domain/pce.types';
import type { ReviewCardSourceType, ReviewCardStatus } from '../ai-practice.dto';
import type { FsrsState } from '../domain/fsrs-policy';
import type { KnowledgeGraphSignalsInput } from '../domain/knowledge-graph-policy';
import { resolveAnalyticRubricVersion } from '../domain/practice-policy';

const SKILL_SET = new Set<string>(SKILLS);

/**
 * Extracts only genuinely measured skill scores from a curriculum framework's learner_profile_json,
 * skipping any skill listed in `estimated_skills`.
 */
export function extractMeasuredFrameworkSkillScores(
  fwProfile: Record<string, unknown> | null | undefined,
): Partial<Record<Skill, number>> | null {
  if (!fwProfile || typeof fwProfile !== 'object') return null;
  const estimatedRaw = fwProfile['estimated_skills'];
  const estimatedSet = new Set<string>(
    Array.isArray(estimatedRaw)
      ? estimatedRaw.filter((entry): entry is string => typeof entry === 'string')
      : [],
  );
  const rawScores = fwProfile['skill_scores'];
  if (!rawScores || typeof rawScores !== 'object' || Array.isArray(rawScores)) return null;
  const parsedScores: Partial<Record<Skill, number>> = {};
  for (const skill of SKILLS) {
    if (estimatedSet.has(skill)) continue;
    const val = (rawScores as Record<string, unknown>)[skill];
    if (typeof val === 'number' && Number.isFinite(val)) {
      parsedScores[skill] = val;
    }
  }
  return Object.keys(parsedScores).length > 0 ? parsedScores : null;
}

function scalePercentToRubric(
  percent: number,
  rubric: Pick<RubricMetadata, 'scale_min' | 'scale_max'>,
): number {
  const clamped = Math.max(0, Math.min(100, percent));
  const scaled = rubric.scale_min + ((rubric.scale_max - rubric.scale_min) * clamped) / 100;
  return Math.round(scaled * 100) / 100;
}

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${alias}`;

export interface AuthorizedEnrollmentSummary {
  id: string;
  student_id: string;
  mentor_id: string;
  course_title_snapshot: string;
  course_code: string | null;
  target_description: string;
  learner_label: string;
}

@Injectable()
export class KnowledgeGraphRepository {
  async findAuthorizedEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    actor: Actor,
  ): Promise<AuthorizedEnrollmentSummary | null> {
    const admin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const hasStudentRole = actor.roles.includes('student');
    const hasTeacherRole = actor.roles.includes('teacher');

    return (
      (
        await sql.query<AuthorizedEnrollmentSummary>(
          `SELECT e.id,e.student_id,e.mentor_id,e.course_title_snapshot,
                  c.code AS course_code,
                  COALESCE(sp.target_description,'') AS target_description,
                  u.display_name AS learner_label
           FROM enrollments e
           JOIN courses c ON c.id=e.course_id
           JOIN users u ON u.id=e.student_id
           LEFT JOIN student_profiles sp ON sp.user_id=e.student_id
           WHERE e.id=$1
             AND (
               $3
               OR ($4 AND e.student_id=$2)
               OR ($5 AND e.student_id<>$2 AND (
                 e.mentor_id=$2
                 OR EXISTS(SELECT 1 FROM lesson_details l WHERE l.enrollment_id=e.id AND l.teacher_id=$2 AND l.status='scheduled')
                 OR EXISTS(SELECT 1 FROM assignments a JOIN submissions b ON b.assignment_id=a.id
                   WHERE a.enrollment_id=e.id AND a.teacher_id=$2 AND a.deleted_at IS NULL AND b.submitted_at IS NOT NULL AND b.reviewed_at IS NULL)
               ))
             )`,
          [enrollmentId, actor.id, admin, hasStudentRole, hasTeacherRole],
        )
      ).rows[0] ?? null
    );
  }

  async findEnrollmentForAi(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<AuthorizedEnrollmentSummary | null> {
    return (
      (
        await sql.query<AuthorizedEnrollmentSummary>(
          `SELECT e.id,e.student_id,e.mentor_id,e.course_title_snapshot,
                  c.code AS course_code,
                  COALESCE(sp.target_description,'') AS target_description,
                  u.display_name AS learner_label
           FROM enrollments e
           JOIN courses c ON c.id=e.course_id
           JOIN users u ON u.id=e.student_id
           LEFT JOIN student_profiles sp ON sp.user_id=e.student_id
           WHERE e.id=$1`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async loadSignals(
    sql: SqlClient,
    enrollment: AuthorizedEnrollmentSummary,
  ): Promise<KnowledgeGraphSignalsInput> {
    const latestAssessment = (
      await sql.query<{
        id: string;
        rubric_version: string;
        assessed_at: Date | string | null;
      }>(
        `SELECT a.id,a.rubric_version,a.assessed_at
         FROM assessment_details a
         WHERE a.enrollment_id=$1 AND a.status='published'
           AND NOT EXISTS (
             SELECT 1 FROM assessment_details replacement
             WHERE replacement.supersedes_id=a.id AND replacement.status='published'
           )
         ORDER BY a.assessed_at DESC,a.id DESC LIMIT 1`,
        [enrollment.id],
      )
    ).rows[0];

    const planRow = (
      await sql.query<{ id: string; goal: string }>(
        `SELECT id,goal FROM learning_plans WHERE enrollment_id=$1 AND status='published' LIMIT 1`,
        [enrollment.id],
      )
    ).rows[0];

    const resolvedVersion = resolveAnalyticRubricVersion({
      latestAssessmentRubric: latestAssessment?.rubric_version ?? null,
      courseTitle: enrollment.course_title_snapshot,
      courseCode: enrollment.course_code,
      targetDescription: enrollment.target_description,
      planGoal: planRow?.goal ?? null,
    });

    const rubricRow = (
      await sql.query<
        Pick<RubricMetadata, 'version' | 'title' | 'scale_min' | 'scale_max' | 'unit_label'>
      >(
        `SELECT version,title,scale_min::float8 AS scale_min,scale_max::float8 AS scale_max,unit_label
           FROM rubric_definitions
           WHERE version=$1`,
        [latestAssessment?.rubric_version ?? resolvedVersion],
      )
    ).rows[0] ?? {
      version: 'general-comm-v1',
      title: 'General Communication v1',
      scale_min: 0,
      scale_max: 100,
      unit_label: 'điểm',
    };

    const skillScores = latestAssessment
      ? (
          await sql.query<{ skill: Skill; score: number; rationale: string }>(
            `SELECT skill,score::float8 AS score,COALESCE(rationale,'') AS rationale
             FROM assessment_scores
             WHERE assessment_id=$1
             ORDER BY skill`,
            [latestAssessment.id],
          )
        ).rows
      : [];

    const criterionScores = latestAssessment
      ? (
          await sql.query<{
            criterion_id: string;
            skill: Skill;
            task_code: string;
            criterion_code: string;
            title: string;
            score: number;
            rationale: string;
          }>(
            `SELECT s.criterion_id,c.skill,c.task_code,c.criterion_code,c.title,
                    s.score::float8 AS score,COALESCE(s.rationale,'') AS rationale
             FROM assessment_criterion_scores s
             JOIN rubric_criteria c ON c.id=s.criterion_id
             WHERE s.assessment_id=$1
             ORDER BY c.skill,c.display_order ASC`,
            [latestAssessment.id],
          )
        ).rows
      : [];

    const latestPceEval = (
      await sql.query<{
        id: string;
        skill_scores_json: Record<string, unknown> | null;
        adaptation_summary_json: Record<string, unknown> | null;
        achieved_cefr: string | null;
        graded_at: Date | string | null;
        module_index: number;
        module_title: string;
      }>(
        `SELECT ev.id, ev.skill_scores_json, ev.adaptation_summary_json, ev.achieved_cefr,
                ev.graded_at, m.module_index, m.title AS module_title
         FROM pce_module_evaluations ev
         JOIN curriculum_modules m ON m.id = ev.module_id
         WHERE ev.enrollment_id = $1 AND ev.status = 'graded'
         ORDER BY ev.graded_at DESC NULLS LAST, ev.created_at DESC, ev.id DESC
         LIMIT 1`,
        [enrollment.id],
      )
    ).rows[0];

    if (latestPceEval) {
      const assessmentTime = latestAssessment?.assessed_at
        ? new Date(latestAssessment.assessed_at).getTime()
        : Number.NEGATIVE_INFINITY;
      const evalTime = latestPceEval.graded_at
        ? new Date(latestPceEval.graded_at).getTime()
        : Number.POSITIVE_INFINITY;
      const evalIsPrimary =
        !latestAssessment ||
        skillScores.length === 0 ||
        (Number.isFinite(evalTime) && evalTime >= assessmentTime);

      if (
        evalIsPrimary &&
        latestPceEval.skill_scores_json &&
        typeof latestPceEval.skill_scores_json === 'object' &&
        !Array.isArray(latestPceEval.skill_scores_json)
      ) {
        const scoreMap = new Map(skillScores.map((entry) => [entry.skill, entry]));
        const cefrSuffix = latestPceEval.achieved_cefr ? ` (${latestPceEval.achieved_cefr})` : '';
        for (const skill of SKILLS) {
          const rawVal = latestPceEval.skill_scores_json[skill];
          if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
            scoreMap.set(skill, {
              skill,
              score: scalePercentToRubric(rawVal, rubricRow),
              rationale: `Cập nhật từ đánh giá Module ${Number(latestPceEval.module_index)}${cefrSuffix}`,
            });
          }
        }
        skillScores.splice(0, skillScores.length, ...scoreMap.values());
      }

      if (
        latestPceEval.adaptation_summary_json &&
        typeof latestPceEval.adaptation_summary_json === 'object' &&
        !Array.isArray(latestPceEval.adaptation_summary_json)
      ) {
        const inferSkillFromTopic = (topic: string): Skill => {
          const lower = topic.toLowerCase();
          if (/(listen|nghe|audio|hội thoại)/u.test(lower)) return 'listening';
          if (/(speak|nói|pronunc|phát âm|fluen)/u.test(lower)) return 'speaking';
          if (/(writ|viết|essay|summary|cohes|email|grammar|passive)/u.test(lower))
            return 'writing';
          if (/(read|đọc|vocab|colloc)/u.test(lower)) return 'reading';
          const weakest = [...skillScores].sort((a, b) => a.score - b.score)[0];
          return weakest?.skill ?? 'speaking';
        };

        const seenCriteria = new Set(criterionScores.map((c) => c.criterion_id));
        const weakTopics = Array.isArray(
          latestPceEval.adaptation_summary_json['weak_remaining_topics'],
        )
          ? (latestPceEval.adaptation_summary_json['weak_remaining_topics'] as unknown[]).filter(
              (t): t is string => typeof t === 'string' && t.trim().length > 0,
            )
          : [];
        for (const [idx, topic] of weakTopics.slice(0, 6).entries()) {
          const cid = `pce:eval:${latestPceEval.id}:weak:${idx + 1}`;
          if (seenCriteria.has(cid)) continue;
          seenCriteria.add(cid);
          criterionScores.push({
            criterion_id: cid,
            skill: inferSkillFromTopic(topic),
            task_code: 'pce_module_eval',
            criterion_code: 'weak_topic',
            title: topic.trim().slice(0, 180),
            score: scalePercentToRubric(42, rubricRow),
            rationale: `Cần củng cố sau đánh giá Module ${Number(latestPceEval.module_index)}`,
          });
        }

        const masteredTopics = Array.isArray(
          latestPceEval.adaptation_summary_json['mastered_topics'],
        )
          ? (latestPceEval.adaptation_summary_json['mastered_topics'] as unknown[]).filter(
              (t): t is string => typeof t === 'string' && t.trim().length > 0,
            )
          : [];
        for (const [idx, topic] of masteredTopics.slice(0, 6).entries()) {
          const cid = `pce:eval:${latestPceEval.id}:mastered:${idx + 1}`;
          if (seenCriteria.has(cid)) continue;
          seenCriteria.add(cid);
          criterionScores.push({
            criterion_id: cid,
            skill: inferSkillFromTopic(topic),
            task_code: 'pce_module_eval',
            criterion_code: 'mastered_topic',
            title: topic.trim().slice(0, 180),
            score: scalePercentToRubric(86, rubricRow),
            rationale: `Đã làm chủ qua đánh giá Module ${Number(latestPceEval.module_index)}`,
          });
        }
      }
    }

    if (skillScores.length === 0 || criterionScores.length === 0) {
      const [frameworkSeedRes, entryAssessmentRes] = await Promise.all([
        sql.query<{
          id: string;
          entry_cefr: string;
          target_cefr: string;
          assessment_mode: string;
          learner_profile_json: Record<string, unknown> | null;
        }>(
          `SELECT id, entry_cefr, target_cefr, assessment_mode, learner_profile_json
           FROM curriculum_frameworks
           WHERE student_id=$1 AND status <> 'superseded'
           ORDER BY (enrollment_id = $2) DESC, created_at DESC, id DESC
           LIMIT 1`,
          [enrollment.student_id, enrollment.id],
        ),
        sql.query<{
          blueprint: string;
          listening_result: ListeningResult | null;
          speaking_result: SpeakingResult | null;
          diagnostic_result: DeepDiagnosticResult | null;
          ai_evaluation: AiEvaluationResult | null;
        }>(
          `SELECT blueprint, listening_result, speaking_result, diagnostic_result, ai_evaluation
           FROM first_conversation_assessments
           WHERE student_id=$1`,
          [enrollment.student_id],
        ),
      ]);

      const fwProfile = frameworkSeedRes.rows[0]?.learner_profile_json ?? null;
      const entryRow = entryAssessmentRes.rows[0] ?? null;

      let seededSkillScores: Partial<Record<Skill, number | null>> | null = null;
      let seededNodes: KgSeedNode[] = [];

      if (fwProfile && typeof fwProfile === 'object') {
        const parsedScores = extractMeasuredFrameworkSkillScores(fwProfile);
        if (parsedScores) {
          seededSkillScores = parsedScores;
        }
        const rawNodes = fwProfile['kg_seed_nodes'];
        if (Array.isArray(rawNodes)) {
          seededNodes = rawNodes.filter(
            (n): n is KgSeedNode =>
              Boolean(n) &&
              typeof n === 'object' &&
              typeof (n as Record<string, unknown>)['node_key'] === 'string' &&
              typeof (n as Record<string, unknown>)['skill'] === 'string' &&
              SKILL_SET.has(String((n as Record<string, unknown>)['skill'])) &&
              typeof (n as Record<string, unknown>)['label'] === 'string' &&
              typeof (n as Record<string, unknown>)['mastery_score'] === 'number',
          );
        }
      }

      if (
        (!seededSkillScores || seededNodes.length === 0) &&
        entryRow &&
        (entryRow.ai_evaluation ||
          entryRow.diagnostic_result ||
          entryRow.listening_result ||
          entryRow.speaking_result)
      ) {
        const derivedProfile = analyzeLearnerGaps({
          student_id: enrollment.student_id,
          assessment_mode: entryRow.ai_evaluation
            ? 'ai_unique'
            : entryRow.diagnostic_result
              ? 'full'
              : 'quick',
          deep_diagnostic: entryRow.diagnostic_result,
          ai_evaluation: entryRow.ai_evaluation,
          quick_check:
            entryRow.listening_result || entryRow.speaking_result
              ? {
                  listening_result: entryRow.listening_result,
                  speaking_result: entryRow.speaking_result,
                }
              : null,
        });
        seededSkillScores ??= derivedProfile.skill_scores;
        if (seededNodes.length === 0) {
          seededNodes = derivedProfile.kg_seed_nodes;
        }
      }

      if (skillScores.length === 0 && seededSkillScores) {
        for (const skill of SKILLS) {
          const pct = seededSkillScores[skill];
          if (typeof pct === 'number' && Number.isFinite(pct)) {
            skillScores.push({
              skill,
              score: scalePercentToRubric(pct, rubricRow),
              rationale: 'Khởi tạo từ chẩn đoán đầu vào & hồ sơ PCE (sơ bộ)',
            });
          }
        }
      }

      if (criterionScores.length === 0 && seededNodes.length > 0) {
        const seenKeys = new Set<string>();
        for (const node of seededNodes.slice(0, 16)) {
          if (node.mastery_state === 'unassessed') continue;
          if (seenKeys.has(node.node_key)) continue;
          seenKeys.add(node.node_key);
          criterionScores.push({
            criterion_id: node.node_key,
            skill: node.skill,
            task_code: 'pce_seed',
            criterion_code: node.category,
            title: node.label,
            score: scalePercentToRubric(node.mastery_score, rubricRow),
            rationale: `Khởi tạo từ đánh giá đầu vào (${node.evidence_source})`,
          });
        }
      }
    }

    // Merge inline post_submit_summary from up to 5 recent graded exam attempts (0 R2 reads).
    // Wrapped in a PostgreSQL SAVEPOINT so a caught query error never aborts an enclosing tx (25P02).
    const recentExamSummaryRes = await runBestEffortWithSavepoint(
      sql,
      'kg_exam_summary',
      async () =>
        (
          await sql.query<{
            id: string;
            post_submit_summary: {
              skill_percents?: Record<string, number>;
              weak_criteria?: Array<{
                skill?: string;
                criterion_code?: string;
                title?: string;
                percent?: number;
              }>;
            } | null;
            submitted_at: Date | string | null;
          }>(
            `SELECT id, post_submit_summary, submitted_at
           FROM exam_attempts
           WHERE enrollment_id = $1
             AND post_submit_summary IS NOT NULL
           ORDER BY submitted_at DESC NULLS LAST, id DESC
           LIMIT 5`,
            [enrollment.id],
          )
        ).rows,
    );

    if (recentExamSummaryRes.ok && recentExamSummaryRes.value.length > 0) {
      const recentExamAttempts = recentExamSummaryRes.value;
      const examSkillSums = new Map<Skill, { sum: number; count: number }>();
      const seenCriterionKeys = new Set(
        criterionScores.map((c) => `${c.skill}:${c.criterion_code.toLowerCase()}`),
      );
      const latestExamTime = recentExamAttempts[0]?.submitted_at
        ? new Date(recentExamAttempts[0].submitted_at).getTime()
        : Number.NEGATIVE_INFINITY;
      const latestAssessmentTime = latestAssessment?.assessed_at
        ? new Date(latestAssessment.assessed_at).getTime()
        : Number.NEGATIVE_INFINITY;

      for (const row of recentExamAttempts) {
        const summary = row.post_submit_summary;
        if (!summary || typeof summary !== 'object') continue;
        if (summary.skill_percents && typeof summary.skill_percents === 'object') {
          for (const skill of SKILLS) {
            const val = summary.skill_percents[skill];
            if (typeof val === 'number' && Number.isFinite(val)) {
              const prev = examSkillSums.get(skill) ?? { sum: 0, count: 0 };
              examSkillSums.set(skill, { sum: prev.sum + val, count: prev.count + 1 });
            }
          }
        }
        if (Array.isArray(summary.weak_criteria)) {
          for (const c of summary.weak_criteria.slice(0, 4)) {
            if (
              !c ||
              typeof c.skill !== 'string' ||
              !SKILL_SET.has(c.skill) ||
              typeof c.criterion_code !== 'string' ||
              typeof c.title !== 'string' ||
              typeof c.percent !== 'number'
            ) {
              continue;
            }
            const normCode = c.criterion_code.trim().toLowerCase();
            if (!normCode) continue;
            const dedupeKey = `${c.skill}:${normCode}`;
            if (seenCriterionKeys.has(dedupeKey)) continue;
            seenCriterionKeys.add(dedupeKey);
            criterionScores.push({
              criterion_id: `exam:${c.skill}:${normCode}`,
              skill: c.skill as Skill,
              task_code: 'exam_rubric',
              criterion_code: c.criterion_code,
              title: c.title.slice(0, 180),
              score: scalePercentToRubric(c.percent, rubricRow),
              rationale: 'Ghi nhận từ tiêu chí yếu trong bài thi thử gần đây',
            });
          }
        }
      }

      const scoreBySkill = new Map(skillScores.map((entry) => [entry.skill, entry]));
      for (const [skill, agg] of examSkillSums.entries()) {
        if (agg.count <= 0) continue;
        const avgPct = agg.sum / agg.count;
        const existing = scoreBySkill.get(skill);
        if (!existing) {
          scoreBySkill.set(skill, {
            skill,
            score: scalePercentToRubric(avgPct, rubricRow),
            rationale: `Tổng hợp từ ${agg.count} bài thi thử gần đây`,
          });
        } else if (Number.isFinite(latestExamTime) && latestExamTime > latestAssessmentTime) {
          const existingPct =
            rubricRow.scale_max > rubricRow.scale_min
              ? ((existing.score - rubricRow.scale_min) /
                  (rubricRow.scale_max - rubricRow.scale_min)) *
                100
              : avgPct;
          const blendedPct = existingPct * 0.65 + avgPct * 0.35;
          scoreBySkill.set(skill, {
            skill,
            score: scalePercentToRubric(blendedPct, rubricRow),
            rationale: `${existing.rationale} · cập nhật sau thi thử`,
          });
        }
      }
      skillScores.splice(0, skillScores.length, ...scoreBySkill.values());
    }

    // Merge recent reviewed homework mastery signals (`homework_progress_signals`) into Knowledge Graph.
    const recentHomeworkSignalsRes = await runBestEffortWithSavepoint(
      sql,
      'kg_homework_signals',
      async () =>
        (
          await sql.query<{
            id: string;
            skill: string | null;
            score_pct: number;
            error_tags_json: unknown;
            synced_at: Date | string;
          }>(
            `SELECT id, skill, score_pct::float8 AS score_pct, error_tags_json, synced_at
             FROM homework_progress_signals
             WHERE enrollment_id = $1
             ORDER BY synced_at DESC, id DESC
             LIMIT 10`,
            [enrollment.id],
          )
        ).rows,
    );

    if (recentHomeworkSignalsRes.ok && recentHomeworkSignalsRes.value.length > 0) {
      const hwSkillSums = new Map<Skill, { sum: number; count: number }>();
      const seenHwCriteria = new Set(
        criterionScores.map((c) => `${c.skill}:${c.criterion_code.toLowerCase()}`),
      );
      for (const hw of recentHomeworkSignalsRes.value) {
        const hwSkill: Skill =
          hw.skill && SKILL_SET.has(hw.skill) ? (hw.skill as Skill) : 'writing';
        if (typeof hw.score_pct === 'number' && Number.isFinite(hw.score_pct)) {
          const prev = hwSkillSums.get(hwSkill) ?? { sum: 0, count: 0 };
          hwSkillSums.set(hwSkill, { sum: prev.sum + hw.score_pct, count: prev.count + 1 });
        }
        const tags = Array.isArray(hw.error_tags_json)
          ? (hw.error_tags_json as unknown[]).filter(
              (t): t is string => typeof t === 'string' && t.trim().length > 0,
            )
          : [];
        for (const [idx, tag] of tags.slice(0, 4).entries()) {
          const cleanTag = tag.trim().slice(0, 180);
          const dedupeKey = `${hwSkill}:hw_${cleanTag.toLowerCase()}`;
          if (seenHwCriteria.has(dedupeKey)) continue;
          seenHwCriteria.add(dedupeKey);
          criterionScores.push({
            criterion_id: `homework:${hw.id}:${idx + 1}`,
            skill: hwSkill,
            task_code: 'homework_review',
            criterion_code: `hw_${cleanTag.toLowerCase().slice(0, 48)}`,
            title: cleanTag,
            score: scalePercentToRubric(Math.min(60, hw.score_pct), rubricRow),
            rationale: 'Ghi nhận từ nhận xét chấm bài tập về nhà gần đây',
          });
        }
      }
      const scoreBySkill = new Map(skillScores.map((entry) => [entry.skill, entry]));
      for (const [skill, agg] of hwSkillSums.entries()) {
        if (agg.count <= 0) continue;
        const avgPct = agg.sum / agg.count;
        const existing = scoreBySkill.get(skill);
        if (!existing) {
          scoreBySkill.set(skill, {
            skill,
            score: scalePercentToRubric(avgPct, rubricRow),
            rationale: `Tổng hợp từ ${agg.count} bài tập về nhà đã chấm`,
          });
        } else {
          const existingPct =
            rubricRow.scale_max > rubricRow.scale_min
              ? ((existing.score - rubricRow.scale_min) /
                  (rubricRow.scale_max - rubricRow.scale_min)) *
                100
              : avgPct;
          const blendedPct = existingPct * 0.75 + avgPct * 0.25;
          scoreBySkill.set(skill, {
            skill,
            score: scalePercentToRubric(blendedPct, rubricRow),
            rationale: `${existing.rationale} · cập nhật sau BTVN`,
          });
        }
      }
      skillScores.splice(0, skillScores.length, ...scoreBySkill.values());
    }

    const planItems = planRow
      ? (
          await sql.query<{
            id: string;
            skill: Skill;
            objective: string;
            target_score: number | null;
            target_date: string | null;
            stage_status: 'not_started' | 'in_progress' | 'completed';
            latest_attainment: AttainmentLevel | null;
            evidence_count: number;
          }>(
            `SELECT i.id,i.skill,i.objective,i.target_score::float8 AS target_score,
                    CASE WHEN i.target_date IS NULL THEN NULL ELSE to_char(i.target_date,'YYYY-MM-DD') END AS target_date,
                    COALESCE(sp.status,'not_started') AS stage_status,
                    (
                      SELECT ge.attainment
                      FROM learning_goal_evidence ge
                      WHERE ge.item_id=i.id
                      ORDER BY ge.created_at DESC,ge.id DESC
                      LIMIT 1
                    ) AS latest_attainment,
                    (
                      SELECT COUNT(*)::int FROM learning_goal_evidence ge WHERE ge.item_id=i.id
                    ) AS evidence_count
             FROM learning_plan_items i
             LEFT JOIN learning_stage_progress sp ON sp.item_id=i.id
             WHERE i.plan_id=$1
             ORDER BY i.sequence_no ASC
             LIMIT 30`,
            [planRow.id],
          )
        ).rows
      : [];

    const lessonErrors = (
      await sql.query<{
        id: string;
        lesson_id: string;
        category: 'pronunciation' | 'grammar' | 'vocabulary' | 'fluency';
        learner_expression: string;
        corrected_expression: string;
        explanation: string;
      }>(
        `SELECT ei.id,ei.lesson_id,ei.category,ei.learner_expression,ei.corrected_expression,ei.explanation
         FROM lesson_error_items ei
         JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1 AND l.status='completed'
         ORDER BY l.starts_at DESC,ei.sequence_no ASC
         LIMIT 30`,
        [enrollment.id],
      )
    ).rows;

    const lessonTakeaways = (
      await sql.query<{
        id: string;
        lesson_id: string;
        phrase: string;
        usage_note: string;
      }>(
        `SELECT lt.id,lt.lesson_id,lt.phrase,lt.usage_note
         FROM lesson_takeaways lt
         JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1 AND l.status='completed'
         ORDER BY l.starts_at DESC,lt.sequence_no ASC
         LIMIT 25`,
        [enrollment.id],
      )
    ).rows;

    const reviewCards = (
      await sql.query<{
        id: string;
        source_type: ReviewCardSourceType;
        source_id: string;
        skill: Skill;
        category: string;
        prompt_front: string;
        answer_back: string;
        example_sentence: string | null;
        leitner_box: number;
        due_at: string;
        last_reviewed_at: string | null;
        repetitions: number;
        lapses: number;
        status: ReviewCardStatus;
        fsrs_state: FsrsState;
        fsrs_stability: number;
        fsrs_difficulty: number;
        fsrs_elapsed_days: number;
        fsrs_scheduled_days: number;
        fsrs_step: number;
      }>(
        `SELECT c.id,c.source_type,c.source_id,c.skill,c.category,c.prompt_front,c.answer_back,
                c.example_sentence,c.leitner_box,
                ${TS('c.due_at', 'due_at')},
                ${TS('c.last_reviewed_at', 'last_reviewed_at')},
                c.repetitions,c.lapses,c.status,c.fsrs_state,
                c.fsrs_stability::float8 AS fsrs_stability,
                c.fsrs_difficulty::float8 AS fsrs_difficulty,
                c.fsrs_elapsed_days,c.fsrs_scheduled_days,c.fsrs_step
         FROM ai_practice_review_cards c
         WHERE c.enrollment_id=$1 AND c.status <> 'archived'
         ORDER BY (CASE WHEN c.status='active' THEN 0 ELSE 1 END) ASC,
                  c.due_at ASC,
                  c.lapses DESC,
                  c.updated_at DESC
         LIMIT 60`,
        [enrollment.id],
      )
    ).rows;

    const recentPracticeScores = (
      await sql.query<{ skill: Skill; score: number }>(
        `SELECT DISTINCT ON (s.skill)
                s.skill,
                a.overall_band_estimate::float8 AS score
         FROM ai_practice_attempts a
         JOIN ai_practice_sessions s ON s.id=a.session_id
         WHERE s.enrollment_id=$1
           AND s.student_id=$2
           AND a.status='succeeded'
           AND a.overall_band_estimate IS NOT NULL
           AND COALESCE(a.rubric_version, s.rubric_version)=$3
         ORDER BY s.skill,a.completed_at DESC NULLS LAST,a.created_at DESC,a.attempt_number DESC,a.id DESC`,
        [enrollment.id, enrollment.student_id, rubricRow.version],
      )
    ).rows;

    return {
      enrollment_id: enrollment.id,
      course_title: enrollment.course_title_snapshot,
      learner_label: enrollment.learner_label,
      rubric: rubricRow,
      skill_scores: skillScores,
      criterion_scores: criterionScores,
      plan_items: planItems,
      lesson_errors: lessonErrors,
      lesson_takeaways: lessonTakeaways,
      review_cards: reviewCards,
      recent_practice_scores: recentPracticeScores,
    };
  }
}
