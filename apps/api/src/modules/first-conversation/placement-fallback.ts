import type { AppConfig } from '../../shared/config/app-config';
import { livePlacementEnabled } from '../../shared/config/placement-canary';
import { AiProviderException } from '../ai/infrastructure/ai-provider';
import { models } from './dual-writing.policy';

export const fallbackModel = 'poolside/laguna-xs-2.1';
export function fallbackEnabled(env: AppConfig['env']) {
  return env.PLACEMENT_QWEN_FALLBACK_ENABLED && livePlacementEnabled(env);
}
// Share only the failure window, never requests or marks, within one configured worker.
const cooldowns = new WeakMap<object, { until: number; probing: boolean }>();
const cooldownMs = 5 * 60_000;
// The caller verifies consent and the original evidence again before another dispatch.
// Never replace a score, a rejected model identity or the primary rater.
export async function withRaterFallback<T>(
  model: string,
  enabled: boolean,
  request: (name: string) => Promise<T>,
  current: () => Promise<boolean>,
  scope: object = {},
  now: () => number = Date.now,
) {
  if (!enabled || model !== models[1]) return { model, value: await request(model) };
  const prior = cooldowns.get(scope);
  async function alternate() {
    if (!(await current())) throw new Error('Review withdrawn');
    return { model: fallbackModel, value: await request(fallbackModel) };
  }
  if (prior && (prior.until > now() || prior.probing)) return alternate();
  if (prior) prior.probing = true;
  try {
    const value = await request(model);
    if (prior && cooldowns.get(scope) === prior) cooldowns.delete(scope);
    return { model, value };
  } catch (error) {
    if (
      !(error instanceof AiProviderException) ||
      !(
        error.code === 'AI_PROVIDER_TIMEOUT' ||
        (error.code === 'AI_PROVIDER_ERROR' && error.retryable)
      )
    )
      throw error;
    cooldowns.set(scope, { until: now() + cooldownMs, probing: false });
    return alternate();
  } finally {
    if (prior) prior.probing = false;
  }
}
