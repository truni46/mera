import { ProviderId } from '@mera/model-catalog';
import { REASONING_EFFORTS } from '@mera/types';
import type { ModelReasoning, ReasoningEffort } from '@mera/types';

export const isReasoningEffort = (value: unknown): value is ReasoningEffort =>
  typeof value === 'string' && (REASONING_EFFORTS as readonly string[]).includes(value);

const capability = (
  mode: ModelReasoning['mode'],
  efforts: ReasoningEffort[],
  canDisable: boolean,
  defaultEffort: ReasoningEffort,
): ModelReasoning => ({ canDisable, defaultEffort, efforts, mode });

/**
 * Gemini 2.5 Pro and Gemini 3+ cannot fully disable thinking; only the 2.5
 * Flash/Lite family accepts `reasoning_effort: "none"`.
 */
const geminiCanDisableThinking = (model: string): boolean =>
  /gemini-2\.5-flash(?:-lite)?/i.test(model) && !/pro/i.test(model);

/**
 * The composer's reasoning control shape for one provider/model pair. Whether
 * the model actually supports reasoning is decided by metadata
 * (`ModelInfo.supportsReasoning` / `ModelInfo.reasoning`), never by model id;
 * callers only invoke this for models metadata marks as reasoning-capable.
 * Providers that expose only a switch (local runtimes) use `toggle`; everything
 * else exposes the levels its API accepts.
 */
export function reasoningCapability(provider: ProviderId, model: string): ModelReasoning {
  switch (provider) {
    case ProviderId.OpenAI:
      return /^gpt-5/i.test(model)
        ? capability('effort', ['minimal', 'low', 'medium', 'high'], false, 'medium')
        : capability('effort', ['low', 'medium', 'high'], false, 'medium');
    case ProviderId.Anthropic:
      return capability('effort', ['low', 'medium', 'high', 'max'], true, 'medium');
    case ProviderId.Google:
      return capability(
        'effort',
        ['minimal', 'low', 'medium', 'high'],
        geminiCanDisableThinking(model),
        'medium',
      );
    case ProviderId.DeepSeek:
      return capability('effort', ['low', 'high', 'max'], true, 'high');
    case ProviderId.OpenRouter:
      return capability('effort', ['minimal', 'low', 'medium', 'high'], true, 'medium');
    case ProviderId.Ollama:
    case ProviderId.VLLM:
      return capability('toggle', ['high'], true, 'none');
  }
}
