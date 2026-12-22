import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type {
  OpenAIChatRequestBody,
  OpenAICompatibleFactoryOptions,
} from '../../core/openaiCompatible';

/**
 * OpenAI speaks the reference wire format, so only the reasoning off intent
 * needs normalizing: omitting `reasoning_effort` keeps its default behavior.
 * Model-specific pruning (reasoning models rejecting `temperature`) belongs
 * here once the runtime tracks model capabilities.
 */
export const params = {
  chatCompletion: {
    handlePayload: (payload, body: OpenAIChatRequestBody) => {
      if (payload.reasoningEffort !== 'none') return body;
      const { reasoning_effort: _reasoningEffort, ...rest } = body;
      return rest;
    },
  },
  debug: providerDebug(ProviderId.OpenAI),
  provider: ProviderId.OpenAI,
} satisfies OpenAICompatibleFactoryOptions;

export const openaiRuntime = createOpenAICompatibleRuntime(params);
