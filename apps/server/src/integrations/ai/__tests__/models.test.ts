import type { ProviderModels } from '@mera/types';
import { describe, expect, it } from 'vitest';
import {
  defaultChatModel,
  inferModelKind,
  isSelectableChatModel,
  listModelCatalog,
  prettyModelName,
} from '../models';

const OPENAI_CATALOG: ProviderModels[] = [
  {
    label: 'OpenAI',
    models: [
      { id: 'gpt-4o-mini', name: 'GPT-4o mini', type: 'chat' },
      { id: 'text-embedding-3-small', name: 'text-embedding-3-small', type: 'embedding' },
    ],
    provider: 'openai',
  },
];

describe('model catalog', () => {
  it('prettifies a model id that has no catalog card', () => {
    expect(prettyModelName('gemini-2.5-flash')).toBe('Gemini 2.5 Flash');
    expect(prettyModelName('gpt-4o-mini')).toBe('GPT 4o Mini');
    expect(prettyModelName('MiMo-V2.6-Pro')).toBe('MiMo V2.6 Pro');
    expect(prettyModelName('meta-llama/llama-3.3-70b-instruct')).toBe('Llama 3.3 70b Instruct');
  });

  it('infers the model kind from the id', () => {
    expect(inferModelKind('gpt-4o')).toBe('chat');
    expect(inferModelKind('text-embedding-3-small')).toBe('embedding');
    expect(inferModelKind('whisper-1')).toBe('audio');
    expect(inferModelKind('dall-e-3')).toBe('image');
    expect(inferModelKind('cohere-rerank-v3')).toBe('rerank');
    expect(inferModelKind('omni-moderation-latest')).toBe('other');
  });

  it('lists only the providers the user saved a key for', () => {
    const catalog = listModelCatalog([]);

    expect(catalog.some((entry) => entry.provider === 'openai')).toBe(false);
  });

  it('maps the live catalog with names and kinds', () => {
    const catalog = listModelCatalog(['openai'], {
      openai: [{ id: 'gpt-4o-mini' }, { id: 'text-embedding-3-small' }],
    });

    const openai = catalog.find((entry) => entry.provider === 'openai');
    expect(openai?.label).toBe('OpenAI');
    expect(openai?.models.map((model) => `${model.id}:${model.type}`).sort()).toEqual([
      'gpt-4o-mini:chat',
      'text-embedding-3-small:embedding',
    ]);
  });

  it('carries live modalities, price, context and release date to the composer', () => {
    const catalog = listModelCatalog(['openrouter'], {
      openrouter: [
        {
          id: 'openai/gpt-4o',
          inputModalities: ['text', 'image'],
          outputModalities: ['text'],
          contextWindowTokens: 128_000,
          pricing: { cachedInput: 1.25, currency: 'USD', input: 2.5, output: 10 },
          releasedAt: '2024-05-13',
        },
      ],
    });

    expect(catalog[0]?.models[0]).toMatchObject({
      contextWindowTokens: 128_000,
      id: 'openai/gpt-4o',
      modalities: { input: ['text', 'image'], output: ['text'] },
      pricing: { cachedInput: 1.25, currency: 'USD', input: 2.5, output: 10 },
      releasedAt: '2024-05-13',
    });
  });

  it('matches a dated provider id to its static card', () => {
    const catalog = listModelCatalog(['anthropic'], {
      anthropic: [{ id: 'claude-sonnet-4-5-20250929' }],
    });

    expect(catalog[0]?.models[0]).toMatchObject({
      id: 'claude-sonnet-4-5-20250929',
      maxOutput: 64_000,
      name: 'Claude Sonnet 4.5',
      pricing: { cachedInput: 0.3, currency: 'USD', input: 3, output: 15 },
    });
  });

  it('matches dated and prefixed provider ids to catalog entries', () => {
    const catalog = listModelCatalog(
      ['openai', 'google'],
      {
        openai: [{ id: 'gpt-4.1-2025-04-14' }],
        google: [{ id: 'models/gemini-2.5-pro' }],
      },
      {
        google: new Map([
          [
            'gemini-2.5-pro',
            {
              id: 'gemini-2.5-pro',
              displayName: 'Gemini 2.5 Pro',
              contextWindowTokens: 1_048_576,
              pricing: { currency: 'USD', input: 1.25, output: 10 },
            },
          ],
        ]),
        openai: new Map([
          [
            'gpt-4.1',
            {
              id: 'gpt-4.1',
              displayName: 'GPT-4.1',
              maxOutput: 32_768,
              pricing: { currency: 'USD', input: 2, output: 8 },
            },
          ],
        ]),
      },
    );

    expect(catalog.find((entry) => entry.provider === 'openai')?.models[0]).toMatchObject({
      id: 'gpt-4.1-2025-04-14',
      maxOutput: 32_768,
      name: 'GPT-4.1',
    });
    expect(catalog.find((entry) => entry.provider === 'google')?.models[0]).toMatchObject({
      id: 'models/gemini-2.5-pro',
      name: 'Gemini 2.5 Pro',
      pricing: { currency: 'USD', input: 1.25, output: 10 },
    });
  });

  it('fills metadata from models.dev when the provider publishes only ids', () => {
    const catalog = listModelCatalog(
      ['openai'],
      { openai: [{ id: 'gpt-5.6' }] },
      {
        openai: new Map([
          [
            'gpt-5.6',
            {
              id: 'gpt-5.6',
              displayName: 'GPT-5.6',
              contextWindowTokens: 1_050_000,
              inputModalities: ['text', 'image'],
              maxOutput: 128_000,
              outputModalities: ['text'],
              pricing: { cachedInput: 0.2, currency: 'USD', input: 2, output: 10 },
              releasedAt: '2026-07-09',
            },
          ],
        ]),
      },
    );

    expect(catalog[0]?.models[0]).toMatchObject({
      contextWindowTokens: 1_050_000,
      id: 'gpt-5.6',
      maxOutput: 128_000,
      modalities: { input: ['text', 'image'], output: ['text'] },
      name: 'GPT-5.6',
      pricing: { cachedInput: 0.2, currency: 'USD', input: 2, output: 10 },
      releasedAt: '2026-07-09',
    });
  });

  it('offers a saved provider through its OpenAI-compatible endpoint', () => {
    const catalog = listModelCatalog(['anthropic']);

    const anthropic = catalog.find((entry) => entry.provider === 'anthropic');
    expect(anthropic?.label).toBe('Anthropic');
    expect(anthropic?.models.map((model) => model.id)).toEqual([
      'claude-sonnet-4-5',
      'claude-haiku-4-5',
    ]);
  });

  it('exposes the reasoning control only when metadata declares support', () => {
    const catalog = listModelCatalog(
      ['openai', 'anthropic', 'deepseek', 'google', 'ollama', 'vllm'],
      {
        ollama: [
          { id: 'qwen3', supportsReasoning: true },
          { id: 'llama3', supportsReasoning: false },
        ],
        openai: [{ id: 'gpt-5.6', supportsReasoning: true }],
        vllm: [{ id: 'deepseek-r1' }],
      },
    );
    const reasoningOf = (provider: string, model: string) =>
      catalog.find((entry) => entry.provider === provider)?.models.find((m) => m.id === model)
        ?.reasoning;

    expect(reasoningOf('openai', 'gpt-5.6')).toMatchObject({ mode: 'effort', canDisable: false });
    expect(reasoningOf('anthropic', 'claude-sonnet-4-5')).toMatchObject({
      mode: 'effort',
      canDisable: true,
    });
    expect(reasoningOf('deepseek', 'deepseek-flash')).toMatchObject({
      defaultEffort: 'high',
      mode: 'effort',
    });
    expect(reasoningOf('google', 'gemini-2.5-flash')).toMatchObject({ canDisable: true });
    expect(reasoningOf('google', 'gemini-2.5-pro')).toMatchObject({ canDisable: false });
    expect(reasoningOf('ollama', 'qwen3')).toMatchObject({ mode: 'toggle' });
    expect(reasoningOf('ollama', 'llama3')).toBeUndefined();
    expect(reasoningOf('vllm', 'deepseek-r1')).toBeUndefined();
  });

  it('never guesses reasoning from the model id when metadata is absent', () => {
    const catalog = listModelCatalog(
      ['deepseek', 'openai', 'ollama'],
      {
        deepseek: [{ id: 'deepseek-chat' }],
        ollama: [{ id: 'llama3' }],
        openai: [{ id: 'gpt-5.6' }],
      },
    );
    const reasoningOf = (provider: string, model: string) =>
      catalog.find((entry) => entry.provider === provider)?.models.find((m) => m.id === model)
        ?.reasoning;

    expect(reasoningOf('deepseek', 'deepseek-chat')).toBeUndefined();
    expect(reasoningOf('openai', 'gpt-5.6')).toBeUndefined();
    expect(reasoningOf('ollama', 'llama3')).toBeUndefined();
  });

  it('reads reasoning support from the models.dev fallback shard', () => {
    const catalog = listModelCatalog(
      ['openai'],
      { openai: [{ id: 'gpt-6' }] },
      {
        openai: new Map([
          ['gpt-6', { id: 'gpt-6', supportsReasoning: true }],
        ]),
      },
    );

    expect(catalog[0]?.models[0]?.reasoning).toMatchObject({ mode: 'effort' });
  });

  it('filters deprecated models directly and across provider shards', () => {
    const catalog = listModelCatalog(
      ['google', 'openrouter'],
      {
        google: [{ id: 'models/gemini-3.1-flash-lite-preview' }, { id: 'models/gemini-3.1-flash-lite' }],
        openrouter: [{ id: 'google/gemini-3.1-flash-lite-preview' }, { id: 'openai/gpt-5' }],
      },
      {
        google: new Map([
          ['gemini-3.1-flash-lite', { id: 'gemini-3.1-flash-lite', kind: 'chat' }],
        ]),
        openrouter: new Map([
          [
            'google/gemini-3.1-flash-lite-preview',
            { id: 'google/gemini-3.1-flash-lite-preview', deprecated: true, kind: 'chat' },
          ],
          ['openai/gpt-5', { id: 'openai/gpt-5', deprecated: true, kind: 'chat' }],
        ]),
      },
    );

    expect(
      catalog.find((entry) => entry.provider === 'google')?.models.map((model) => model.id),
    ).toEqual(['models/gemini-3.1-flash-lite']);
    expect(catalog.find((entry) => entry.provider === 'openrouter')).toBeUndefined();
  });

  it('uses catalog kind metadata to keep non-chat models out of the chat menu', () => {
    const catalog = listModelCatalog(
      ['google'],
      { google: [{ id: 'models/lyria-4' }, { id: 'models/gemini-4-neon' }] },
      {
        google: new Map([
          ['lyria-4', { id: 'lyria-4', kind: 'audio' }],
          ['gemini-4-neon', { id: 'gemini-4-neon', kind: 'chat' }],
        ]),
      },
    );

    expect(catalog[0]?.models.map((model) => `${model.id}:${model.type}`)).toEqual([
      'models/gemini-4-neon:chat',
      'models/lyria-4:audio',
    ]);
  });

  it('uses fallback reasoning metadata for effort and toggle models', () => {
    const catalog = listModelCatalog(
      ['google'],
      { google: [{ id: 'models/gemma-4-31b-it' }, { id: 'models/gemini-3.1-flash-lite' }] },
      {
        google: new Map([
          [
            'gemma-4-31b-it',
            {
              id: 'gemma-4-31b-it',
              reasoning: { canDisable: true, defaultEffort: 'none', efforts: ['high'], mode: 'toggle' },
            },
          ],
          [
            'gemini-3.1-flash-lite',
            {
              id: 'gemini-3.1-flash-lite',
              reasoning: {
                canDisable: false,
                defaultEffort: 'minimal',
                efforts: ['minimal', 'low', 'medium', 'high'],
                mode: 'effort',
              },
            },
          ],
        ]),
      },
    );
    const reasoningOf = (id: string) =>
      catalog[0]?.models.find((model) => model.id === id)?.reasoning;

    expect(reasoningOf('models/gemma-4-31b-it')).toMatchObject({ mode: 'toggle' });
    expect(reasoningOf('models/gemini-3.1-flash-lite')).toMatchObject({
      defaultEffort: 'minimal',
      mode: 'effort',
    });
  });

  it('does not repeat the legacy gemini id once google is saved', () => {
    const catalog = listModelCatalog(['google', 'gemini']);

    expect(catalog.some((entry) => entry.provider === 'gemini')).toBe(false);
  });

  it('accepts only chat models that the catalog lists', () => {
    expect(isSelectableChatModel(OPENAI_CATALOG, 'openai', 'gpt-4o-mini')).toBe(true);
    expect(isSelectableChatModel(OPENAI_CATALOG, 'openai', 'text-embedding-3-small')).toBe(false);
    expect(isSelectableChatModel(OPENAI_CATALOG, 'other', 'gpt-4o-mini')).toBe(false);
    expect(isSelectableChatModel(OPENAI_CATALOG, 'unknown-provider', 'gpt-4o-mini')).toBe(false);
  });

  it('prefers the first chat model as the default and skips other kinds', () => {
    const catalog: ProviderModels[] = [
      {
        label: 'OpenAI',
        models: [
          { id: 'text-embedding-3-small', name: 'embedding', type: 'embedding' },
          { id: 'gpt-4o-mini', name: 'GPT-4o mini', type: 'chat' },
        ],
        provider: 'openai',
      },
    ];

    expect(defaultChatModel(catalog)).toEqual({ model: 'gpt-4o-mini', provider: 'openai' });
    expect(defaultChatModel([])).toBeNull();
  });
});
