import { describe, expect, it } from 'vitest';
import { isChatModelAllowed, listChatModelOptions } from '../models';

describe('chat model options', () => {
  it('lists a selectable option for the configured provider', () => {
    const options = listChatModelOptions();

    expect(options.length).toBeGreaterThan(0);
    for (const option of options) {
      expect(option.label).toBe(`${option.label.split(' / ')[0]} / ${option.model}`);
    }
  });

  it('accepts every option it offers', () => {
    for (const option of listChatModelOptions()) {
      expect(isChatModelAllowed(option.provider, option.model)).toBe(true);
    }
  });

  it('rejects a model the provider does not serve', () => {
    expect(isChatModelAllowed('openai', 'not-a-real-model')).toBe(false);
    expect(isChatModelAllowed('unknown-provider', 'gpt-4o')).toBe(false);
  });
});
