import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Pool } from 'pg';
import { parseR2StorageEnv } from '../apps/api/src/shared/config/app-config';
import { Transaction, type SqlClient } from '../apps/api/src/shared/database/database';
import { AppError } from '../apps/api/src/shared/errors/app-error';
import { matchesMagicBytes } from '../apps/api/src/shared/storage/file-policy';
import { R2StorageService } from '../apps/api/src/shared/storage/r2-storage.service';

export type StarterCefrBand = 'A1' | 'A2' | 'B1' | 'B2';
export type StarterLicense = 'FluentDuo-Internal' | 'CC-BY-4.0';

export interface PceStarterAssetSpec {
  readonly id: string;
  readonly relativeKey: string;
  readonly mimeType: 'application/json' | 'audio/wav';
  readonly title: string;
  readonly summary: string;
  readonly cefrLevel: StarterCefrBand;
  readonly skills: readonly ('listening' | 'speaking' | 'reading' | 'writing')[];
  readonly topics: readonly string[];
  readonly license: StarterLicense;
  readonly publisher: string;
  readonly assetKind: 'reading_passage' | 'dialogue_script' | 'audio_listening';
  readonly localAudioFile?: string;
  readonly payload?: Record<string, unknown>;
  readonly audioMetadata?: {
    readonly transcriptSummary: string;
    readonly durationEstimateSec: number;
    readonly comprehensionPrompts: readonly string[];
  };
}

export const PCE_STARTER_ASSETS: readonly PceStarterAssetSpec[] = [
  {
    id: 'a1000000-0000-4000-8000-000000000001',
    relativeKey: 'learning-content/a1/reading-daily-routine.json',
    mimeType: 'application/json',
    title: 'A1 Reading · Morning Schedule at a Local Bakery',
    summary:
      'Short present-simple reading passage on daily work hours, opening routines, and basic time expressions.',
    cefrLevel: 'A1',
    skills: ['reading'],
    topics: ['daily_routine', 'time_management', 'everyday_life'],
    license: 'FluentDuo-Internal',
    publisher: 'FluentDuo Curriculum Team',
    assetKind: 'reading_passage',
    payload: {
      schema_version: 1,
      cefr_level: 'A1',
      title: 'Morning Schedule at a Local Bakery',
      passage:
        'Lan works at a small bakery near the train station. She arrives at 6:00 a.m. every weekday and turns on the ovens. At 6:45 a.m., she places warm bread and pastries on the front counter. Most commuters stop by between 7:15 and 8:30 a.m. for coffee and a sandwich before taking the train to work.',
      key_vocabulary: ['weekday', 'front counter', 'commuters', 'pastries'],
      questions: [
        {
          prompt: 'What time does Lan arrive at the bakery on weekdays?',
          options: [
            { key: 'A', text: 'At 6:00 a.m.' },
            { key: 'B', text: 'At 6:45 a.m.' },
            { key: 'C', text: 'At 7:15 a.m.' },
            { key: 'D', text: 'At 8:30 a.m.' },
          ],
          correct_answer: 'A',
          explanation: 'The second sentence states that she arrives at 6:00 a.m. every weekday.',
        },
        {
          prompt: 'Why do most commuters stop by between 7:15 and 8:30 a.m.?',
          options: [
            { key: 'A', text: 'To repair the ovens' },
            { key: 'B', text: 'To buy coffee and a sandwich before work' },
            { key: 'C', text: 'To deliver flour to the kitchen' },
            { key: 'D', text: 'To close the shop for lunch' },
          ],
          correct_answer: 'B',
          explanation: 'Commuters buy coffee and a sandwich before boarding the train.',
        },
      ],
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000002',
    relativeKey: 'learning-content/a1/dialogue-self-introduction.json',
    mimeType: 'application/json',
    title: 'A1 Dialogue & Speaking Cues · First Day Introductions',
    summary:
      'Guided 1-1 introduction roleplay covering name, hometown, job role, and polite follow-up questions.',
    cefrLevel: 'A1',
    skills: ['speaking', 'listening'],
    topics: ['introductions', 'workplace_basics', 'greetings'],
    license: 'CC-BY-4.0',
    publisher: 'FluentDuo Open Curriculum',
    assetKind: 'dialogue_script',
    payload: {
      schema_version: 1,
      cefr_level: 'A1',
      title: 'First Day Introductions',
      dialogue: [
        { speaker: 'Mentor', line: 'Good morning! Welcome to the office. What is your name?' },
        {
          speaker: 'Learner',
          line: 'Good morning. My name is Minh. I am from Da Nang and I work in customer support.',
        },
        { speaker: 'Mentor', line: 'Nice to meet you, Minh. What do you enjoy doing after work?' },
        {
          speaker: 'Learner',
          line: 'I like cycling by the river and cooking simple dinners at home.',
        },
      ],
      cue_cards: [
        'Introduce your name, city, and current role in three clear sentences.',
        'Ask your tutor two polite questions about their job or hobbies.',
      ],
      rubric: {
        scale: 'points',
        criteria: [
          {
            code: 'clarity',
            title: 'Basic Clarity',
            description: 'Produces understandable greetings and personal details.',
            max_points: 5,
          },
          {
            code: 'turn_taking',
            title: 'Simple Interaction',
            description: 'Responds appropriately to follow-up prompts.',
            max_points: 5,
          },
        ],
      },
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000003',
    relativeKey: 'learning-content/audio/a1-everyday-scene-01.wav',
    mimeType: 'audio/wav',
    title: 'A1 Listening Audio · Everyday Scene Description 01',
    summary:
      'Verified WAV listening track practicing core action verbs and everyday location vocabulary.',
    cefrLevel: 'A1',
    skills: ['listening'],
    topics: ['daily_routine', 'listening_comprehension', 'photo_description'],
    license: 'FluentDuo-Internal',
    publisher: 'FluentDuo Audio Lab',
    assetKind: 'audio_listening',
    localAudioFile: 'p1-01.wav',
    audioMetadata: {
      transcriptSummary:
        'Four short everyday scene statements focusing on present continuous verbs.',
      durationEstimateSec: 15,
      comprehensionPrompts: [
        'Identify the main action verb stated in each short sentence.',
        'Note the key location noun heard at the end of the clip.',
      ],
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000004',
    relativeKey: 'learning-content/a2/reading-travel-itinerary.json',
    mimeType: 'application/json',
    title: 'A2 Reading · Regional Rail Pass & Station Notice',
    summary:
      'Practical transit notice training detail scanning for departure platforms, luggage rules, and ticket exchanges.',
    cefrLevel: 'A2',
    skills: ['reading'],
    topics: ['travel', 'schedules', 'practical_reading'],
    license: 'FluentDuo-Internal',
    publisher: 'FluentDuo Curriculum Team',
    assetKind: 'reading_passage',
    payload: {
      schema_version: 1,
      cefr_level: 'A2',
      title: 'Regional Rail Pass & Station Notice',
      passage:
        'Passengers holding a Weekend Rail Pass can board any regional train between Friday 6:00 p.m. and Sunday 11:00 p.m. Seat reservations are optional on local routes, but express trains departing from Platforms 4 and 5 require a free seat ticket from the kiosk at least twenty minutes before departure.',
      key_vocabulary: ['board', 'seat reservation', 'express train', 'kiosk'],
      questions: [
        {
          prompt: 'When is a free seat ticket required for Weekend Rail Pass holders?',
          options: [
            { key: 'A', text: 'On every local route on Saturday morning' },
            { key: 'B', text: 'On express trains leaving from Platforms 4 and 5' },
            { key: 'C', text: 'Only when carrying two large suitcases' },
            { key: 'D', text: 'After 11:00 p.m. on Sunday night' },
          ],
          correct_answer: 'B',
          explanation:
            'Express trains from Platforms 4 and 5 require a free seat ticket twenty minutes before departure.',
        },
      ],
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000005',
    relativeKey: 'learning-content/a2/dialogue-customer-service.json',
    mimeType: 'application/json',
    title: 'A2 Dialogue & Speaking Cues · Rescheduling a Delivery',
    summary:
      'Everyday phone conversation script for confirming order numbers, stating availability, and asking politely.',
    cefrLevel: 'A2',
    skills: ['speaking', 'listening'],
    topics: ['customer_service', 'requests', 'everyday_communication'],
    license: 'CC-BY-4.0',
    publisher: 'FluentDuo Open Curriculum',
    assetKind: 'dialogue_script',
    payload: {
      schema_version: 1,
      cefr_level: 'A2',
      title: 'Rescheduling a Delivery',
      dialogue: [
        {
          speaker: 'Agent',
          line: 'Hello, GreenBox Delivery. How can I help you today?',
        },
        {
          speaker: 'Learner',
          line: 'Hi, I received a text about order 4821. Could we move the delivery to Thursday afternoon?',
        },
        {
          speaker: 'Agent',
          line: 'Sure. Is between two and four o’clock convenient for you?',
        },
        {
          speaker: 'Learner',
          line: 'Yes, two to four works well. Please call me ten minutes before arriving.',
        },
      ],
      cue_cards: [
        'Explain why you cannot accept a parcel on Tuesday morning.',
        'Propose two alternative time windows using polite modal verbs (Could / Would).',
      ],
      rubric: {
        scale: 'points',
        criteria: [
          {
            code: 'polite_requests',
            title: 'Polite Request Forms',
            description: 'Uses could/can/please accurately to negotiate schedule changes.',
            max_points: 5,
          },
          {
            code: 'time_accuracy',
            title: 'Time & Detail Accuracy',
            description: 'States days, hours, and phone instructions clearly.',
            max_points: 5,
          },
        ],
      },
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000006',
    relativeKey: 'learning-content/audio/a2-quick-response-01.wav',
    mimeType: 'audio/wav',
    title: 'A2 Listening Audio · Everyday Question & Response 01',
    summary:
      'Verified WAV audio clip training rapid recognition of WH-questions and direct workplace answers.',
    cefrLevel: 'A2',
    skills: ['listening'],
    topics: ['workplace_basics', 'question_response', 'listening_comprehension'],
    license: 'FluentDuo-Internal',
    publisher: 'FluentDuo Audio Lab',
    assetKind: 'audio_listening',
    localAudioFile: 'p2-01.wav',
    audioMetadata: {
      transcriptSummary: 'Short workplace question followed by three concise response options.',
      durationEstimateSec: 11,
      comprehensionPrompts: [
        'Identify the question word (Who, When, Where, or How) in the opening prompt.',
        'Eliminate distractors that repeat similar sounds without answering the question.',
      ],
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000007',
    relativeKey: 'learning-content/b1/reading-workplace-email.json',
    mimeType: 'application/json',
    title: 'B1 Reading & Writing · Clear Cross-Team Status Emails',
    summary:
      'Workplace memo passage plus structured short-email writing prompt on clarifying deadlines and next actions.',
    cefrLevel: 'B1',
    skills: ['reading', 'writing'],
    topics: ['workplace_communication', 'business_email', 'professional_writing'],
    license: 'FluentDuo-Internal',
    publisher: 'FluentDuo Curriculum Team',
    assetKind: 'reading_passage',
    payload: {
      schema_version: 1,
      cefr_level: 'B1',
      title: 'Clear Cross-Team Status Emails',
      passage:
        'When engineering and marketing teams share a launch date, brief written updates prevent last-minute surprises. A reliable status email opens with the current milestone in one sentence, lists any blocked item with an owner, and ends with the exact decision needed before the next check-in.',
      key_vocabulary: ['milestone', 'blocked item', 'last-minute surprises', 'check-in'],
      writing_prompt:
        'Write a 70-100 word status email informing your manager that design assets are complete, copy review is pending, and you need sign-off by Thursday at 3:00 p.m.',
      rubric: {
        scale: 'points',
        min_words: 60,
        max_words: 130,
        criteria: [
          {
            code: 'task_clarity',
            title: 'Task & Action Clarity',
            description: 'States completed work, blocker, and exact requested deadline clearly.',
            max_points: 5,
          },
          {
            code: 'tone_register',
            title: 'Professional Tone',
            description: 'Uses concise workplace phrasing and accurate connectors.',
            max_points: 5,
          },
        ],
      },
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000008',
    relativeKey: 'learning-content/b1/dialogue-project-standup.json',
    mimeType: 'application/json',
    title: 'B1 Dialogue & Speaking Cues · Weekly Project Standup',
    summary:
      'Structured 1-1 workplace standup dialogue for summarizing progress, flagging blockers, and proposing solutions.',
    cefrLevel: 'B1',
    skills: ['speaking', 'listening'],
    topics: ['meetings', 'workplace_communication', 'project_updates'],
    license: 'CC-BY-4.0',
    publisher: 'FluentDuo Open Curriculum',
    assetKind: 'dialogue_script',
    payload: {
      schema_version: 1,
      cefr_level: 'B1',
      title: 'Weekly Project Standup',
      dialogue: [
        {
          speaker: 'Lead',
          line: 'Thanks for joining. How is the onboarding dashboard progressing this week?',
        },
        {
          speaker: 'Learner',
          line: 'We finished the user checklist on Tuesday, and QA is testing mobile layouts today.',
        },
        {
          speaker: 'Lead',
          line: 'Great. Are there any risks that could delay Friday’s demo?',
        },
        {
          speaker: 'Learner',
          line: 'One API endpoint still returns slow responses, so I paired with backend to add caching by tomorrow noon.',
        },
      ],
      cue_cards: [
        'Report one completed milestone using past simple and one ongoing task using present continuous.',
        'Flag a realistic blocker and propose a concrete mitigation step.',
      ],
      rubric: {
        scale: 'points',
        criteria: [
          {
            code: 'coherence',
            title: 'Structured Update',
            description: 'Organizes progress, blocker, and next step smoothly.',
            max_points: 5,
          },
          {
            code: 'tense_control',
            title: 'Tense & Verb Control',
            description: 'Distinguishes completed actions, current tasks, and future plans.',
            max_points: 5,
          },
        ],
      },
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000009',
    relativeKey: 'learning-content/audio/b1-office-conversation-01.wav',
    mimeType: 'audio/wav',
    title: 'B1 Listening Audio · Two-Speaker Office Coordination 01',
    summary:
      'Verified WAV multi-turn workplace dialogue practicing inference of speaker intent and follow-up actions.',
    cefrLevel: 'B1',
    skills: ['listening'],
    topics: ['meetings', 'workplace_communication', 'short_conversations'],
    license: 'FluentDuo-Internal',
    publisher: 'FluentDuo Audio Lab',
    assetKind: 'audio_listening',
    localAudioFile: 'p3-g01.wav',
    audioMetadata: {
      transcriptSummary:
        'Multi-turn conversation between colleagues coordinating a schedule change.',
      durationEstimateSec: 25,
      comprehensionPrompts: [
        'Identify the core problem introduced in the first two turns.',
        'Note what action the second speaker agrees to take next.',
      ],
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000010',
    relativeKey: 'learning-content/b2/reading-hybrid-work-productivity.json',
    mimeType: 'application/json',
    title: 'B2 Reading & Writing · Evaluating Hybrid Work Policies',
    summary:
      'Analytical passage examining deep-focus time versus spontaneous team mentoring, paired with an opinion essay task.',
    cefrLevel: 'B2',
    skills: ['reading', 'writing'],
    topics: ['academic_reading', 'workplace_strategy', 'argument_analysis'],
    license: 'FluentDuo-Internal',
    publisher: 'FluentDuo Curriculum Team',
    assetKind: 'reading_passage',
    payload: {
      schema_version: 1,
      cefr_level: 'B2',
      title: 'Evaluating Hybrid Work Policies',
      passage:
        'Longitudinal studies of knowledge-sector firms suggest that structured hybrid schedules—combining two coordinated in-office collaboration days with three remote deep-work days—consistently outperform both rigid five-day office mandates and fully unstructured remote policies. While remote blocks reduce commuter fatigue and improve individual task completion, predictable anchor days preserve informal mentoring for junior staff.',
      key_vocabulary: [
        'longitudinal studies',
        'outperform',
        'commuter fatigue',
        'anchor days',
        'informal mentoring',
      ],
      questions: [
        {
          prompt: 'Why does the passage highlight predictable in-office anchor days?',
          options: [
            { key: 'A', text: 'They eliminate the need for written project documentation.' },
            { key: 'B', text: 'They help maintain informal mentoring for junior colleagues.' },
            { key: 'C', text: 'They double commuter travel allowances for managers.' },
            { key: 'D', text: 'They replace all remote individual work completely.' },
          ],
          correct_answer: 'B',
          explanation:
            'The closing clause explains that predictable anchor days preserve informal mentoring for junior staff.',
        },
      ],
      writing_prompt:
        'Write a 120-160 word response evaluating whether structured hybrid schedules benefit newly hired graduates. Present a clear thesis, two developed arguments, and a concise concession.',
      rubric: {
        scale: 'points',
        min_words: 110,
        max_words: 200,
        criteria: [
          {
            code: 'argument_depth',
            title: 'Argument & Concession',
            description:
              'Supports a clear thesis with evidence and addresses a counter-perspective.',
            max_points: 5,
          },
          {
            code: 'lexical_precision',
            title: 'B2 Lexical Range',
            description: 'Uses accurate collocations and cohesive transition devices.',
            max_points: 5,
          },
        ],
      },
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000011',
    relativeKey: 'learning-content/b2/dialogue-negotiating-deadlines.json',
    mimeType: 'application/json',
    title: 'B2 Dialogue & Speaking Cues · Negotiating Scope & Deadlines',
    summary:
      'High-stakes stakeholder negotiation script practicing diplomatic pushback, trade-off framing, and confirmation.',
    cefrLevel: 'B2',
    skills: ['speaking'],
    topics: ['negotiation', 'presentations', 'persuasive_speaking'],
    license: 'CC-BY-4.0',
    publisher: 'FluentDuo Open Curriculum',
    assetKind: 'dialogue_script',
    payload: {
      schema_version: 1,
      cefr_level: 'B2',
      title: 'Negotiating Scope & Deadlines',
      dialogue: [
        {
          speaker: 'Stakeholder',
          line: 'Can we add the analytics export before Monday’s executive review without pushing the release date?',
        },
        {
          speaker: 'Learner',
          line: 'We can hit Monday if we ship the core CSV export first and schedule custom PDF charts for next Friday. Otherwise, bundling both would put QA quality at risk.',
        },
        {
          speaker: 'Stakeholder',
          line: 'That makes sense—having reliable CSV data on Monday is the higher priority.',
        },
        {
          speaker: 'Learner',
          line: 'Agreed. I will circulate the phased rollout timeline right after this call so everyone stays aligned.',
        },
      ],
      cue_cards: [
        'Politely push back against an unrealistic deadline by presenting two concrete trade-off options.',
        'Summarize the final agreement clearly and confirm next ownership steps.',
      ],
      rubric: {
        scale: 'points',
        criteria: [
          {
            code: 'diplomatic_framing',
            title: 'Diplomatic Framing',
            description: 'Uses hedging, conditionals, and trade-off phrasing constructively.',
            max_points: 5,
          },
          {
            code: 'fluency_precision',
            title: 'Fluency & Precision',
            description: 'Speaks with natural pacing, clear stress, and domain vocabulary.',
            max_points: 5,
          },
        ],
      },
    },
  },
  {
    id: 'a1000000-0000-4000-8000-000000000012',
    relativeKey: 'learning-content/audio/b2-briefing-talk-01.wav',
    mimeType: 'audio/wav',
    title: 'B2 Listening Audio · Executive Announcement & Briefing 01',
    summary:
      'Verified WAV short-talk recording practicing main-idea synthesis, speaker purpose, and detail tracking.',
    cefrLevel: 'B2',
    skills: ['listening'],
    topics: ['presentations', 'briefings', 'short_talks'],
    license: 'FluentDuo-Internal',
    publisher: 'FluentDuo Audio Lab',
    assetKind: 'audio_listening',
    localAudioFile: 'p4-g01.wav',
    audioMetadata: {
      transcriptSummary:
        'Single-speaker professional briefing covering announcements and action items.',
      durationEstimateSec: 24,
      comprehensionPrompts: [
        'Summarize the speaker’s primary purpose in one sentence.',
        'Extract the deadline or policy update announced in the second half of the talk.',
      ],
    },
  },
];

export interface SeedPceContentOptions {
  audioSourceDir?: string;
  nowIso?: string;
}

export interface SeedPceContentResult {
  seededCount: number;
  uploadedR2Count: number;
  audioUploadedCount: number;
  skippedR2Count: number;
  items: Array<{
    id: string;
    title: string;
    cefrLevel: StarterCefrBand;
    mimeType: string;
    r2Key: string | null;
    uploaded: boolean;
  }>;
}

async function resolveAudioBuffer(fileName: string, audioSourceDir?: string): Promise<Buffer> {
  const candidates = [
    ...(audioSourceDir ? [resolve(audioSourceDir, fileName)] : []),
    resolve(process.cwd(), 'apps/web/public/audio/deep', fileName),
    resolve(__dirname, '../apps/web/public/audio/deep', fileName),
  ];

  for (const candidate of candidates) {
    try {
      const buf = await readFile(candidate);
      if (!matchesMagicBytes(buf, 'audio/wav')) {
        throw new Error(`Starter audio asset failed WAV signature validation: ${fileName}`);
      }
      return buf;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        continue;
      }
      throw error;
    }
  }
  throw new Error(`Starter WAV file not found: ${fileName}`);
}

export async function seedPceStarterContent(
  sql: SqlClient,
  storage?: R2StorageService | null,
  options: SeedPceContentOptions = {},
): Promise<SeedPceContentResult> {
  const verifiedOn = (options.nowIso ?? new Date().toISOString()).slice(0, 10);
  const storageEnabled = Boolean(storage?.isEnabled());
  let uploadedR2Count = 0;
  let audioUploadedCount = 0;
  let skippedR2Count = 0;
  const items: SeedPceContentResult['items'] = [];

  for (const spec of PCE_STARTER_ASSETS) {
    let r2Key: string | null = null;
    let uploaded = false;
    let sha256: string | null = null;
    let sizeBytes: number | null = null;

    if (storageEnabled && storage) {
      if (spec.mimeType === 'audio/wav' && spec.localAudioFile) {
        const wavBuf = await resolveAudioBuffer(spec.localAudioFile, options.audioSourceDir);
        const stored = await storage.putObject({
          relativeKey: spec.relativeKey,
          body: wavBuf,
          contentType: 'audio/wav',
          cacheControl: 'private, max-age=86400',
        });
        r2Key = stored.key;
        sha256 = stored.sha256;
        sizeBytes = stored.sizeBytes;
        uploaded = true;
        uploadedR2Count += 1;
        audioUploadedCount += 1;
      } else {
        const jsonBuf = Buffer.from(
          JSON.stringify(
            {
              id: spec.id,
              title: spec.title,
              cefr_level: spec.cefrLevel,
              skills: spec.skills,
              topics: spec.topics,
              license: spec.license,
              publisher: spec.publisher,
              ...(spec.payload ?? {}),
            },
            null,
            2,
          ),
          'utf8',
        );
        const stored = await storage.putObject({
          relativeKey: spec.relativeKey,
          body: jsonBuf,
          contentType: 'application/json; charset=utf-8',
          cacheControl: 'private, max-age=86400',
        });
        r2Key = stored.key;
        sha256 = stored.sha256;
        sizeBytes = stored.sizeBytes;
        uploaded = true;
        uploadedR2Count += 1;
      }
    } else {
      skippedR2Count += 1;
    }

    const sourceMetadata: Record<string, unknown> = {
      publisher: spec.publisher,
      title: spec.title,
      license: spec.license,
      usage: 'Curated open-licensed PCE starter content for retrieval-first assembly',
      verified_on: verifiedOn,
      asset_kind: spec.assetKind,
      relative_key: spec.relativeKey,
      ...(sha256 ? { sha256 } : {}),
      ...(sizeBytes !== null ? { size_bytes: sizeBytes } : {}),
      ...(spec.localAudioFile ? { local_fallback_url: `/audio/deep/${spec.localAudioFile}` } : {}),
      ...(spec.audioMetadata ? { audio: spec.audioMetadata } : {}),
    };

    const validationSummary = {
      passed: true,
      difficulty_ok: true,
      accuracy_ok: true,
      copyright_ok: true,
      rubric_ok: true,
      summary: 'Đạt kiểm định 4 trục (Độ khó · Chính xác · Bản quyền · Rubric)',
    };

    await sql.query(
      `INSERT INTO learning_content_index (
         id,
         source_kind,
         source_id,
         r2_key,
         mime_type,
         title,
         summary,
         cefr_level,
         skills,
         topics,
         license,
         source_metadata,
         validation_summary,
         review_status
       ) VALUES (
         $1, 'r2_asset', NULL, $2, $3, $4, $5, $6, $7::text[], $8::text[], $9, $10::jsonb, $11::jsonb, 'verified'
       )
       ON CONFLICT (id) DO UPDATE SET
         r2_key = COALESCE(EXCLUDED.r2_key, learning_content_index.r2_key),
         mime_type = EXCLUDED.mime_type,
         title = EXCLUDED.title,
         summary = EXCLUDED.summary,
         cefr_level = EXCLUDED.cefr_level,
         skills = EXCLUDED.skills,
         topics = EXCLUDED.topics,
         license = EXCLUDED.license,
         source_metadata = EXCLUDED.source_metadata,
         validation_summary = EXCLUDED.validation_summary,
         review_status = 'verified',
         updated_at = CURRENT_TIMESTAMP`,
      [
        spec.id,
        r2Key,
        spec.mimeType,
        spec.title,
        spec.summary,
        spec.cefrLevel,
        [...spec.skills],
        [...spec.topics],
        spec.license,
        JSON.stringify(sourceMetadata),
        JSON.stringify(validationSummary),
      ],
    );

    items.push({
      id: spec.id,
      title: spec.title,
      cefrLevel: spec.cefrLevel,
      mimeType: spec.mimeType,
      r2Key,
      uploaded,
    });
  }

  return {
    seededCount: items.length,
    uploadedR2Count,
    audioUploadedCount,
    skippedR2Count,
    items,
  };
}

const USAGE =
  'Usage: node --env-file-if-exists=.env --import tsx scripts/seed-pce-content-index.ts [--dry-run] [--local-r2 <dir>]\n' +
  'Idempotently uploads curated CEFR A1-B2 reading, dialogue, and verified WAV assets to R2 (when configured) and upserts learning_content_index.';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean' },
      'local-r2': { type: 'string' },
      help: { type: 'boolean' },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  if (values['dry-run']) {
    console.log(
      JSON.stringify(
        {
          phase: 'dry_run',
          total_assets: PCE_STARTER_ASSETS.length,
          cefr_bands: Array.from(new Set(PCE_STARTER_ASSETS.map((a) => a.cefrLevel))),
          audio_assets: PCE_STARTER_ASSETS.filter((a) => a.mimeType === 'audio/wav').length,
          licenses: Array.from(new Set(PCE_STARTER_ASSETS.map((a) => a.license))),
        },
        null,
        2,
      ),
    );
    return;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl?.startsWith('postgresql://')) {
    throw new Error('DATABASE_URL is required to seed learning_content_index');
  }

  const localR2Dir = values['local-r2']?.trim();
  const envInput: NodeJS.ProcessEnv = localR2Dir
    ? {
        ...process.env,
        R2_STORAGE_MODE: 'local',
        R2_LOCAL_DIR: resolve(localR2Dir),
      }
    : process.env;

  const r2Env = parseR2StorageEnv(envInput);
  const storage = new R2StorageService({ env: r2Env });

  const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const client = await pool.connect();
    try {
      const tx = new Transaction(client);
      await tx.query('BEGIN');
      try {
        const result = await seedPceStarterContent(tx, storage);
        await tx.query('COMMIT');
        console.log(
          JSON.stringify(
            {
              phase: 'seeded',
              storage_mode: storage.mode,
              seeded_count: result.seededCount,
              uploaded_r2_count: result.uploadedR2Count,
              audio_uploaded_count: result.audioUploadedCount,
              skipped_r2_count: result.skippedR2Count,
            },
            null,
            2,
          ),
        );
      } catch (error) {
        await tx.query('ROLLBACK');
        throw error;
      }
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    if (error instanceof AppError || error instanceof Error) {
      console.error(error.message);
    } else {
      console.error('Failed to seed PCE learning_content_index');
    }
    process.exitCode = 1;
  });
}
