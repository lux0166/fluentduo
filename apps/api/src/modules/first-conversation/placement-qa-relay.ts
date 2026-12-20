import type { StructuredJsonTransportParams } from '../ai/infrastructure/ai-provider';
import type { AppConfig } from '../../shared/config/app-config';
import { isolatedPlacementQa } from './placement-start.policy';
import { gradePlacementWriting } from './placement-writing';
import type { WritingInput } from './placement-simulators';

type Send = (
  model: string,
  prompt: StructuredJsonTransportParams,
) => Promise<{ model: string; parsedContent: unknown }>;
const models = { A: 'nvidia/nemotron-3.5-lightning-30b-a3b', B: 'qwen/qwen4-35b-a3b' } as const;
type Grade = NonNullable<Awaited<ReturnType<typeof gradePlacementWriting>>>;
function scores({ model, writing }: Grade) {
  return {
    model,
    score: writing.score,
    tasks: writing.tasks?.map((t) => ({ id: t.task_id, score: t.score })),
  };
}

// Explicitly supplied by the private QA runner only. There is no provider in the public app.
export class PlacementQaRelay {
  comparison: {
    primary: ReturnType<typeof scores>;
    secondary: ReturnType<typeof scores>;
    difference: number;
  } | null = null;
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
  async grade(input: WritingInput) {
    this.comparison = null;
    const [primary, secondary] = await Promise.allSettled([
      gradePlacementWriting(input, this.channel('A')),
      gradePlacementWriting(input, this.channel('B')),
    ]);
    if (primary.status === 'rejected') throw primary.reason;
    const a = primary.value;
    const b = secondary.status === 'fulfilled' ? secondary.value : null;
    const comparison =
      a && b && a.writing.score != null && b.writing.score != null
        ? {
            primary: scores(a),
            secondary: scores(b),
            difference: Math.abs(a.writing.score - b.writing.score),
          }
        : null;
    // The second opinion is advisory and never substitutes for a missing primary.
    return { result: a, comparison };
  }
}
