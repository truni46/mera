import type { MemoryContextItem } from './types';

const MAX_ITEM_CHARS = 500;

function clamp(text: string): string {
  return text.length <= MAX_ITEM_CHARS ? text : `${text.slice(0, MAX_ITEM_CHARS)}…`;
}

/**
 * Renders recalled memories as a short block for the system prompt. Memories are
 * what the assistant knows about the user from earlier conversations; the model
 * should use them when relevant rather than recite them. Returns an empty string
 * when there is nothing to inject.
 */
export function buildMemoryContext(memories: MemoryContextItem[]): string {
  const usable = memories.filter((memory) => memory.text.trim().length > 0);
  if (usable.length === 0) return '';

  const entries = usable.map((memory, index) => `[${index + 1}] ${clamp(memory.text.trim())}`);

  return [
    'What you remember about the user from earlier conversations. Use it when it is relevant; do not list it back.',
    '',
    ...entries,
  ].join('\n');
}

/** Appends a memory block to an existing system prompt (or returns it alone). */
export function withMemoryContext(
  prompt: string | null | undefined,
  context: string,
): string | undefined {
  const base = (prompt ?? '').trim();
  if (context.trim() === '') return base === '' ? undefined : base;
  return base === '' ? context : `${base}\n\n${context}`;
}
