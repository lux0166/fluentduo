import type { Skill } from './assessment-data';

export interface BuiltInFeedbackSnippet {
  id: string;
  title: string;
  body: string;
  skill: Skill | null;
  category: string;
}

export const BUILT_IN_FEEDBACK_SNIPPETS: readonly BuiltInFeedbackSnippet[] = [
  {
    id: 'preset-speaking-final-consonants',
    title: 'Final consonants (-s/-ed/-t/-d)',
    body: 'Pay closer attention to final consonant endings (-s, -ed, -t, -d) so plural nouns, past tenses, and word boundaries sound clear.',
    skill: 'speaking',
    category: 'Pronunciation',
  },
  {
    id: 'preset-speaking-stress',
    title: 'Connected speech & sentence stress',
    body: 'Work on stressing key content words and linking smoothly between phrases to improve natural rhythm and fluency.',
    skill: 'speaking',
    category: 'Fluency',
  },
  {
    id: 'preset-speaking-lexis',
    title: 'Lexical variety & avoiding repetition',
    body: 'Try replacing repeated everyday words with more precise synonyms and topic-specific collocations to raise your vocabulary range.',
    skill: 'speaking',
    category: 'Vocabulary',
  },
  {
    id: 'preset-writing-cohesion',
    title: 'Paragraph cohesion & linking devices',
    body: 'Strengthen paragraph cohesion with clearer topic sentences and varied linking devices rather than overusing basic connectors.',
    skill: 'writing',
    category: 'Cohesion',
  },
  {
    id: 'preset-writing-register',
    title: 'Academic register & collocations',
    body: 'Maintain a consistent academic register by avoiding informal contractions and choosing natural verb-noun collocations.',
    skill: 'writing',
    category: 'Vocabulary',
  },
  {
    id: 'preset-grammar-tenses',
    title: 'Past & Present Perfect consistency',
    body: 'Keep verb tenses consistent across each time frame, especially when switching between finished past events (Past Simple) and ongoing results (Present Perfect).',
    skill: null,
    category: 'Grammar',
  },
  {
    id: 'preset-grammar-agreement-articles',
    title: 'Subject-verb agreement & articles',
    body: 'Proofread carefully for subject-verb agreement and missing or extra articles (a, an, the) before singular countable nouns.',
    skill: null,
    category: 'Grammar',
  },
  {
    id: 'preset-receptive-paraphrase',
    title: 'Paraphrase recognition & detail checking',
    body: 'Check synonyms and paraphrased keywords around each question, and double-check singular/plural details and distractors before locking in your answer.',
    skill: null,
    category: 'Listening / Reading',
  },
];
