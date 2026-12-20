import type { StructuredJsonTransportParams } from '../ai/infrastructure/ai-provider';
import type { AppConfig } from '../../shared/config/app-config';
import { isolatedPlacementQa } from './placement-start.policy';
import type { gradePlacementWriting } from './placement-writing';
import type { AiEvaluationResult } from './ai-assessment.types';

type Send = (
  model: string,
  prompt: StructuredJsonTransportParams,
) => Promise<{ model: string; parsedContent: unknown }>;
const models = { A: 'nvidia/nemotron-3.5-lightning-30b-a3b', B: 'qwen/qwen4-35b-a3b' } as const;
type Grade = NonNullable<Awaited<ReturnType<typeof gradePlacementWriting>>>;
function scores({ model, writing }: Pick<Grade, 'model' | 'writing'>) {
  return {
    model,
    score: writing.score,
    tasks: writing.tasks?.map((t) => ({
      id: t.task_id,
      score: t.score,
      criteria:
        t.criteria &&
        Object.fromEntries(Object.entries(t.criteria).map(([name, value]) => [name, value.score])),
    })),
  };
}

// Explicitly supplied by the private QA runner only. There is no provider in the public app.
export class PlacementQaRelay {
  // Installed by the disposable QA database owner only. No public schema change.
  static readonly bootstrap = `CREATE TABLE IF NOT EXISTS qa_writing_reviews (
 attempt_id uuid PRIMARY KEY REFERENCES placement_attempts(id), fingerprint text NOT NULL,
 secondary jsonb, recorded_at timestamptz);
 GRANT SELECT,INSERT,UPDATE (secondary,recorded_at) ON qa_writing_reviews TO app_writer;`;
  static scores = scores;
  static compare(a: AiEvaluationResult, b: ReturnType<typeof scores> | null) {
    if (
      !b ||
      b.model !== models.B ||
      b.score == null ||
      a.model !== models.A ||
      a.writing.status !== 'scored' ||
      a.writing.score == null
    )
      return null;
    return {
      primary: scores({ model: a.model, writing: a.writing }),
      secondary: b,
      difference: Math.abs(a.writing.score - b.score),
    };
  }
  constructor(private readonly send: Send) {}
  active(env: AppConfig['env']) {
    return isolatedPlacementQa(env) && env.PLACEMENT_EVIDENCE_ENABLED;
  }
  channel(slot: 'A' | 'B') {
    const model = models[slot];
    return {
      model,
      slot,
      adapter: {
        generateStructuredJson: async (prompt: StructuredJsonTransportParams) => {
          if (
            !['placement_rating', 'placement_writing_v1'].includes(prompt.schemaName) ||
            prompt.audioInput
          )
            throw Error('Invalid QA request');
          const response = await this.send(model, prompt);
          if (response.model !== model) throw Error('Unexpected QA model');
          return response;
        },
      },
    };
  }
}
