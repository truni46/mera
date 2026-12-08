import { describe, expect, it } from 'vitest';
import { executeToolCalls, ToolRegistry, toOpenAITools, type ToolDefinition } from './tools';

const echo: ToolDefinition = {
  name: 'echo',
  description: 'Echo the value',
  parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
  execute: async (args) => `echo:${String(args.value)}`,
};

function registryWith(...tools: ToolDefinition[]): ToolRegistry {
  const registry = new ToolRegistry();
  for (const tool of tools) registry.register(tool);
  return registry;
}

describe('tool registry', () => {
  it('registers and resolves tools by name', () => {
    const registry = registryWith(echo);

    expect(registry.has('echo')).toBe(true);
    expect(registry.get('echo')).toBe(echo);
    expect(registry.list()).toEqual([echo]);
    expect(registry.resolve(['echo'])).toEqual([echo]);
  });

  it('rejects a duplicate name', () => {
    const registry = registryWith(echo);

    expect(() => registry.register(echo)).toThrow('Tool already registered: echo');
  });

  it('resolve ignores names the registry does not know', () => {
    const registry = registryWith(echo);

    expect(registry.resolve(['echo', 'missing'])).toEqual([echo]);
  });

  it('serializes tools to OpenAI function definitions', () => {
    expect(toOpenAITools([echo])).toEqual([
      {
        type: 'function',
        function: {
          name: 'echo',
          description: 'Echo the value',
          parameters: {
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
          },
        },
      },
    ]);
  });
});

describe('tool execution', () => {
  it('executes a call and returns a tool message', async () => {
    const messages = await executeToolCalls(
      [{ id: 'c1', name: 'echo', args: { value: 'hi' } }],
      registryWith(echo),
    );

    expect(messages).toHaveLength(1);
    expect(messages[0]?.content).toBe('echo:hi');
    expect(messages[0]?.tool_call_id).toBe('c1');
    expect(messages[0]?.status).toBeUndefined();
  });

  it('fails closed on a tool the agent was not granted', async () => {
    const messages = await executeToolCalls(
      [{ id: 'c1', name: 'nope', args: {} }],
      registryWith(echo),
    );

    expect(messages[0]?.status).toBe('error');
    expect(String(messages[0]?.content)).toContain('unknown tool "nope"');
  });

  it('turns a thrown error into an error tool message', async () => {
    const broken: ToolDefinition = {
      name: 'broken',
      description: 'Always fails',
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        throw new Error('boom');
      },
    };

    const messages = await executeToolCalls(
      [{ id: 'c1', name: 'broken', args: {} }],
      registryWith(broken),
    );

    expect(messages[0]?.status).toBe('error');
    expect(String(messages[0]?.content)).toContain('boom');
  });
});
