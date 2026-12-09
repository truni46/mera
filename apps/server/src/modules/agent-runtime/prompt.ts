import type { ToolDefinition } from './tools';

/**
 * Composes the system prompt for a turn. Instructions are the agent author's
 * text; the tool note is appended only when the agent was granted tools, and the
 * knowledge block when documents were attached, so an agent with neither gets
 * exactly what its author wrote.
 */
export function buildSystemPrompt(
  instructions: string | null | undefined,
  tools: ToolDefinition[],
  knowledgeContext?: string,
  memoryContext?: string,
): string | undefined {
  const parts: string[] = [];
  const base = (instructions ?? '').trim();
  if (base !== '') parts.push(base);

  if (tools.length > 0) {
    const names = tools.map((tool) => tool.name).join(', ');
    parts.push(
      `You can use these tools when they help: ${names}. Call a tool only when it is needed and use its result in your answer.`,
    );
  }

  const knowledge = (knowledgeContext ?? '').trim();
  if (knowledge !== '') parts.push(knowledge);

  const memory = (memoryContext ?? '').trim();
  if (memory !== '') parts.push(memory);

  return parts.length === 0 ? undefined : parts.join('\n\n');
}
