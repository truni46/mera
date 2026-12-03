import type { ToolDefinition } from './tools';

/**
 * Composes the system prompt for a turn. Instructions are the agent author's
 * text; the tool note is appended only when the agent was granted tools, so an
 * agent without tools gets exactly what its author wrote.
 */
export function buildSystemPrompt(
  instructions: string | null | undefined,
  tools: ToolDefinition[],
): string | undefined {
  const base = (instructions ?? '').trim();
  if (tools.length === 0) return base === '' ? undefined : base;

  const names = tools.map((tool) => tool.name).join(', ');
  const note = `You can use these tools when they help: ${names}. Call a tool only when it is needed and use its result in your answer.`;
  return base === '' ? note : `${base}\n\n${note}`;
}
