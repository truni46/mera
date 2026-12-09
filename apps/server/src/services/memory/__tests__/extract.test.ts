import { describe, expect, it, vi } from 'vitest';

import { extractCandidates } from '../extract';

const model = (content: string) => ({ invoke: vi.fn(async () => ({ content })) }) as never;
const turns = [{ role: 'user' as const, content: 'please be brief' }];

describe('extractCandidates', () => {
  it('parses a JSON array answer', async () => {
    const candidates = await extractCandidates(
      model('[{"summary":"Likes brevity","confidence":0.9}]'),
      turns,
    );

    expect(candidates).toEqual([{ summary: 'Likes brevity', confidence: 0.9 }]);
  });

  it('pulls the array out of surrounding prose', async () => {
    const candidates = await extractCandidates(
      model('Here you go:\n[{"summary":"Works at Acme"}]\nDone.'),
      turns,
    );

    expect(candidates[0]?.summary).toBe('Works at Acme');
  });

  it('drops items that fail validation', async () => {
    const candidates = await extractCandidates(model('[{"summary":""},{"summary":"ok"}]'), turns);

    expect(candidates.map((candidate) => candidate.summary)).toEqual(['ok']);
  });

  it('returns nothing for an empty transcript', async () => {
    expect(await extractCandidates(model('[]'), [])).toEqual([]);
  });

  it('returns nothing for unparseable output', async () => {
    expect(await extractCandidates(model('no json here'), turns)).toEqual([]);
  });
});
