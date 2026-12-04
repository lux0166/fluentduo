import type { QuickCheckBlueprint } from './assessment.schemas';

export type DeepPartNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type DeepSkill = 'listening' | 'reading';
export type DeepCefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
export type DeepOptionKey = 'a' | 'b' | 'c' | 'd';
export type DeepSubskill =
  | 'photo_lexical'
  | 'spoken_reflex'
  | 'dialogue_gist'
  | 'dialogue_detail'
  | 'dialogue_inference'
  | 'talk_gist'
  | 'talk_detail'
  | 'grammar'
  | 'vocabulary'
  | 'cohesion'
  | 'reading_detail'
  | 'reading_inference'
  | 'cross_document';

export interface DeepPassageBlock {
  label: string;
  heading?: string;
  body: string;
}

export interface DeepStimulusGroupRecord {
  groupId: string;
  part: DeepPartNumber;
  skill: DeepSkill;
  title: string;
  /** Audio track for Parts 1–4. */
  audioPath?: string;
  /** Photograph stimulus for Part 1. */
  imagePath?: string;
  imageAlt?: string;
  /** Reading passage(s) for Parts 6–7 (1 for Part 6 & Part 7 single; 2 for Part 7 double). */
  passages?: readonly DeepPassageBlock[];
  /** English audio script for Parts 1–4 (NEVER sent before submit). */
  transcriptEn?: string;
  /** Vietnamese translation for review mode (NEVER sent before submit). */
  translationVi?: string;
}

export interface DeepQuestionRecord {
  id: string;
  part: DeepPartNumber;
  skill: DeepSkill;
  groupId: string;
  cefr: DeepCefrLevel;
  subskill: DeepSubskill;
  prompt: string;
  /** True for Parts 1–2 where choices are spoken in audio and hidden until review. */
  audioOnlyOptions: boolean;
  options: Partial<Record<DeepOptionKey, string>> & Record<'a' | 'b' | 'c', string>;
  correctAnswer: DeepOptionKey;
  /** Concise Vietnamese explanation (NEVER sent before submit). */
  explanationVi: string;
}

export interface DeepExamSnapshot {
  bank_version: 'deep-v1';
  seed: string;
  speaking_form: QuickCheckBlueprint;
  group_ids: string[];
  item_ids: string[];
}

export interface DeepPartDiagnostic {
  part: DeepPartNumber;
  skill: DeepSkill;
  label: string;
  correct: number;
  total: number;
  percent: number;
}

export interface DeepCefrDiagnostic {
  band: 'A1_A2' | 'B1' | 'B2' | 'C1';
  correct: number;
  total: number;
  percent: number;
}

export interface DeepDiagnosticResult {
  bank_version: 'deep-v1';
  total_correct: number;
  total_questions: number;
  total_percent: number;
  listening_correct: number;
  listening_total: number;
  reading_correct: number;
  reading_total: number;
  indicative_band: DeepCefrLevel;
  evidence_disclaimer: 'preliminary_pending_teacher_confirmation';
  elapsed_seconds: number;
  part_breakdown: DeepPartDiagnostic[];
  cefr_breakdown: DeepCefrDiagnostic[];
  strengths: DeepPartNumber[];
  priority_gaps: DeepPartNumber[];
}

export interface DeepPartMetaView {
  part: DeepPartNumber;
  skill: DeepSkill;
  title: string;
  instruction: string;
  question_count: number;
}

export interface DeepGroupView {
  group_id: string;
  part: DeepPartNumber;
  skill: DeepSkill;
  title: string;
  audio_path?: string;
  image_path?: string;
  image_alt?: string;
  passages?: DeepPassageBlock[];
  /** Unlocked ONLY after submission. */
  transcript_en?: string;
  /** Unlocked ONLY after submission. */
  translation_vi?: string;
}

export interface DeepQuestionOptionView {
  key: DeepOptionKey;
  /** Empty string for audio-only Parts 1–2 before submission. */
  text: string;
}

export interface DeepQuestionReviewView {
  user_answer: DeepOptionKey | null;
  correct_answer: DeepOptionKey;
  is_correct: boolean;
  explanation_vi: string;
  /** Spoken English question stem for audio-only Part 2 items (ONLY revealed after submit). */
  spoken_prompt_en?: string;
}

export interface DeepQuestionView {
  id: string;
  order_index: number;
  part: DeepPartNumber;
  skill: DeepSkill;
  group_id: string;
  cefr: DeepCefrLevel;
  prompt: string;
  audio_only_options: boolean;
  options: DeepQuestionOptionView[];
  /** Present ONLY after submission. */
  review?: DeepQuestionReviewView;
}

export interface DeepExamView {
  bank_version: 'deep-v1';
  recommended_minutes: number;
  total_questions: number;
  parts: DeepPartMetaView[];
  groups: DeepGroupView[];
  questions: DeepQuestionView[];
}
