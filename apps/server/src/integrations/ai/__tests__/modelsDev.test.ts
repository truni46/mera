import { ProviderId } from '@mera/model-catalog';
import { describe, expect, it } from 'vitest';
import { indexModelsDevProvider } from '../modelsDev';

const BODY = {
  models: {
    'gpt-test': {
      cost: {
        text: {
          input: { cache: { read: 0.05, write: { '1h': 0.2, '5m': 0.1 } }, price: 0.5 },
          output: { price: 2 },
        },
      },
      description: 'Test model',
      limit: { context: 128_000, output: 16_384 },
      modalities: {
        input: ['text', 'image/png', 'application/pdf'],
        output: ['text'],
      },
      name: 'GPT Test',
      release_date: '2026-01-02',
    },
    incomplete: { name: 'Incomplete' },
  },
};

describe('models.dev v2 shard', () => {
  it('maps a provider shard into runtime metadata', () => {
    const models = indexModelsDevProvider(ProviderId.OpenAI, BODY);
    const model = models.get('gpt-test');

    expect(model).toEqual({
      contextWindowTokens: 128_000,
      description: 'Test model',
      displayName: 'GPT Test',
      id: 'gpt-test',
      inputModalities: ['text', 'image', 'file'],
      maxOutput: 16_384,
      outputModalities: ['text'],
      pricing: {
        cachedInput: 0.05,
        currency: 'USD',
        input: 0.5,
        output: 2,
        writeCacheInput: 0.1,
      },
      releasedAt: '2026-01-02',
    });
  });

  it('keeps a model with no price or limits as a name-only entry', () => {
    const model = indexModelsDevProvider(ProviderId.OpenAI, BODY).get('incomplete');

    expect(model).toEqual({ displayName: 'Incomplete', id: 'incomplete' });
  });

  it('reads the reasoning capability flag', () => {
    const models = indexModelsDevProvider(ProviderId.OpenAI, {
      models: {
        think: { capabilities: { reasoning: { supported: true } } },
        plain: { capabilities: { reasoning: { supported: false } } },
      },
    });

    expect(models.get('think')?.supportsReasoning).toBe(true);
    expect(models.get('plain')?.supportsReasoning).toBe(false);
    expect(models.get('incomplete')?.supportsReasoning).toBeUndefined();
  });

  it('maps reasoning effort and toggle metadata', () => {
    const models = indexModelsDevProvider(ProviderId.Google, {
      models: {
        effort: {
          capabilities: {
            reasoning: {
              default: { type: 'effort', value: 'minimal' },
              effort: ['none', 'low', 'medium', 'high'],
              supported: true,
            },
          },
        },
        toggle: {
          capabilities: {
            reasoning: {
              default: { type: 'toggle', value: false },
              supported: true,
              toggle: true,
            },
          },
        },
      },
    });

    expect(models.get('effort')?.reasoning).toEqual({
      canDisable: true,
      defaultEffort: 'minimal',
      efforts: ['low', 'medium', 'high'],
      mode: 'effort',
    });
    expect(models.get('toggle')?.reasoning).toEqual({
      canDisable: true,
      defaultEffort: 'none',
      efforts: ['high'],
      mode: 'toggle',
    });
  });

  it('maps model kind and deprecated status', () => {
    const models = indexModelsDevProvider(ProviderId.Google, {
      models: {
        image: { status: 'deprecated', type: 'image' },
        live: { status: 'beta', type: 'realtime' },
        chat: { type: 'chat' },
      },
    });

    expect(models.get('image')).toMatchObject({ deprecated: true, kind: 'image' });
    expect(models.get('live')).toMatchObject({ kind: 'other' });
    expect(models.get('live')?.deprecated).toBeUndefined();
    expect(models.get('chat')?.kind).toBe('chat');
  });

  it('falls back to audio pricing for audio-first models and ignores malformed bodies', () => {
    const models = indexModelsDevProvider(ProviderId.OpenAI, {
      models: {
        audio: {
          cost: { audio: { input: { price: 3 }, output: { price: 12 } } },
        },
      },
    });

    expect(models.get('audio')?.pricing).toEqual({ currency: 'USD', input: 3, output: 12 });
    expect(indexModelsDevProvider(ProviderId.OpenAI, null).size).toBe(0);
    expect(indexModelsDevProvider(ProviderId.OpenAI, 'not json').size).toBe(0);
  });
});
