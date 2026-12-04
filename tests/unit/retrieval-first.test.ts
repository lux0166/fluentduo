import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { buildDefaultRubricForQuestion } from '../../apps/api/src/modules/exams/content-validation.policy';
import {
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
