import { describe, expect, it } from 'vitest';
import {
  AgentRuntime,
  PrimaryAgent,
  ToolRegistry,
  createChatState,
  createRuntimeContext,
  createSubAgentTool,
  createToolTransport,
  lastAssistantMessage,
  textFromMessage,
  type SubAgentRequest,
  type SubAgentTransport,
  type ToolCallRecord,
  type ToolDefinition,
  type ToolRunContext,
} from '../index';
import { createHost, createRecordingLLM } from './support';

describe('createSubAgentTool', () => {
  it('runs a subagent through the normal tool path with parent metadata', async () => {
    const requests: { request: SubAgentRequest; context: ToolRunContext }[] = [];
    const transport: SubAgentTransport = {
      execSubAgent: async (request, context) => {
        requests.push({ request, context });
        return { agentId: 'worker', content: `sub:${request.task}`, steps: 1 };
      },
    };
    const tool = createSubAgentTool(transport, {
      agentId: 'worker',
      name: 'delegate_work',
      description: 'Delegate work to the worker.',
    });
    const registry = new ToolRegistry();
    registry.register(tool);

    const { llm } = createRecordingLLM({
      script: [
        {
          toolCalls: [{ args: { task: 'summarize docs' }, id: 's1', name: 'delegate_work' }],
        },
        { text: 'Parent got the summary' },
      ],
    });
    const { host, published } = createHost({ llm, tools: createToolTransport(registry) });
    const runtime = new AgentRuntime(new PrimaryAgent({ tools: [tool] }), host);

    const result = await runtime.run(
      createChatState({
        input: 'Delegate this',
        origin: { agentId: 'root', agentName: 'Root', conversationId: 'conv-1', depth: 0 },
      }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.request).toEqual({
      task: 'summarize docs',
      agentId: 'worker',
      depth: 1,
      parent: {
        operationId: 'op-1',
        conversationId: 'conv-1',
        agentId: 'root',
        agentName: 'Root',
        toolCallId: 's1',
      },
    });
    expect(requests[0]?.context.operationId).toBe('op-1');
    expect(requests[0]?.context.state.origin.agentId).toBe('root');
    expect(result.state.toolCalls[0]).toMatchObject({
      name: 'delegate_work',
      output: 'sub:summarize docs',
      error: false,
    });
    expect(published.some((event) => event.type === 'tool_result')).toBe(true);
  });

  it('rejects nested subagents before calling the transport', async () => {
    const requests: SubAgentRequest[] = [];
    const nestedRecords: ToolCallRecord[] = [];
    const childLlm = createRecordingLLM({
      script: [
        {
          toolCalls: [{ args: { task: 'too deep' }, id: 'c1', name: 'spawn_agent' }],
        },
        { text: 'child recovered' },
      ],
    });
    let spawnTool: ToolDefinition | undefined;
    const transport: SubAgentTransport = {
      execSubAgent: async (request, context) => {
        requests.push(request);
        if (spawnTool === undefined) throw new Error('spawn tool was not initialized');
        const childRegistry = new ToolRegistry();
        childRegistry.register(spawnTool);
        const childRuntime = new AgentRuntime(
          new PrimaryAgent({ tools: [spawnTool] }),
          createHost({ llm: childLlm.llm, tools: createToolTransport(childRegistry) }).host,
        );
        const result = await childRuntime.run(
          createChatState({
            input: request.task,
            origin: { ...context.state.origin, depth: request.depth },
          }),
          createRuntimeContext(),
        );
        nestedRecords.push(...result.state.toolCalls);
        return {
          agentId: request.agentId ?? 'child',
          content: textFromMessage(lastAssistantMessage(result.state.messages)),
          steps: result.steps,
          toolCalls: result.state.toolCalls,
        };
      },
    };
    const tool = createSubAgentTool(transport);
    spawnTool = tool;

    const registry = new ToolRegistry();
    registry.register(tool);
    const parentLlm = createRecordingLLM({
      script: [
        {
          toolCalls: [{ args: { task: 'child work' }, id: 'p1', name: 'spawn_agent' }],
        },
        { text: 'parent final' },
      ],
    });
    const runtime = new AgentRuntime(
      new PrimaryAgent({ tools: [tool] }),
      createHost({ llm: parentLlm.llm, tools: createToolTransport(registry) }).host,
    );

    const result = await runtime.run(
      createChatState({ input: 'Run', origin: { agentId: 'root', depth: 0 } }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      task: 'child work',
      depth: 1,
      parent: { agentId: 'root', toolCallId: 'p1' },
    });
    expect(nestedRecords).toHaveLength(1);
    expect(nestedRecords[0]).toMatchObject({
      name: 'spawn_agent',
      error: true,
      output: 'Error: Nested sub-agents are not allowed (max depth 1)',
    });
    expect(childLlm.llm.requests).toHaveLength(2);
    expect(result.state.toolCalls[0]).toMatchObject({
      name: 'spawn_agent',
      output: 'child recovered',
      error: false,
    });
    expect(parentLlm.llm.requests).toHaveLength(2);
  });

  it('requires an agent choice when selectable agents are configured', async () => {
    const seen: SubAgentRequest[] = [];
    const transport: SubAgentTransport = {
      execSubAgent: async (request) => {
        seen.push(request);
        return { content: 'ok' };
      },
    };
    const selectable = createSubAgentTool(transport, {
      agents: [{ id: 'a', name: 'Agent A', description: 'Handles A' }, { id: 'b' }],
    });

    expect(selectable.parameters).toMatchObject({
      required: ['agent', 'task'],
      properties: {
        agent: { enum: ['a', 'b'] },
      },
    });

    const context = {
      call: { args: { task: 'do a' }, id: 'c1', name: 'spawn_agent' },
      context: {
        operationId: 'op-1',
        state: createChatState({ input: 'Hi', origin: { depth: 0 } }),
        stepContext: { step: 1, startedAt: Date.now() },
      },
    };
    await expect(selectable.execute({ task: 'do a' }, context)).rejects.toThrow(
      'Sub-agent id is required',
    );
    await expect(selectable.execute({ agent: 'missing', task: 'do a' }, context)).rejects.toThrow(
      'Unknown sub-agent "missing"',
    );
    expect(await selectable.execute({ agent: 'b', task: 'do b' }, context)).toBe('ok');
    expect(seen[0]?.agentId).toBe('b');
  });

  it('validates options and honours maxDepth', async () => {
    const transport: SubAgentTransport = {
      execSubAgent: async (request) => ({ content: `depth:${request.depth}` }),
    };

    expect(() => createSubAgentTool(transport, { agents: [{ id: 'a' }, { id: 'a' }] })).toThrow(
      'Sub-agent choices must have unique ids',
    );
    expect(() => createSubAgentTool(transport, { agents: [{ id: 'a' }], agentId: 'b' })).toThrow(
      'Unknown default sub-agent "b"',
    );

    const tool = createSubAgentTool(transport, { maxDepth: 2 });
    const context = {
      call: { args: { task: 'go' }, id: 'c1', name: 'spawn_agent' },
      context: {
        operationId: 'op-1',
        state: createChatState({ input: 'Hi', origin: { depth: 1 } }),
        stepContext: { step: 1, startedAt: Date.now() },
      },
    };
    expect(await tool.execute({ task: 'go' }, context)).toBe('depth:2');

    const tooDeep = {
      ...context,
      context: {
        ...context.context,
        state: createChatState({ input: 'Hi', origin: { depth: 2 } }),
      },
    };
    await expect(tool.execute({ task: 'go' }, tooDeep)).rejects.toThrow(
      'Nested sub-agents are not allowed (max depth 2)',
    );
  });
});
