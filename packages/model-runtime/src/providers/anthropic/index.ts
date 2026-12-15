import { ProviderId } from '@mera/model-catalog';
import { createAnthropicCompatibleRuntime } from '../../core/anthropicCompatible';
import type { AnthropicCompatibleFactoryOptions } from '../../core/anthropicCompatible';
import { providerDebug } from '../../core/debug';

export const params = {
  chatCompletion: {
    // The Messages API rejects a request without `max_tokens`.
    defaultMaxTokens: 4096,
  },
  debug: providerDebug(ProviderId.Anthropic),
  provider: ProviderId.Anthropic,
} satisfies AnthropicCompatibleFactoryOptions;

export const anthropicRuntime = createAnthropicCompatibleRuntime(params);

