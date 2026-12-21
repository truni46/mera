import type { ServerAgentEvent } from '../../integrations/agent-runtime';

/** Maps a runtime event to the SSE payload the web clients consume. */
export function agentEventFrame(event: ServerAgentEvent): Record<string, unknown> | undefined {
  switch (event.type) {
    case 'text':
      return { chunk: event.text };
    case 'step':
      return { type: 'step', steps: event.step };
    case 'reasoning':
      return { type: 'reasoning', text: event.text };
    case 'tool_call':
      return { type: 'tool_call', call: event.call };
    case 'tool_result':
      return { type: 'tool_result', call: event.call };
    case 'done':
      return {
        done: true,
        fullResponse: event.content,
        steps: event.steps,
        sources: event.sources ?? [],
      };
    default:
      return undefined;
  }
}
