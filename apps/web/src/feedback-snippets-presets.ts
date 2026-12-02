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
    title: 'Âm cuối (-s/-ed/-t/-d)',
    body: 'Pay closer attention to final consonant endings (-s, -ed, -t, -d) so plural nouns, past tenses, and word boundaries sound clear.',
    skill: 'speaking',
    category: 'Phát âm',
  },
  {
    id: 'preset-speaking-stress',
    title: 'Nối âm & trọng âm câu',
    body: 'Work on stressing key content words and linking smoothly between phrases to improve natural rhythm and fluency.',
    skill: 'speaking',
    category: 'Độ trôi chảy',
  },
  {
    id: 'preset-speaking-lexis',
    title: 'Đa dạng từ vựng & tránh lặp từ',
    body: 'Try replacing repeated everyday words with more precise synonyms and topic-specific collocations to raise your vocabulary range.',
    skill: 'speaking',
    category: 'Từ vựng',
  },
  {
    id: 'preset-writing-cohesion',
    title: 'Liên kết đoạn văn & từ nối',
    body: 'Strengthen paragraph cohesion with clearer topic sentences and varied linking devices rather than overusing basic connectors.',
    skill: 'writing',
    category: 'Liên kết ý',
  },
  {
    id: 'preset-writing-register',
    title: 'Văn phong học thuật & cụm từ tự nhiên',
    body: 'Maintain a consistent academic register by avoiding informal contractions and choosing natural verb-noun collocations.',
    skill: 'writing',
    category: 'Từ vựng',
  },
  {
    id: 'preset-grammar-tenses',
    title: 'Thì Quá khứ đơn & Hiện tại hoàn thành',
    body: 'Keep verb tenses consistent across each time frame, especially when switching between finished past events (Past Simple) and ongoing results (Present Perfect).',
    skill: null,
    category: 'Ngữ pháp',
  },
  {
    id: 'preset-grammar-agreement-articles',
    title: 'Hòa hợp chủ vị & mạo từ (a/an/the)',
    body: 'Proofread carefully for subject-verb agreement and missing or extra articles (a, an, the) before singular countable nouns.',
    skill: null,
    category: 'Ngữ pháp',
  },
  {
    id: 'preset-receptive-paraphrase',
    title: 'Nhận diện diễn đạt tương đương & chi tiết',
    body: 'Check synonyms and paraphrased keywords around each question, and double-check singular/plural details and distractors before locking in your answer.',
    skill: null,
    category: 'Nghe / Đọc',
  },
];

export const FEEDBACK_SNIPPET_PRESETS = BUILT_IN_FEEDBACK_SNIPPETS;
