import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type {
  OpenAIChatRequestBody,
  OpenAICompatibleFactoryOptions,
} from '../../core/openaiCompatible';
import type { ChatPayload, ReasoningEffort } from '../../types';

/** DeepSeek accepts low/high/max and maps the other OpenAI levels onto them. */
const toDeepSeekEffort = (effort: ReasoningEffort): 'low' | 'high' | 'max' => {
  switch (effort) {
    case 'minimal':
    case 'low':
      return 'low';
    case 'max':
      return 'max';
    default:
      return 'high';
  }
};

/**
 * DeepSeek exposes both an OpenAI-compatible route (`/v1`) and an Anthropic
 * one (`/anthropic`). This catalog id uses the OpenAI route; the Anthropic
 * adapter exists for callers that point a channel at `/anthropic`.
 */
export const params = {
  chatCompletion: {
    handlePayload: (payload: ChatPayload, body: OpenAIChatRequestBody) => {
      const { reasoning_effort: _reasoningEffort, ...rest } = body;
      const effort = payload.reasoningEffort;
      if (effort === undefined) return rest;
      if (effort === 'none') return { ...rest, thinking: { type: 'disabled' } };

      return {
        ...rest,
        reasoning_effort: toDeepSeekEffort(effort),
        thinking: { type: 'enabled' },
      };
    },
  },
  debug: providerDebug(ProviderId.DeepSeek),
  // DeepSeek rejects `response_format: { type: 'json_schema' }`; use a forced tool call.
  generateObject: { useToolsCalling: true },
  provider: ProviderId.DeepSeek,
} satisfies OpenAICompatibleFactoryOptions;

export const deepseekRuntime = createOpenAICompatibleRuntime(params);
