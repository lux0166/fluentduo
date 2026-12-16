import {
  PRACTICE_ERROR_CATEGORIES,
  SPEAKING_PART_KINDS,
  listeningFeedbackPayloadOutput,
  readingFeedbackPayloadOutput,
} from '../ai-practice.dto';

export const aiPracticeReadingFeedbackValidationOutput = readingFeedbackPayloadOutput;
export const aiPracticeListeningFeedbackValidationOutput = listeningFeedbackPayloadOutput;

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

export function buildListeningPromptJsonSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'skill',
      'topic_title',
      'difficulty_band',
      'instructions',
      'scenario_title',
      'context_preview',
      'audio_script',
      'segments',
      'questions',
    ],
    properties: {
      skill: { type: 'string', enum: ['listening'] },
      topic_title: { type: 'string' },
      difficulty_band: { type: 'string', enum: ['foundation', 'core', 'stretch'] },
      instructions: { type: 'string' },
      scenario_title: { type: 'string' },
      context_preview: { type: 'string' },
      audio_script: { type: 'string' },
      segments: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['speaker_label', 'text'],
          properties: {
            speaker_label: { type: 'string' },
            text: { type: 'string' },
          },
        },
      },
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

export function buildSpeakingPromptJsonSchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: [
      'skill',
      'topic_title',
      'difficulty_band',
      'part_kind',
      'prompt_title',
      'prompt_text',
      'cue_points',
      'follow_up_questions',
      'prep_seconds',
      'speaking_seconds',
      'model_outline',
    ],
    properties: {
      skill: { type: 'string', enum: ['speaking'] },
      topic_title: { type: 'string' },
      difficulty_band: { type: 'string', enum: ['foundation', 'core', 'stretch'] },
      part_kind: { type: 'string', enum: [...SPEAKING_PART_KINDS] },
      prompt_title: { type: 'string' },
      prompt_text: { type: 'string' },
      cue_points: { type: 'array', items: { type: 'string' } },
      follow_up_questions: { type: 'array', items: { type: 'string' } },
      prep_seconds: { type: 'integer' },
      speaking_seconds: { type: 'integer' },
      model_outline: { type: 'array', items: { type: 'string' } },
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

const NON_PRONUNCIATION_ERROR_CATEGORIES = PRACTICE_ERROR_CATEGORIES.filter(
  (category) => category !== 'pronunciation',
);

function buildFeedbackJsonSchema(errorCategories: readonly string[]): Record<string, unknown> {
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
            rationale: {
              type: 'string',
              description: 'Nhận xét chi tiết theo tiêu chí bằng tiếng Việt tự nhiên',
            },
            evidence_quote: {
              type: 'string',
              description: 'Exact verbatim English substring from learner submission/transcript',
            },
          },
        },
      },
      strengths: {
        type: 'array',
        items: { type: 'string' },
        description: 'Các điểm làm tốt bằng tiếng Việt tự nhiên',
      },
      errors: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['category', 'quote', 'correction', 'explanation'],
          properties: {
            category: { type: 'string', enum: [...errorCategories] },
            quote: {
              type: 'string',
              description: 'Exact verbatim English substring with error',
            },
            correction: {
              type: 'string',
              description:
                'Natural corrected English version (for pronunciation errors, include clear IPA/stress guide such as "immediately /ɪˈmiː.di.ət.li/" instead of repeating the bare word unchanged)',
            },
            explanation: {
              type: 'string',
              description: 'Giải thích lỗi ngắn gọn bằng tiếng Việt tự nhiên',
            },
          },
        },
      },
      next_steps: {
        type: 'array',
        items: { type: 'string' },
        description: 'Các bước luyện tập cải thiện cụ thể bằng tiếng Việt tự nhiên',
      },
      overall_comment: {
        type: 'string',
        description: 'Nhận xét tổng quan ngắn gọn bằng tiếng Việt tự nhiên',
      },
    },
  };
}

export function buildWritingFeedbackJsonSchema(): Record<string, unknown> {
  return buildFeedbackJsonSchema(NON_PRONUNCIATION_ERROR_CATEGORIES);
}

export function buildSpeakingFeedbackJsonSchema(
  includeAudioTranscription = false,
): Record<string, unknown> {
  const base = buildFeedbackJsonSchema(
    includeAudioTranscription ? PRACTICE_ERROR_CATEGORIES : NON_PRONUNCIATION_ERROR_CATEGORIES,
  );
  if (!includeAudioTranscription) {
    return base;
  }
  const baseRequired = Array.isArray(base['required']) ? (base['required'] as string[]) : [];
  const baseProps =
    typeof base['properties'] === 'object' && base['properties'] !== null
      ? (base['properties'] as Record<string, unknown>)
      : {};
  return {
    ...base,
    required: ['transcribed_text', ...baseRequired],
    properties: {
      transcribed_text: {
        type: 'string',
        description: 'Exact verbatim English transcription of learner speech from audio',
      },
      ...baseProps,
    },
  };
}
