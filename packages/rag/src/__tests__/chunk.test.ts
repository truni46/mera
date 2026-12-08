import { describe, expect, it } from 'vitest';
import { chunkText } from '../index';

describe('chunkText', () => {
  it('returns nothing for empty content', () => {
    expect(chunkText('   \n\n ', { size: 100, overlap: 10 })).toEqual([]);
  });

  it('keeps short content in one chunk', () => {
    expect(chunkText('hello world', { size: 100, overlap: 10 })).toEqual([
      { index: 0, text: 'hello world' },
    ]);
  });

  it('splits long content into ordered, size-bounded chunks', () => {
    const content = Array.from({ length: 10 }, (_, i) => `paragraph number ${i}`).join('\n\n');
    const chunks = chunkText(content, { size: 40, overlap: 0 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((chunk) => chunk.index)).toEqual(chunks.map((_, i) => i));
    for (const chunk of chunks) expect(chunk.text.length).toBeLessThanOrEqual(40);
    expect(chunks.map((chunk) => chunk.text).join('\n')).toContain('paragraph number 9');
  });

  it('carries overlap from the previous chunk without exceeding size', () => {
    const content = `${'a'.repeat(60)}\n\n${'b'.repeat(60)}`;
    const chunks = chunkText(content, { size: 80, overlap: 20 });

    expect(chunks.length).toBeGreaterThan(1);
    // The chunk boundary carries part of the previous chunk, so it starts with `a`.
    expect(chunks[1]?.text.startsWith('a')).toBe(true);
    for (const chunk of chunks) expect(chunk.text.length).toBeLessThanOrEqual(80);
  });

  it('hard-splits a single oversized paragraph', () => {
    const chunks = chunkText('x'.repeat(250), { size: 100, overlap: 0 });
    expect(chunks.map((chunk) => chunk.text.length)).toEqual([100, 100, 50]);
  });
});
