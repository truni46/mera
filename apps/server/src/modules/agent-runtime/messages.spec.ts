import { AIMessage, HumanMessage, SystemMessage, ToolMessage } from '@langchain/core/messages';
import { describe, expect, it } from 'vitest';
import { formatAgentMessages, toLangChainMessages } from './messages';
import { ContentTypes } from './types';

describe('formatAgentMessages', () => {
  it('puts the system prompt first, history in the middle, input last', () => {
    const messages = formatAgentMessages(
      'Be precise.',
      [{ role: 'user', content: 'earlier' }],
      'now',
    );

    expect(messages[0]).toBeInstanceOf(SystemMessage);
    expect(messages[0]?.content).toBe('Be precise.');
    expect(messages[1]).toBeInstanceOf(HumanMessage);
    expect(messages[1]?.content).toBe('earlier');
    expect(messages[2]?.content).toBe('now');
  });

  it('omits the system message when there is no prompt', () => {
    const messages = formatAgentMessages(undefined, [], 'hello');

    expect(messages).toHaveLength(1);
    expect(messages[0]).toBeInstanceOf(HumanMessage);
  });
});

describe('toLangChainMessages', () => {
  it('maps a string content to the role message', () => {
    expect(toLangChainMessages({ role: 'assistant', content: 'hi' })[0]).toBeInstanceOf(AIMessage);
    expect(toLangChainMessages({ role: 'system', content: 'sys' })[0]).toBeInstanceOf(
      SystemMessage,
    );
  });

  it('lifts tool calls out of an assistant message', () => {
    const [message] = toLangChainMessages({
      role: 'assistant',
      content: [
        { type: ContentTypes.TEXT, text: 'let me check' },
        { type: ContentTypes.TOOL_CALL, id: 'c1', name: 'calculator', args: { input: '1+1' } },
      ],
    });

    expect(message).toBeInstanceOf(AIMessage);
    expect((message as AIMessage).tool_calls).toEqual([
      { id: 'c1', name: 'calculator', args: { input: '1+1' }, type: 'tool_call' },
    ]);
  });

  it('carries reasoning as an additional kwarg', () => {
    const [message] = toLangChainMessages({
      role: 'assistant',
      content: [
        { type: ContentTypes.THINK, think: 'working' },
        { type: ContentTypes.TEXT, text: 'done' },
      ],
    });

    expect((message as AIMessage).additional_kwargs.reasoning_content).toBe('working');
  });

  it('maps tool results to tool messages', () => {
    const [message] = toLangChainMessages({
      role: 'tool',
      content: [
        { type: ContentTypes.TOOL_RESULT, toolCallId: 'c1', name: 'calculator', content: '2' },
      ],
    });

    expect(message).toBeInstanceOf(ToolMessage);
    expect((message as ToolMessage).tool_call_id).toBe('c1');
    expect(message?.content).toBe('2');
  });

  it('keeps images as content blocks', () => {
    const [message] = toLangChainMessages({
      role: 'user',
      content: [
        { type: ContentTypes.TEXT, text: 'look' },
        { type: ContentTypes.IMAGE_URL, image_url: { url: 'https://example.com/a.png' } },
      ],
    });

    expect(message).toBeInstanceOf(HumanMessage);
    expect(message?.content).toEqual([
      { type: 'text', text: 'look' },
      { type: 'image_url', image_url: { url: 'https://example.com/a.png' } },
    ]);
  });
});
