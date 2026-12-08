import { describe, expect, it } from 'vitest';
import { buildSystemPrompt } from '../prompt';
import type { ToolDefinition } from '../tools';

const tool: ToolDefinition = {
  name: 'search',
  description: 'search the web',
  parameters: { type: 'object', properties: {} },
  execute: async () => 'ok',
};

describe('buildSystemPrompt', () => {
  it('returns undefined with no instructions, tools or context', () => {
    expect(buildSystemPrompt(undefined, [])).toBeUndefined();
    expect(buildSystemPrompt('   ', [])).toBeUndefined();
  });

  it('returns the instructions alone when there are no tools or context', () => {
    expect(buildSystemPrompt('be concise', [])).toBe('be concise');
  });

  it('appends a tool note when tools are granted', () => {
    const prompt = buildSystemPrompt('be concise', [tool]);
    expect(prompt).toContain('be concise');
    expect(prompt).toContain('search');
  });

  it('appends the knowledge context block', () => {
    const prompt = buildSystemPrompt('be concise', [], 'The user attached reference documents.');
    expect(prompt).toBe('be concise\n\nThe user attached reference documents.');
  });
});
