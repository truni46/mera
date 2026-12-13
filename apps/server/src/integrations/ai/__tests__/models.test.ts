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
      openai: ['gpt-4o-mini', 'text-embedding-3-small'],
    });

    const openai = catalog.find((entry) => entry.provider === 'openai');
    expect(openai?.label).toBe('OpenAI');
    expect(openai?.models.map((model) => `${model.id}:${model.type}`).sort()).toEqual([
      'gpt-4o-mini:chat',
      'text-embedding-3-small:embedding',
    ]);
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
