const API_BASE_URL: string = import.meta.env.VITE_WEBAPI_URL || '/webapi';

export interface AgentChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AgentChatHandlers {
  onChunk: (chunk: string) => void;
  onDone: (fullResponse: string) => void;
  onError: (error: Error) => void;
  signal?: AbortSignal;
}

/**
 * Streams one Memory Agent turn. The endpoint emits `{chunk}`, then
 * `{done, fullResponse}`, or `{error}`; frames share the chat SSE shape.
 */
export async function streamMemoryAgent(
  input: string,
  history: AgentChatMessage[],
  handlers: AgentChatHandlers,
): Promise<void> {
  try {
    const response = await fetch(`${API_BASE_URL}/memory/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ input, history }),
      signal: handlers.signal,
    });

    if (!response.ok || response.body === null) throw new Error(`HTTP ${response.status}`);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        if (!frame.startsWith('data: ')) continue;
        try {
          const data = JSON.parse(frame.slice(6));
          if (data.error) {
            handlers.onError(new Error(data.error));
            return;
          }
          if (data.chunk) {
            full += data.chunk;
            handlers.onChunk(data.chunk);
          }
          if (data.done) {
            handlers.onDone(data.fullResponse || full);
            return;
          }
        } catch {
          // Ignore a malformed frame rather than dropping the whole stream.
        }
      }
    }

    handlers.onDone(full);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return;
    handlers.onError(error instanceof Error ? error : new Error(String(error)));
  }
}
