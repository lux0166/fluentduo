import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { AdmissionsService } from '../../apps/api/src/modules/admissions/admissions.service';
import { AiSettingsService } from '../../apps/api/src/modules/ai/application/ai-settings.service';
import { wrapPcm16LeToWavBuffer } from '../../apps/api/src/modules/ai/domain/audio-inspector';
import {
  AiProviderRegistry,
  type StructuredJsonRequest,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { correctAnswersFor } from '../../apps/api/src/modules/first-conversation/assessment.policy';
import {
  DEEP_BLUEPRINT_ID,
  expectedAnswersForDeepExam,
} from '../../apps/api/src/modules/first-conversation/deep-assessment.policy';
import type { DeepExamSnapshot } from '../../apps/api/src/modules/first-conversation/deep-assessment.types';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { FirstConversationService } from '../../apps/api/src/modules/first-conversation/first-conversation.service';
import { testApp } from '../helpers/test-app';

async function openQuickCheck(t: TestContext, ai: 'fixture' | 'live' = 'fixture') {
  const ctx = await testApp(process.env, {
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: ai,
    AI_PROVIDER: ai === 'live' ? 'gemini_rest' : 'deterministic_fixture',
    AI_AUDIO_MODE: ai === 'live' ? 'provider_audio' : 'browser_only',
    AI_API_URL: 'https://generativelanguage.googleapis.com',
    AI_API_KEY: 'integration-test-fixture-only',
    AI_MAX_AUDIO_BYTES: String(5 * 1024 * 1024),
  });
  t.after(() => ctx.close());
  ctx.config.env.FIRST_CONVERSATION_ENABLED = true;
  ctx.config.env.FIRST_CONVERSATION_ASSESSMENT_ENABLED = true;
  const assessments = ctx.app.get(FirstConversationAssessmentService);
  const conversations = ctx.app.get(FirstConversationService);
  const admissions = ctx.app.get(AdmissionsService);
  const providers = ctx.app.get(AiProviderRegistry);
  const admin = await ctx.actor('admin');
  const another = await ctx.actor('student');
  const email = `quick-check-${randomUUID()}@example.invalid`;
  const intake = await admissions.submit(
    {
      kind: 'student',
      email,
      display_name: 'Quick Check learner',
      motivation: 'Thuyết trình',
      availability: 'Thứ Hai',
      consent: true,
    },
    randomUUID(),
  );
  const accepted = await admissions.decide(admin, intake.receipt_code, {
    status: 'accepted',
    version: 1,
    note: 'Quick Check fixture',
    temporary_password: 'Quick-check-temporary-fixture',
  });
  assert.ok(accepted.user_id);
  const owner = { ...another, email, id: accepted.user_id };
  await assert.rejects(() => assessments.get(another), { code: 'NOT_FOUND' });
  await assert.rejects(() => assessments.get(admin), { code: 'FORBIDDEN' });
  await assert.rejects(() => assessments.get(owner), { code: 'NOT_FOUND' });
  await conversations.update(
    owner,
    { action: 'answer', version: 1, answer: { step: 'goal', goal: 'work' } },
    randomUUID(),
  );
  await conversations.update(
    owner,
    {
      action: 'answer',
      version: 2,
      answer: { step: 'scenario', scenario: '', scenario_choice: 'work_presentation' },
    },
    randomUUID(),
  );
  await conversations.update(
    owner,
    {
      action: 'answer',
      version: 3,
      answer: { step: 'time', capacity: { mode: 'known', days: 2, minutes: 5 } },
    },
    randomUUID(),
  );
  return { ctx, owner, another, admin, conversations, assessments, providers };
}

function speakingAudio() {
  const pcm = Buffer.alloc(12 * 16_000 * 2);
  for (let index = 0; index < pcm.length / 2; index++)
    pcm.writeInt16LE(Math.round(1000 * Math.sin(index / 12)), index * 2);
  return { buffer: wrapPcm16LeToWavBuffer(pcm, 16_000), mimeType: 'audio/wav' };
}

test('Quick Check works before enrollment and uses a consented speaking result only after explicit proposal refresh', async (t) => {
  const { ctx, owner, conversations, assessments, providers } = await openQuickCheck(t);
  const read = () => assessments.get(owner);
  const settings = await providers.refreshConfig();
  let maxAudioBytes = settings.max_audio_bytes;
  t.mock.method(providers, 'refreshConfig', async () => ({
    ...settings,
    execution_mode: 'live',
    provider: 'gemini_rest',
    audio_mode: 'provider_audio',
    api_key: 'integration-test-fixture-only',
    max_audio_bytes: maxAudioBytes,
  }));
  const usage = { input_tokens: 1, output_tokens: 1, latency_ms: 1 };
  let speakingCalls = 0;
  t.mock.method(
    providers,
    'generateStructuredJson',
    async (request: StructuredJsonRequest<unknown>) => {
      if (!request.audioInput) {
        return {
          provider: 'deterministic_fixture',
          model: 'fixture',
          data: await request.fixtureOutput(),
          usage,
        };
      }
      speakingCalls += 1;
      assert.equal(request.audioInput.mimeType, 'audio/wav');
      const quote = 'We moved the meeting.';
      const parsed = request.validate({
        transcript: quote,
        usage,
        criteria: {
          task: { status: 'observed', quote },
          organization: { status: 'needs_practice', quote },
          intelligibility: { status: 'observed', quote },
        },
      });
      assert.equal(parsed.ok, true);
      return {
        provider: 'gemini_rest',
        model: 'fixture-live-adapter',
        data: parsed.ok ? parsed.data : null,
        usage,
      };
    },
  );
  assert.equal((await read()).session, null);
  await assessments.update(owner, { action: 'start', mode: 'quick' }, randomUUID());
  const startedState = await read();
  assert.equal(startedState.mode, 'legacy_quick');
  assert.notEqual(startedState.blueprint, DEEP_BLUEPRINT_ID);
  assert.ok(startedState.listening);
  // Cross-mode guard: deep actions must be rejected on legacy rows
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        { action: 'save_responses', version: 1, responses: { 'p1-01': 'a' } },
        randomUUID(),
      ),
    { code: 'INVALID_STATE' },
  );
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        { action: 'submit_assessment', version: 1, responses: {} },
        randomUUID(),
      ),
    { code: 'INVALID_STATE' },
  );
  const dynamicAnswers = correctAnswersFor(startedState.blueprint, owner.id);
  await assessments.update(
    owner,
    { action: 'save_listening', version: 1, answers: { purpose: dynamicAnswers.purpose } },
    randomUUID(),
  );
  assert.deepEqual((await read()).session?.listening_answers, { purpose: dynamicAnswers.purpose });
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        {
          action: 'submit_listening',
          version: 1,
          answers: dynamicAnswers,
        },
        randomUUID(),
      ),
    { code: 'VERSION_CONFLICT' },
  );
  const submitKey = randomUUID();
  const input = {
    action: 'submit_listening',
    version: 2,
    answers: dynamicAnswers,
  } as const;
  await assessments.update(owner, input, submitKey);
  await assessments.update(owner, input, submitKey);
  assert.deepEqual((await read()).session?.listening_result, { gist: 2, details: 2 });
  await conversations.update(
    owner,
    { action: 'confirm', version: 4, use_assessment: true },
    randomUUID(),
  );
  await conversations.update(owner, { action: 'complete', version: 5 }, randomUUID());
  await assert.rejects(() => assessments.authorizeAudio(owner, 3, randomUUID()), {
    code: 'AI_CONSENT_REQUIRED',
  });
  await assessments.update(
    owner,
    { action: 'set_consent', version: 3, allowed: true, mode: 'live' },
    randomUUID(),
  );
  const key = randomUUID();
  const capability = await assessments.authorizeAudio(owner, 4, key);
  const audio = speakingAudio();
  await assessments.upload(owner, 4, key, audio, capability);
  maxAudioBytes = 128 * 1024;
  const replay = await assessments.authorizeAudio(owner, 4, key);
  assert.ok(replay.maxBytes < audio.buffer.byteLength);
  assert.ok(replay.readMaxBytes >= audio.buffer.byteLength);
  await assessments.upload(owner, 4, key, audio, replay);
  let state = await read();
  for (let index = 0; state.session?.speaking_status !== 'scored' && index < 40; index++) {
    await delay(100);
    state = await read();
  }
  assert.equal(state.session?.speaking_result?.source, 'ai');
  assert.equal(speakingCalls, 1);
  const before = await conversations.get(owner);
  assert.equal(before.available, true);
  assert.equal(before.proposal?.basis?.mode, 'listening');
  assert.equal(before.assessment_revision, 2);
  await conversations.update(
    owner,
    { action: 'refresh_proposal', version: before.version },
    randomUUID(),
  );
  const after = await conversations.get(owner);
  assert.equal(after.available, true);
  assert.equal(after.step, 'completed');
  assert.equal(after.proposal?.basis?.mode, 'listening_speaking');
  assert.match(after.proposal?.activities[0]?.instruction ?? '', /ý chính → ví dụ/);
  const stored = await ctx.fixtures.query<{ no_audio: boolean }>(
    'SELECT audio_bytes IS NULL AS no_audio FROM first_conversation_assessments WHERE student_id=$1',
    [owner.id],
  );
  assert.equal(stored.rows[0]?.no_audio, true);
  await assessments.update(owner, { action: 'revoke_consent' }, randomUUID());
  const withdrawn = await read();
  assert.equal(withdrawn.session?.speaking_result, null);
  assert.equal(withdrawn.session?.evidence_revision, 3);
});

test('consent for the displayed demo cannot authorize sending audio to a live provider', async (t) => {
  const { owner, assessments, providers } = await openQuickCheck(t);
  await assessments.update(owner, { action: 'start', mode: 'quick' }, randomUUID());
  const startedConsent = await assessments.get(owner);
  assert.notEqual(startedConsent.blueprint, DEEP_BLUEPRINT_ID);
  await assessments.update(
    owner,
    {
      action: 'submit_listening',
      version: 1,
      answers: correctAnswersFor(startedConsent.blueprint, owner.id),
    },
    randomUUID(),
  );
  const settings = await providers.refreshConfig();
  assert.equal((await assessments.get(owner)).speaking_mode, 'fixture');
  t.mock.method(providers, 'refreshConfig', async () => ({
    ...settings,
    execution_mode: 'live',
    provider: 'gemini_rest',
    audio_mode: 'provider_audio',
    api_key: 'integration-test-fixture-only',
  }));
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        {
          action: 'set_consent',
          version: 2,
          allowed: true,
          mode: 'fixture',
        } as const,
        randomUUID(),
      ),
    { code: 'QUICK_CHECK_CONSENT_MODE_CHANGED' },
  );
  const fresh = await assessments.get(owner);
  assert.equal(fresh.speaking_mode, 'live');
  assert.equal(fresh.session?.consent, false);
  assert.equal(fresh.session?.can_upload, false);
});

test('speaking consent can be revoked during onboarding edits and clears the queued recording', async (t) => {
  const { ctx, owner, another, admin, conversations, assessments, providers } =
    await openQuickCheck(t);
  const settings = {
    ...(await providers.refreshConfig()),
    execution_mode: 'live',
    provider: 'gemini_rest',
    audio_mode: 'provider_audio',
    api_key: 'integration-test-fixture-only',
  } as const;
  let notifyWorkerReady!: () => void;
  let releaseWorker!: () => void;
  const workerReady = new Promise<void>((resolve) => {
    notifyWorkerReady = resolve;
  });
  const workerReleased = new Promise<void>((resolve) => {
    releaseWorker = resolve;
  });
  let holdWorker = false;
  t.mock.method(providers, 'refreshConfig', async () => {
    if (holdWorker) {
      notifyWorkerReady();
      await workerReleased;
    }
    return settings;
  });
  let speakingCalls = 0;
  t.mock.method(
    providers,
    'generateStructuredJson',
    async (request: StructuredJsonRequest<unknown>) => {
      if (!request.audioInput) {
        return {
          provider: 'deterministic_fixture',
          model: 'fixture',
          data: await request.fixtureOutput(),
          usage: { input_tokens: 1, output_tokens: 1, latency_ms: 1 },
        };
      }
      speakingCalls += 1;
      throw new Error('A withdrawn recording must not be submitted to the provider');
    },
  );
  await assessments.update(owner, { action: 'start', mode: 'quick' }, randomUUID());
  const startedConsent = await assessments.get(owner);
  assert.notEqual(startedConsent.blueprint, DEEP_BLUEPRINT_ID);
  await assessments.update(
    owner,
    {
      action: 'submit_listening',
      version: 1,
      answers: correctAnswersFor(startedConsent.blueprint, owner.id),
    },
    randomUUID(),
  );
  await assessments.update(
    owner,
    { action: 'set_consent', version: 2, allowed: true, mode: 'live' },
    randomUUID(),
  );
  const key = randomUUID();
  const capability = await assessments.authorizeAudio(owner, 3, key);
  try {
    holdWorker = true;
    await assessments.upload(owner, 3, key, speakingAudio(), capability);
    await Promise.race([
      workerReady,
      delay(5000, undefined, { ref: false }).then(() => {
        throw new Error('The assessment worker did not claim the queued recording');
      }),
    ]);
    await conversations.update(owner, { action: 'back', version: 4 }, randomUUID());
    await assert.rejects(() => assessments.get(owner), { code: 'NOT_FOUND' });
    const revoke = { action: 'revoke_consent' } as const;
    await assert.rejects(() => assessments.update(admin, revoke, randomUUID()), {
      code: 'FORBIDDEN',
    });
    await assessments.update(another, revoke, randomUUID());
    const early = await conversations.get(owner);
    assert.equal(early.available && early.step, 'time');
    assert.equal(early.available && early.assessment_consent, true);

    const revokeKey = randomUUID();
    await assessments.update(owner, revoke, revokeKey);
    ctx.config.env.FIRST_CONVERSATION_ASSESSMENT_ENABLED = false;
    await assessments.update(owner, revoke, revokeKey);
    const result = await ctx.fixtures.query(
      `SELECT consent_at, speaking_status, audio_bytes, listening_result FROM first_conversation_assessments
       WHERE student_id=$1`,
      [owner.id],
    );
    assert.deepEqual(result.rows[0], {
      consent_at: null,
      speaking_status: 'not_started',
      audio_bytes: null,
      listening_result: { gist: 2, details: 2 },
    });
    const after = await conversations.get(owner);
    assert.equal(after.available && after.assessment_consent, false);
  } finally {
    releaseWorker();
  }
  await assessments.onModuleDestroy();
  assert.equal(speakingCalls, 0);
});

for (const outcome of ['revoked', 'browser_only', 'allowed'] as const) {
  test(`the live transport honors assessment audio authorization at dispatch (${outcome})`, async (t) => {
    const { ctx, owner, assessments, providers } = await openQuickCheck(t, 'live');
    const snapshot = await providers.refreshConfig();
    const transport = t.mock.fn(async () => {
      const quote = 'We moved the meeting.';
      const transcript = {
        transcript: quote,
        criteria: {
          task: { status: 'observed', quote },
          organization: { status: 'observed', quote },
          intelligibility: { status: 'observed', quote },
        },
      };
      return Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(transcript) }] } }],
      });
    });
    const registry = new AiProviderRegistry(ctx.config, transport, ctx.app.get(AiSettingsService));
    let notifyRegistry!: () => void;
    let releaseRegistry!: () => void;
    const registryEntered = new Promise<void>((resolve) => {
      notifyRegistry = resolve;
    });
    const registryReleased = new Promise<void>((resolve) => {
      releaseRegistry = resolve;
    });
    let holdRegistry = false;
    t.mock.method(registry, 'refreshConfig', async () => {
      if (holdRegistry) {
        notifyRegistry();
        await registryReleased;
      }
      return snapshot;
    });
    t.mock.method(
      providers,
      'generateStructuredJson',
      async <TOutput>(request: StructuredJsonRequest<TOutput>) => {
        if (!request.audioInput) {
          throw new Error('Defer Stage 1 text synthesis during live audio dispatch test');
        }
        return registry.generateStructuredJson(request);
      },
    );

    await assessments.update(owner, { action: 'start', mode: 'quick' }, randomUUID());
    const startedLive = await assessments.get(owner);
    assert.notEqual(startedLive.blueprint, DEEP_BLUEPRINT_ID);
    await assessments.update(
      owner,
      {
        action: 'submit_listening',
        version: 1,
        answers: correctAnswersFor(startedLive.blueprint, owner.id),
      },
      randomUUID(),
    );
    await assessments.update(
      owner,
      { action: 'set_consent', version: 2, allowed: true, mode: 'live' },
      randomUUID(),
    );
    const key = randomUUID();
    const capability = await assessments.authorizeAudio(owner, 3, key);
    try {
      holdRegistry = true;
      await assessments.upload(owner, 3, key, speakingAudio(), capability);
      await Promise.race([
        registryEntered,
        delay(5_000, undefined, { ref: false }).then(() => {
          throw new Error('The worker did not reach the provider registry');
        }),
      ]);
      if (outcome === 'revoked')
        await assessments.update(owner, { action: 'revoke_consent' }, randomUUID());
      if (outcome === 'browser_only') ctx.config.env.AI_AUDIO_MODE = 'browser_only';
    } finally {
      releaseRegistry();
    }
    await assessments.onModuleDestroy();

    assert.equal(transport.mock.callCount(), outcome === 'allowed' ? 1 : 0);
    const { session } = await assessments.get(owner);
    assert.equal(
      session?.speaking_status,
      { revoked: 'not_started', browser_only: 'failed', allowed: 'scored' }[outcome],
    );
    const stored = await ctx.fixtures.query<{ no_audio: boolean }>(
      'SELECT audio_bytes IS NULL AS no_audio FROM first_conversation_assessments WHERE student_id=$1',
      [owner.id],
    );
    assert.equal(stored.rows[0]?.no_audio, true);
  });
}

test('Deep 7-Part entry assessment freezes non-repeating snapshots, guards leaks before submit, scores & unlocks review, and integrates Speaking + Proposal', async (t) => {
  const { ctx, owner, conversations, assessments, providers } = await openQuickCheck(t);
  const settings = await providers.refreshConfig();
  t.mock.method(providers, 'refreshConfig', async () => ({
    ...settings,
    execution_mode: 'live',
    provider: 'gemini_rest',
    audio_mode: 'provider_audio',
    api_key: 'integration-test-fixture-only',
  }));
  const seenPrompts: string[] = [];
  t.mock.method(
    providers,
    'generateStructuredJson',
    async (request: StructuredJsonRequest<unknown>) => {
      if (!request.audioInput) {
        return {
          provider: 'deterministic_fixture',
          model: 'fixture',
          data: await request.fixtureOutput(),
          usage: { input_tokens: 1, output_tokens: 1, latency_ms: 1 },
        };
      }
      seenPrompts.push(request.user);
      const quote = 'We changed the meeting schedule.';
      const parsed = request.validate({
        transcript: quote,
        usage: { input_tokens: 1, output_tokens: 1, latency_ms: 1 },
        criteria: {
          task: { status: 'observed', quote },
          organization: { status: 'observed', quote },
          intelligibility: { status: 'needs_practice', quote },
        },
      });
      assert.equal(parsed.ok, true);
      return {
        provider: 'gemini_rest',
        model: 'fixture-live-adapter',
        data: parsed.ok ? parsed.data : null,
        usage: { input_tokens: 1, output_tokens: 1, latency_ms: 1 },
      };
    },
  );

  // Before start: mode is 'deep', session is null, listening is null
  const initial = await assessments.get(owner);
  assert.equal(initial.mode, 'deep');
  assert.equal(initial.listening, null);
  assert.equal(initial.session, null);
  assert.equal(initial.deep_exam, null);

  // Default start (omitting mode) assigns 'deep-placement-v1'
  await assessments.update(owner, { action: 'start' }, randomUUID());
  const started = await assessments.get(owner);
  assert.equal(started.mode, 'deep');
  assert.equal(started.blueprint, DEEP_BLUEPRINT_ID);
  assert.equal(started.listening, null);
  assert.ok(started.session?.started_at);
  assert.ok(started.deep_exam);
  assert.equal(started.deep_exam.total_questions, 40);
  assert.equal(started.deep_exam.parts.length, 7);

  // Review Focus #1: ZERO pre-submit answer/transcript/Part-2-spoken-question leak
  const preSubmitJson = JSON.stringify(started.deep_exam);
  assert.equal(preSubmitJson.includes('correct_answer'), false);
  assert.equal(preSubmitJson.includes('transcript_en'), false);
  assert.equal(preSubmitJson.includes('translation_vi'), false);
  assert.equal(preSubmitJson.includes('explanation_vi'), false);
  assert.equal(preSubmitJson.includes('spoken_prompt_en'), false);

  // Cross-mode guard: legacy actions must reject on deep rows
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        { action: 'save_listening', version: 1, answers: { purpose: 'a' } },
        randomUUID(),
      ),
    { code: 'INVALID_STATE' },
  );
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        {
          action: 'submit_listening',
          version: 1,
          answers: { purpose: 'a', category: 'a', time: 'a', preparation: 'a' },
        },
        randomUUID(),
      ),
    { code: 'INVALID_STATE' },
  );

  // Invalid question ID rejected with 422 VALIDATION_FAILED
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        { action: 'save_responses', version: 1, responses: { 'nonexistent-item': 'a' } },
        randomUUID(),
      ),
    { code: 'VALIDATION_FAILED' },
  );

  // Part 2 item has only 3 choices (a..c) -> option 'd' rejected with 422 VALIDATION_FAILED
  const part2Q = started.deep_exam.questions.find((q) => q.part === 2);
  assert.ok(part2Q);
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        { action: 'save_responses', version: 1, responses: { [part2Q.id]: 'd' } },
        randomUUID(),
      ),
    { code: 'VALIDATION_FAILED' },
  );

  // Save partial responses + flagged questions; enforce optimistic version lock
  const firstQ = started.deep_exam.questions[0];
  const lastQ = started.deep_exam.questions[39];
  assert.ok(firstQ && lastQ);
  await assessments.update(
    owner,
    {
      action: 'save_responses',
      version: 1,
      responses: { [firstQ.id]: 'a' },
      flagged: [lastQ.id],
    },
    randomUUID(),
  );
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        { action: 'save_responses', version: 1, responses: { [firstQ.id]: 'b' } },
        randomUUID(),
      ),
    { code: 'VERSION_CONFLICT' },
  );
  // Identical payload save_responses STILL bumps version unconditionally on 204
  await assessments.update(
    owner,
    { action: 'save_responses', version: 2, responses: { [firstQ.id]: 'a' } },
    randomUUID(),
  );
  const resumed = await assessments.get(owner);
  assert.equal(resumed.session?.version, 3);
  assert.deepEqual(resumed.session?.responses, { [firstQ.id]: 'a' });
  assert.deepEqual(resumed.session?.flagged_questions, [lastQ.id]);

  // Read frozen snapshot from DB to verify scoring against server key
  const snapRow = await ctx.fixtures.query<{ exam_snapshot: DeepExamSnapshot }>(
    'SELECT exam_snapshot FROM first_conversation_assessments WHERE student_id=$1',
    [owner.id],
  );
  const snapshot = snapRow.rows[0]?.exam_snapshot;
  assert.ok(snapshot);
  const expected = expectedAnswersForDeepExam(snapshot, owner.id);

  // Submit 35 correct answers + 5 blanks (partial submit succeeds without throwing)
  const submittedAnswers: Record<string, 'a' | 'b' | 'c' | 'd'> = {};
  for (const id of snapshot.item_ids.slice(0, 35)) {
    const ans = expected[id];
    if (ans) submittedAnswers[id] = ans;
  }
  await assessments.update(
    owner,
    {
      action: 'submit_assessment',
      version: 3,
      responses: submittedAnswers,
      elapsed_seconds: 810,
    },
    randomUUID(),
  );

  // Duplicate submit is rejected with INVALID_STATE
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        { action: 'submit_assessment', version: 4, responses: submittedAnswers },
        randomUUID(),
      ),
    { code: 'INVALID_STATE' },
  );

  // Post-submit GET unlocks diagnostic_result and full review (transcript, translation, explanation, Part 2 spoken_prompt_en)
  const graded = await assessments.get(owner);
  assert.equal(graded.session?.evidence_revision, 1);
  assert.ok(graded.session?.submitted_at);
  assert.ok(graded.session?.diagnostic_result);
  assert.equal(graded.session.diagnostic_result.total_correct, 35);
  assert.equal(graded.session.diagnostic_result.total_questions, 40);
  assert.equal(graded.session.diagnostic_result.listening_correct, 20);
  assert.equal(graded.session.diagnostic_result.reading_correct, 15);
  assert.equal(
    graded.session.diagnostic_result.evidence_disclaimer,
    'preliminary_pending_teacher_confirmation',
  );
  assert.ok(graded.deep_exam?.questions.every((q) => Boolean(q.review?.explanation_vi)));
  assert.ok(
    graded.deep_exam?.questions
      .filter((q) => q.part === 2)
      .every((q) => Boolean(q.review?.spoken_prompt_en)),
  );
  assert.ok(
    graded.deep_exam?.groups
      .filter((g) => g.skill === 'listening')
      .every((g) => Boolean(g.transcript_en) && Boolean(g.translation_vi)),
  );

  // Confirm proposal uses deep_diagnostic evidence
  await conversations.update(
    owner,
    { action: 'confirm', version: 4, use_assessment: true },
    randomUUID(),
  );
  const proposalView = await conversations.get(owner);
  assert.equal(proposalView.available, true);
  assert.equal(proposalView.proposal?.basis?.mode, 'deep_diagnostic');
  assert.equal(proposalView.assessment_revision, 1);

  // Speaking after deep assessment uses assigned speaking_form prompt and bumps to deep_diagnostic_speaking
  await assessments.update(
    owner,
    { action: 'set_consent', version: 4, allowed: true, mode: 'live' },
    randomUUID(),
  );
  const uploadKey = randomUUID();
  const cap = await assessments.authorizeAudio(owner, 5, uploadKey);
  await assessments.upload(owner, 5, uploadKey, speakingAudio(), cap);
  let afterSpeak = await assessments.get(owner);
  for (let i = 0; afterSpeak.session?.speaking_status !== 'scored' && i < 40; i++) {
    await delay(100);
    afterSpeak = await assessments.get(owner);
  }
  assert.equal(afterSpeak.session?.speaking_status, 'scored');
  assert.equal(seenPrompts[0], afterSpeak.speaking_prompt);

  await conversations.update(
    owner,
    { action: 'refresh_proposal', version: proposalView.version },
    randomUUID(),
  );
  const refreshed = await conversations.get(owner);
  assert.equal(refreshed.available, true);
  assert.equal(refreshed.proposal?.basis?.mode, 'deep_diagnostic_speaking');

  // Revoking Speaking consent preserves diagnostic_result, submitted_at, and evidence_revision > 0
  await assessments.update(owner, { action: 'revoke_consent' }, randomUUID());
  const afterRevoke = await assessments.get(owner);
  assert.equal(afterRevoke.session?.consent, false);
  assert.equal(afterRevoke.session?.speaking_result, null);
  assert.equal(afterRevoke.session?.diagnostic_result?.total_correct, 35);
  assert.ok(afterRevoke.session?.submitted_at);
  assert.ok((afterRevoke.session?.evidence_revision ?? 0) >= 2);
});

test('three consecutive deep learners in the same database receive 100% disjoint items across all 7 Parts', async (t) => {
  const { ctx, admin, conversations, assessments } = await openQuickCheck(t);
  const admissions = ctx.app.get(AdmissionsService);
  const templateActor = await ctx.actor('student');

  // Clean existing deep rows in isolated test DB so least-used balancing starts from an empty baseline
  await ctx.fixtures.query(
    "DELETE FROM first_conversation_assessments WHERE blueprint = 'deep-placement-v1'",
  );

  const itemSets: Set<string>[] = [];
  for (let i = 0; i < 3; i++) {
    const email = `deep-disjoint-${i}-${randomUUID()}@example.invalid`;
    const intake = await admissions.submit(
      {
        kind: 'student',
        email,
        display_name: `Deep Learner ${i}`,
        motivation: 'Work communication',
        availability: 'Evenings',
        consent: true,
      },
      randomUUID(),
    );
    const accepted = await admissions.decide(admin, intake.receipt_code, {
      status: 'accepted',
      version: 1,
      note: 'Disjoint check',
      temporary_password: 'Deep-disjoint-temp-password',
    });
    assert.ok(accepted.user_id);
    const student = { ...templateActor, email, id: accepted.user_id };
    await conversations.update(
      student,
      { action: 'answer', version: 1, answer: { step: 'goal', goal: 'work' } },
      randomUUID(),
    );
    await conversations.update(
      student,
      {
        action: 'answer',
        version: 2,
        answer: { step: 'scenario', scenario: '', scenario_choice: 'work_meeting' },
      },
      randomUUID(),
    );
    await conversations.update(
      student,
      {
        action: 'answer',
        version: 3,
        answer: { step: 'time', capacity: { mode: 'known', days: 3, minutes: 15 } },
      },
      randomUUID(),
    );
    await assessments.update(student, { action: 'start' }, randomUUID());
    const view = await assessments.get(student);
    assert.ok(view.deep_exam);
    assert.equal(view.deep_exam.questions.length, 40);
    itemSets.push(new Set(view.deep_exam.questions.map((q) => q.id)));
  }

  const [s0, s1, s2] = itemSets;
  assert.ok(s0 && s1 && s2);
  for (const id of s1) assert.equal(s0.has(id), false, `Overlap between learner 0 and 1: ${id}`);
  for (const id of s2) {
    assert.equal(s0.has(id), false, `Overlap between learner 0 and 2: ${id}`);
    assert.equal(s1.has(id), false, `Overlap between learner 1 and 2: ${id}`);
  }

  // Verify the LATERAL LIMIT 200 balancing query does NOT truncate group counts past 8.7 sessions (200 / 23 groups)
  const extraCount = 7; // Total = 10 deep sessions -> 230 expanded group rows (> 200)
  for (let i = 0; i < extraCount; i++) {
    const email = `deep-balance-${i}-${randomUUID()}@example.invalid`;
    const intake = await admissions.submit(
      {
        kind: 'student',
        email,
        display_name: `Balance Learner ${i}`,
        motivation: 'Work',
        availability: 'Evenings',
        consent: true,
      },
      randomUUID(),
    );
    const accepted = await admissions.decide(admin, intake.receipt_code, {
      status: 'accepted',
      version: 1,
      note: 'Balance check',
      temporary_password: 'Deep-balance-temp-password',
    });
    assert.ok(accepted.user_id);
    const student = { ...templateActor, email, id: accepted.user_id };
    await conversations.update(
      student,
      { action: 'answer', version: 1, answer: { step: 'goal', goal: 'work' } },
      randomUUID(),
    );
    await conversations.update(
      student,
      {
        action: 'answer',
        version: 2,
        answer: { step: 'scenario', scenario: '', scenario_choice: 'work_meeting' },
      },
      randomUUID(),
    );
    await conversations.update(
      student,
      {
        action: 'answer',
        version: 3,
        answer: { step: 'time', capacity: { mode: 'known', days: 3, minutes: 15 } },
      },
      randomUUID(),
    );
    await assessments.update(student, { action: 'start' }, randomUUID());
  }
  const usageRows = await ctx.fixtures.query<{ group_id: string; count: number }>(
    `SELECT gid AS group_id, COUNT(*)::int AS count
     FROM (
       SELECT exam_snapshot
       FROM first_conversation_assessments
       WHERE blueprint = $1 AND exam_snapshot IS NOT NULL
       ORDER BY started_at DESC NULLS LAST
       LIMIT 200
     ) recent
     CROSS JOIN LATERAL jsonb_array_elements_text(recent.exam_snapshot->'group_ids') AS gid
     GROUP BY gid`,
    [DEEP_BLUEPRINT_ID],
  );
  const totalGroupRefs = usageRows.rows.reduce((sum, r) => sum + Number(r.count), 0);
  assert.equal(totalGroupRefs, 10 * 23);
  // All 4 Part 6 groups must be balanced tightly (each used 2 or 3 times across 10 sessions, spread <= 1)
  const p6Counts = usageRows.rows
    .filter((r) => r.group_id.startsWith('p6-'))
    .map((r) => Number(r.count));
  assert.equal(p6Counts.length, 4);
  assert.ok(Math.max(...p6Counts) - Math.min(...p6Counts) <= 1);
});
