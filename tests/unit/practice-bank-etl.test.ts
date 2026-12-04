import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validatePaperContent } from '../../apps/api/src/modules/exams/content-validation.policy';
import {
  DEEP_LISTENING_GROUPS,
  DEEP_LISTENING_QUESTIONS,
} from '../../apps/api/src/modules/first-conversation/bank/deep-listening-bank';
import {
  DEEP_READING_GROUPS,
  DEEP_READING_QUESTIONS,
} from '../../apps/api/src/modules/first-conversation/bank/deep-reading-bank';
import {
  buildCuratedInternalProductivePapers,
  dedupeIrfanRowsBySubjectArea,
  dedupeIrfanRowsByTopic,
  deterministicUuid,
  packageInternalToeicListeningPapers,
  packageInternalToeicReadingPapers,
  sanitizeExamText,
  transformBoolQReadingRows,
  transformChilliesWritingRows,
  transformIrfanReadingRows,
  transformJackrongWritingRows,
  transformLuchoBazzListeningPaper,
  transformLuchoBazzReadingTest,
  transformLuchoBazzWritingPaper,
  transformSpeakingQaRows,
  transformTyaSpeakingPapers,
  transformUniMoeListeningPapers,
  type InternalAssetLookup,
  type ManifestPaperEntry,
  type VerifiedMediaAssetRef,
} from '../../scripts/lib/practice-bank-etl';

const VERIFIED_ON = '2026-12-04';

function assertAllPapersPass4Axes(papers: readonly ManifestPaperEntry[], label: string): void {
  assert.ok(papers.length > 0, `Expected papers from ${label}`);
  for (const paper of papers) {
    const report = validatePaperContent({
      mode: 'bank',
      title: paper.title,
      summary: paper.summary,
      exam_track: paper.exam_track,
      cefr_level: paper.cefr_level,
      duration_minutes: paper.duration_minutes,
      pass_percent: paper.pass_percent,
      source: paper.source,
      questions: paper.questions,
      attachments: (paper.attachments ?? []).map((a) => ({
        id: a.id,
        question_id: a.question_id,
        mime_type: a.mime_type,
        file_name: a.file_name,
      })),
      requireStructuredRubric: true,
      requireLicense: true,
    });
    assert.equal(
      report.passed,
      true,
      `${label} paper "${paper.title}" failed 4-axis validation: ${JSON.stringify(report.issues)}`,
    );
  }
}

test('deterministicUuid generates stable lowercase v4 UUIDs', () => {
  const a = deterministicUuid('same-seed');
  const b = deterministicUuid('same-seed');
  const c = deterministicUuid('other-seed');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('HuggingFace ETL transformers sanitize content, attach rubrics/audio, and pass 4-axis Content Validation', () => {
  const irfan = transformIrfanReadingRows(
    [
      {
        id: 'b001_01',
        subject_area: 'circadian biology',
        topic: 'teenage sleep timing',
        difficulty: 'hard',
        title: 'The Late Shift of Adolescence',
        subtitle: 'Should schools start later?',
        paragraphs: [
          {
            label: 'A',
            text: 'Research across twenty districts shows adolescent melatonin onset shifts later by two hours during puberty, making early school start times biologically misaligned for high school students and educators.',
          },
          {
            label: 'B',
            text: 'Dr. Kowalczyk and Professor Achterberg evaluated attendance records and economic projections, noting modest test-score gains alongside bus scheduling costs for rural families.',
          },
        ],
        question_groups: [
          {
            type: 'yes_no_not_given',
            questions: [
              {
                number: 1,
                question: 'Melatonin shifts earlier during adolescence.',
                answer: 'NO',
                paragraph: 'A',
                explanation: 'Paragraph A states melatonin shifts later by two hours.',
              },
              {
                number: 2,
                question: 'Attendance records were evaluated across multiple districts.',
                answer: 'YES',
                paragraph: 'B',
                explanation: 'Paragraph B mentions attendance evaluation.',
              },
            ],
          },
          {
            type: 'matching_features',
            options: [
              { label: 'A', text: 'Dr. Kowalczyk' },
              { label: 'B', text: 'Professor Achterberg' },
            ],
            questions: [
              {
                number: 3,
                question: 'Measured biological timing of sleep hormones.',
                answer: 'A',
                paragraph: 'B',
                explanation: 'Matches researcher A.',
              },
              {
                number: 4,
                question: 'Studied economic projections of later bells.',
                answer: 'B',
                paragraph: 'B',
                explanation: 'Matches researcher B.',
              },
            ],
          },
        ],
      },
    ],
    VERIFIED_ON,
  );
  assertAllPapersPass4Axes(irfan, 'irfan-reading');
  assert.equal(irfan[0]?.questions.length, 4);

  const unimoe = transformUniMoeListeningPapers(
    [
      {
        row: {
          audio: '2005_1.wav',
          text: 'W: How much are the skirts? M: $10 each, $1 off for two.',
          question: '1. How much will the woman pay for two skirts?',
          A: 'A. $18.',
          B: 'B. $19.',
          C: 'C. $20.',
          answer: 'B',
        },
        audioAsset: {
          fileName: 'unimoe-2005_1.wav',
          localPath: 'assets/unimoe-2005_1.wav',
          sha256: 'a'.repeat(64),
        },
      },
      {
        row: {
          audio: '2005_2.wav',
          text: 'M: Let us discuss the report first. W: Good idea.',
          question: '2. What will the speakers discuss first?',
          A: 'A. A report.',
          B: 'B. A computer.',
          C: 'C. A vacation.',
          answer: 'A',
        },
        audioAsset: {
          fileName: 'unimoe-2005_2.wav',
          localPath: 'assets/unimoe-2005_2.wav',
          sha256: 'b'.repeat(64),
        },
      },
    ],
    VERIFIED_ON,
    [
      {
        slug: 'test-unimoe',
        title: 'IELTS Listening Test Paper',
        summary: 'Listening sample',
        exam_track: 'ielts',
        cefr_level: 'B2',
        topics: ['shopping', 'office'],
        sliceStart: 0,
        sliceCount: 2,
      },
    ],
  );
  assertAllPapersPass4Axes(unimoe, 'unimoe-listening');
  assert.equal(unimoe[0]?.questions[0]?.options[0]?.text, '$18.');
  assert.equal(unimoe[0]?.attachments?.length, 2);

  const chillies = transformChilliesWritingRows(
    [
      {
        essay_id: 'e1',
        topic: 'Environment',
        question:
          'Should governments invest more in public transit than highways? Discuss both views.',
        essay_text:
          'Sample essay discussing public transit versus highways with balanced analysis.',
        gpt_advices: ['Develop stronger examples in paragraph two.'],
        gpt_positive_highlights: ['Clear thesis statement.'],
        overall_band: 7.0,
      },
    ],
    VERIFIED_ON,
    [
      {
        slug: 'test-chillies',
        title: 'IELTS Writing Sample',
        exam_track: 'ielts',
        cefr_level: 'B2',
        sliceStart: 0,
        sliceCount: 2,
      },
    ],
  );
  assertAllPapersPass4Axes(chillies, 'chillies-writing');
  assert.equal(chillies[0]?.questions[0]?.rubric?.criteria.length, 4);

  const jackrong = transformJackrongWritingRows(
    [
      {
        id: 'jr1',
        topic:
          'Some people believe interviews are unreliable for hiring decisions. To what extent do you agree or disagree?\n\nSample student essay body here.',
        evaluation:
          '<think>hidden chain</think> Use clearer academic collocations and punctuation.',
        band: '6.5',
      },
    ],
    VERIFIED_ON,
  );
  assertAllPapersPass4Axes(jackrong, 'jackrong-writing');
  assert.equal(jackrong[0]?.questions[0]?.explanation.includes('<think>'), false);

  const speaking = transformSpeakingQaRows(
    [
      {
        instruction: 'Do you enjoy riding a bicycle in your neighborhood?',
        response:
          'Yes, I ride my bike every weekend to visit local markets and stay active without dealing with traffic.',
      },
    ],
    VERIFIED_ON,
    [
      {
        slug: 'test-speaking',
        title: 'IELTS Speaking Sample',
        summary: 'Speaking cue pack',
        exam_track: 'ielts',
        cefr_level: 'B2',
        topics: ['transport'],
        sliceStart: 0,
        sliceCount: 1,
      },
    ],
  );
  assertAllPapersPass4Axes(speaking, 'speaking-qa');
  assert.ok(speaking[0]?.questions[0]?.rubric?.sample_answer?.includes('ride my bike'));

  const boolq = transformBoolQReadingRows(
    [
      {
        question: 'does ethanol return more energy than fossil fuel input',
        answer: true,
        passage:
          'Studies by National Geographic and UC Berkeley report that sugarcane ethanol returns roughly eight units of energy for each unit of fossil-fuel energy expended during cultivation and distillation.',
      },
      {
        question: 'is mercury the closest planet to the sun',
        answer: true,
        passage:
          'Mercury is the smallest planet in the Solar System and the closest to the Sun, completing an orbit once every 88 Earth days with extreme daytime and nighttime surface temperature swings.',
      },
      {
        question: 'do penguins live natively at the north pole',
        answer: false,
        passage:
          'Penguins are flightless aquatic birds living almost exclusively in the Southern Hemisphere, from Antarctica to the Galapagos Islands, and do not inhabit the Arctic North Pole in the wild.',
      },
    ],
    VERIFIED_ON,
    [
      {
        slug: 'test-boolq',
        title: 'CEFR Reading True/False Pack',
        summary: 'Verified True/False reading',
        exam_track: 'cefr',
        cefr_level: 'B1',
        topics: ['science'],
        sliceStart: 0,
        sliceCount: 3,
      },
    ],
  );
  assertAllPapersPass4Axes(boolq, 'boolq-reading');
});

test('Internal FluentDuo TOEIC Listening, TOEIC Reading, and Curated Productive packs pass 4-axis validation', () => {
  const fakeAssets: InternalAssetLookup = {
    get(publicPath: string) {
      const isImg = publicPath.endsWith('.jpg');
      return {
        fileName: publicPath.split('/').pop() ?? 'asset.wav',
        mimeType: isImg ? 'image/jpeg' : 'audio/wav',
        localPath: `assets/${publicPath.split('/').pop() ?? 'asset.wav'}`,
        sha256: 'c'.repeat(64),
      };
    },
  };

  const toeicListening = packageInternalToeicListeningPapers(
    DEEP_LISTENING_GROUPS,
    DEEP_LISTENING_QUESTIONS,
    fakeAssets,
    VERIFIED_ON,
  );
  assertAllPapersPass4Axes(toeicListening, 'internal-toeic-listening');
  assert.equal(
    toeicListening.reduce((sum, p) => sum + p.questions.length, 0),
    DEEP_LISTENING_QUESTIONS.length,
  );

  const toeicReading = packageInternalToeicReadingPapers(
    DEEP_READING_GROUPS,
    DEEP_READING_QUESTIONS,
    VERIFIED_ON,
  );
  assertAllPapersPass4Axes(toeicReading, 'internal-toeic-reading');
  assert.equal(
    toeicReading.reduce((sum, p) => sum + p.questions.length, 0),
    DEEP_READING_QUESTIONS.length,
  );

  const productive = buildCuratedInternalProductivePapers(VERIFIED_ON);
  assertAllPapersPass4Axes(productive, 'internal-productive');

  // Verify TOEIC Parts 1 & 2 mask spoken option transcripts while keeping full transcript for post-submit reveal
  const p1Paper = toeicListening.find((p) => p.title.includes('Part 1'));
  const p2Paper = toeicListening.find((p) => p.title.includes('Part 2'));
  const p3Paper = toeicListening.find((p) => p.title.includes('Part 3'));
  assert.ok(p1Paper && p2Paper && p3Paper);
  assert.equal(
    p1Paper.questions[0]?.options.every((o) => o.text.startsWith('Nghe audio — Mô tả')),
    true,
  );
  assert.ok(p1Paper.questions[0]?.transcript?.includes('(A)'));
  assert.equal(
    p2Paper.questions[0]?.options.every((o) => o.text.startsWith('Nghe audio — Phản hồi')),
    true,
  );
  // Part 3 keeps full printed options
  assert.equal(
    p3Paper.questions[0]?.options.every((o) => !o.text.startsWith('Nghe audio')),
    true,
  );

  // Verify non-IELTS curated writing papers use 'points' rubric scale (never 'ielts_band_9')
  for (const paper of productive) {
    assert.notEqual(paper.exam_track, 'ielts');
    for (const q of paper.questions) {
      assert.equal(q.rubric?.scale, 'points');
    }
  }
});

test('ETL deduplicates near-duplicate Writing prompts, strips roleplay examiner intros, and filters broken BoolQ queries', () => {
  const chillies = transformChilliesWritingRows(
    [
      {
        essay_id: 'dup-1',
        topic: 'Art',
        question:
          'In many countries, people now wear western clothes such as suits and jeans rather than traditional clothing. Why is this the case?',
        gpt_advices: ['At times, your points can feel a bit disjointed.'],
      },
      {
        essay_id: 'dup-2',
        topic: 'Art',
        question:
          'In many countries people now wear western clothes such as jeans and suits rather than traditional clothing. Why is this the case?',
      },
      {
        essay_id: 'distinct-3',
        topic: 'Education',
        question:
          'Distance-learning programs have grown rapidly, yet some claim classroom instruction remains superior. To what extent do you agree?',
      },
    ],
    VERIFIED_ON,
    [
      {
        slug: 'dedup-test',
        title: 'CEFR B2 Writing Deduplication Check',
        exam_track: 'cefr',
        cefr_level: 'B2',
        sliceStart: 0,
        sliceCount: 5,
      },
    ],
  );
  assert.equal(chillies[0]?.questions.length, 2);
  assert.equal(chillies[0]?.questions[0]?.rubric?.scale, 'points');
  assert.equal(chillies[0]?.questions[0]?.explanation.includes('disjointed'), false);

  const jackrong = transformJackrongWritingRows(
    [
      {
        id: 'jr-1',
        topic:
          'Interviews form the basic criteria for most large companies. Some think interviews are unreliable for hiring. Do you agree?\n\nEssay body.',
        evaluation:
          'Hello. I am a senior IELTS Writing Examiner with over 20 years of experience. I have evaluated your essay.',
      },
      {
        id: 'jr-2',
        topic:
          'Interview form the basic selection criteria for most large companies. Some think interviews are unreliable for hiring. Do you agree?\n\nEssay body 2.',
      },
      {
        id: 'jr-3',
        topic:
          'The rapid growth of consumer goods production causes severe damage to the natural environment. What are the causes and solutions?\n\nEssay body 3.',
      },
    ],
    VERIFIED_ON,
  );
  assert.equal(jackrong[0]?.questions.length, 2);
  assert.equal(jackrong[0]?.questions[0]?.explanation.includes('20 years of experience'), false);

  const boolq = transformBoolQReadingRows(
    [
      {
        question: 'does ethanol take more energy make that produces',
        answer: false,
        passage:
          'Ethanol energy balance studies measure fossil energy inputs relative to renewable fuel output across farming and distillation stages over multi-year cycles.',
      },
      {
        question: 'is house tax and property tax are same',
        answer: true,
        passage:
          'Property tax is an ad valorem tax on the value of real estate assessed by local municipalities to fund public infrastructure and community services.',
      },
      {
        question: 'do radio waves travel at the speed of light',
        answer: true,
        passage:
          'Like all electromagnetic waves, radio waves in a vacuum travel at the speed of light, approximately 299,792 kilometers per second, enabling long-distance communication.',
      },
      {
        question: 'do all triangles have at least two acute angles',
        answer: true,
        passage:
          'In Euclidean geometry, the internal angles of a triangle always sum to 180 degrees, which mathematically guarantees that at least two of the three angles are acute.',
      },
      {
        question: 'can an odd number be divided evenly by an even number',
        answer: false,
        passage:
          'Any integer multiple of an even number is itself even, so an odd integer can never be evenly divisible by an even integer without leaving a non-zero remainder.',
      },
    ],
    VERIFIED_ON,
    [
      {
        slug: 'boolq-clean',
        title: 'BoolQ Grammar Filter Check',
        summary: 'Verified clean questions only',
        exam_track: 'general',
        cefr_level: 'B1',
        topics: ['science'],
        sliceStart: 0,
        sliceCount: 5,
      },
    ],
  );
  assert.equal(boolq[0]?.questions.length, 3);
  assert.equal(
    boolq[0]?.questions.some(
      (q) => q.prompt.includes('make that produces') || q.prompt.includes('are same'),
    ),
    false,
  );
});

test('dedupeIrfanRowsBySubjectArea enforces distinct academic domains across reading passages', () => {
  const mkRow = (id: string, subjectArea: string, title: string) => ({
    id,
    subject_area: subjectArea,
    topic: title,
    difficulty: 'hard',
    title,
    paragraphs: [
      {
        label: 'A',
        text: 'Long enough academic reading paragraph discussing empirical findings, methodology, and peer-reviewed evidence across multiple cohorts and research institutions.',
      },
      {
        label: 'B',
        text: 'Second academic paragraph examining policy trade-offs, longitudinal outcomes, and statistical uncertainty highlighted by independent scholars.',
      },
    ],
    question_groups: [
      {
        type: 'yes_no_not_given',
        questions: [
          { number: 1, question: `${title} claim one about empirical findings.`, answer: 'YES' },
          { number: 2, question: `${title} claim two about research cohorts.`, answer: 'NO' },
          {
            number: 3,
            question: `${title} claim three about longitudinal cost.`,
            answer: 'NOT GIVEN',
          },
          { number: 4, question: `${title} claim four about policy trade-offs.`, answer: 'YES' },
        ],
      },
    ],
  });

  const rows = [
    mkRow('b001_01', 'sleep and circadian biology', 'Sleep Timing'),
    mkRow('b001_02', 'Sleep and Circadian Biology', 'Sleep Memory'),
    mkRow('b013_01', 'controversies in nutrition science', 'Dietary Lipids'),
    mkRow('b023_01', 'weather forecasting and meteorology', 'Ensemble Forecasting'),
  ];

  const deduped = dedupeIrfanRowsBySubjectArea(rows);
  assert.deepEqual(
    deduped.map((r) => r.id),
    ['b001_01', 'b013_01', 'b023_01'],
  );

  const papers = transformIrfanReadingRows(rows, VERIFIED_ON, { dedupeBySubjectArea: true });
  assertAllPapersPass4Axes(papers, 'irfan-deduped');
  assert.equal(papers.length, 3);
});

test('GitHub LuchoBazz ETL transforms Listening MP3, Academic Reading, and Writing Task 1 JPEG + Task 2 cleanly and passes 4-axis validation', () => {
  const sectionAudio = new Map<number, VerifiedMediaAssetRef>([
    [
      1,
      {
        fileName: 'luchobazz-band8-section-1.mp3',
        mimeType: 'audio/mpeg',
        localPath: 'assets/luchobazz-band8-section-1.mp3',
        sha256: '1'.repeat(64),
      },
    ],
    [
      2,
      {
        fileName: 'luchobazz-band8-section-2.mp3',
        mimeType: 'audio/mpeg',
        localPath: 'assets/luchobazz-band8-section-2.mp3',
        sha256: '2'.repeat(64),
      },
    ],
  ]);

  const listenPaper = transformLuchoBazzListeningPaper(
    {
      id: 'lucho-listen-001',
      title: 'IELTS Advanced Listening: Freight & Terminal Expansion (Band 8)',
      difficulty: '8',
      duration: '40 mins',
      sections: [
        {
          section_number: 1,
          title: 'Commercial Freight Shipping Enquiry',
          transcript:
            'Agent: Pacific Freight speaking. Customer: My company is Ironwood Artisans shipping chairs to New Zealand.',
          question_groups: [
            {
              group_order: 1,
              question_type: 'sentence-completion',
              instructions:
                'Complete the booking form below. Write NO MORE THAN TWO WORDS AND/OR A NUMBER.',
              questions: [
                {
                  question_order: 1,
                  text: 'Company Name: ________',
                  answer: 'Ironwood Artisans',
                  accepted_answers: ['Ironwood Artisans', 'ironwood artisans'],
                },
                {
                  question_order: 2,
                  text: 'The invention of ________ reduced shipping costs.',
                  answer: 'containerisation',
                  accepted_answers: ['containerisation', 'containerization'],
                },
              ],
            },
          ],
        },
        {
          section_number: 2,
          title: 'Greenwich Airport Terminal 3 Briefing',
          transcript:
            'Project Manager: Terminal 3 will handle domestic budget airline traffic and uses rainwater harvesting.',
          question_groups: [
            {
              group_order: 1,
              question_type: 'multiple-choice',
              instructions: 'Choose the correct letter, A, B or C.',
              questions: [
                {
                  question_order: 11,
                  text: 'What is the primary reason for building Terminal 3?',
                  options: [
                    'A. To accommodate international long-haul flights.',
                    'B. To handle domestic budget airline traffic.',
                    'C. To replace Terminal 1.',
                  ],
                  answer: 'B',
                },
              ],
            },
            {
              group_order: 2,
              question_type: 'multiple-choice',
              instructions:
                'Look at the map of Terminal 3. Match the facilities to the correct location (A-G).',
              questions: [
                {
                  question_order: 16,
                  text: 'Check-in Zone',
                  options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
                  answer: 'C',
                },
              ],
            },
            {
              group_order: 3,
              question_type: 'multiple-choice',
              instructions:
                'What biological phenomenon or adaptation was observed in each of the following reef zones? Choose the correct letter, A-C.',
              questions: [
                {
                  question_order: 17,
                  text: 'Zone A',
                  options: [
                    'A. Reliance on capturing plankton.',
                    'B. Production of a chemical sunscreen.',
                    'C. Symbiosis with heat-resistant microalgae.',
                  ],
                  answer: 'C',
                },
                {
                  question_order: 18,
                  text: 'Zone B',
                  options: [
                    'A. Reliance on capturing plankton.',
                    'B. Production of a chemical sunscreen.',
                    'C. Symbiosis with heat-resistant microalgae.',
                  ],
                  answer: 'B',
                },
              ],
            },
            {
              group_order: 4,
              question_type: 'true-false',
              instructions: 'Decide whether the statement is TRUE or FALSE.',
              questions: [
                {
                  question_order: 19,
                  text: 'Terminal 3 includes a rainwater harvesting system.',
                  answer: 'TRUE',
                },
              ],
            },
          ],
        },
        {
          section_number: 3,
          title: 'Unvoiced Section Without Audio Asset',
          transcript:
            'This section has no MP3 asset in sectionAudio so it must be excluded safely.',
          question_groups: [
            {
              group_order: 1,
              question_type: 'sentence-completion',
              questions: [{ question_order: 21, text: 'Missing audio: ________', answer: 'none' }],
            },
          ],
        },
      ],
    },
    sectionAudio,
    VERIFIED_ON,
    { slug: 'test-band8-001' },
  );

  assert.ok(listenPaper);
  assertAllPapersPass4Axes([listenPaper], 'luchobazz-listening');
  assert.equal(listenPaper.source.license, 'CC-BY-4.0');
  assert.equal(
    listenPaper.source.rights_url,
    'https://github.com/LuchoBazz/ielts-ai-dataset/blob/main/LICENSE',
  );
  assert.equal(listenPaper.attachments?.length, 2);
  assert.equal(
    listenPaper.attachments?.every((a) => a.mime_type === 'audio/mpeg'),
    true,
  );
  // Map question (Q16) and unvoiced Section 3 (Q21) are excluded -> 6 valid questions (2 short_answer, 3 mcq, 1 true_false)
  assert.equal(listenPaper.questions.length, 6);
  assert.deepEqual(
    listenPaper.questions.map((q) => q.question_type),
    ['short_answer', 'short_answer', 'mcq', 'mcq', 'mcq', 'true_false'],
  );
  assert.deepEqual(listenPaper.questions[1]?.accepted_answers, ['containerization']);
  assert.equal(listenPaper.questions[0]?.accepted_answers, undefined);
  assert.ok(
    listenPaper.questions[3]?.prompt.includes(
      'Zone A — What biological phenomenon or adaptation was observed in reef zones?',
    ),
  );
  assert.equal(listenPaper.questions[3]?.prompt.includes('match observed feature'), false);
  assert.equal(listenPaper.questions[0]?.audio_attachment_id, listenPaper.attachments?.[0]?.id);
  assert.equal(listenPaper.questions[2]?.audio_attachment_id, listenPaper.attachments?.[1]?.id);
  assert.ok(listenPaper.questions[0]?.transcript?.includes('Ironwood Artisans'));

  // Empty audio map returns null safely
  assert.equal(
    transformLuchoBazzListeningPaper(
      {
        id: 'empty',
        sections: [{ section_number: 1, transcript: 'Long enough text here for test.' }],
      },
      new Map(),
      VERIFIED_ON,
    ),
    null,
  );

  // Reading test covering TFNG, Short Answer, Matching Info, MCQ, YNNG, Matching Endings, Summary Completion (skipping table & 8-heading matching)
  const readingPapers = transformLuchoBazzReadingTest(
    {
      id: 'lucho-read-7',
      title: 'IELTS Academic Reading: Engineering & Zoology (Band 7)',
      difficulty: '7',
      passages: [
        {
          passage_number: 1,
          title: 'The Development of the London Underground',
          content:
            'Paragraph A: In the 1840s, solicitor Charles Pearson campaigned for an underground railway to relieve London street congestion. The Metropolitan Railway opened in 1863 powered by steam locomotives, transforming urban commuting across the metropolis. Paragraph B: Subsequent deep-level tube tunnels relied on electric traction and cylindrical iron shields to bore safely beneath clay strata.',
          question_groups: [
            {
              question_type: 'true-false-not-given',
              questions: [
                {
                  question_order: 1,
                  text: 'Charles Pearson funded the Metropolitan Railway personally.',
                  answer: 'FALSE',
                },
              ],
            },
            {
              question_type: 'table-completion',
              questions: [{ question_order: 2, text: 'Row 1', answer: '' }],
            },
            {
              question_type: 'short-answer',
              word_limit: '2',
              questions: [
                {
                  question_order: 3,
                  text: 'What power source drove locomotives in 1863?',
                  answer: 'steam',
                  accepted_answers: [{ text: 'steam' }, { text: 'steam engines' }],
                },
              ],
            },
            {
              question_type: 'matching-information',
              questions: [
                {
                  question_order: 4,
                  text: 'A mention of electric traction in deep-level tunnels.',
                  answer: 'B',
                  matching_pairs: [{ right: 'A' }, { right: 'B' }],
                },
              ],
            },
            {
              question_type: 'multiple-choice',
              questions: [
                {
                  question_order: 5,
                  text: 'Why did deep-level tube builders adopt iron shields?',
                  answer: 'A',
                  options: [
                    { id: 'A', text: 'A. To bore safely through clay strata.' },
                    { id: 'B', text: 'B. To reduce ticket fares for commuters.' },
                  ],
                },
              ],
            },
            {
              question_type: 'summary-completion',
              word_bank: ['congestion', 'electric', 'steam', 'abacus'],
              questions: [
                {
                  question_order: 6,
                  text: 'Victorian engineers transformed urban transit in London. It relieved severe street {{gap_abc_0}} across the metropolis. Later deep tubes adopted {{gap_abc_1}} traction.',
                  answer: 'congestion',
                },
                {
                  question_order: 7,
                  text: '',
                  answer: 'electric',
                },
              ],
            },
          ],
        },
      ],
    },
    VERIFIED_ON,
    { slugPrefix: 'band7-unit' },
  );

  assertAllPapersPass4Axes(readingPapers, 'luchobazz-reading');
  assert.equal(readingPapers.length, 1);
  assert.equal(readingPapers[0]?.questions.length, 6);
  assert.equal(
    readingPapers[0]?.questions.some((q) => q.prompt.includes('{{gap_')),
    false,
  );
  assert.equal(
    readingPapers[0]?.questions.find((q) => q.correct_answer === 'electric')?.question_type,
    'short_answer',
  );
  // Short answer preserves accepted_answers variants for objective grading
  assert.deepEqual(
    readingPapers[0]?.questions.find((q) => q.correct_answer === 'steam')?.accepted_answers,
    ['steam engines'],
  );
  // Summary completion sorts word bank alphabetically (no answer-order leakage) and preserves gap-0 intro context
  const summaryQ1 = readingPapers[0]?.questions.find((q) => q.correct_answer === 'congestion');
  assert.ok(summaryQ1?.prompt.includes('Victorian engineers transformed urban transit in London.'));
  assert.ok(summaryQ1?.prompt.includes('[Word bank: abacus, congestion, electric, steam]'));

  // sanitizeExamText truncates on clean sentence/word boundaries instead of slicing mid-number/mid-word
  const clipped = sanitizeExamText(
    'The x-axis represents years in 5-year increments (2000, 2005, 2010, 2015, 2020). Additional chart styling notes follow here.',
    78,
  );
  assert.equal(clipped.endsWith('202'), false);
  assert.equal(clipped.endsWith('(2000, 2005, 2010, 2015,'), false);

  // Writing Task 1 (with JPEG chart bound via question_id) + Task 2
  const chartAsset: VerifiedMediaAssetRef = {
    fileName: 'luchobazz-writing-band8-001-chart.jpeg',
    mimeType: 'image/jpeg',
    localPath: 'assets/luchobazz-writing-band8-001-chart.jpeg',
    sha256: '3'.repeat(64),
  };
  const writingTestInput = {
    id: 'lucho-write-8',
    title: 'IELTS Academic Writing: Renewable Energy & Cashless Society (Band 8)',
    difficulty: '8',
    tasks: [
      {
        task_number: 1,
        task_type: 'task1',
        title: 'Writing Task 1: Renewable Electricity Generation',
        prompt:
          'The line graph below shows the percentage of electricity generated from renewable sources in four regions between 2000 and 2020. Summarise the information by selecting and reporting the main features.',
        min_words: 150,
        figure_description:
          'Line graph from 2000 to 2020: Europe rises from 15% to 45%, South America from 35% to 40%.',
      },
      {
        task_number: 2,
        task_type: 'task2',
        title: 'Writing Task 2: Cashless Society',
        prompt:
          'Digital payments are replacing physical cash rapidly. Discuss both views and give your own opinion with relevant examples.',
        min_words: 250,
      },
    ],
  };

  const writingPaper = transformLuchoBazzWritingPaper(writingTestInput, chartAsset, VERIFIED_ON, {
    slug: 'band8-write',
  });
  assert.ok(writingPaper);
  assertAllPapersPass4Axes([writingPaper], 'luchobazz-writing');
  assert.equal(writingPaper.questions.length, 2);
  assert.equal(writingPaper.attachments?.length, 1);
  assert.equal(writingPaper.attachments?.[0]?.mime_type, 'image/jpeg');
  assert.equal(writingPaper.attachments?.[0]?.question_id, writingPaper.questions[0]?.id);
  assert.equal(writingPaper.questions[0]?.rubric?.scale, 'ielts_band_9');
  assert.equal(writingPaper.questions[0]?.rubric?.criteria[0]?.code, 'task_achievement');
  assert.equal(writingPaper.questions[1]?.rubric?.scale, 'ielts_band_9');
  assert.equal(writingPaper.questions[1]?.rubric?.criteria[0]?.code, 'task_response');

  // Edge case: missing chart asset skips chartless Task 1 cleanly while keeping Task 2
  const writingNoChart = transformLuchoBazzWritingPaper(writingTestInput, null, VERIFIED_ON, {
    slug: 'band8-write-no-chart',
  });
  assert.ok(writingNoChart);
  assert.equal(writingNoChart.questions.length, 1);
  assert.equal(writingNoChart.attachments, undefined);
});

test('GitHub tya123233 ETL transforms Speaking Part 1/2/3 with cue cards, ielts_band_9 rubrics, and passes 4-axis validation', () => {
  const part1 = [
    {
      slug: 'work-or-study',
      status: 'core',
      topic: 'Work or studies',
      questions: [
        'Do you work or are you a student?',
        'What do you like most about your job or your studies?',
        'Why did you choose that job or that subject?',
      ],
    },
  ];
  const part2 = [
    {
      slug: 'region-locked-person',
      category: 'person',
      status: 'new',
      topic: 'Business founder',
      prompt: 'Describe a person who did something difficult.',
      bullets: ['who this person is', 'what they did'],
      closing: 'and explain how you feel.',
      part3: [
        'In which sectors are companies more likely to succeed in China?',
        'Is it easy to start up a company?',
      ],
    },
    {
      slug: 'describe-a-happy-person-you-know',
      category: 'person',
      status: 'new',
      topic: 'A happy person',
      prompt: 'Describe a happy person you know.',
      bullets: ['who this person is', 'how you know him or her', 'what he or she often does'],
      closing: 'and explain why you think this person is happy.',
      part3: [
        'How can the arts spread positive emotions in society?',
        'What would make a student happy at school?',
        'Do you think doing a job that you like is more important than salary?',
      ],
    },
  ];

  const speakingPapers = transformTyaSpeakingPapers(part1, part2, VERIFIED_ON, [
    {
      slug: 'unit-person-b2',
      title: 'IELTS Speaking Part 1–2–3 (B2) · Con người & Công việc',
      summary: 'Structured IELTS Speaking paper with Part 1, Cue Card Part 2, and Part 3.',
      cefr_level: 'B2',
      part1Slug: 'work-or-study',
      part2Category: 'person',
      topics: ['work and study', 'people'],
    },
  ]);

  assertAllPapersPass4Axes(speakingPapers, 'tya123233-speaking');
  assert.equal(speakingPapers.length, 1);
  const paper = speakingPapers[0];
  assert.ok(paper);
  assert.equal(paper.source.license, 'CC-BY-4.0');
  assert.equal(
    paper.source.rights_url,
    'https://github.com/tya123233/ielts-speaking-questions-2026-sep-dec/blob/main/LICENSE',
  );
  assert.equal(paper.questions.length, 4);
  assert.ok(paper.questions[0]?.prompt.includes('Part 1'));
  assert.ok(paper.questions[1]?.prompt.includes('Part 2'));
  assert.ok(paper.questions[1]?.prompt.includes('You should say:'));
  assert.ok(paper.questions[1]?.prompt.includes('and explain why you think this person is happy.'));
  assert.ok(paper.questions[2]?.prompt.includes('Part 3'));
  assert.equal(
    paper.questions.some((q) => q.prompt.includes('in China')),
    false,
  );
  for (const q of paper.questions) {
    assert.equal(q.rubric?.scale, 'ielts_band_9');
    assert.equal(q.rubric?.criteria.length, 4);
  }
});

test('Expansion ETL helpers dedupe topics across batches, support multi-spec Jackrong papers, and validate all curated productive packs', () => {
  const deduped = dedupeIrfanRowsByTopic(
    [
      {
        id: 'r1',
        subject_area: 'ecology',
        topic: 'coral reefs',
        paragraphs: [],
        question_groups: [],
      },
      {
        id: 'r2',
        subject_area: 'ecology',
        topic: 'mangrove forests',
        paragraphs: [],
        question_groups: [],
      },
      {
        id: 'r3',
        subject_area: 'linguistics',
        topic: 'language evolution',
        paragraphs: [],
        question_groups: [],
      },
      {
        id: 'r4',
        subject_area: 'linguistics',
        topic: 'language evolution',
        paragraphs: [],
        question_groups: [],
      },
    ],
    {
      excludeIds: new Set(['r1']),
      preferNewSubjectAreas: new Set(['ecology']),
    },
  );
  // r1 excluded, r4 duplicate topic skipped, unseen subject_area (linguistics) prioritized before ecology
  assert.deepEqual(
    deduped.map((r) => r.id),
    ['r3', 'r2'],
  );

  const multiJr = transformJackrongWritingRows(
    [
      {
        id: 'jr-dup',
        topic:
          'Some people believe interviews are unreliable for hiring decisions. To what extent do you agree or disagree?\n\nBody.',
      },
      {
        id: 'jr-new-1',
        topic:
          'Public libraries should shift budgets from printed books to digital workstations and community classes. Do you agree?\n\nBody.',
      },
      {
        id: 'jr-new-2',
        topic:
          'Urban transit agencies should make commuter rail free during peak hours to cut carbon emissions. Discuss both views.\n\nBody.',
      },
    ],
    VERIFIED_ON,
    [
      {
        slug: 'unit-cefr-b2',
        title: 'CEFR B2 Writing · Expansion Multi-Spec Test',
        summary: 'Multi-spec Jackrong CEFR paper.',
        exam_track: 'cefr',
        cefr_level: 'B2',
        topics: ['public libraries', 'transit'],
        sliceStart: 0,
        sliceCount: 2,
      },
    ],
    [
      'Some people believe interviews are unreliable for hiring decisions. To what extent do you agree or disagree?',
    ],
  );
  assertAllPapersPass4Axes(multiJr, 'jackrong-multi-spec');
  assert.equal(multiJr.length, 1);
  assert.equal(multiJr[0]?.questions.length, 2);
  assert.equal(multiJr[0]?.questions[0]?.rubric?.scale, 'points');

  const curated = buildCuratedInternalProductivePapers(VERIFIED_ON);
  assert.equal(curated.length, 7);
  assertAllPapersPass4Axes(curated, 'internal-productive-expanded');
});
