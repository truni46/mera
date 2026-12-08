import type { KnowledgeContextChunk } from './types';

const MAX_CHUNK_CHARS = 2000;

function label(chunk: KnowledgeContextChunk): string {
  return chunk.pageIndex === null || chunk.pageIndex === undefined
    ? chunk.filename
    : `${chunk.filename} (page ${chunk.pageIndex + 1})`;
}

function clamp(text: string): string {
  return text.length <= MAX_CHUNK_CHARS ? text : `${text.slice(0, MAX_CHUNK_CHARS)}…`;
}

/**
 * Renders retrieved chunks as a numbered reference block for the system prompt.
 * Each entry keeps its file name (and page) so the model can cite the source.
 * Returns an empty string when there is nothing to inject.
 */
export function buildKnowledgeContext(chunks: KnowledgeContextChunk[]): string {
  const usable = chunks.filter((chunk) => chunk.text.trim().length > 0);
  if (usable.length === 0) return '';

  const entries = usable.map(
    (chunk, index) => `[${index + 1}] ${label(chunk)}\n${clamp(chunk.text.trim())}`,
  );

  return [
    'The user attached reference documents. Answer from them when relevant and cite the file name.',
    '',
    ...entries,
  ].join('\n');
}

/** Appends a knowledge block to an existing system prompt (or returns it alone). */
export function withKnowledgeContext(
  prompt: string | null | undefined,
  context: string,
): string | undefined {
  const base = (prompt ?? '').trim();
  if (context.trim() === '') return base === '' ? undefined : base;
  return base === '' ? context : `${base}\n\n${context}`;
}
