import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  derivePlacementBaselineScores,
  ProgressService,
} from '../../apps/api/src/modules/learning/application/progress.service';
import { isUnconsumedFreeTrialEnrollment } from '../../apps/api/src/modules/learning/application/teacher-dashboard.service';
import { extractMeasuredFrameworkSkillScores } from '../../apps/api/src/modules/ai/infrastructure/knowledge-graph.repository';
import {
  ClassroomProvider,
  DEFAULT_WEBRTC_ICE_SERVERS,
} from '../../apps/api/src/modules/scheduling/classroom-provider';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import type { Database } from '../../apps/api/src/shared/database/database';

const BASE_PROD_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app:secret@db.internal:5432/fluentduo',
  APP_ORIGIN: 'https://www.fluentduo.tech',
  CSRF_SECRET: 'prod-csrf-secret-value-at-least-32-chars-long',
  TRUST_PROXY_HOPS: '1',
  BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
  BILLING_WEBHOOK_SECRET: 'a-strong-production-webhook-secret-32-chars-plus',
  AI_EXECUTION_MODE: 'disabled',
};

const INTERNAL_RUBRIC = {
  version: 'internal-v1',
  scale_min: 0,
  scale_max: 100,
  step: 0.01,
};

test('R9-04: derivePlacementBaselineScores only emits genuinely measured skills and never fabricates unmeasured skills', () => {
  // 1. AI v2 reading-only placement (writing not attempted, listening/speaking unmeasured)
  const readingOnly = derivePlacementBaselineScores({
    rubric: INTERNAL_RUBRIC,
    aiEvaluation: {
      version: 'ai-placement-v2',
      provenance: 'ai_live',
      indicative_band: 'A1',
      total_percent: 28,
      skill_scores: {
        grammar_vocab: 50,
        cloze: 20,
        reading_single: 20,
        reading_double: 28,
        reading: 24,
        pragmatics: 50,
        writing: null,
      },
      writing: {
        status: 'not_attempted',
        score: null,
      },
    },
    pceLearnerProfile: {
      skill_scores: {
        listening: null,
        speaking: null,
        reading: 28,
        writing: null,
      },
      estimated_skills: ['listening', 'speaking', 'writing'],
    },
  });
  assert.ok(readingOnly, 'Expected partial baseline scores for measured reading');
  assert.deepEqual(
    readingOnly.map((s) => s.skill),
    ['reading'],
    `Must not fabricate listening/speaking/writing; got ${JSON.stringify(readingOnly)}`,
  );
  assert.equal(readingOnly[0]?.score, 28);

  // 2. AI v2 with reading + scored writing (still no listening/speaking)
  const readingAndWriting = derivePlacementBaselineScores({
    rubric: INTERNAL_RUBRIC,
    aiEvaluation: {
      version: 'ai-placement-v2',
      provenance: 'ai_live',
      indicative_band: 'A2',
      total_percent: 55,
      skill_scores: {
        grammar_vocab: 60,
        cloze: 50,
        reading_single: 60,
        reading_double: 40,
        reading: 52,
        pragmatics: 50,
        writing: 48,
      },
      writing: {
        status: 'scored',
        score: 48,
      },
    },
  });
  assert.ok(readingAndWriting);
  assert.deepEqual(
    readingAndWriting.map((s) => s.skill),
    ['reading', 'writing'],
  );
  assert.equal(readingAndWriting.find((s) => s.skill === 'writing')?.score, 48);

  // 3. Deep diagnostic v1 (measures listening + reading only, NOT speaking/writing)
  const deepOnly = derivePlacementBaselineScores({
    rubric: INTERNAL_RUBRIC,
    diagnosticResult: {
      bank_version: 'deep-v1',
      total_correct: 20,
      total_questions: 40,
      total_percent: 50,
      listening_correct: 12,
      listening_total: 20,
      reading_correct: 8,
      reading_total: 20,
      indicative_band: 'A2',
    },
  });
  assert.ok(deepOnly);
  assert.deepEqual(
    deepOnly.map((s) => s.skill),
    ['listening', 'reading'],
  );
  assert.equal(deepOnly.find((s) => s.skill === 'listening')?.score, 60);
  assert.equal(deepOnly.find((s) => s.skill === 'reading')?.score, 40);

  // 4. Legacy quick check (listening only, NOT reading/speaking/writing)
  const quickOnly = derivePlacementBaselineScores({
    rubric: INTERNAL_RUBRIC,
    listeningResult: { gist: 2, details: 1 },
  });
  assert.ok(quickOnly);
  assert.deepEqual(
    quickOnly.map((s) => s.skill),
    ['listening'],
  );
  assert.equal(quickOnly[0]?.score, 75);

  // 5. Legacy AI evaluation with overall_score but only reading_score set must NOT copy overall to other 3 skills
  const partialLegacyAi = derivePlacementBaselineScores({
    rubric: INTERNAL_RUBRIC,
    aiEvaluation: {
      overall_score: 28,
      overall_cefr: 'A1',
      reading_score: 28,
    },
  });
  assert.ok(partialLegacyAi);
  assert.deepEqual(
    partialLegacyAi.map((s) => s.skill),
    ['reading'],
  );

  // 6. Empty listeningResult JSONB object {} must NOT fabricate listening=0
  const emptyListening = derivePlacementBaselineScores({
    rubric: INTERNAL_RUBRIC,
    listeningResult: {},
  });
  assert.equal(emptyListening, null, 'Empty listeningResult {} must not fabricate listening: 0');
});

test('R9-04: ProgressService.get returns null for unmeasured skills and does not auto-seed fake 4-skill placement_auto row', async () => {
  const enrollmentId = '11111111-1111-4111-8111-111111111111';
  const studentId = '22222222-2222-4222-8222-222222222222';
  const mentorId = '33333333-3333-4333-8333-333333333333';
  const insertedAssessments: string[] = [];

  const fakeTx = {
    query: async (sql: string) => {
      if (sql.includes('INSERT INTO assessments')) {
        insertedAssessments.push(sql);
        return { rows: [] };
      }
      if (sql.includes('FROM enrollments e')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: mentorId,
              course_id: '44444444-4444-4444-8444-444444444444',
              course_title_snapshot: 'Buổi học thử Tiếng Anh 1–1 miễn phí',
              package_units_snapshot: 1,
              agreed_price_vnd: 0,
              onboarding_policy_snapshot: 'flexible',
              status: 'active',
              version: 1,
              created_at: new Date('2026-12-12T07:53:55Z'),
            },
          ],
        };
      }
      return { rows: [] };
    },
  };
  const fakeDb = {
    transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
  } as unknown as Database;

  const fakeAssessmentsRepo = {
    effective: async () => [],
    scoresFor: async () => new Map(),
    replaceScores: async () => undefined,
  };
  const fakeProgressRepo = {
    findPlacementEvidence: async () => ({
      placement: {
        student_id: studentId,
        blueprint: 'ai-placement-v2',
        evidence_revision: 1,
        listening_result: null,
        speaking_result: null,
        diagnostic_result: null,
        ai_evaluation: {
          version: 'ai-placement-v2',
          total_percent: 28,
          indicative_band: 'A1',
          skill_scores: {
            grammar_vocab: 50,
            cloze: 20,
            reading_single: 20,
            reading_double: 28,
            reading: 24,
            pragmatics: 50,
            writing: null,
          },
          writing: { status: 'not_attempted', score: null },
        },
        recorded_at: '2026-12-11T14:08:00.000Z',
      },
      pceLearnerProfile: {
        skill_scores: { listening: null, speaking: null, reading: 28, writing: null },
        estimated_skills: ['listening', 'speaking', 'writing'],
      },
      pceEntryCefr: 'A1',
      pceTargetCefr: 'A2',
      studentTargetCefr: 'A2',
      courseCefrTo: 'A2',
    }),
    totals: async () => ({
      lessons: { completed: 0, no_show: 0, cancelled: 0, rescheduled: 0, scheduled: 1 },
      assignments: { assigned: 0, submitted: 0, reviewed: 0 },
    }),
  };
  const fakeRubricsRepo = {
    find: async () => ({
      version: 'internal-v1',
      program: 'legacy_internal',
      title: 'Thang điểm nội bộ',
      scale_min: 0,
      scale_max: 100,
      step: 0.01,
      unit_label: 'điểm',
      aggregation_rule: 'direct_skill',
      review_status: 'legacy',
      active: true,
    }),
  };

  const service = new ProgressService(
    fakeDb,
    fakeAssessmentsRepo as never,
    fakeProgressRepo as never,
    fakeRubricsRepo as never,
  );
  const actor: Actor = {
    id: studentId,
    roles: ['student'],
    permissions: [],
    display_name: 'Student R9',
    email: 'student.r9@example.invalid',
    must_change_password: false,
    session_id: '55555555-5555-4555-8555-555555555555',
    csrf_token_hash: 'test-csrf-hash',
  };

  const progress = await service.get(actor, enrollmentId, 'internal-v1');
  assert.equal(
    insertedAssessments.length,
    0,
    'Partial placement must never auto-seed a fake 4-skill published assessment',
  );
  assert.ok(progress.baseline);
  assert.deepEqual(
    progress.baseline.scores.map((s) => ({ skill: s.skill, score: s.score })),
    [{ skill: 'reading', score: 28 }],
  );
  assert.equal(progress.skills.find((s) => s.skill === 'reading')?.latest, 28);
  assert.equal(progress.skills.find((s) => s.skill === 'listening')?.latest, null);
  assert.equal(progress.skills.find((s) => s.skill === 'speaking')?.latest, null);
  assert.equal(progress.skills.find((s) => s.skill === 'writing')?.latest, null);
});

test('R9-10: Admin dashboard and enrollments low_credits SQL exclude unconsumed free trial enrollments', () => {
  const dashboardSrc = readFileSync(
    path.join(__dirname, '../../apps/api/src/modules/admin/dashboard.service.ts'),
    'utf8',
  );
  assert.match(
    dashboardSrc,
    /consumed_delta/,
    'DashboardService credit_totals CTE must aggregate consumed_delta to detect unconsumed free trials',
  );
  assert.match(
    dashboardSrc,
    /agreed_price_vnd\s*=\s*0/,
    'DashboardService low CTE must guard unconsumed 0 VND trial enrollments',
  );

  const academicsRepoSrc = readFileSync(
    path.join(__dirname, '../../apps/api/src/modules/academics/academics.repository.ts'),
    'utf8',
  );
  assert.match(
    academicsRepoSrc,
    /consumed_delta/,
    'AcademicsRepository low_credits filter must match DashboardService free-trial guard',
  );

  // Teacher roster must also exclude unconsumed 0-VND free trials from low_credits risk flag
  const teacherDashboardSrc = readFileSync(
    path.join(
      __dirname,
      '../../apps/api/src/modules/learning/application/teacher-dashboard.service.ts',
    ),
    'utf8',
  );
  assert.match(
    teacherDashboardSrc,
    /consumed_delta/,
    'TeacherDashboardService credit_stats CTE must aggregate consumed_delta for free-trial guard',
  );
  assert.match(
    teacherDashboardSrc,
    /agreed_price_vnd/,
    'TeacherDashboardService roster must check agreed_price_vnd before flagging unconsumed free trials as low_credits',
  );

  // Behavioral check: isUnconsumedFreeTrialEnrollment excludes 0-VND 1-session unconsumed trials only
  assert.equal(
    isUnconsumedFreeTrialEnrollment({
      agreed_price_vnd: 0,
      package_units: 1,
      consumed_lesson_units: 0,
    }),
    true,
  );
  assert.equal(
    isUnconsumedFreeTrialEnrollment({
      agreed_price_vnd: 0,
      package_units: 1,
      consumed_lesson_units: 1,
    }),
    false,
  );
  assert.equal(
    isUnconsumedFreeTrialEnrollment({
      agreed_price_vnd: 1_200_000,
      package_units: 1,
      consumed_lesson_units: 0,
    }),
    false,
  );
  assert.equal(
    isUnconsumedFreeTrialEnrollment({
      agreed_price_vnd: 0,
      package_units: 4,
      consumed_lesson_units: 0,
    }),
    false,
  );

  // KnowledgeGraphRepository must respect estimated_skills on curriculum_frameworks.learner_profile_json
  assert.deepEqual(
    extractMeasuredFrameworkSkillScores({
      skill_scores: { listening: 40, reading: 20, speaking: 30, writing: 30 },
      estimated_skills: ['speaking', 'writing'],
    }),
    { listening: 40, reading: 20 },
  );
  assert.equal(
    extractMeasuredFrameworkSkillScores({
      skill_scores: { listening: 28, speaking: 28, reading: 28, writing: 28 },
      estimated_skills: ['listening', 'speaking', 'reading', 'writing'],
    }),
    null,
  );
  const kgRepoSrc = readFileSync(
    path.join(
      __dirname,
      '../../apps/api/src/modules/ai/infrastructure/knowledge-graph.repository.ts',
    ),
    'utf8',
  );
  assert.match(
    kgRepoSrc,
    /estimated_skills/,
    'KnowledgeGraphRepository must ignore estimated_skills when seeding skill_scores from learner_profile_json',
  );
});

test('WebRTC TURN config: ClassroomProvider supports default STUN, static TURN, dynamic coturn HMAC TURN, rejects malformed double-slash/partial TURN config, and covers full lesson window', async () => {
  const now = new Date('2026-12-12T08:00:00.000Z');
  const closeAt = new Date('2026-12-12T09:45:00.000Z'); // 105m window (15m pre-open + 60m class + 30m post-close)
  const baseInput = {
    lessonId: '11111111-1111-4111-8111-111111111111',
    roomName: 'fd-lesson-11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    displayName: 'Teacher',
    role: 'teacher' as const,
    now,
    windowCloseAt: closeAt,
  };

  // 1. Default without TURN env returns DEFAULT_WEBRTC_ICE_SERVERS
  const defaultProvider = new ClassroomProvider(new AppConfig(BASE_PROD_ENV));
  const defaultTok = await defaultProvider.issueRoomToken(baseInput);
  assert.deepEqual(defaultTok.ice_servers, DEFAULT_WEBRTC_ICE_SERVERS);

  // 2. Static TURN credentials + custom STUN URLs
  const staticCfg = new AppConfig({
    ...BASE_PROD_ENV,
    CLASSROOM_STUN_URLS: 'stun:stun.cloudflare.com:3478',
    CLASSROOM_TURN_URLS:
      'turn:turn.fluentduo.tech:3478?transport=udp,turns:turn.fluentduo.tech:5349?transport=tcp',
    CLASSROOM_TURN_USERNAME: 'fd-turn-user',
    CLASSROOM_TURN_CREDENTIAL: 'fd-turn-credential-value',
  });
  const staticProvider = new ClassroomProvider(staticCfg);
  const staticTok = await staticProvider.issueRoomToken(baseInput);
  assert.equal(staticTok.ice_servers.length, 2);
  assert.deepEqual(staticTok.ice_servers[0], { urls: ['stun:stun.cloudflare.com:3478'] });
  assert.deepEqual(staticTok.ice_servers[1], {
    urls: [
      'turn:turn.fluentduo.tech:3478?transport=udp',
      'turns:turn.fluentduo.tech:5349?transport=tcp',
    ],
    username: 'fd-turn-user',
    credential: 'fd-turn-credential-value',
  });

  // 3. Dynamic time-limited coturn HMAC-SHA1 credentials remain valid through windowCloseAt (105m > default 60m token TTL)
  const sharedSecret = 'coturn-shared-hmac-secret-at-least-16-chars';
  const hmacCfg = new AppConfig({
    ...BASE_PROD_ENV,
    CLASSROOM_TURN_URLS: 'turns:turn.fluentduo.tech:5349',
    CLASSROOM_TURN_SECRET: sharedSecret,
  });
  const hmacProvider = new ClassroomProvider(hmacCfg);
  const hmacTok = await hmacProvider.issueRoomToken(baseInput);
  assert.equal(hmacTok.ice_servers.length, 2);
  const turnServer = hmacTok.ice_servers[1];
  assert.ok(turnServer?.username && turnServer.credential);
  assert.ok(turnServer.username.endsWith(`:${baseInput.userId}`));
  const turnExpSec = Number(turnServer.username.split(':')[0]);
  const closeAtSec = Math.floor(closeAt.getTime() / 1000);
  assert.ok(
    turnExpSec >= closeAtSec,
    `Expected TURN credential expiry (${turnExpSec}) to cover lesson window close (${closeAtSec})`,
  );
  const expectedCred = createHmac('sha1', sharedSecret)
    .update(turnServer.username, 'utf8')
    .digest('base64');
  assert.equal(turnServer.credential, expectedCred);

  // 4. Partial TURN config (URLs without secret or username+credential) must fail fast at boot
  assert.throws(
    () =>
      new AppConfig({
        ...BASE_PROD_ENV,
        CLASSROOM_TURN_URLS: 'turn:turn.fluentduo.tech:3478',
      }),
    /CLASSROOM_TURN_/,
  );

  // 5. Invalid RFC 7064/7065 double-slash URIs (turn:// or stun://) must fail fast at boot
  assert.throws(
    () =>
      new AppConfig({
        ...BASE_PROD_ENV,
        CLASSROOM_TURN_URLS: 'turn://turn.fluentduo.tech:3478',
        CLASSROOM_TURN_SECRET: sharedSecret,
      }),
    /CLASSROOM_TURN_URLS/,
  );
  assert.throws(
    () =>
      new AppConfig({
        ...BASE_PROD_ENV,
        CLASSROOM_STUN_URLS: 'stun://stun.l.google.com:19302',
      }),
    /CLASSROOM_STUN_URLS/,
  );
});
