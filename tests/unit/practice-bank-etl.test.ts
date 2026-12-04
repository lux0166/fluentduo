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
  deterministicUuid,
  packageInternalToeicListeningPapers,
  packageInternalToeicReadingPapers,
  transformBoolQReadingRows,
  transformChilliesWritingRows,
  transformIrfanReadingRows,
  transformJackrongWritingRows,
  transformSpeakingQaRows,
  transformUniMoeListeningPapers,
  type InternalAssetLookup,
  type ManifestPaperEntry,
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
});
