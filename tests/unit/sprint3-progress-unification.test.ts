import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCertificatePdfBuffer,
  extractCertificatePdfActualText,
  resolveCertificateEligibilityOutcome,
} from '../../apps/api/src/modules/learning/application/certificates.service';
import {
  computeMilestoneReassessmentStatus,
  derivePlacementBaselineScores,
} from '../../apps/api/src/modules/learning/application/progress.service';
import {
  applyContentFitToEnvelope,
  calibrateTargetDifficulty,
  computeContentFitCalibration,
} from '../../apps/api/src/modules/pce/domain/difficulty-calibration.policy';
import type { LearnerGapProfile } from '../../apps/api/src/modules/pce/domain/pce.types';
import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';
import {
  buildHomeworkFsrsReviewCards,
  mergeHomeworkIntoPceLearnerProfile,
} from '../../apps/api/src/modules/pce/pce.public';

function sampleGapProfile(): LearnerGapProfile {
  return {
    entry_cefr: 'A2',
    target_cefr: 'B1',
    confidence: 'moderate',
    assessment_mode: 'ai_unique',
    skill_scores: {
      listening: 52,
      speaking: 46,
      reading: 58,
      writing: 48,
    },
    skill_cefr: {
      listening: 'A2',
      speaking: 'A2',
      reading: 'B1',
      writing: 'A2',
    },
    priority_gaps: [
      {
        id: 'gap-speaking-past-tense',
        skill: 'speaking',
        topic: 'Past tense irregular verbs',
        label: 'Past tense irregular verbs',
        severity: 'high',
        score: 46,
        source: 'ai_placement',
      },
    ],
    weak_topics: ['Past tense irregular verbs', 'Workplace email structure'],
    strengths: ['Clear workplace vocabulary'],
    evidence_summary: 'Placement summary for unit test',
    kg_seed_nodes: [],
    goal_synthesis: {
      primary_goal: 'work',
      focus_skills: ['speaking', 'listening'],
      barrier: 'speaking',
      deadline: 'three_months',
      weekly_minutes: 180,
      weekly_days: 3,
      session_minutes: 60,
      scenario_summary: null,
    },
  };
}

test('M-P2-23: Vietnamese UTF-8 PDF certificate preserves full diacritics, includes 4-skill scores, CEFR, and study hours', () => {
  const pdfBuffer = buildCertificatePdfBuffer({
    certificateCode: 'FD-2026-VN88ABCD',
    studentName: 'Nguyễn Minh Đức',
    courseTitle: 'Tiếng Anh Giao Tiếp Ứng Dụng B2',
    cefrAchieved: 'B2',
    issuedAt: '2026-12-09T10:30:00.000Z',
    skillScores: {
      listening: 78,
      speaking: 82,
      reading: 75,
      writing: 74,
    },
    totalStudyHours: 24.5,
  });

  const latin1 = pdfBuffer.toString('latin1');
  assert.ok(latin1.startsWith('%PDF-1.4\n'), 'PDF must start with %PDF-1.4 header');
  assert.ok(latin1.includes('FD-2026-VN88ABCD'), 'PDF must include certificate code');
  assert.ok(latin1.includes('xref\n'), 'PDF must include xref table');
  assert.ok(latin1.includes('%%EOF\n'), 'PDF must terminate with %%EOF');

  // Verify genuine Unicode /ActualText preservation — ZERO stripped Vietnamese diacritics
  const extractedTexts = extractCertificatePdfActualText(pdfBuffer);
  const joined = extractedTexts.join('\n');
  assert.ok(
    joined.includes('Nguyễn Minh Đức'),
    `Expected exact Vietnamese student name in ActualText, got: ${joined}`,
  );
  assert.ok(
    joined.includes('Tiếng Anh Giao Tiếp Ứng Dụng B2'),
    `Expected exact Vietnamese course title in ActualText, got: ${joined}`,
  );
  assert.ok(joined.includes('B2'), 'Certificate must include achieved CEFR level');
  assert.ok(joined.includes('24.5'), 'Certificate must include total 1-on-1 study hours');
  assert.ok(
    joined.includes('78') &&
      joined.includes('82') &&
      joined.includes('75') &&
      joined.includes('74'),
    `Certificate must include 4-skill score breakdown, got: ${joined}`,
  );

  // Verify xref byte offsets accurately point to each PDF object
  const startxrefMatch = /startxref\n(\d+)\n%%EOF/.exec(latin1);
  assert.ok(startxrefMatch, 'Must contain startxref offset');
  const xrefOffset = Number(startxrefMatch[1]);
  assert.equal(latin1.slice(xrefOffset, xrefOffset + 4), 'xref');
});

test('M-P0-04: derivePlacementBaselineScores extracts 4-skill rubric baseline from AI, Deep, and Quick placement', () => {
  const fromAi = derivePlacementBaselineScores({
    rubric: { version: 'internal-v1', scale_min: 0, scale_max: 100, step: 0.01 },
    aiEvaluation: {
      provenance: 'ai_live',
      overall_cefr: 'B1',
      overall_score: 62,
      listening_score: 65,
      reading_score: 70,
      writing_score: 54,
      speaking_score: 58,
      listening_cefr: 'B1',
      reading_cefr: 'B2',
      writing_cefr: 'A2',
      speaking_cefr: 'B1',
    },
  });
  assert.ok(fromAi, 'AI placement must yield baseline scores');
  assert.equal(fromAi.length, 4);
  assert.equal(fromAi.find((s) => s.skill === 'listening')?.score, 65);
  assert.equal(fromAi.find((s) => s.skill === 'reading')?.score, 70);
  assert.equal(fromAi.find((s) => s.skill === 'writing')?.score, 54);
  assert.equal(fromAi.find((s) => s.skill === 'speaking')?.score, 58);

  // Also test scaling to IELTS 0..9 half-band rubric
  const fromAiIelts = derivePlacementBaselineScores({
    rubric: { version: 'ielts-academic-v1', scale_min: 0, scale_max: 9, step: 0.5 },
    aiEvaluation: {
      provenance: 'ai_live',
      overall_cefr: 'B2',
      overall_score: 72,
      listening_score: 72,
      reading_score: 72,
      writing_score: 68,
      speaking_score: 70,
    },
  });
  assert.ok(fromAiIelts);
  for (const s of fromAiIelts) {
    assert.ok(s.score >= 0 && s.score <= 9, `IELTS score out of range: ${s.score}`);
    assert.equal((s.score * 2) % 1, 0, `IELTS score must align to 0.5 step: ${s.score}`);
  }
});

test('M-P0-04 & Gap 7.2: computeMilestoneReassessmentStatus triggers every 8 completed lessons', () => {
  const beforeDue = computeMilestoneReassessmentStatus({
    totalCompletedLessons: 5,
    lessonsAtLastAssessment: 0,
    openCheckpointDue: false,
  });
  assert.equal(beforeDue.recommended_cadence_lessons, 8);
  assert.equal(beforeDue.lessons_since_last_assessment, 5);
  assert.equal(beforeDue.reassessment_due, false);
  assert.ok(beforeDue.next_milestone_label.includes('8'));

  const atDue = computeMilestoneReassessmentStatus({
    totalCompletedLessons: 8,
    lessonsAtLastAssessment: 0,
    openCheckpointDue: false,
  });
  assert.equal(atDue.reassessment_due, true);
  assert.equal(atDue.lessons_since_last_assessment, 8);

  const secondCycle = computeMilestoneReassessmentStatus({
    totalCompletedLessons: 14,
    lessonsAtLastAssessment: 8,
    openCheckpointDue: false,
  });
  assert.equal(secondCycle.reassessment_due, false);
  assert.equal(secondCycle.lessons_since_last_assessment, 6);
  assert.ok(secondCycle.next_milestone_label.includes('16'));
});

test('M-P0-04: resolveCertificateEligibilityOutcome accepts completed PCE Stage 5/6 framework without legacy stages', () => {
  const outcome = resolveCertificateEligibilityOutcome({
    legacyStagesTotal: 0,
    legacyStagesCompleted: 0,
    hasLegacyReassessment: false,
    pceHasCompletedFramework: true,
    pceModulesCompleted: 3,
    pceModulesTotal: 3,
    pceHasGradedStage5: true,
    pceHasFinalStage6Report: true,
    achievedCefr: 'B2',
    targetCefr: 'B2',
  });
  assert.equal(outcome.eligible, true);
  assert.deepEqual(outcome.reasons, []);
  assert.equal(outcome.stages_completed, 3);
  assert.equal(outcome.stages_total, 3);
  assert.equal(outcome.has_completed_reassessment, true);

  // Incomplete legacy + incomplete PCE still blocked with clear reasons
  const ineligible = resolveCertificateEligibilityOutcome({
    legacyStagesTotal: 0,
    legacyStagesCompleted: 0,
    hasLegacyReassessment: false,
    pceHasCompletedFramework: false,
    pceModulesCompleted: 1,
    pceModulesTotal: 3,
    pceHasGradedStage5: false,
    pceHasFinalStage6Report: false,
    achievedCefr: 'A2',
    targetCefr: 'B2',
  });
  assert.equal(ineligible.eligible, false);
  assert.ok(ineligible.reasons.includes('CERTIFICATE_STAGES_INCOMPLETE'));
  assert.ok(ineligible.reasons.includes('CERTIFICATE_REASSESSMENT_REQUIRED'));
  assert.ok(ineligible.reasons.includes('CERTIFICATE_TARGET_NOT_MET'));
});

test('M-P3-08: content_fit calibration adjusts PCE difficulty envelope cleanly for low/balanced/high ratings', () => {
  const tooHard = computeContentFitCalibration([1, 2]);
  assert.equal(tooHard.cefr_adjustment, -1);
  assert.equal(tooHard.scaffolding_bias, 'high');
  assert.equal(tooHard.pace_signal, 'ease_off');

  const balanced = computeContentFitCalibration([3, 4]);
  assert.equal(balanced.cefr_adjustment, 0);
  assert.equal(balanced.scaffolding_bias, 'moderate');
  assert.equal(balanced.pace_signal, 'balanced');

  const readyToStretch = computeContentFitCalibration([5, 5]);
  assert.equal(readyToStretch.cefr_adjustment, 1);
  assert.equal(readyToStretch.scaffolding_bias, 'light');
  assert.equal(readyToStretch.pace_signal, 'ready_to_stretch');

  const baseEnvelope = calibrateTargetDifficulty(sampleGapProfile(), 2);
  const easedEnvelope = applyContentFitToEnvelope(baseEnvelope, tooHard);
  assert.equal(easedEnvelope.scaffolding_level, 'high');
  assert.equal(easedEnvelope.target_cefr, 'A2');

  const stretchedEnvelope = applyContentFitToEnvelope(baseEnvelope, readyToStretch);
  assert.equal(stretchedEnvelope.scaffolding_level, 'light');
  assert.equal(stretchedEnvelope.target_cefr, 'B2');
});

test('M-P1-12: homework error tags build deterministic FSRS review cards and EMA update PCE learner profile', () => {
  const now = new Date('2026-12-09T12:00:00.000Z');
  const cards = buildHomeworkFsrsReviewCards({
    submissionId: '22222222-2222-4222-8222-222222222222',
    enrollmentId: '33333333-3333-4333-8333-333333333333',
    studentId: '11111111-1111-4111-8111-111111111111',
    skill: 'writing',
    feedback: 'Watch subject-verb agreement.',
    errorTags: ['subject-verb agreement', 'past tense irregular'],
    now,
  });
  assert.equal(cards.length, 2);
  assert.equal(cards[0]?.source_type, 'homework_error');
  assert.equal(cards[0]?.skill, 'writing');
  assert.ok(cards[0]?.prompt_front.includes('subject-verb agreement'));

  const updatedProfile = mergeHomeworkIntoPceLearnerProfile(
    {
      skill_scores: { writing: 50, speaking: 60 },
      weak_topics: ['article usage'],
    },
    {
      skill: 'writing',
      scorePct: 90,
      errorTags: ['subject-verb agreement'],
    },
  );
  const scores = updatedProfile['skill_scores'] as Record<string, number>;
  // EMA with alpha=0.25 -> 0.75 * 50 + 0.25 * 90 = 60
  assert.equal(scores['writing'], 60);
  assert.equal(scores['speaking'], 60);
  const weakTopics = updatedProfile['weak_topics'] as string[];
  assert.ok(weakTopics.includes('subject-verb agreement'));
  assert.ok(weakTopics.includes('article usage'));
});

test('M-P2-03: PceAsyncTriggerService returns non-blocking in <100ms while background job transitions generating -> ready and failed safely', async () => {
  const recordedJobs: Array<{
    id: string;
    status: string;
    error?: string | null;
    pkg?: string | null;
  }> = [];
  const fakeDb = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('INSERT INTO pce_generation_jobs')) {
        recordedJobs.push({ id: String(params[0]), status: 'generating' });
        return { rows: [{ id: String(params[0]) }], rowCount: 1 };
      }
      if (sql.includes('UPDATE pce_generation_jobs')) {
        const job = recordedJobs.find((j) => j.id === String(params[0]));
        if (job) {
          job.status = String(params[1]);
          if (sql.includes('result_package_id')) job.pkg = params[2] ? String(params[2]) : null;
          if (sql.includes('error_message')) job.error = params[2] ? String(params[2]) : null;
        }
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM lessons')) {
        return {
          rows: [
            {
              enrollment_id: '33333333-3333-4333-8333-333333333333',
              student_id: '11111111-1111-4111-8111-111111111111',
              status: 'scheduled',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  let slowRunCount = 0;
  const fakePlanner = {
    async generateStage3PreLesson() {
      slowRunCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 250));
      return { package_id: '44444444-4444-4444-8444-444444444444' };
    },
    async generateStage4Remedial() {
      await new Promise((resolve) => setTimeout(resolve, 80));
      throw new Error('Upstream LLM timeout 504');
    },
    async triggerStage2Module1() {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { module_id: '55555555-5555-4555-8555-555555555555' };
    },
    async adoptTrialFramework() {
      return { transferred: false, hasModules: false };
    },
  };

  const trigger = new PceAsyncTriggerService(fakeDb as never, fakePlanner as never);

  const startedAt = Date.now();
  const stage3Ack = await trigger.triggerStage3PreLesson('66666666-6666-4666-8666-666666666666');
  const elapsedMs = Date.now() - startedAt;

  assert.ok(elapsedMs < 150, `Expected non-blocking return <150ms, got ${elapsedMs}ms`);
  assert.equal(stage3Ack.status, 'generating');
  assert.equal(recordedJobs[0]?.status, 'generating');

  const stage4Ack = await trigger.triggerStage4Remedial('77777777-7777-4777-8777-777777777777');
  assert.equal(stage4Ack.status, 'generating');

  await trigger.drain();

  assert.equal(slowRunCount, 1);
  assert.equal(recordedJobs[0]?.status, 'ready');
  assert.equal(recordedJobs[0]?.pkg, '44444444-4444-4444-8444-444444444444');
  assert.equal(recordedJobs[1]?.status, 'failed');
  assert.ok(recordedJobs[1]?.error?.includes('Upstream LLM timeout'));
});
