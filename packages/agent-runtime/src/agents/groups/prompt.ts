import { buildSystemPrompt } from '../../core/prompt';
import type { LLMToolDefinition } from '../../core/llm';
import type { AgentState } from '../../core/state';

export interface PromptAgentConfig {
  instructions?: string | null;
}

export type RenderSystemPrompt = (input: {
  agent: PromptAgentConfig;
  tools: readonly LLMToolDefinition[];
}) => string | undefined;

export function resolveSystemPrompt(
  agent: PromptAgentConfig,
  tools: readonly LLMToolDefinition[],
  knowledgeContext?: string,
  memoryContext?: string,
  render?: RenderSystemPrompt,
): string | undefined {
  const prompt =
    render === undefined
      ? buildSystemPrompt(agent.instructions, tools, knowledgeContext, memoryContext)
      : render({ agent, tools });
  if (prompt === undefined || prompt.trim() === '') return undefined;
  return prompt;
}

/** Replaces the leading system message with the active agent's prompt. */
export function applySystemPrompt(state: AgentState, prompt: string | undefined): AgentState {
  const messages = [...state.messages];
  if (messages[0]?.role === 'system') {
    if (prompt === undefined) messages.shift();
    else messages[0] = { role: 'system', content: prompt };
  } else if (prompt !== undefined) {
    messages.unshift({ role: 'system', content: prompt });
  }
  return { ...state, messages };
}
