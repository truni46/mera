import { ProviderId } from '@mera/model-catalog';
import { providerDebug } from '../../core/debug';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type { OpenAICompatibleFactoryOptions } from '../../core/openaiCompatible';

/**
 * DeepSeek exposes both an OpenAI-compatible route (`/v1`) and an Anthropic
 * one (`/anthropic`). This catalog id uses the OpenAI route; the Anthropic
 * adapter exists for callers that point a channel at `/anthropic`.
 */
export const params = {
  // The OpenAI route uses the shared wire body and default options.
  debug: providerDebug(ProviderId.DeepSeek),
  // DeepSeek rejects `response_format: { type: 'json_schema' }`; use a forced tool call.
  generateObject: { useToolsCalling: true },
  provider: ProviderId.DeepSeek,
} satisfies OpenAICompatibleFactoryOptions;

export const deepseekRuntime = createOpenAICompatibleRuntime(params);

