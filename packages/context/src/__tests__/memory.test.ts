import { describe, expect, it } from 'vitest';
import { buildMemoryContext, withMemoryContext } from '../index';

describe('buildMemoryContext', () => {
  it('returns an empty string when there are no usable memories', () => {
    expect(buildMemoryContext([])).toBe('');
    expect(buildMemoryContext([{ id: 'm1', text: '   ' }])).toBe('');
  });

  it('numbers memories and keeps their text', () => {
    const context = buildMemoryContext([
      { id: 'm1', text: 'Prefers concise answers' },
      { id: 'm2', text: 'Works on the Mera project' },
    ]);

    expect(context).toContain('[1] Prefers concise answers');
    expect(context).toContain('[2] Works on the Mera project');
  });
});

describe('withMemoryContext', () => {
  it('returns undefined when both parts are empty', () => {
    expect(withMemoryContext('', '')).toBeUndefined();
    expect(withMemoryContext(undefined, '   ')).toBeUndefined();
  });

  it('keeps the prompt alone when there is no context', () => {
    expect(withMemoryContext('be helpful', '')).toBe('be helpful');
  });

  it('appends the memory block to the prompt', () => {
    expect(withMemoryContext('be helpful', 'facts')).toBe('be helpful\n\nfacts');
  });
});
