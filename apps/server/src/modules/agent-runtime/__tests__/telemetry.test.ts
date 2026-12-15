import { describe, expect, it } from 'vitest';
import type { LLMResult } from '@langchain/core/outputs';

import { estimateCostUsd, extractLlmUsage } from '../telemetry';

describe('extractLlmUsage', () => {
  it('reads LangChain usage_metadata', () => {
    const output = {
      generations: [
        [
          {
            generationInfo: {},
            message: {
              usage_metadata: {
                input_token_details: { cache_read: 12 },
                input_tokens: 100,
                output_token_details: { reasoning: 7 },
                output_tokens: 40,
                total_tokens: 140,
              },
            },
            text: 'ignored',
          },
        ],
      ],
    } as unknown as LLMResult;

    expect(extractLlmUsage(output)).toEqual({
      cachedInputTokens: 12,
      inputTokens: 100,
      outputTokens: 40,
      reasoningTokens: 7,
      totalTokens: 140,
    });
  });

  it('reads OpenAI-style tokenUsage with cache and reasoning details', () => {
    const output = {
      generations: [[{ generationInfo: {}, text: 'ignored' }]],
      llmOutput: {
        tokenUsage: {
          completion_tokens: 30,
          completion_tokens_details: { reasoning_tokens: 5 },
          prompt_tokens: 60,
          prompt_tokens_details: { cached_tokens: 10 },
          total_tokens: 90,
        },
      },
    } as unknown as LLMResult;

    expect(extractLlmUsage(output)).toEqual({
      cachedInputTokens: 10,
      inputTokens: 60,
      outputTokens: 30,
      reasoningTokens: 5,
      totalTokens: 90,
    });
  });

  it('returns undefined when the provider reports no usage', () => {
    const output = { generations: [[{ generationInfo: {}, text: 'hi' }]] } as unknown as LLMResult;
    expect(extractLlmUsage(output)).toBeUndefined();
  });
});

describe('estimateCostUsd', () => {
  it('prices input, cached input and output from the static model card', () => {
    // gpt-4o-mini: input 0.15, cache read 0.075, output 0.6 per 1M tokens.
    const cost = estimateCostUsd('openai', 'gpt-4o-mini', {
      cachedInputTokens: 100_000,
      inputTokens: 200_000,
      outputTokens: 100_000,
    });

    expect(cost).toBeCloseTo((100_000 * 0.15 + 100_000 * 0.075 + 100_000 * 0.6) / 1_000_000, 8);
  });

  it('returns undefined for models without a static price', () => {
    expect(
      estimateCostUsd('openrouter', 'unknown/model', { inputTokens: 10, outputTokens: 5 }),
    ).toBeUndefined();
  });
});
