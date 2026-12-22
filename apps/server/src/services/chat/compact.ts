import type { Database, MessageRow } from '@mera/db';
import type { TokenUsage } from '@mera/model-runtime';
import { COMPACT_SYSTEM_PROMPT } from '@mera/prompts';
import { modelRuntimeFor } from '../aiProvider';

export type CompactStreamEvent =
  | { type: 'chunk'; text: string }
  | {
      type: 'done';
      summary: string;
      inputTokens: number;
      outputTokens: number;
    };

export interface CompactConversationInput {
  db: Database;
  userId: string;
  provider: string;
  model: string;
  rows: readonly MessageRow[];
}

const ROLE_LABELS: Record<string, string> = {
  assistant: 'Assistant',
  system: 'System',
  tool: 'Tool',
  user: 'User',
};

/** Renders the persisted conversation as a plain transcript for the summary model. */
export function compactTranscript(rows: readonly MessageRow[]): string {
  const blocks: string[] = [];
  for (const row of rows) {
    const content = row.content?.trim() ?? '';
    if (content === '') continue;
    blocks.push(`${ROLE_LABELS[row.role] ?? row.role}:\n${content}`);
  }
  return blocks.join('\n\n');
}

/** Rough fallback when a provider does not report usage in its stream. */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Streams a handoff summary of the conversation rows and reports the token usage of
 * the summary call once it completes. Only the summary model's text is
 * emitted; no tools, memory or agent loop are involved.
 */
export async function* streamCompactConversation(
  input: CompactConversationInput,
): AsyncGenerator<CompactStreamEvent> {
  const transcript = compactTranscript(input.rows);
  const runtime = await modelRuntimeFor(input.db, input.userId, input.provider);
  const events = await runtime.chat({
    messages: [
      { role: 'system', content: COMPACT_SYSTEM_PROMPT },
      { role: 'user', content: transcript },
    ],
    model: input.model,
  });

  let summary = '';
  let usage: TokenUsage | undefined;
  for await (const event of events) {
    switch (event.type) {
      case 'text':
        if (event.data === '') break;
        summary += event.data;
        yield { type: 'chunk', text: event.data };
        break;
      case 'usage':
        usage = event.data;
        break;
      default:
        break;
    }
  }

  const trimmed = summary.trim();
  if (trimmed === '') throw new Error('The model returned an empty summary.');

  yield {
    type: 'done',
    summary: trimmed,
    inputTokens: usage?.inputTokens ?? estimateTokens(COMPACT_SYSTEM_PROMPT + transcript),
    outputTokens: usage?.outputTokens ?? estimateTokens(trimmed),
  };
}
