import { describe, expect, it } from 'vitest';
import {
  getModelCard,
  getProviderCard,
  listModelCards,
  modelCards,
  ProviderId,
  providerCards,
} from '..';

describe('model catalog', () => {
  it('keeps provider ids unique', () => {
    const ids = providerCards.map((provider) => provider.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every provider a default base url', () => {
    for (const provider of providerCards) {
      // Ollama and vLLM default to a local http endpoint; hosted providers use https.
      expect(provider.defaultBaseUrl).toMatch(/^https?:\/\//);
    }
  });

  it('only lists models that belong to a known provider', () => {
    for (const model of modelCards) {
      expect(
        getProviderCard(model.providerId),
        `missing provider ${model.providerId}`,
      ).toBeDefined();
    }
  });

  it('keeps model ids unique per provider', () => {
    for (const provider of providerCards) {
      const ids = listModelCards(provider.id).map((model) => model.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('looks up a model by provider and id', () => {
    const card = getModelCard(ProviderId.DeepSeek, 'deepseek-v4-flash');
    expect(card?.contextWindowTokens).toBe(1_048_576);
    expect(getModelCard(ProviderId.DeepSeek, 'does-not-exist')).toBeUndefined();
    expect(getProviderCard(ProviderId.OpenAI)?.showModelFetcher).toBe(true);
  });

  it('describes modalities and cache pricing on the static cards', () => {
    const sonnet = getModelCard(ProviderId.Anthropic, 'claude-sonnet-4-5');
    expect(sonnet?.inputModalities).toEqual(['text', 'image']);
    expect(sonnet?.outputModalities).toEqual(['text']);

    const gpt = getModelCard(ProviderId.OpenAI, 'gpt-4o-mini');
    expect(gpt?.pricing?.units.find((unit) => unit.name === 'textInput_cacheRead')?.rate).toBe(
      0.075,
    );
  });
});
