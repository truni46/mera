import { ProviderId } from '@mera/model-catalog';
import type { ReasoningEffort } from '@mera/types';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type {
  OpenAIChatRequestBody,
  OpenAICompatibleFactoryOptions,
} from '../../core/openaiCompatible';
import type { ChatPayload } from '../../types';

const GEMINI_25_BUDGETS: Record<ReasoningEffort, number> = {
  high: 24_576,
  low: 1_024,
  max: 24_576,
  medium: 8_192,
  minimal: 1_024,
  none: 0,
  xhigh: 24_576,
};

const GEMINI_LEVELS: Record<ReasoningEffort, string> = {
  high: 'high',
  low: 'low',
  max: 'high',
  medium: 'medium',
  minimal: 'minimal',
  none: 'minimal',
  xhigh: 'high',
};

/** Gemini 2.5 takes a token budget; Gemini 3+ takes a discrete thinking level. */
const geminiThinkingConfig = (payload: ChatPayload): Record<string, unknown> | undefined => {
  const effort = payload.reasoningEffort;
  if (effort === undefined) return undefined;

  if (/gemini-2\.5/i.test(payload.model)) {
    const budget = payload.thinkingBudget ?? GEMINI_25_BUDGETS[effort];
    return {
      ...(budget > 0 ? { include_thoughts: true } : {}),
      thinking_budget: budget,
    };
  }

  return {
    include_thoughts: true,
    thinking_level: GEMINI_LEVELS[effort],
  };
};

/**
 * Gemini's OpenAI-compatibility endpoint does not emit thought summaries for
 * `reasoning_effort` requests. Direct `thinking_config` both selects the effort
 * and asks for thoughts, so the two controls must not be sent together.
 */
export const params = {
  chatCompletion: {
    handlePayload: (
      payload: ChatPayload,
      body: OpenAIChatRequestBody,
    ): OpenAIChatRequestBody => {
      const thinkingConfig = geminiThinkingConfig(payload);
      if (thinkingConfig === undefined) return body;

      const { reasoning_effort: _reasoningEffort, ...rest } = body;
      return {
        ...rest,
        extra_body: { google: { thinking_config: thinkingConfig } },
      };
    },
  },
  debug: providerDebug(ProviderId.Google),
  provider: ProviderId.Google,
} satisfies OpenAICompatibleFactoryOptions;

export const googleRuntime = createOpenAICompatibleRuntime(params);
