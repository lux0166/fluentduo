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

const correctAnswers = { purpose: 'a', category: 'b', time: 'b', preparation: 'b' } as const;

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
  const grade = t.mock.method(
    providers,
    'generateStructuredJson',
    async (request: StructuredJsonRequest<unknown>) => {
      assert.equal(request.audioInput?.mimeType, 'audio/wav');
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
  await assessments.update(owner, { action: 'start' }, randomUUID());
  await assessments.update(
    owner,
    { action: 'save_listening', version: 1, answers: { purpose: 'a' } },
    randomUUID(),
  );
  assert.deepEqual((await read()).session?.listening_answers, { purpose: 'a' });
  await assert.rejects(
    () =>
      assessments.update(
        owner,
        {
          action: 'submit_listening',
          version: 1,
          answers: correctAnswers,
        },
        randomUUID(),
      ),
    { code: 'VERSION_CONFLICT' },
  );
  const submitKey = randomUUID();
  const input = {
    action: 'submit_listening',
    version: 2,
    answers: correctAnswers,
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
  assert.equal(grade.mock.callCount(), 1);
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
  await assessments.update(owner, { action: 'start' }, randomUUID());
  await assessments.update(
    owner,
    { action: 'submit_listening', version: 1, answers: correctAnswers },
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
  const grade = t.mock.method(providers, 'generateStructuredJson', async () => {
    throw new Error('A withdrawn recording must not be submitted to the provider');
  });
  await assessments.update(owner, { action: 'start' }, randomUUID());
  await assessments.update(
    owner,
    { action: 'submit_listening', version: 1, answers: correctAnswers },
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
  assert.equal(grade.mock.callCount(), 0);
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
    t.mock.method(registry, 'refreshConfig', async () => {
      notifyRegistry();
      await registryReleased;
      return snapshot;
    });
    t.mock.method(
      providers,
      'generateStructuredJson',
      registry.generateStructuredJson.bind(registry),
    );

    await assessments.update(owner, { action: 'start' }, randomUUID());
    await assessments.update(
      owner,
      { action: 'submit_listening', version: 1, answers: correctAnswers },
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
