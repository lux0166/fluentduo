import { PRACTICE_ERROR_CATEGORIES, readingFeedbackPayloadOutput } from '../ai-practice.dto';

export const aiPracticeReadingFeedbackValidationOutput = readingFeedbackPayloadOutput;

export function buildReadingPromptJsonSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'skill',
      'topic_title',
      'difficulty_band',
      'instructions',
      'passage_title',
      'passage_text',
      'questions',
    ],
    properties: {
      skill: { type: 'string', enum: ['reading'] },
      topic_title: { type: 'string' },
      difficulty_band: { type: 'string', enum: ['foundation', 'core', 'stretch'] },
      instructions: { type: 'string' },
      passage_title: { type: 'string' },
      passage_text: { type: 'string' },
      questions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['question_id', 'prompt', 'options', 'correct_option', 'explanation'],
          properties: {
            question_id: { type: 'string' },
            prompt: { type: 'string' },
            options: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['key', 'text'],
                properties: {
                  key: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
                  text: { type: 'string' },
                },
              },
            },
            correct_option: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
            explanation: { type: 'string' },
          },
        },
      },
    },
  };
}

export function buildWritingPromptJsonSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'skill',
      'topic_title',
      'difficulty_band',
      'writing_task_type',
      'prompt_title',
      'prompt_text',
      'chart_notes',
      'checklist_hints',
      'target_word_range',
    ],
    properties: {
      skill: { type: 'string', enum: ['writing'] },
      topic_title: { type: 'string' },
      difficulty_band: { type: 'string', enum: ['foundation', 'core', 'stretch'] },
      writing_task_type: {
        type: 'string',
        enum: ['general_writing', 'ielts_writing_task1', 'ielts_writing_task2'],
      },
      prompt_title: { type: 'string' },
      prompt_text: { type: 'string' },
      chart_notes: { type: ['string', 'null'] },
      checklist_hints: { type: 'array', items: { type: 'string' } },
      target_word_range: {
        type: 'object',
        additionalProperties: false,
        required: ['min', 'max'],
        properties: {
          min: { type: 'integer' },
          max: { type: 'integer' },
        },
      },
    },
  };
}

export function buildWritingFeedbackJsonSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['criterion_scores', 'strengths', 'errors', 'next_steps', 'overall_comment'],
    properties: {
      criterion_scores: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['criterion_code', 'title', 'score', 'rationale', 'evidence_quote'],
          properties: {
            criterion_code: { type: 'string' },
            title: { type: 'string' },
            score: { type: 'number' },
            rationale: { type: 'string' },
            evidence_quote: { type: 'string' },
          },
        },
      },
      strengths: { type: 'array', items: { type: 'string' } },
      errors: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['category', 'quote', 'correction', 'explanation'],
          properties: {
            category: { type: 'string', enum: [...PRACTICE_ERROR_CATEGORIES] },
            quote: { type: 'string' },
            correction: { type: 'string' },
            explanation: { type: 'string' },
          },
        },
      },
      next_steps: { type: 'array', items: { type: 'string' } },
      overall_comment: { type: 'string' },
    },
  };
}
