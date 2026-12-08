import { describe, expect, it } from 'vitest';
import { buildKnowledgeContext, withKnowledgeContext } from '../index';

describe('buildKnowledgeContext', () => {
  it('returns an empty string when there are no usable chunks', () => {
    expect(buildKnowledgeContext([])).toBe('');
    expect(buildKnowledgeContext([{ filename: 'a.md', text: '   ' }])).toBe('');
  });

  it('numbers chunks and includes the file name and page', () => {
    const context = buildKnowledgeContext([
      { filename: 'notes.md', text: 'first', pageIndex: 0 },
      { filename: 'spec.md', text: 'second', pageIndex: null },
    ]);

    expect(context).toContain('[1] notes.md (page 1)');
    expect(context).toContain('[2] spec.md');
    expect(context).toContain('first');
    expect(context).toContain('second');
  });
});

describe('withKnowledgeContext', () => {
  it('returns undefined when both parts are empty', () => {
    expect(withKnowledgeContext('', '')).toBeUndefined();
    expect(withKnowledgeContext(undefined, '   ')).toBeUndefined();
  });

  it('keeps the prompt alone when there is no context', () => {
    expect(withKnowledgeContext('be helpful', '')).toBe('be helpful');
  });

  it('appends the context block to the prompt', () => {
    expect(withKnowledgeContext('be helpful', 'refs')).toBe('be helpful\n\nrefs');
  });
});
