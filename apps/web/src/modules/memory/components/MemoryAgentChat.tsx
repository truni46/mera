import { useState, type KeyboardEvent } from 'react';
import logger from '@/utils/logger';
import { streamMemoryAgent, type AgentChatMessage } from '../api/agentChat';

/** A small chat with the Memory Agent: ask what is remembered, or change it. */
export default function MemoryAgentChat() {
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const text = input.trim();
    if (text === '' || busy) return;

    const history = messages;
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setInput('');
    setBusy(true);
    setStreaming('');

    let full = '';
    await streamMemoryAgent(text, history, {
      onChunk: (chunk) => {
        full += chunk;
        setStreaming(full);
      },
      onDone: (response) => {
        setMessages((prev) => [...prev, { role: 'assistant', content: response || full }]);
        setStreaming('');
        setBusy(false);
      },
      onError: (error) => {
        logger.error('Memory agent error:', error);
        setStreaming('');
        setBusy(false);
      },
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <div className="border-border rounded-lg border bg-white">
      <div className="max-h-80 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 && streaming === '' ? (
          <p className="text-text-muted text-sm">
            Ask what the Assistant remembers, for example "What do you know about my preferences?"
          </p>
        ) : (
          messages.map((message, index) => (
            <div
              key={index}
              className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <p
                className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                  message.role === 'user'
                    ? 'bg-primary text-white'
                    : 'bg-muted text-text-primary'
                }`}
              >
                {message.content}
              </p>
            </div>
          ))
        )}
        {streaming !== '' && (
          <div className="flex justify-start">
            <p className="bg-muted text-text-primary max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap">
              {streaming}
            </p>
          </div>
        )}
      </div>

      <div className="border-border flex items-end gap-2 border-t p-3">
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
          placeholder="Ask about your memories..."
          className="bg-muted text-text-primary border-border focus:ring-primary max-h-32 w-full resize-none rounded-lg border px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:outline-none"
        />
        <button
          onClick={() => void send()}
          disabled={busy || input.trim() === ''}
          className="bg-primary hover:bg-primary-dark shrink-0 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </div>
  );
}
