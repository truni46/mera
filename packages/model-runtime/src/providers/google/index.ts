import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type {
  OpenAIChatRequestBody,
  OpenAICompatibleFactoryOptions,
} from '../../core/openaiCompatible';

/**
 * Gemini's OpenAI-compatibility endpoint does not document `reasoning_effort`;
 * thinking is controlled through Gemini-specific fields instead.
 */
export const params = {
  chatCompletion: {
    handlePayload: (_payload, body: OpenAIChatRequestBody) => {
      const { reasoning_effort: _reasoningEffort, ...rest } = body;
      return rest;
    },
  },
  debug: providerDebug(ProviderId.Google),
  provider: ProviderId.Google,
} satisfies OpenAICompatibleFactoryOptions;

export const googleRuntime = createOpenAICompatibleRuntime(params);

