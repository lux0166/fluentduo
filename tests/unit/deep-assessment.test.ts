import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { applyQuickEvidence } from '../../apps/api/src/modules/first-conversation/assessment.policy';
import {
  DEEP_LISTENING_GROUPS,
  DEEP_LISTENING_QUESTIONS,
} from '../../apps/api/src/modules/first-conversation/bank/deep-listening-bank';
import {
  DEEP_READING_GROUPS,
  DEEP_READING_QUESTIONS,
} from '../../apps/api/src/modules/first-conversation/bank/deep-reading-bank';
import {
  assembleDeepExamSnapshot,
  calibrateIndicativeBand,
  DEEP_BLUEPRINT_ID,
  expectedAnswersForDeepExam,
  isValidDeepOptionForQuestion,
  presentDeepExamForLearner,
  scoreDeepAssessment,
} from '../../apps/api/src/modules/first-conversation/deep-assessment.policy';
import type { DeepOptionKey } from '../../apps/api/src/modules/first-conversation/deep-assessment.types';
import { buildFirstConversationProposal } from '../../apps/api/src/modules/first-conversation/first-conversation.policy';

test('deep bank has 132 valid unique questions across Parts 1-7 with transcripts, translations, and CEFR coverage', () => {
  assert.equal(DEEP_LISTENING_GROUPS.length, 36);
  assert.equal(DEEP_LISTENING_QUESTIONS.length, 60);
  assert.equal(DEEP_READING_GROUPS.length, 36);
  assert.equal(DEEP_READING_QUESTIONS.length, 72);

  const allGroups = [...DEEP_LISTENING_GROUPS, ...DEEP_READING_GROUPS];
  const allQuestions = [...DEEP_LISTENING_QUESTIONS, ...DEEP_READING_QUESTIONS];

  const groupMap = new Map(allGroups.map((g) => [g.groupId, g]));
  assert.equal(groupMap.size, allGroups.length, 'Duplicate groupId found in deep bank');

  const questionIds = new Set<string>();
  const byPart = new Map<number, number>();
  const part5Cefr = { low: 0, B1: 0, B2: 0, C1: 0 };

  for (const q of allQuestions) {
    assert.equal(questionIds.has(q.id), false, `Duplicate question id: ${q.id}`);
    questionIds.add(q.id);
    byPart.set(q.part, (byPart.get(q.part) ?? 0) + 1);

    const group = groupMap.get(q.groupId);
    assert.ok(group, `Question ${q.id} references missing group ${q.groupId}`);
    assert.equal(group.part, q.part, `Part mismatch for ${q.id}`);
    assert.equal(group.skill, q.skill, `Skill mismatch for ${q.id}`);

    if (q.part === 1 || q.part === 2) {
      assert.equal(
        q.audioOnlyOptions,
        true,
        `Part ${q.part} item ${q.id} must be audioOnlyOptions`,
      );
    } else {
      assert.equal(
        q.audioOnlyOptions,
        false,
        `Part ${q.part} item ${q.id} must show printed options`,
      );
    }

    const keys = Object.keys(q.options);
    if (q.part === 2) {
      assert.deepEqual(keys.sort(), ['a', 'b', 'c'], `Part 2 item ${q.id} must have options a,b,c`);
    } else {
      assert.deepEqual(keys.sort(), ['a', 'b', 'c', 'd'], `Item ${q.id} must have options a,b,c,d`);
    }
    assert.ok(
      q.correctAnswer in q.options && Boolean(q.options[q.correctAnswer]?.trim()),
      `Invalid correctAnswer for ${q.id}`,
    );
    assert.ok(q.explanationVi.trim().length >= 12, `Missing Vietnamese explanation for ${q.id}`);

    if (q.part === 5) {
      if (q.cefr === 'A1' || q.cefr === 'A2') part5Cefr.low += 1;
      else part5Cefr[q.cefr] += 1;
    }
  }

  assert.equal(byPart.get(1), 9);
  assert.equal(byPart.get(2), 15);
  assert.equal(byPart.get(3), 18);
  assert.equal(byPart.get(4), 18);
  assert.equal(byPart.get(5), 24);
  assert.equal(byPart.get(6), 16);
  assert.equal(byPart.get(7), 32);
  assert.deepEqual(part5Cefr, { low: 9, B1: 6, B2: 6, C1: 3 });

  for (const g of DEEP_LISTENING_GROUPS) {
    assert.ok(g.audioPath?.startsWith('/audio/deep/'), `Missing audioPath on ${g.groupId}`);
    assert.ok((g.transcriptEn?.trim().length ?? 0) >= 20, `Missing transcriptEn on ${g.groupId}`);
    assert.ok((g.translationVi?.trim().length ?? 0) >= 20, `Missing translationVi on ${g.groupId}`);
    if (g.part === 1) {
      assert.ok(
        g.imagePath?.startsWith('/images/assessment/part1-'),
        `Missing imagePath on ${g.groupId}`,
      );
      assert.ok((g.imageAlt?.trim().length ?? 0) >= 10, `Missing imageAlt on ${g.groupId}`);
    }
  }

  let part7Single = 0;
  let part7Double = 0;
  for (const g of DEEP_READING_GROUPS) {
    if (g.part === 6) {
      assert.equal(g.passages?.length, 1, `Part 6 ${g.groupId} must have 1 passage`);
      const body = g.passages[0]?.body ?? '';
      for (const marker of ['{{1}}', '{{2}}', '{{3}}', '{{4}}']) {
        assert.equal(
          body.includes(marker),
          true,
          `Part 6 ${g.groupId} missing dynamic marker ${marker}`,
        );
      }
      assert.ok(
        (g.translationVi?.trim().length ?? 0) >= 30,
        `Missing translationVi on ${g.groupId}`,
      );
    } else if (g.part === 7) {
      const count = g.passages?.length ?? 0;
      if (count === 1) part7Single += 1;
      else if (count === 2) part7Double += 1;
      else assert.fail(`Part 7 ${g.groupId} must have 1 or 2 passages`);
      assert.ok(
        (g.translationVi?.trim().length ?? 0) >= 40,
        `Missing translationVi on ${g.groupId}`,
      );
    }
  }
  assert.equal(part7Single, 4);
  assert.equal(part7Double, 4);
});

test('assembleDeepExamSnapshot builds 40 ordered contiguous questions and avoids repeating groups across consecutive learners', () => {
  assert.equal(DEEP_BLUEPRINT_ID, 'deep-placement-v1');
  const groupUsage = new Map<string, number>();
  const speakingUsage = new Map();
  const snapshots = [];

  for (let i = 0; i < 3; i++) {
    const snap = assembleDeepExamSnapshot(groupUsage, `seed-${i}`, speakingUsage, () => 0);
    assert.equal(snap.item_ids.length, 40);
    snapshots.push(snap);
    for (const gid of snap.group_ids) {
      groupUsage.set(gid, (groupUsage.get(gid) ?? 0) + 1);
    }
    speakingUsage.set(snap.speaking_form, (speakingUsage.get(snap.speaking_form) ?? 0) + 1);

    const view = presentDeepExamForLearner(snap, `student-${i}`, false);
    assert.equal(view.total_questions, 40);
    assert.deepEqual(
      view.parts.map((p) => p.question_count),
      [3, 5, 6, 6, 8, 4, 8],
    );

    // Verify contiguous groups and strict part monotonicity
    let prevPart = 1;
    const closedGroups = new Set<string>();
    let activeGroup = '';
    const cefrCounts = { A1_A2: 0, B1: 0, B2: 0, C1: 0 };
    for (const q of view.questions) {
      assert.ok(q.part >= prevPart, `Parts out of order at ${q.id}`);
      prevPart = q.part;
      if (q.group_id !== activeGroup) {
        assert.equal(closedGroups.has(q.group_id), false, `Group ${q.group_id} is split`);
        if (activeGroup) closedGroups.add(activeGroup);
        activeGroup = q.group_id;
      }
      if (q.cefr === 'A1' || q.cefr === 'A2') cefrCounts.A1_A2 += 1;
      else cefrCounts[q.cefr] += 1;
    }
    assert.deepEqual(cefrCounts, { A1_A2: 10, B1: 14, B2: 11, C1: 5 });
  }

  // All 3 consecutive learners get 100% disjoint items across ALL 7 Parts (including Part 5!)
  const [s0, s1, s2] = snapshots;
  assert.ok(s0 && s1 && s2);
  const set0 = new Set(s0.item_ids);
  const set1 = new Set(s1.item_ids);
  const set2 = new Set(s2.item_ids);
  for (const id of set1)
    assert.equal(set0.has(id), false, `Overlap between learner 0 and 1: ${id}`);
  for (const id of set2) {
    assert.equal(set0.has(id), false, `Overlap between learner 0 and 2: ${id}`);
    assert.equal(set1.has(id), false, `Overlap between learner 1 and 2: ${id}`);
  }
});

test('Review Focus #1: pre-submit presentation never leaks answers, transcripts, translations, explanations, Part 2 spoken questions, or Part 1-2 spoken option text', () => {
  const snap = assembleDeepExamSnapshot(new Map(), 'leak-check-seed', new Map(), () => 0);
  const view = presentDeepExamForLearner(snap, 'student-leak-check', false);
  const serialized = JSON.stringify(view);

  assert.equal(serialized.includes('correct_answer'), false);
  assert.equal(serialized.includes('transcript_en'), false);
  assert.equal(serialized.includes('translation_vi'), false);
  assert.equal(serialized.includes('explanation_vi'), false);
  assert.equal(serialized.includes('spoken_prompt_en'), false);

  // Part 1 image_alt must NOT leak scene descriptions before submit; Part 2 spoken English stems must NEVER appear
  const groupById = new Map(DEEP_LISTENING_GROUPS.map((g) => [g.groupId, g]));
  for (const g of view.groups) {
    if (g.part === 1) {
      const src = groupById.get(g.group_id);
      assert.ok(src?.imageAlt);
      assert.equal(
        serialized.includes(src.imageAlt),
        false,
        `Part 1 scene imageAlt leaked before submit: ${src.imageAlt}`,
      );
      assert.match(g.image_alt ?? '', /^Ảnh minh họa /);
    }
  }
  for (const q of view.questions) {
    assert.equal(q.review, undefined);
    if (q.part === 2) {
      const grp = groupById.get(q.group_id);
      const qLine = grp?.transcriptEn?.split('\n').find((l) => l.startsWith('Q:'));
      assert.ok(qLine, `Expected Q: line in transcript for ${q.group_id}`);
      const spokenQuestion = qLine.replace(/^Q:\s*/, '');
      assert.equal(
        serialized.includes(spokenQuestion),
        false,
        `Part 2 spoken question leaked before submit: ${spokenQuestion}`,
      );
    }
    if (q.part === 1 || q.part === 2) {
      assert.equal(q.audio_only_options, true);
      for (const opt of q.options) {
        assert.equal(opt.text, '', `Part ${q.part} option ${opt.key} leaked text before submit`);
      }
    } else {
      assert.equal(q.audio_only_options, false);
      for (const opt of q.options) {
        assert.ok(opt.text.trim().length > 0, `Part ${q.part} option ${opt.key} should show text`);
      }
    }
  }

  // Part 6 passages render dynamic [29]..[32] markers with zero {{1}}..{{4}} placeholders left
  const part6Group = view.groups.find((g) => g.part === 6);
  assert.ok(part6Group?.passages?.[0]);
  const p6Body = part6Group.passages[0].body;
  for (const num of ['[29]', '[30]', '[31]', '[32]']) {
    assert.equal(p6Body.includes(num), true, `Part 6 passage should render dynamic blank ${num}`);
  }
  assert.equal(p6Body.includes('{{'), false, 'Part 6 passage must not contain raw {{}} markers');
  const part6Prompts = view.questions.filter((q) => q.part === 6).map((q) => q.prompt);
  assert.equal(
    part6Prompts.some((p) => p.includes('[29]')),
    true,
  );
  assert.equal(
    part6Prompts.some((p) => p.includes('[32]')),
    true,
  );
});

test('Review Focus #2: Parts 1-2 keep canonical audio keys while Parts 3-7 shuffle deterministically per student and score 40/40', () => {
  const snap = assembleDeepExamSnapshot(new Map(), 'perm-seed', new Map(), () => 0);
  const studentA = '00000000-0000-4000-8000-000000000001';
  const studentB = '00000000-0000-4000-8000-000000000002';

  const viewA1 = presentDeepExamForLearner(snap, studentA, false);
  const viewA2 = presentDeepExamForLearner(snap, studentA, false);
  const viewB = presentDeepExamForLearner(snap, studentB, false);
  assert.deepEqual(viewA1, viewA2);

  const expectedA = expectedAnswersForDeepExam(snap, studentA);
  const expectedB = expectedAnswersForDeepExam(snap, studentB);

  // Parts 1 & 2 must keep identical canonical correct keys for both students so audio (A)/(B)/(C)/(D) matches!
  for (const q of viewA1.questions) {
    if (q.part === 1 || q.part === 2) {
      assert.equal(
        expectedA[q.id],
        expectedB[q.id],
        `Audio-only Part ${q.part} question ${q.id} must NOT permute answer key`,
      );
    }
  }

  // Parts 3–7 must differ in option order between two different students
  const part3To7A = viewA1.questions.filter((q) => q.part >= 3).map((q) => q.options);
  const part3To7B = viewB.questions.filter((q) => q.part >= 3).map((q) => q.options);
  assert.notDeepEqual(part3To7A, part3To7B);

  // Submitting displayed expected keys scores a perfect 40/40
  const perfect = scoreDeepAssessment(snap, studentA, expectedA, 640);
  assert.equal(perfect.total_correct, 40);
  assert.equal(perfect.total_questions, 40);
  assert.equal(perfect.listening_correct, 20);
  assert.equal(perfect.reading_correct, 20);
  assert.equal(perfect.indicative_band, 'C1');
  assert.equal(perfect.evidence_disclaimer, 'preliminary_pending_teacher_confirmation');
});

test('scoring handles empty/partial answers, calibrates CEFR bands, unlocks review payload, and adapts first-conversation proposal', () => {
  const snap = assembleDeepExamSnapshot(new Map(), 'score-seed', new Map(), () => 0);
  const studentId = '00000000-0000-4000-8000-000000000099';
  const expected = expectedAnswersForDeepExam(snap, studentId);

  // Empty submission -> 0/40, A1, no throw
  const emptyResult = scoreDeepAssessment(snap, studentId, {}, 120);
  assert.equal(emptyResult.total_correct, 0);
  assert.equal(emptyResult.indicative_band, 'A1');
  assert.equal(emptyResult.part_breakdown.length, 7);

  // Direct calibration edge cases
  assert.equal(
    calibrateIndicativeBand(60, [
      { band: 'A1_A2', correct: 9, total: 10, percent: 90 },
      { band: 'B1', correct: 10, total: 14, percent: 71 },
      { band: 'B2', correct: 4, total: 11, percent: 36 },
      { band: 'C1', correct: 1, total: 5, percent: 20 },
    ]),
    'B1',
  );
  assert.equal(
    calibrateIndicativeBand(75, [
      { band: 'A1_A2', correct: 10, total: 10, percent: 100 },
      { band: 'B1', correct: 12, total: 14, percent: 86 },
      { band: 'B2', correct: 7, total: 11, percent: 64 },
      { band: 'C1', correct: 1, total: 5, percent: 20 },
    ]),
    'B2',
  );
  // Random guesser: 30% overall but only 30% (3/10) on A1_A2 foundation -> stays A1
  assert.equal(
    calibrateIndicativeBand(30, [
      { band: 'A1_A2', correct: 3, total: 10, percent: 30 },
      { band: 'B1', correct: 5, total: 14, percent: 36 },
      { band: 'B2', correct: 3, total: 11, percent: 27 },
      { band: 'C1', correct: 1, total: 5, percent: 20 },
    ]),
    'A1',
  );
  // Boundary: 30% overall with 40% (4/10) A1_A2 -> A1; with 50% (5/10) A1_A2 -> A2
  assert.equal(
    calibrateIndicativeBand(30, [
      { band: 'A1_A2', correct: 4, total: 10, percent: 40 },
      { band: 'B1', correct: 4, total: 14, percent: 29 },
      { band: 'B2', correct: 3, total: 11, percent: 27 },
      { band: 'C1', correct: 1, total: 5, percent: 20 },
    ]),
    'A1',
  );
  assert.equal(
    calibrateIndicativeBand(30, [
      { band: 'A1_A2', correct: 5, total: 10, percent: 50 },
      { band: 'B1', correct: 4, total: 14, percent: 29 },
      { band: 'B2', correct: 2, total: 11, percent: 18 },
      { band: 'C1', correct: 1, total: 5, percent: 20 },
    ]),
    'A2',
  );
  // Missing foundation bucket (total = 0) falls back to totalPercent >= 30 safely
  assert.equal(
    calibrateIndicativeBand(35, [{ band: 'A1_A2', correct: 0, total: 0, percent: 0 }]),
    'A2',
  );

  // Answer all Listening correctly, leave Reading blank -> priority_gaps should include Reading parts (5, 6, or 7)
  const listeningOnly: Record<string, DeepOptionKey> = {};
  for (const id of snap.item_ids.slice(0, 20)) {
    const ans = expected[id];
    if (ans) listeningOnly[id] = ans;
  }
  const listeningOnlyResult = scoreDeepAssessment(snap, studentId, listeningOnly, 500);
  assert.equal(listeningOnlyResult.listening_correct, 20);
  assert.equal(listeningOnlyResult.reading_correct, 0);
  assert.ok(listeningOnlyResult.priority_gaps.some((p) => p >= 5));

  // Review mode unlocks transcript, translation, explanation, and Part 1-2 spoken option text
  const reviewView = presentDeepExamForLearner(snap, studentId, true, listeningOnly);
  for (const q of reviewView.questions) {
    assert.ok(q.review, `Review missing on ${q.id}`);
    assert.equal(q.review.correct_answer, expected[q.id]);
    assert.ok(q.review.explanation_vi.trim().length > 0);
    if (q.part === 2) {
      assert.ok(
        (q.review.spoken_prompt_en?.trim().length ?? 0) > 8,
        `Review must unlock spoken_prompt_en for Part 2 item ${q.id}`,
      );
    }
    for (const opt of q.options) {
      assert.ok(opt.text.trim().length > 0, `Review must unlock spoken text for ${q.id}`);
    }
  }
  for (const g of reviewView.groups) {
    if (g.skill === 'listening') {
      assert.ok((g.transcript_en?.trim().length ?? 0) > 0);
      assert.ok((g.translation_vi?.trim().length ?? 0) > 0);
    }
  }

  // Part 2 rejects option 'd' while Parts 1 and 3-7 allow 'a'..'d'
  assert.equal(isValidDeepOptionForQuestion('p2-01', 'a'), true);
  assert.equal(isValidDeepOptionForQuestion('p2-01', 'c'), true);
  assert.equal(isValidDeepOptionForQuestion('p2-01', 'd'), false);
  assert.equal(isValidDeepOptionForQuestion('p1-01', 'd'), true);
  assert.equal(isValidDeepOptionForQuestion('p5-01', 'd'), true);
  assert.equal(isValidDeepOptionForQuestion('unknown-q', 'a'), false);

  // Uniform 60%-75% scores across all Parts must NEVER tag the same Part as both strength and priority gap
  const uniformMidAnswers: Record<string, DeepOptionKey> = {};
  const partSeen = new Map<number, number>();
  const partQuota: Record<number, number> = { 1: 2, 2: 3, 3: 4, 4: 4, 5: 5, 6: 3, 7: 5 };
  for (const q of reviewView.questions) {
    const count = partSeen.get(q.part) ?? 0;
    const ans = expected[q.id];
    if (ans && count < (partQuota[q.part] ?? 0)) {
      uniformMidAnswers[q.id] = ans;
      partSeen.set(q.part, count + 1);
    }
  }
  const uniformDiag = scoreDeepAssessment(snap, studentId, uniformMidAnswers, 600);
  const gapSet = new Set(uniformDiag.priority_gaps);
  for (const s of uniformDiag.strengths) {
    assert.equal(gapSet.has(s), false, `Part ${s} must not be both strength and priority gap`);
  }
  const minGapPct = Math.min(
    ...uniformDiag.priority_gaps.map(
      (part) => uniformDiag.part_breakdown.find((row) => row.part === part)?.percent ?? 100,
    ),
  );
  for (const s of uniformDiag.strengths) {
    const sPct = uniformDiag.part_breakdown.find((row) => row.part === s)?.percent ?? 0;
    assert.ok(
      sPct > minGapPct,
      `Strength Part ${s} (${sPct}%) must exceed gap floor (${minGapPct}%)`,
    );
  }

  // Review mode unlocks Part 1 scene imageAlt description as well
  for (const g of reviewView.groups) {
    if (g.part === 1) {
      assert.ok((g.image_alt ?? '').length > 20 && !(g.image_alt ?? '').startsWith('Ảnh minh họa'));
    }
  }

  // Roadmap proposal uses deep_diagnostic & deep_diagnostic_speaking
  const base = buildFirstConversationProposal(
    'work',
    { mode: 'known', days: 3, minutes: 10 },
    'work_meeting',
  );
  const deepProposal = applyQuickEvidence(base, 4, {
    revision: 1,
    listening: null,
    speaking: null,
    diagnostic: listeningOnlyResult,
  });
  assert.equal(deepProposal.basis?.mode, 'deep_diagnostic');
  assert.match(deepProposal.reason, /Đọc|Part [567]/);

  const deepWithSpeaking = applyQuickEvidence(base, 4, {
    revision: 2,
    listening: null,
    speaking: {
      source: 'ai',
      rubric_version: 'quick-speaking-v1',
      criteria: { task: 'observed', organization: 'needs_practice', intelligibility: 'observed' },
    },
    diagnostic: listeningOnlyResult,
  });
  assert.equal(deepWithSpeaking.basis?.mode, 'deep_diagnostic_speaking');
});

test('Task 4 media assets: all 9 Part 1 editorial photos and all 36 Listening WAV clips exist with valid headers and duration', () => {
  const publicDir = resolve(process.cwd(), 'apps/web/public');

  for (const g of DEEP_LISTENING_GROUPS) {
    assert.ok(g.audioPath, `Missing audioPath for ${g.groupId}`);
    const wavPath = resolve(publicDir, g.audioPath.replace(/^\//, ''));
    assert.equal(existsSync(wavPath), true, `Missing WAV asset: ${wavPath}`);
    const stat = statSync(wavPath);
    assert.ok(stat.size > 40_000, `WAV asset too small (${stat.size} bytes): ${wavPath}`);

    const buf = readFileSync(wavPath);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `Invalid RIFF header: ${wavPath}`);
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE', `Invalid WAVE header: ${wavPath}`);
    const byteRate = buf.readUInt32LE(28);
    assert.ok(byteRate > 0, `Invalid WAV byteRate: ${wavPath}`);
    const dataIdx = buf.indexOf(Buffer.from('data', 'ascii'));
    assert.ok(dataIdx >= 36, `Missing data chunk in WAV: ${wavPath}`);
    const dataSize = buf.readUInt32LE(dataIdx + 4);
    const durationSec = dataSize / byteRate;
    assert.ok(
      durationSec >= 4 && durationSec <= 95,
      `WAV duration ${durationSec.toFixed(1)}s out of bounds [4..95] for ${wavPath}`,
    );

    if (g.part === 1) {
      assert.ok(g.imagePath, `Missing imagePath for ${g.groupId}`);
      const imgPath = resolve(publicDir, g.imagePath.replace(/^\//, ''));
      assert.equal(existsSync(imgPath), true, `Missing Part 1 image: ${imgPath}`);
      const imgStat = statSync(imgPath);
      assert.ok(
        imgStat.size > 5_000 && imgStat.size <= 150_000,
        `Part 1 image size (${imgStat.size} bytes) out of bounds [5KB..150KB]: ${imgPath}`,
      );
    }
  }
});
