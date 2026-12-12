import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { enrollmentFor, resolveEnrollmentViewerAccess } from '../../academics/academics.public';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { ProgressRepository } from '../infrastructure/progress.repository';
import { RubricsRepository } from '../infrastructure/rubrics.repository';
import {
  compareMeasurements,
  SKILLS,
  type Skill,
  type SkillScore,
} from '../domain/learning-policy';
import {
  CEFR_LEVELS,
  toRubricMetadata,
  type CefrLevel,
  type RubricMetadata,
} from '../domain/rubrics';

const RECOMMENDED_MILESTONE_CADENCE_LESSONS = 8;
const VALID_CEFR_SET = new Set<string>(CEFR_LEVELS);
const CEFR_MIDPOINT_PCT: Readonly<Record<string, number>> = {
  'Pre-A1': 15,
  A1: 25,
  A2: 42,
  B1: 57,
  B2: 72,
  C1: 84,
  C2: 94,
};

function parseCefr(raw: unknown): CefrLevel | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return VALID_CEFR_SET.has(trimmed) ? (trimmed as CefrLevel) : null;
}

function cefrFromPercent(pct: number | null): CefrLevel | null {
  if (pct === null || !Number.isFinite(pct)) return null;
  if (pct < 20) return 'Pre-A1';
  if (pct < 35) return 'A1';
  if (pct < 50) return 'A2';
  if (pct < 65) return 'B1';
  if (pct < 78) return 'B2';
  if (pct < 89) return 'C1';
  return 'C2';
}

function deterministicBaselineId(enrollmentId: string, rubricVersion: string): string {
  const hex = createHash('sha256')
    .update(`placement-baseline:${enrollmentId}:${rubricVersion}`)
    .digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

function scalePercentToRubricStep(
  pct: number,
  rubric: Pick<RubricMetadata, 'scale_min' | 'scale_max' | 'step'>,
): number {
  const clamped = Math.max(0, Math.min(100, pct));
  const raw = rubric.scale_min + ((rubric.scale_max - rubric.scale_min) * clamped) / 100;
  const step = rubric.step > 0 ? rubric.step : 0.01;
  const snapped = Math.round((raw - rubric.scale_min) / step) * step + rubric.scale_min;
  const bounded = Math.max(rubric.scale_min, Math.min(rubric.scale_max, snapped));
  return Math.round(bounded * 100) / 100;
}

function numOrNull(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function extractPlacementSkillPercents(input: {
  aiEvaluation?: Record<string, unknown> | null | undefined;
  diagnosticResult?: Record<string, unknown> | null | undefined;
  listeningResult?: Record<string, unknown> | null | undefined;
  speakingResult?: Record<string, unknown> | null | undefined;
  pceLearnerProfile?: Record<string, unknown> | null | undefined;
}): Partial<Record<Skill, number>> | null {
  const percents: Partial<Record<Skill, number>> = {};

  if (input.aiEvaluation && typeof input.aiEvaluation === 'object') {
    const ev = input.aiEvaluation;
    // Explicit per-skill scores or CEFR levels (never backfilled from overall_score/overall_cefr)
    const l =
      numOrNull(ev['listening_score']) ??
      CEFR_MIDPOINT_PCT[String(ev['listening_cefr'] ?? '')] ??
      null;
    const r =
      numOrNull(ev['reading_score']) ?? CEFR_MIDPOINT_PCT[String(ev['reading_cefr'] ?? '')] ?? null;
    const w =
      numOrNull(ev['writing_score']) ?? CEFR_MIDPOINT_PCT[String(ev['writing_cefr'] ?? '')] ?? null;
    const s =
      numOrNull(ev['speaking_score']) ??
      CEFR_MIDPOINT_PCT[String(ev['speaking_cefr'] ?? '')] ??
      null;
    if (l !== null) percents.listening = l;
    if (s !== null) percents.speaking = s;
    if (r !== null) percents.reading = r;
    if (w !== null) percents.writing = w;

    // Native ai-placement-v1/v2 evaluation payload (`skill_scores` + `writing`)
    const rawSkillScores =
      ev['skill_scores'] &&
      typeof ev['skill_scores'] === 'object' &&
      !Array.isArray(ev['skill_scores'])
        ? (ev['skill_scores'] as Record<string, unknown>)
        : null;
    if (rawSkillScores && percents.reading === undefined) {
      const grammarVocab = numOrNull(rawSkillScores['grammar_vocab']);
      const cloze = numOrNull(rawSkillScores['cloze']);
      const readingSingle = numOrNull(rawSkillScores['reading_single']);
      const readingDouble = numOrNull(rawSkillScores['reading_double']);
      const readingLegacy = numOrNull(rawSkillScores['reading']);
      if (
        grammarVocab !== null &&
        cloze !== null &&
        readingSingle !== null &&
        readingDouble !== null
      ) {
        percents.reading = Math.max(
          0,
          Math.min(
            100,
            Math.round(
              grammarVocab * 0.2 + cloze * 0.2 + readingSingle * 0.35 + readingDouble * 0.25,
            ),
          ),
        );
      } else if (grammarVocab !== null && readingLegacy !== null) {
        percents.reading = Math.max(
          0,
          Math.min(100, Math.round(readingLegacy * 0.6 + grammarVocab * 0.4)),
        );
      }
    }

    const rawWriting =
      ev['writing'] && typeof ev['writing'] === 'object' && !Array.isArray(ev['writing'])
        ? (ev['writing'] as Record<string, unknown>)
        : null;
    if (percents.writing === undefined && rawWriting && rawWriting['status'] === 'scored') {
      const writingScore = numOrNull(rawWriting['score']);
      if (writingScore !== null) {
        percents.writing = Math.max(0, Math.min(100, writingScore));
      }
    }
  }

  if (input.diagnosticResult && typeof input.diagnosticResult === 'object') {
    const diag = input.diagnosticResult;
    const skillBreakdown =
      diag['skill_breakdown'] && typeof diag['skill_breakdown'] === 'object'
        ? (diag['skill_breakdown'] as Record<string, unknown>)
        : null;
    const listeningTotal = numOrNull(diag['listening_total']);
    const listeningCorrect = numOrNull(diag['listening_correct']);
    const readingTotal = numOrNull(diag['reading_total']);
    const readingCorrect = numOrNull(diag['reading_correct']);

    const l =
      listeningTotal !== null && listeningTotal > 0 && listeningCorrect !== null
        ? Math.max(0, Math.min(100, Math.round((listeningCorrect / listeningTotal) * 100)))
        : (numOrNull(diag['listening_percent']) ??
          numOrNull(
            (skillBreakdown?.['listening'] as Record<string, unknown> | undefined)?.['percent'],
          ));
    const r =
      readingTotal !== null && readingTotal > 0 && readingCorrect !== null
        ? Math.max(0, Math.min(100, Math.round((readingCorrect / readingTotal) * 100)))
        : (numOrNull(diag['reading_percent']) ??
          numOrNull(
            (skillBreakdown?.['reading'] as Record<string, unknown> | undefined)?.['percent'],
          ));
    if (l !== null && percents.listening === undefined) percents.listening = l;
    if (r !== null && percents.reading === undefined) percents.reading = r;
  }

  if (input.speakingResult && typeof input.speakingResult === 'object') {
    const criteria = input.speakingResult['criteria'] as Record<string, unknown> | undefined;
    if (criteria && typeof criteria === 'object') {
      const scoreForSignal = (v: unknown) =>
        v === 'observed' ? 70 : v === 'needs_practice' ? 45 : 35;
      const vals = [criteria['task'], criteria['organization'], criteria['intelligibility']]
        .filter((v) => typeof v === 'string')
        .map(scoreForSignal);
      if (vals.length > 0 && percents.speaking === undefined) {
        percents.speaking = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
      }
    }
  }

  if (input.listeningResult && typeof input.listeningResult === 'object') {
    const rawGist = numOrNull(input.listeningResult['gist']);
    const rawDetails = numOrNull(input.listeningResult['details']);
    if (rawGist !== null || rawDetails !== null) {
      const gist = rawGist ?? 0;
      const details = rawDetails ?? 0;
      const pct = Math.max(0, Math.min(100, ((gist + details) / 4) * 100));
      percents.listening = percents.listening ?? pct;
    }
  }

  if (input.pceLearnerProfile && typeof input.pceLearnerProfile === 'object') {
    const estimatedRaw = input.pceLearnerProfile['estimated_skills'];
    const estimatedSet = new Set<string>(
      Array.isArray(estimatedRaw)
        ? estimatedRaw.filter((entry): entry is string => typeof entry === 'string')
        : [],
    );
    const rawScores = input.pceLearnerProfile['skill_scores'];
    if (rawScores && typeof rawScores === 'object' && !Array.isArray(rawScores)) {
      for (const skill of SKILLS) {
        if (percents[skill] !== undefined || estimatedSet.has(skill)) continue;
        const val = numOrNull((rawScores as Record<string, unknown>)[skill]);
        if (val !== null) percents[skill] = val;
      }
    }
  }

  const knownVals = SKILLS.map((sk) => percents[sk]).filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v),
  );
  if (knownVals.length === 0) return null;

  return percents;
}

/**
 * Pure helper mapping completed Placement / PCE entry evidence into measured rubric baseline scores.
 * Unmeasured skills are omitted rather than fabricated.
 */
export function derivePlacementBaselineScores(input: {
  rubric: Pick<RubricMetadata, 'version' | 'scale_min' | 'scale_max' | 'step'>;
  aiEvaluation?: Record<string, unknown> | null | undefined;
  diagnosticResult?: Record<string, unknown> | null | undefined;
  listeningResult?: Record<string, unknown> | null | undefined;
  speakingResult?: Record<string, unknown> | null | undefined;
  pceLearnerProfile?: Record<string, unknown> | null | undefined;
}): SkillScore[] | null {
  const percents = extractPlacementSkillPercents(input);
  if (!percents) return null;
  const scores: SkillScore[] = [];
  for (const skill of SKILLS) {
    const pct = percents[skill];
    if (typeof pct !== 'number' || !Number.isFinite(pct)) continue;
    scores.push({
      skill,
      score: scalePercentToRubricStep(pct, input.rubric),
      rationale: 'Tự động khởi tạo từ kết quả đánh giá đầu vào (Placement).',
    });
  }
  return scores.length > 0 ? scores : null;
}

export interface MilestoneReassessmentStatus {
  reassessment_due: boolean;
  lessons_since_last_assessment: number;
  recommended_cadence_lessons: number;
  next_milestone_label: string;
}

/**
 * Pure Periodic Milestone Re-assessment status calculator (default cadence: every 8 completed lessons).
 */
export function computeMilestoneReassessmentStatus(input: {
  totalCompletedLessons: number;
  lessonsAtLastAssessment: number;
  cadenceLessons?: number | undefined;
  openCheckpointDue?: boolean | undefined;
}): MilestoneReassessmentStatus {
  const cadence = Math.max(
    1,
    Math.trunc(input.cadenceLessons ?? RECOMMENDED_MILESTONE_CADENCE_LESSONS),
  );
  const total = Math.max(0, Math.trunc(input.totalCompletedLessons));
  const baselineCount = Math.max(0, Math.min(total, Math.trunc(input.lessonsAtLastAssessment)));
  const since = Math.max(0, total - baselineCount);
  const reassessmentDue = Boolean(input.openCheckpointDue) || since >= cadence;

  const targetMilestoneLessons = reassessmentDue
    ? Math.max(cadence, Math.floor(total / cadence) * cadence)
    : Math.max(cadence, baselineCount + cadence);
  const remaining = Math.max(0, targetMilestoneLessons - total);
  const nextMilestoneLabel = reassessmentDue
    ? `Mốc tái đánh giá ${targetMilestoneLessons} buổi (đã đến hạn)`
    : `Mốc tái đánh giá ${targetMilestoneLessons} buổi (còn ${remaining} buổi)`;

  return {
    reassessment_due: reassessmentDue,
    lessons_since_last_assessment: since,
    recommended_cadence_lessons: cadence,
    next_milestone_label: nextMilestoneLabel,
  };
}

export interface ProgressTimelinePoint {
  id: string;
  recorded_at: string;
  source: 'placement' | 'assessment' | 'pce_stage5' | 'exam' | 'lesson_milestone';
  label: string;
  cefr_level: CefrLevel | null;
  overall_score: number | null;
  skills: Record<Skill, number | null>;
}

export interface ProgressTimelineView {
  enrollment_id: string;
  current_cefr: CefrLevel | null;
  target_cefr: CefrLevel | null;
  total_completed_lessons: number;
  total_study_hours: number;
  reassessment_due: boolean;
  lessons_since_last_assessment: number;
  recommended_cadence_lessons: number;
  next_milestone_label: string;
  points: ProgressTimelinePoint[];
}

@Injectable()
export class ProgressService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AssessmentsRepository) private readonly assessments: AssessmentsRepository,
    @Inject(ProgressRepository) private readonly progress: ProgressRepository,
    @Inject(RubricsRepository)
    private readonly rubrics: RubricsRepository = new RubricsRepository(),
  ) {}

  /**
   * Idempotently auto-seeds a baseline `assessments` row (`source_kind='placement_auto'`)
   * from completed Placement when a `direct_skill` rubric has zero published assessments yet.
   */
  private async seedPlacementBaselineIfMissing(
    enrollmentId: string,
    studentId: string,
    mentorId: string,
    rubric: RubricMetadata,
    scores: readonly SkillScore[],
    assessedAt: Date,
  ): Promise<void> {
    if (rubric.aggregation_rule !== 'direct_skill' || scores.length !== SKILLS.length) return;
    try {
      await this.db.transaction(async (tx) => {
        await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 913001))`, [
          `placement-baseline:${enrollmentId}:${rubric.version}`,
        ]);
        const existing = await tx.query<{ id: string }>(
          `SELECT id FROM assessments
           WHERE enrollment_id = $1 AND rubric_version = $2 AND status = 'published'
           LIMIT 1`,
          [enrollmentId, rubric.version],
        );
        if (existing.rows.length > 0) return;

        const mentorExists = await tx.query<{ user_id: string }>(
          'SELECT user_id FROM teacher_profiles WHERE user_id = $1 LIMIT 1',
          [mentorId],
        );
        if (mentorExists.rows.length === 0) return;

        const assessmentId = randomUUID();
        await tx.query(
          `INSERT INTO assessments (
             id, enrollment_id, assessor_id, rubric_version, status, assessed_at, comment, source_kind
           ) VALUES ($1, $2, $3, $4, 'draft', $5, $6, 'placement_auto')`,
          [
            assessmentId,
            enrollmentId,
            mentorId,
            rubric.version,
            assessedAt,
            'Baseline tự động đồng bộ từ bài kiểm tra đầu vào (Placement).',
          ],
        );
        await this.assessments.replaceScores(tx, assessmentId, scores);
        await tx.query(
          `UPDATE assessments
           SET status = 'published', published_at = $2, version = version + 1
           WHERE id = $1`,
          [assessmentId, assessedAt],
        );
      });
    } catch {
      // Never fail progress read if auto-seed encounters a race or read-only fixture constraint;
      // the in-memory placement fallback below still guarantees non-null baseline.
    }
  }

  async get(actor: Actor, enrollmentId: string, rubricVersion: string) {
    // First pass: check if an idempotent placement baseline should be persisted before taking the REPEATABLE READ snapshot.
    const precheck = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, enrollmentId);
      const rubric = await this.rubrics.find(tx, rubricVersion);
      if (!rubric) throw new AppError(422, 'INVALID_RUBRIC');
      const effective = await this.assessments.effective(tx, enrollmentId, rubricVersion);
      if (effective.length > 0 || typeof this.progress.findPlacementEvidence !== 'function') {
        return { shouldSeed: false as const };
      }
      const evidence = await this.progress.findPlacementEvidence(
        tx,
        enrollment.student_id,
        enrollmentId,
      );
      if (!evidence.placement && !evidence.pceLearnerProfile) {
        return { shouldSeed: false as const };
      }
      const derivedScores = derivePlacementBaselineScores({
        rubric,
        aiEvaluation: evidence.placement?.ai_evaluation ?? null,
        diagnosticResult: evidence.placement?.diagnostic_result ?? null,
        listeningResult: evidence.placement?.listening_result ?? null,
        speakingResult: evidence.placement?.speaking_result ?? null,
        pceLearnerProfile: evidence.pceLearnerProfile ?? null,
      });
      if (!derivedScores) return { shouldSeed: false as const };
      const assessedAt = evidence.placement?.recorded_at
        ? new Date(evidence.placement.recorded_at)
        : enrollment.created_at;
      return {
        shouldSeed: true as const,
        enrollment,
        rubric,
        derivedScores,
        assessedAt: Number.isNaN(assessedAt.getTime()) ? new Date() : assessedAt,
      };
    });

    if (precheck.shouldSeed) {
      await this.seedPlacementBaselineIfMissing(
        enrollmentId,
        precheck.enrollment.student_id,
        precheck.enrollment.mentor_id,
        precheck.rubric,
        precheck.derivedScores,
        precheck.assessedAt,
      );
    }

    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, enrollmentId);
      const rubric = await this.rubrics.find(tx, rubricVersion);
      if (!rubric) throw new AppError(422, 'INVALID_RUBRIC');
      const effective = await this.assessments.effective(tx, enrollmentId, rubricVersion);
      const scores = await this.assessments.scoresFor(
        tx,
        effective.map((row) => row.id),
      );
      const measurements = effective.map((row) => ({
        id: row.id,
        assessed_at: row.assessed_at,
        scores: scores.get(row.id) ?? [],
      }));

      // Seamless fallback for analytic rubrics (e.g. ielts-academic-v1) or if DB seed was skipped.
      if (measurements.length === 0 && typeof this.progress.findPlacementEvidence === 'function') {
        const evidence = await this.progress.findPlacementEvidence(
          tx,
          enrollment.student_id,
          enrollmentId,
        );
        const derivedScores = derivePlacementBaselineScores({
          rubric,
          aiEvaluation: evidence.placement?.ai_evaluation ?? null,
          diagnosticResult: evidence.placement?.diagnostic_result ?? null,
          listeningResult: evidence.placement?.listening_result ?? null,
          speakingResult: evidence.placement?.speaking_result ?? null,
          pceLearnerProfile: evidence.pceLearnerProfile ?? null,
        });
        if (derivedScores) {
          const assessedAt = evidence.placement?.recorded_at
            ? new Date(evidence.placement.recorded_at)
            : enrollment.created_at;
          measurements.push({
            id: deterministicBaselineId(enrollmentId, rubricVersion),
            assessed_at: Number.isNaN(assessedAt.getTime()) ? new Date() : assessedAt,
            scores: derivedScores,
          });
        }
      }

      return {
        enrollment_id: enrollmentId,
        rubric_version: rubricVersion,
        rubric: toRubricMetadata(rubric),
        ...compareMeasurements(measurements, rubric.aggregation_rule),
        ...(await this.progress.totals(tx, enrollmentId)),
      };
    });
  }

  async getTimeline(actor: Actor, enrollmentId: string): Promise<ProgressTimelineView> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const access = await resolveEnrollmentViewerAccess(tx, actor, enrollmentId);

      const evidence = await this.progress.findPlacementEvidence(
        tx,
        access.studentId,
        enrollmentId,
      );
      const data = await this.progress.loadTimelineData(tx, enrollmentId, access.studentId);

      const points: ProgressTimelinePoint[] = [];

      // 1. Placement point
      const placementPercents = extractPlacementSkillPercents({
        aiEvaluation: evidence.placement?.ai_evaluation ?? null,
        diagnosticResult: evidence.placement?.diagnostic_result ?? null,
        listeningResult: evidence.placement?.listening_result ?? null,
        speakingResult: evidence.placement?.speaking_result ?? null,
        pceLearnerProfile: evidence.pceLearnerProfile ?? null,
      });
      let hasRawPlacementPoint = false;
      if (placementPercents) {
        const vals = SKILLS.map((s) => placementPercents[s]).filter(
          (v): v is number => typeof v === 'number' && Number.isFinite(v),
        );
        const overall =
          vals.length > 0
            ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10
            : null;
        const cefr =
          parseCefr(evidence.placement?.ai_evaluation?.['overall_cefr']) ??
          parseCefr(evidence.placement?.ai_evaluation?.['indicative_band']) ??
          parseCefr(evidence.placement?.diagnostic_result?.['cefr_level']) ??
          parseCefr(evidence.placement?.diagnostic_result?.['indicative_band']) ??
          parseCefr(evidence.pceEntryCefr) ??
          cefrFromPercent(overall);
        const recordedAt = evidence.placement?.recorded_at ?? new Date().toISOString();
        points.push({
          id: deterministicBaselineId(enrollmentId, 'timeline-placement'),
          recorded_at: recordedAt,
          source: 'placement',
          label: 'Đánh giá đầu vào (Placement)',
          cefr_level: cefr,
          overall_score: overall,
          skills: {
            listening: placementPercents.listening ?? null,
            speaking: placementPercents.speaking ?? null,
            reading: placementPercents.reading ?? null,
            writing: placementPercents.writing ?? null,
          },
        });
        hasRawPlacementPoint = true;
      }

      // 2. Official published assessments (skipping duplicate auto-seeded placement row if raw placement point already emitted)
      for (const a of data.assessments) {
        if (a.source_kind === 'placement_auto' && hasRawPlacementPoint) {
          continue;
        }
        const span = a.scale_max > a.scale_min ? a.scale_max - a.scale_min : 100;
        const skillMap: Record<Skill, number | null> = {
          listening: null,
          speaking: null,
          reading: null,
          writing: null,
        };
        const normalizedVals: number[] = [];
        for (const s of a.scores) {
          if (!SKILLS.includes(s.skill as Skill)) continue;
          const pct =
            Math.round(Math.max(0, Math.min(100, ((s.score - a.scale_min) / span) * 100)) * 10) /
            10;
          skillMap[s.skill as Skill] = pct;
          normalizedVals.push(pct);
        }
        const overall =
          normalizedVals.length > 0
            ? Math.round((normalizedVals.reduce((x, y) => x + y, 0) / normalizedVals.length) * 10) /
              10
            : null;
        points.push({
          id: a.id,
          recorded_at: a.assessed_at,
          source: a.source_kind === 'placement_auto' ? 'placement' : 'assessment',
          label:
            a.source_kind === 'placement_auto'
              ? 'Đánh giá đầu vào (Baseline)'
              : `Đánh giá chính thức (${a.rubric_version})`,
          cefr_level: cefrFromPercent(overall),
          overall_score: overall,
          skills: skillMap,
        });
      }

      // 3. PCE Stage 5 graded evaluations
      for (const ev of data.pceEvaluations) {
        const rawSkills = ev.skill_scores_json ?? {};
        const skillMap: Record<Skill, number | null> = {
          listening: numOrNull(rawSkills['listening']),
          speaking: numOrNull(rawSkills['speaking']),
          reading: numOrNull(rawSkills['reading']),
          writing: numOrNull(rawSkills['writing']),
        };
        const overall =
          typeof ev.overall_score === 'number' && Number.isFinite(ev.overall_score)
            ? Math.round(ev.overall_score * 10) / 10
            : null;
        points.push({
          id: ev.id,
          recorded_at: ev.recorded_at,
          source: 'pce_stage5',
          label: `Đánh giá Chặng ${ev.module_index}: ${ev.module_title}`,
          cefr_level: parseCefr(ev.achieved_cefr) ?? cefrFromPercent(overall),
          overall_score: overall,
          skills: skillMap,
        });
      }

      // 4. Exam / CAT attempts
      for (const ex of data.exams) {
        const summary = ex.post_submit_summary ?? {};
        const rawSkillPct =
          summary['skill_percents'] && typeof summary['skill_percents'] === 'object'
            ? (summary['skill_percents'] as Record<string, unknown>)
            : {};
        const skillMap: Record<Skill, number | null> = {
          listening: numOrNull(rawSkillPct['listening']),
          speaking: numOrNull(rawSkillPct['speaking']),
          reading: numOrNull(rawSkillPct['reading']),
          writing: numOrNull(rawSkillPct['writing']),
        };
        const overall = Math.round(Math.max(0, Math.min(100, ex.percent_score)) * 10) / 10;
        points.push({
          id: ex.id,
          recorded_at: ex.recorded_at,
          source: 'exam',
          label: `Bài thi: ${ex.paper_title}`,
          cefr_level: cefrFromPercent(overall),
          overall_score: overall,
          skills: skillMap,
        });
      }

      // 5. Lesson attendance milestones (1st, every 4th, and latest completed lesson)
      const totalCompletedLessons = data.completedLessons.length;
      const totalMinutes = data.completedLessons.reduce((sum, l) => sum + l.duration_minutes, 0);
      const totalStudyHours = Math.round((totalMinutes / 60) * 10) / 10;

      for (let i = 0; i < data.completedLessons.length; i++) {
        const lessonNum = i + 1;
        const isMilestone =
          lessonNum === 1 || lessonNum % 4 === 0 || lessonNum === totalCompletedLessons;
        if (!isMilestone) continue;
        const l = data.completedLessons[i];
        if (!l) continue;
        points.push({
          id: l.id,
          recorded_at: l.ended_at,
          source: 'lesson_milestone',
          label: `Hoàn thành buổi học 1-1 thứ ${lessonNum}`,
          cefr_level: null,
          overall_score: null,
          skills: { listening: null, speaking: null, reading: null, writing: null },
        });
      }

      points.sort((a, b) => {
        const ta = Date.parse(a.recorded_at);
        const tb = Date.parse(b.recorded_at);
        if (ta !== tb) return ta - tb;
        return a.id.localeCompare(b.id);
      });

      // Compute lessons completed up to the latest formal assessment (manual assessment or PCE Stage 5 eval).
      const formalTimestamps: number[] = [];
      for (const a of data.assessments) {
        if (a.source_kind !== 'placement_auto') {
          formalTimestamps.push(Date.parse(a.assessed_at));
        }
      }
      for (const ev of data.pceEvaluations) {
        formalTimestamps.push(Date.parse(ev.recorded_at));
      }
      const latestFormalMs =
        formalTimestamps.length > 0 ? Math.max(...formalTimestamps) : Number.NEGATIVE_INFINITY;
      const lessonsAtLastAssessment = Number.isFinite(latestFormalMs)
        ? data.completedLessons.filter((l) => Date.parse(l.ended_at) <= latestFormalMs).length
        : 0;

      const milestone = computeMilestoneReassessmentStatus({
        totalCompletedLessons,
        lessonsAtLastAssessment,
        cadenceLessons: RECOMMENDED_MILESTONE_CADENCE_LESSONS,
        openCheckpointDue: data.openCheckpointDue,
      });

      const latestCefrPoint = [...points].reverse().find((p) => p.cefr_level !== null);
      const currentCefr = latestCefrPoint?.cefr_level ?? parseCefr(evidence.pceEntryCefr) ?? null;
      const targetCefr =
        parseCefr(evidence.studentTargetCefr) ??
        parseCefr(evidence.pceTargetCefr) ??
        parseCefr(evidence.courseCefrTo) ??
        null;

      return {
        enrollment_id: enrollmentId,
        current_cefr: currentCefr,
        target_cefr: targetCefr,
        total_completed_lessons: totalCompletedLessons,
        total_study_hours: totalStudyHours,
        ...milestone,
        points,
      };
    });
  }
}
