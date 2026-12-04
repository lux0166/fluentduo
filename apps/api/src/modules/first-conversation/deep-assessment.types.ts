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
