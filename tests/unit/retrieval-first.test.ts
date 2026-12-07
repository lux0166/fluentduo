import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { buildDefaultRubricForQuestion } from '../../apps/api/src/modules/exams/content-validation.policy';
import {
  buildAiExamGapPrompt,
  buildAiExamPrompt,
  buildFixtureGapQuestions,
  maskQuestionForStudent,
} from '../../apps/api/src/modules/exams/exams.policy';
import {
  assembleLearningPackage,
  computeTargetBlueprint,
  retrieveBankQuestionsForLearner,
  type BankCandidatePaper,
} from '../../apps/api/src/modules/exams/retrieval-first.policy';

function makeCandidateBank(): BankCandidatePaper[] {
  const readingPaperId = randomUUID();
  const listeningPaperId = randomUUID();
  const writingPaperId = randomUUID();
  const sharedAudioId = randomUUID();
  const qListen1 = randomUUID();
  const qListen2 = randomUUID();

  return [
    {
      id: readingPaperId,
      title: 'IELTS Reading · Urban Sustainability & Climate Policy',
      summary: 'Academic reading focusing on collocations and urban planning.',
      exam_track: 'ielts',
      cefr_level: 'B2',
      focus_skills: ['reading'],
      content_r2_key: `fluentduo/exams/${readingPaperId}/practice.json`,
      topics: ['urban planning', 'academic collocations', 'climate'],
      source_attribution: 'HuggingFace · irfanhossainsust (MIT)',
      attachments: [],
      questions: Array.from({ length: 6 }, (_, i) => ({
        id: randomUUID(),
        order_index: i + 1,
        skill: 'reading' as const,
        question_type: 'mcq' as const,
        passage: `Urban sustainability research passage ${i + 1} discussing academic collocations and public transit.`,
        prompt: `Reading Q${i + 1}: What benefit of urban planning is highlighted in paragraph ${i + 1}?`,
        options: [
          { key: 'A', text: `Lower congestion level ${i + 1}` },
          { key: 'B', text: `Higher fuel consumption ${i + 1}` },
        ],
        correct_answer: 'A',
        explanation: 'Matches paragraph statement on congestion.',
        points: 1,
        cefr_level: 'B2' as const,
        topics: ['urban planning', 'academic collocations'],
      })),
    },
    {
      id: listeningPaperId,
      title: 'IELTS Listening · Conference Logistics Audio',
      summary: 'Verified audio dialogue with shared WAV track.',
      exam_track: 'ielts',
      cefr_level: 'B2',
      focus_skills: ['listening'],
      content_r2_key: `fluentduo/exams/${listeningPaperId}/practice.json`,
      topics: ['conference', 'scheduling'],
      source_attribution: 'HuggingFace · Uni-MoE (Apache-2.0)',
      attachments: [
        {
          id: sharedAudioId,
          paper_id: listeningPaperId,
          question_id: null,
          file_name: 'dialogue-01.wav',
          mime_type: 'audio/wav',
          size_bytes: 120000,
          sha256: 'a'.repeat(64),
          r2_key: `fluentduo/exams/${listeningPaperId}/attachments/${sharedAudioId}-dialogue-01.wav`,
        },
      ],
      questions: [
        {
          id: qListen1,
          order_index: 1,
          skill: 'listening',
          question_type: 'mcq',
          passage: null,
          prompt: 'Listening Q1: Why was the keynote rescheduled?',
          options: [
            { key: 'A', text: 'Flight delay' },
            { key: 'B', text: 'Venue fire drill' },
          ],
          correct_answer: 'A',
          explanation: 'The speaker mentions a delayed flight.',
          points: 1,
          cefr_level: 'B2',
          transcript: 'Speaker: Our keynote speaker had a flight delay.',
          audio_attachment_id: sharedAudioId,
        },
        {
          id: qListen2,
          order_index: 2,
          skill: 'listening',
          question_type: 'mcq',
          passage: null,
          prompt: 'Listening Q2: Which room will host the afternoon workshop?',
          options: [
            { key: 'A', text: 'Hall B' },
            { key: 'B', text: 'Room 104' },
          ],
          correct_answer: 'A',
          explanation: 'Moved to Hall B due to high attendance.',
          points: 1,
          cefr_level: 'B2',
          transcript: 'Speaker: The afternoon workshop has moved to Hall B.',
          audio_attachment_id: sharedAudioId,
        },
      ],
    },
    {
      id: writingPaperId,
      title: 'IELTS Writing Task 2 · Education & Technology',
      summary: 'Structured 4-criterion rubric essay prompt.',
      exam_track: 'ielts',
      cefr_level: 'B2',
      focus_skills: ['writing'],
      content_r2_key: `fluentduo/exams/${writingPaperId}/practice.json`,
      topics: ['education', 'technology'],
      source_attribution: 'HuggingFace · chillies (CC-BY-4.0)',
      attachments: [],
      questions: [
        {
          id: randomUUID(),
          order_index: 1,
          skill: 'writing',
          question_type: 'essay',
          passage: null,
          prompt: 'Some argue digital tools reduce student focus. To what extent do you agree?',
          options: [],
          correct_answer: null,
          explanation: 'Assess Task Response, Cohesion, Lexis, Grammar.',
          points: 9,
          cefr_level: 'B2',
          rubric: buildDefaultRubricForQuestion(
            'writing',
            'ielts',
            9,
            'High-band model essay sample answer that must stay hidden until submission.',
          ),
        },
      ],
    },
  ];
}

test('computeTargetBlueprint allocates objective and productive slots cleanly', () => {
  const mix = computeTargetBlueprint(20, ['reading', 'writing']);
  assert.equal(mix.totalTarget, 6);
  assert.equal(mix.bySkill.reading, 5);
  assert.equal(mix.bySkill.writing, 1);

  const fourSkills = computeTargetBlueprint(30, ['listening', 'reading', 'writing', 'speaking']);
  assert.equal(fourSkills.totalTarget, 8);
  assert.equal(fourSkills.bySkill.listening, 3);
  assert.equal(fourSkills.bySkill.reading, 3);
  assert.equal(fourSkills.bySkill.writing, 1);
  assert.equal(fourSkills.bySkill.speaking, 1);

  const writingOnly = computeTargetBlueprint(20, ['writing']);
  assert.equal(writingOnly.totalTarget, 3);
  assert.equal(writingOnly.bySkill.writing, 3);
});

test('Retrieval First produces pure retrieved package without AI when R2 bank covers all skills', () => {
  const candidates = makeCandidateBank();
  const retrieval = retrieveBankQuestionsForLearner({
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['reading', 'writing'],
    duration_minutes: 20,
    topic_hint: 'urban planning',
    weak_topics: ['Academic Collocations'],
    candidates,
  });

  assert.equal(retrieval.missingTotal, 0);
  assert.equal(retrieval.retrieved.length, 6);
  assert.equal(retrieval.sourcePaperIds.length, 2);

  const pkg = assembleLearningPackage({
    strategy: 'retrieval_first',
    exam_track: 'ielts',
    cefr_level: 'B2',
    duration_minutes: 20,
    topic_hint: 'urban planning',
    weak_topics: ['Academic Collocations'],
    retrieved: retrieval.retrieved,
    generatedQuestions: [],
  });

  assert.equal(pkg.provenance, 'retrieved');
  assert.equal(pkg.retrievedCount, 6);
  assert.equal(pkg.generatedCount, 0);
  assert.equal(pkg.validation.passed, true);
  assert.equal(pkg.learningPackage.validation.difficulty_ok, true);
  assert.equal(pkg.learningPackage.validation.accuracy_ok, true);
  assert.equal(pkg.learningPackage.validation.copyright_ok, true);
  assert.equal(pkg.learningPackage.validation.rubric_ok, true);

  // Verify student masking strips sample_answer from retrieved rubric until submission.
  const writingQ = pkg.questions.find((q) => q.skill === 'writing');
  assert.ok(writingQ?.rubric?.sample_answer);
  const maskedDuringExam = maskQuestionForStudent({ ...writingQ, order_index: 6 }, false);
  assert.equal(maskedDuringExam.rubric?.sample_answer, undefined);
  assert.equal(maskedDuringExam.rubric?.criteria.length, 4);
  const revealedAfterSubmit = maskQuestionForStudent({ ...writingQ, order_index: 6 }, true);
  assert.ok(revealedAfterSubmit.rubric?.sample_answer?.includes('High-band model essay'));
});

test('Retrieval First produces hybrid package (with shared listening audio) and fills only missing skill gaps', () => {
  const candidates = makeCandidateBank();
  // Request listening + speaking: bank has 2 listening Qs sharing 1 WAV, 0 speaking Qs.
  const retrieval = retrieveBankQuestionsForLearner({
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['listening', 'speaking'],
    duration_minutes: 15,
    weak_topics: ['Fluency & Coherence'],
    candidates,
  });

  assert.equal(retrieval.retrieved.length, 2);
  assert.equal(retrieval.missingBySkill.speaking, 1);
  assert.ok((retrieval.missingBySkill.listening ?? 0) > 0);

  const gap = buildFixtureGapQuestions({
    exam_track: 'ielts',
    cefr_level: 'B2',
    missing_by_skill: retrieval.missingBySkill,
    weak_topics: ['Fluency & Coherence'],
    existing_prompts: retrieval.retrieved.map((r) => r.question.prompt),
  });

  const pkg = assembleLearningPackage({
    strategy: 'retrieval_first',
    exam_track: 'ielts',
    cefr_level: 'B2',
    duration_minutes: 15,
    weak_topics: ['Fluency & Coherence'],
    retrieved: retrieval.retrieved,
    generatedQuestions: gap.questions,
  });

  assert.equal(pkg.provenance, 'hybrid');
  assert.equal(pkg.retrievedCount, 2);
  assert.ok(pkg.generatedCount >= 1);
  // Shared audio across 2 listening questions is promoted to paper-level attachment (targetQuestionId === null)
  // so both listening questions pass the audio check without duplicating the R2 key.
  assert.equal(pkg.attachmentsToLink.length, 1);
  assert.equal(pkg.attachmentsToLink[0]?.targetQuestionId, null);
  assert.equal(pkg.validation.passed, true);

  // Transcript must stay hidden during active exam and reveal after submit.
  const listenQ = pkg.questions.find((q) => q.skill === 'listening');
  assert.ok(listenQ?.transcript);
  assert.equal(maskQuestionForStudent({ ...listenQ, order_index: 1 }, false).transcript, null);
  assert.equal(
    maskQuestionForStudent({ ...listenQ, order_index: 1 }, true).transcript,
    listenQ.transcript,
  );
});

test('Retrieval First skips unhydrated [R2] stubs, audio-less listening, and CEFR mismatches -> pure generated fallback', () => {
  const brokenCandidates: BankCandidatePaper[] = [
    {
      id: randomUUID(),
      title: 'Unhydrated R2 Stub Paper',
      summary: 'Should be skipped',
      exam_track: 'toeic',
      cefr_level: 'B1',
      focus_skills: ['reading', 'listening'],
      content_r2_key: 'fluentduo/exams/x/practice.json',
      topics: [],
      source_attribution: 'Bank',
      attachments: [],
      questions: [
        {
          id: randomUUID(),
          order_index: 1,
          skill: 'reading',
          question_type: 'mcq',
          passage: null,
          prompt: '[R2]',
          options: [],
          correct_answer: null,
          explanation: '',
          points: 1,
        },
        {
          id: randomUUID(),
          order_index: 2,
          skill: 'listening',
          question_type: 'mcq',
          passage: null,
          prompt: 'Listening item with no audio attached',
          options: [
            { key: 'A', text: 'One' },
            { key: 'B', text: 'Two' },
          ],
          correct_answer: 'A',
          explanation: 'Missing audio',
          points: 1,
        },
      ],
    },
    {
      id: randomUUID(),
      title: 'Far CEFR Paper (C2 for A2 learner)',
      summary: 'Should be excluded because diff > 1',
      exam_track: 'toeic',
      cefr_level: 'C2',
      focus_skills: ['reading'],
      content_r2_key: null,
      topics: [],
      source_attribution: 'Bank',
      attachments: [],
      questions: [
        {
          id: randomUUID(),
          order_index: 1,
          skill: 'reading',
          question_type: 'short_answer',
          passage: null,
          prompt: 'Very advanced C2 question',
          options: [],
          correct_answer: 'albeit',
          explanation: 'C2 level',
          points: 1,
          cefr_level: 'C2',
        },
      ],
    },
  ];

  const retrieval = retrieveBankQuestionsForLearner({
    exam_track: 'toeic',
    cefr_level: 'A2',
    focus_skills: ['reading'],
    duration_minutes: 15,
    weak_topics: [],
    candidates: brokenCandidates,
  });

  assert.equal(retrieval.retrieved.length, 0);
  assert.equal(retrieval.missingTotal, 6);

  const gap = buildFixtureGapQuestions({
    exam_track: 'toeic',
    cefr_level: 'A2',
    missing_by_skill: retrieval.missingBySkill,
    weak_topics: [],
  });

  const pkg = assembleLearningPackage({
    strategy: 'retrieval_first',
    exam_track: 'toeic',
    cefr_level: 'A2',
    duration_minutes: 15,
    weak_topics: [],
    retrieved: retrieval.retrieved,
    generatedQuestions: gap.questions,
  });
  assert.equal(pkg.provenance, 'generated');
  assert.equal(pkg.validation.passed, true);
});

test('Retrieval First prevents audio leakage onto Reading questions and remaps audio_attachment_id across multi-group Listening', () => {
  const mixedPaperId = randomUUID();
  const groupAudioA = randomUUID();
  const groupAudioB = randomUUID();
  const qLA1 = randomUUID();
  const qLA2 = randomUUID();
  const qLB1 = randomUUID();
  const qLB2 = randomUUID();
  const qRead1 = randomUUID();
  const qRead2 = randomUUID();

  const mixedCandidate: BankCandidatePaper = {
    id: mixedPaperId,
    title: 'Mixed Multi-Group Listening & Reading Paper',
    summary: 'Contains 2 shared audio clips and reading items in one paper.',
    exam_track: 'toeic',
    cefr_level: 'B1',
    focus_skills: ['listening', 'reading'],
    content_r2_key: `fluentduo/exams/${mixedPaperId}/practice.json`,
    topics: ['workplace'],
    source_attribution: 'FluentDuo Internal',
    attachments: [
      {
        id: groupAudioA,
        paper_id: mixedPaperId,
        question_id: null,
        file_name: 'group-a.wav',
        mime_type: 'audio/wav',
        size_bytes: 10000,
        sha256: 'a'.repeat(64),
        r2_key: `fluentduo/exams/${mixedPaperId}/attachments/${groupAudioA}-group-a.wav`,
      },
      {
        id: groupAudioB,
        paper_id: mixedPaperId,
        question_id: null,
        file_name: 'group-b.wav',
        mime_type: 'audio/wav',
        size_bytes: 10000,
        sha256: 'b'.repeat(64),
        r2_key: `fluentduo/exams/${mixedPaperId}/attachments/${groupAudioB}-group-b.wav`,
      },
    ],
    questions: [
      {
        id: qLA1,
        order_index: 1,
        skill: 'listening',
        question_type: 'mcq',
        passage: null,
        prompt: 'Group A Q1: Where is the client meeting?',
        options: [
          { key: 'A', text: 'Room 1' },
          { key: 'B', text: 'Room 2' },
        ],
        correct_answer: 'A',
        explanation: 'Audio A',
        points: 1,
        cefr_level: 'B1',
        audio_attachment_id: groupAudioA,
      },
      {
        id: qLA2,
        order_index: 2,
        skill: 'listening',
        question_type: 'mcq',
        passage: null,
        prompt: 'Group A Q2: When does the demo start?',
        options: [
          { key: 'A', text: '9 AM' },
          { key: 'B', text: '2 PM' },
        ],
        correct_answer: 'B',
        explanation: 'Audio A',
        points: 1,
        cefr_level: 'B1',
        audio_attachment_id: groupAudioA,
      },
      {
        id: qLB1,
        order_index: 3,
        skill: 'listening',
        question_type: 'mcq',
        passage: null,
        prompt: 'Group B Q1: What item is out of stock?',
        options: [
          { key: 'A', text: 'Keyboards' },
          { key: 'B', text: 'Monitors' },
        ],
        correct_answer: 'A',
        explanation: 'Audio B',
        points: 1,
        cefr_level: 'B1',
        audio_attachment_id: groupAudioB,
      },
      {
        id: qLB2,
        order_index: 4,
        skill: 'listening',
        question_type: 'mcq',
        passage: null,
        prompt: 'Group B Q2: Who will sign the shipment form?',
        options: [
          { key: 'A', text: 'Ms. Lin' },
          { key: 'B', text: 'Mr. Park' },
        ],
        correct_answer: 'B',
        explanation: 'Audio B',
        points: 1,
        cefr_level: 'B1',
        audio_attachment_id: groupAudioB,
      },
      {
        id: qRead1,
        order_index: 5,
        skill: 'reading',
        question_type: 'mcq',
        passage: 'The quarterly town hall takes place on Friday.',
        prompt: 'When is the quarterly town hall?',
        options: [
          { key: 'A', text: 'Friday' },
          { key: 'B', text: 'Monday' },
        ],
        correct_answer: 'A',
        explanation: 'Reading item without audio',
        points: 1,
        cefr_level: 'B1',
      },
      {
        id: qRead2,
        order_index: 6,
        skill: 'reading',
        question_type: 'short_answer',
        passage: 'Submit expense receipts within five days.',
        prompt: 'Fill ONE word: Submit receipts within ___ days.',
        options: [],
        correct_answer: 'five',
        explanation: 'Reading item without audio',
        points: 1,
        cefr_level: 'B1',
      },
    ],
  };

  // 1. Reading-only retrieval from a mixed paper MUST NOT leak paper-level audio attachments!
  const readingOnly = retrieveBankQuestionsForLearner({
    exam_track: 'toeic',
    cefr_level: 'B1',
    focus_skills: ['reading'],
    duration_minutes: 10,
    weak_topics: [],
    candidates: [mixedCandidate],
  });
  assert.equal(readingOnly.retrieved.length, 2);
  assert.equal(
    readingOnly.retrieved.every((r) => r.linkedAttachments.length === 0),
    true,
  );

  // 2. Listening retrieval across 2 shared audio groups remaps every question's audio_attachment_id
  //    to the exact freshly allocated link.attachmentId!
  const listeningOnly = retrieveBankQuestionsForLearner({
    exam_track: 'toeic',
    cefr_level: 'B1',
    focus_skills: ['listening'],
    duration_minutes: 10,
    weak_topics: [],
    candidates: [mixedCandidate],
  });
  assert.equal(listeningOnly.retrieved.length, 4);
  const pkg = assembleLearningPackage({
    strategy: 'retrieval_first',
    exam_track: 'toeic',
    cefr_level: 'B1',
    duration_minutes: 10,
    weak_topics: [],
    retrieved: listeningOnly.retrieved,
    generatedQuestions: [],
  });
  assert.equal(pkg.validation.passed, true);
  assert.equal(pkg.attachmentsToLink.length, 2);
  const attIdByFile = new Map(
    pkg.attachmentsToLink.map((l) => [l.sourceAttachment.file_name, l.attachmentId]),
  );
  const groupAQuestions = pkg.questions.filter((q) => q.prompt.startsWith('Group A'));
  const groupBQuestions = pkg.questions.filter((q) => q.prompt.startsWith('Group B'));
  assert.equal(groupAQuestions.length, 2);
  assert.equal(groupBQuestions.length, 2);
  for (const q of groupAQuestions) {
    assert.equal(q.audio_attachment_id, attIdByFile.get('group-a.wav'));
  }
  for (const q of groupBQuestions) {
    assert.equal(q.audio_attachment_id, attIdByFile.get('group-b.wav'));
  }
});

test('AI exam prompt JSON schemas satisfy OpenAI strict mode and fixture gap pools cover max blueprint sizes', () => {
  const assertStrictObjectSchema = (node: Record<string, unknown>, path: string) => {
    const rawType = node.type;
    const isObj = rawType === 'object' || (Array.isArray(rawType) && rawType.includes('object'));
    if (isObj && node.properties && typeof node.properties === 'object') {
      assert.equal(
        node.additionalProperties,
        false,
        `${path}: strict schema must set additionalProperties=false`,
      );
      const propKeys = Object.keys(node.properties as Record<string, unknown>).sort();
      const reqKeys = Array.isArray(node.required) ? [...(node.required as string[])].sort() : [];
      assert.deepEqual(reqKeys, propKeys, `${path}: required must list every property key`);
      for (const [k, v] of Object.entries(node.properties as Record<string, unknown>)) {
        if (v && typeof v === 'object') {
          assertStrictObjectSchema(v as Record<string, unknown>, `${path}.${k}`);
        }
      }
    }
    if (node.items && typeof node.items === 'object') {
      assertStrictObjectSchema(node.items as Record<string, unknown>, `${path}[]`);
    }
  };

  const gapPrompt = buildAiExamGapPrompt({
    exam_track: 'ielts',
    cefr_level: 'B2',
    missing_by_skill: { reading: 2, writing: 1 },
    duration_minutes: 20,
    weak_topics: ['Cohesion'],
    existing_prompts: [],
  });
  assertStrictObjectSchema(gapPrompt.jsonSchema, 'gapPrompt');

  const fullPrompt = buildAiExamPrompt({
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['reading', 'writing', 'speaking'],
    duration_minutes: 20,
    weak_topics: ['Cohesion'],
  });
  assertStrictObjectSchema(fullPrompt.jsonSchema, 'fullPrompt');

  // Ensure skill enum in both schemas forbids audio-less listening
  const gapSkillEnum = (
    (
      (gapPrompt.jsonSchema.properties as Record<string, unknown>).questions as Record<
        string,
        unknown
      >
    ).items as Record<string, unknown>
  ).properties as Record<string, { enum?: string[] }>;
  const fullSkillEnum = (
    (
      (fullPrompt.jsonSchema.properties as Record<string, unknown>).questions as Record<
        string,
        unknown
      >
    ).items as Record<string, unknown>
  ).properties as Record<string, { enum?: string[] }>;
  assert.equal(gapSkillEnum.skill?.enum?.includes('listening'), false);
  assert.equal(fullSkillEnum.skill?.enum?.includes('listening'), false);
  assert.ok(gapSkillEnum.rubric);
  assert.ok(fullSkillEnum.rubric);

  // Fixture gap pools must fill max blueprint capacities (10 reading, 4 writing, 4 speaking)
  const maxReading = buildFixtureGapQuestions({
    exam_track: 'ielts',
    cefr_level: 'B2',
    missing_by_skill: { reading: 10 },
    weak_topics: [],
  });
  assert.equal(maxReading.questions.length, 10);

  const maxProductive = buildFixtureGapQuestions({
    exam_track: 'ielts',
    cefr_level: 'B2',
    missing_by_skill: { writing: 4, speaking: 4 },
    weak_topics: [],
  });
  assert.equal(maxProductive.questions.filter((q) => q.skill === 'writing').length, 4);
  assert.equal(maxProductive.questions.filter((q) => q.skill === 'speaking').length, 4);
});

test('computeTargetBlueprint honors explicit requestedQuestionCount across mixed skills', () => {
  const full40 = computeTargetBlueprint(50, ['listening', 'speaking', 'reading', 'writing'], 40);
  assert.equal(full40.totalTarget, 40);
  assert.ok((full40.bySkill.listening ?? 0) >= 8);
  assert.ok((full40.bySkill.reading ?? 0) >= 10);
  assert.ok((full40.bySkill.writing ?? 0) >= 1);
  assert.ok((full40.bySkill.speaking ?? 0) >= 1);
  const sum40 = Object.values(full40.bySkill).reduce((a, b) => a + (b ?? 0), 0);
  assert.equal(sum40, 40);

  const singleSkill = computeTargetBlueprint(15, ['reading'], 12);
  assert.equal(singleSkill.totalTarget, 12);
  assert.equal(singleSkill.bySkill.reading, 12);
});
