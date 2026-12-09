import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { MEMORY_EXTRACTION_SYSTEM_PROMPT } from '@mera/prompts';
import { z } from 'zod';

/** A person, organization, product or place a memory mentions. */
export const memoryEntitySchema = z.object({
  name: z.string().min(1),
  type: z.string().nullable().optional(),
  relationship: z.string().nullable().optional(),
  role: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
});

export type MemoryEntity = z.infer<typeof memoryEntitySchema>;

/** One memory the extractor proposes; validated before it reaches consolidation. */
export const memoryCandidateSchema = z.object({
  title: z.string().nullable().optional(),
  summary: z.string().min(1),
  details: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  type: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  confidence: z.number().min(0).max(1).optional(),
  entities: z.array(memoryEntitySchema).optional(),
});

export type MemoryCandidate = z.infer<typeof memoryCandidateSchema>;

export interface ExtractionTurn {
  role: 'user' | 'assistant';
  content: string;
}

function transcript(turns: ExtractionTurn[]): string {
  return turns
    .map((turn) => `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.content}`)
    .join('\n\n');
}

/** Pulls the first JSON array out of the model's answer (it may add prose around it). */
function parseCandidates(text: string): MemoryCandidate[] {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end <= start) return [];

  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];

  const candidates: MemoryCandidate[] = [];
  for (const item of raw) {
    const parsed = memoryCandidateSchema.safeParse(item);
    if (parsed.success) candidates.push(parsed.data);
  }
  return candidates;
}

/**
 * Asks the model to extract durable memories from a transcript. Returns only
 * items that match the candidate schema; malformed output yields no candidates.
 */
export async function extractCandidates(
  model: BaseChatModel,
  turns: ExtractionTurn[],
): Promise<MemoryCandidate[]> {
  if (turns.length === 0) return [];

  const response = await model.invoke([
    { role: 'system', content: MEMORY_EXTRACTION_SYSTEM_PROMPT },
    { role: 'user', content: transcript(turns) },
  ]);
  const text = typeof response.content === 'string' ? response.content : JSON.stringify(response.content);

  return parseCandidates(text);
}
