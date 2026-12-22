import type { AppConfig } from '../../shared/config/app-config';
import { livePlacementEnabled } from '../../shared/config/placement-canary';
import { AiProviderException } from '../ai/infrastructure/ai-provider';
import { models } from './dual-writing.policy';

export const fallbackModel = 'poolside/laguna-xs-2.1';
export function fallbackEnabled(env: AppConfig['env']) {
  return env.PLACEMENT_QWEN_FALLBACK_ENABLED && livePlacementEnabled(env);
}
// The caller verifies consent and the original evidence again before another dispatch.
// Never replace a score, a rejected model identity or the primary rater.
export async function withRaterFallback<T>(
  model: string,
  enabled: boolean,
  request: (name: string) => Promise<T>,
  current: () => Promise<boolean>,
) {
  try {
    return { model, value: await request(model) };
  } catch (error) {
    if (
      !enabled ||
      model !== models[1] ||
      !(error instanceof AiProviderException) ||
      !(
        error.code === 'AI_PROVIDER_TIMEOUT' ||
        (error.code === 'AI_PROVIDER_ERROR' && error.retryable)
      ) ||
      !(await current())
    )
      throw error;
    return { model: fallbackModel, value: await request(fallbackModel) };
  }
}
