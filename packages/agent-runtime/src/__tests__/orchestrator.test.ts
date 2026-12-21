import { describe, expect, it } from 'vitest';
import {
  ORCHESTRATOR_DECIDE_TOOL,
  OrchestratorRuntime,
  createChatState,
  createRuntimeContext,
  createToolSupervisor,
  parseOrchestratorDecision,
  type LLMTransport,
  type OrchestratorAgentConfig,
  type OrchestratorInstruction,
  type OrchestratorSupervisor,
  type SupervisorDecisionInput,
} from '../index';
import { ScriptedLLM, createHost, createRecordingLLM, type ScriptedStep } from './support';

const echoTool = {
  name: 'echo',
  description: 'Echo a value',
  parameters: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
  },
};

function createRoutedLlm(scripts: Record<string, ScriptedStep[]>): {
  transport: LLMTransport;
  llms: Record<string, ScriptedLLM>;
} {
  const llms: Record<string, ScriptedLLM> = {};
  for (const [agentId, script] of Object.entries(scripts)) {
    llms[agentId] = new ScriptedLLM(script);
  }
  const transport: LLMTransport = {
    stream: (request, options) => {
      const system =
        request.messages[0]?.role === 'system' && typeof request.messages[0].content === 'string'
          ? request.messages[0].content
          : '';
      const agentId = Object.keys(llms).find((candidate) =>
        system.includes(`You are ${candidate}.`),
      );
      if (agentId === undefined) throw new Error(`Unrouted LLM request: ${system}`);
      const llm = llms[agentId];
      if (llm === undefined) throw new Error(`Missing LLM for agent "${agentId}"`);
      return llm.stream(request, options);
    },
  };
  return { transport, llms };
}

function scriptedDecisionSupervisor(decisions: readonly OrchestratorInstruction[]): {
  supervisor: OrchestratorSupervisor;
  inputs: SupervisorDecisionInput[];
} {
  const inputs: SupervisorDecisionInput[] = [];
  let index = 0;
  return {
    inputs,
    supervisor: {
      decide: (input) => {
        inputs.push(input);
        const decision = decisions[index];
        index += 1;
        if (decision === undefined) throw new Error('No scripted supervisor decision left');
        return decision;
      },
    },
  };
}

describe('OrchestratorRuntime', () => {
  it('runs speak, broadcast, async task and batch instructions with shared state', async () => {
    const researcher: OrchestratorAgentConfig = {
      id: 'researcher',
      name: 'Researcher',
      description: 'Finds facts',
      instructions: 'You are researcher.',
      tools: [echoTool],
      calculateCost: () => 0.5,
    };
    const writer: OrchestratorAgentConfig = {
      id: 'writer',
      name: 'Writer',
      description: 'Writes prose',
      instructions: 'You are writer.',
      calculateCost: () => 0.25,
    };
    const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };
    const { transport, llms } = createRoutedLlm({
      researcher: [
        { text: 'r1 facts', usage },
        { text: 'r2 compare', usage },
        { text: 'r3 followup', usage },
        { text: 'r4 task A', usage },
      ],
      writer: [
        { text: 'w1 draft', usage },
        { text: 'w2 task B', usage },
      ],
    });
    const { host, published } = createHost({ llm: transport });
    const { supervisor, inputs } = scriptedDecisionSupervisor([
      { type: 'call_agent', agentId: 'researcher', instruction: 'Find facts' },
      {
        type: 'parallel_call_agents',
        agentIds: ['researcher', 'writer'],
        instruction: 'Compare notes',
        disableTools: true,
      },
      {
        type: 'exec_async_task',
        agentId: 'researcher',
        instruction: 'Follow up',
        timeout: 1000,
        title: 'Follow-up',
      },
      {
        type: 'batch_exec_async_tasks',
        tasks: [
          { agentId: 'researcher', instruction: 'Task A' },
          { agentId: 'writer', instruction: 'Task B', title: 'B' },
        ],
      },
      { type: 'finish', reason: 'supervisor_finished', content: 'Final synthesis' },
    ]);
    const runtime = new OrchestratorRuntime({
      host,
      agents: [researcher, writer],
      supervisor,
      maxRounds: 10,
      maxStepsPerCall: 4,
    });

    const result = await runtime.run(
      createChatState({ input: 'Research and write' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(result.rounds).toBe(5);
    expect(result.steps).toBe(12);
    expect(result.state.status).toBe('done');
    expect(result.state.stepCount).toBe(12);
    expect(result.state.usage).toEqual({
      cachedInputTokens: 0,
      inputTokens: 6,
      outputTokens: 6,
      reasoningTokens: 0,
      requests: 6,
      totalTokens: 12,
    });
    expect(result.state.cost).toBeCloseTo(2.5);
    expect(result.state.toolCalls).toEqual([]);
    expect(
      result.state.messages
        .filter((message) => message.role === 'assistant')
        .map((message) => [
          message.name,
          typeof message.content === 'string' ? message.content : '',
        ]),
    ).toEqual([
      ['Researcher', 'r1 facts'],
      ['Researcher', 'r2 compare'],
      ['Writer', 'w1 draft'],
      ['Researcher', 'r3 followup'],
      ['Researcher', 'r4 task A'],
      ['Writer', 'w2 task B'],
    ]);

    expect(inputs.map((input) => input.round)).toEqual([0, 1, 2, 3, 4]);
    expect(inputs[0]?.previous).toBeUndefined();
    expect(inputs[1]?.previous).toEqual({
      type: 'agent_spoke',
      agentId: 'researcher',
      content: 'r1 facts',
      success: true,
    });
    expect(inputs[2]?.previous).toEqual({
      type: 'agents_broadcasted',
      results: [
        { agentId: 'researcher', content: 'r2 compare', success: true },
        { agentId: 'writer', content: 'w1 draft', success: true },
      ],
    });
    expect(inputs[3]?.previous).toEqual({
      type: 'task_completed',
      agentId: 'researcher',
      content: 'r3 followup',
      success: true,
    });
    expect(inputs[4]?.previous).toEqual({
      type: 'tasks_completed',
      results: [
        { agentId: 'researcher', content: 'r4 task A', success: true },
        { agentId: 'writer', content: 'w2 task B', success: true },
      ],
    });

    const researcherRequests = llms.researcher?.requests ?? [];
    expect(researcherRequests).toHaveLength(4);
    expect(researcherRequests[0]?.messages[0]).toEqual({
      role: 'system',
      content: expect.stringContaining('You are researcher.'),
    });
    expect(researcherRequests[0]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'Find facts',
    });
    expect(researcherRequests[0]?.tools?.map((tool) => tool.name)).toEqual(['echo']);
    expect(researcherRequests[1]?.tools).toBeUndefined();
    expect(researcherRequests[1]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'Compare notes',
    });
    expect(researcherRequests[1]?.messages).toContainEqual({
      role: 'assistant',
      content: 'r1 facts',
      name: 'Researcher',
    });
    expect(researcherRequests[3]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'Task A',
    });
    expect(llms.writer?.requests ?? []).toHaveLength(2);

    const calls = published.filter((event) => event.type === 'agent_call');
    expect(calls).toEqual([
      {
        type: 'agent_call',
        agentId: 'researcher',
        instruction: 'Find facts',
      },
      {
        type: 'agent_call',
        agentId: 'researcher',
        parallel: true,
        instruction: 'Compare notes',
      },
      {
        type: 'agent_call',
        agentId: 'writer',
        parallel: true,
        instruction: 'Compare notes',
      },
      {
        type: 'agent_call',
        agentId: 'researcher',
        instruction: 'Follow up',
        async: true,
        title: 'Follow-up',
      },
      {
        type: 'agent_call',
        agentId: 'researcher',
        instruction: 'Task A',
        async: true,
      },
      {
        type: 'agent_call',
        agentId: 'writer',
        instruction: 'Task B',
        async: true,
        title: 'B',
      },
    ]);
    const results = published.filter((event) => event.type === 'agent_result');
    expect(results).toEqual([
      {
        type: 'agent_result',
        agentId: 'researcher',
        content: 'r1 facts',
      },
      {
        type: 'agent_result',
        agentId: 'researcher',
        content: 'r2 compare',
      },
      {
        type: 'agent_result',
        agentId: 'writer',
        content: 'w1 draft',
      },
      {
        type: 'agent_result',
        agentId: 'researcher',
        content: 'r3 followup',
        async: true,
      },
      {
        type: 'agent_result',
        agentId: 'researcher',
        content: 'r4 task A',
        async: true,
      },
      {
        type: 'agent_result',
        agentId: 'writer',
        content: 'w2 task B',
        async: true,
      },
    ]);
    const publishedDone = published.filter((event) => event.type === 'done');
    expect(publishedDone).toHaveLength(1);
    expect(publishedDone[0]).toMatchObject({
      content: 'Final synthesis',
      reason: 'supervisor_finished',
      steps: 12,
    });
    expect(result.events.filter((event) => event.type === 'done')).toEqual(publishedDone);
  });

  it('delegates and finishes with the delegated agent answer', async () => {
    const writer: OrchestratorAgentConfig = {
      id: 'writer',
      instructions: 'You are writer.',
    };
    const { transport, llms } = createRoutedLlm({
      writer: [{ text: 'Delegated answer' }],
    });
    const { host, published } = createHost({ llm: transport });
    const { supervisor, inputs } = scriptedDecisionSupervisor([
      { type: 'delegate', agentId: 'writer', reason: 'best writer' },
    ]);
    const runtime = new OrchestratorRuntime({
      host,
      agents: [writer],
      supervisor,
      maxRounds: 3,
    });

    const result = await runtime.run(
      createChatState({ input: 'Write it' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(result.rounds).toBe(1);
    expect(result.steps).toBe(2);
    expect(result.state.status).toBe('done');
    expect(inputs).toHaveLength(1);
    expect(llms.writer?.requests ?? []).toHaveLength(1);
    const done = result.events.filter((event) => event.type === 'done');
    expect(done).toEqual([
      expect.objectContaining({
        content: 'Delegated answer',
        reason: 'delegated_to_writer',
        steps: 2,
      }),
    ]);
    expect(published.filter((event) => event.type === 'done')).toEqual(done);
  });

  it('stops with max_rounds after the configured number of decisions', async () => {
    const worker: OrchestratorAgentConfig = {
      id: 'worker',
      instructions: 'You are worker.',
    };
    const { transport, llms } = createRoutedLlm({
      worker: [{ text: 'worker reply' }],
    });
    const { host, published } = createHost({ llm: transport });
    const { supervisor, inputs } = scriptedDecisionSupervisor([
      { type: 'call_agent', agentId: 'worker' },
      { type: 'call_agent', agentId: 'worker' },
    ]);
    const runtime = new OrchestratorRuntime({
      host,
      agents: [worker],
      supervisor,
      maxRounds: 2,
      maxStepsPerCall: 2,
    });

    const result = await runtime.run(createChatState({ input: 'Go' }), createRuntimeContext());

    expect(result.stopReason).toBe('max_rounds');
    expect(result.rounds).toBe(2);
    expect(result.state.status).toBe('done');
    expect(inputs).toHaveLength(2);
    expect(llms.worker?.requests ?? []).toHaveLength(2);
    const done = published.filter((event) => event.type === 'done');
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ content: 'worker reply', reason: 'max_rounds' });
  });

  it('records worker failure metadata and lets the supervisor continue', async () => {
    const worker: OrchestratorAgentConfig = {
      id: 'worker',
      instructions: 'You are worker.',
    };
    const { transport } = createRoutedLlm({
      worker: [new Error('worker down')],
    });
    const { host, published } = createHost({ llm: transport });
    const { supervisor, inputs } = scriptedDecisionSupervisor([
      { type: 'call_agent', agentId: 'worker', instruction: 'Try' },
      { type: 'finish', reason: 'supervisor_finished', content: 'Recovered' },
    ]);
    const runtime = new OrchestratorRuntime({
      host,
      agents: [worker],
      supervisor,
      maxRounds: 3,
    });

    const result = await runtime.run(createChatState({ input: 'Go' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(result.state.status).toBe('done');
    expect(inputs[1]?.previous).toEqual({
      type: 'agent_spoke',
      agentId: 'worker',
      content: '',
      success: false,
      error: 'worker down',
    });
    expect(published.filter((event) => event.type === 'agent_result')).toEqual([
      {
        type: 'agent_result',
        agentId: 'worker',
        content: '',
        error: 'worker down',
      },
    ]);
    expect(published.filter((event) => event.type === 'done')).toEqual([
      expect.objectContaining({ content: 'Recovered', reason: 'supervisor_finished' }),
    ]);
  });

  it('runs the default LLM-backed supervisor through orchestrator_decide', async () => {
    const researcher: OrchestratorAgentConfig = {
      id: 'researcher',
      name: 'Researcher',
      description: 'Finds facts',
      instructions: 'You are researcher.',
    };
    const writer: OrchestratorAgentConfig = {
      id: 'writer',
      name: 'Writer',
      description: 'Writes prose',
      instructions: 'You are writer.',
    };
    const { llm: workerLlm } = createRecordingLLM({
      script: [{ text: 'Fact found' }],
    });
    const { llm: supervisorLlm } = createRecordingLLM({
      script: [
        {
          toolCalls: [
            {
              id: 'd1',
              name: ORCHESTRATOR_DECIDE_TOOL,
              args: { decision: 'speak', agentId: 'researcher', instruction: 'Find the fact' },
            },
          ],
        },
        {
          toolCalls: [
            {
              id: 'd2',
              name: ORCHESTRATOR_DECIDE_TOOL,
              args: { decision: 'finish', reason: 'supervisor_finished', content: 'Done' },
            },
          ],
        },
      ],
    });
    const { host, published } = createHost({ llm: workerLlm });
    const supervisorHost = createHost({ llm: supervisorLlm }).host;
    const supervisor = createToolSupervisor({
      host: supervisorHost,
      agents: [researcher, writer],
      instructions: 'Coordinate the group.',
      modelConfig: { model: 'sup-model', provider: 'test' },
    });
    const runtime = new OrchestratorRuntime({
      host,
      agents: [researcher, writer],
      supervisor,
      maxRounds: 5,
    });

    const result = await runtime.run(
      createChatState({ input: 'Question' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(result.rounds).toBe(2);
    expect(result.steps).toBe(2);
    expect(result.state.status).toBe('done');
    expect(workerLlm.requests).toHaveLength(1);
    expect(workerLlm.requests[0]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'Find the fact',
    });
    expect(workerLlm.requests[0]?.messages[0]).toEqual({
      role: 'system',
      content: expect.stringContaining('You are researcher.'),
    });

    expect(supervisorLlm.requests).toHaveLength(2);
    const first = supervisorLlm.requests[0];
    expect(first?.model).toBe('sup-model');
    expect(first?.provider).toBe('test');
    expect(first?.tools?.map((tool) => tool.name)).toEqual([ORCHESTRATOR_DECIDE_TOOL]);
    expect(first?.messages[0]).toEqual({
      role: 'system',
      content: expect.stringContaining('Coordinate the group.'),
    });
    expect(first?.messages[0]).toEqual({
      role: 'system',
      content: expect.stringContaining('Researcher (researcher)'),
    });
    expect(first?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'The orchestration has started. Choose the first action.',
    });
    const second = supervisorLlm.requests[1];
    expect(second?.messages).toContainEqual({
      role: 'assistant',
      content: 'Fact found',
      name: 'Researcher',
    });
    expect(second?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'Previous result: agent "researcher" spoke (success). Choose the next action.',
    });

    const done = published.filter((event) => event.type === 'done');
    expect(done).toEqual([
      expect.objectContaining({ content: 'Done', reason: 'supervisor_finished' }),
    ]);
    expect(workerLlm.requests[0]?.tools).toBeUndefined();
  });
});

describe('parseOrchestratorDecision', () => {
  const agents = [{ id: 'a' }, { id: 'b' }];

  it('maps every supervisor decision to an orchestrator instruction', () => {
    expect(
      parseOrchestratorDecision({ decision: 'speak', agentId: 'a', instruction: 'Say hi' }, agents),
    ).toEqual({ type: 'call_agent', agentId: 'a', instruction: 'Say hi' });
    expect(
      parseOrchestratorDecision(
        {
          decision: 'broadcast',
          agentIds: ['a', 'b'],
          instruction: 'Compare',
          disableTools: true,
        },
        agents,
      ),
    ).toEqual({
      type: 'parallel_call_agents',
      agentIds: ['a', 'b'],
      instruction: 'Compare',
      disableTools: true,
    });
    expect(
      parseOrchestratorDecision({ decision: 'delegate', agentId: 'b', reason: 'Best' }, agents),
    ).toEqual({ type: 'delegate', agentId: 'b', reason: 'Best' });
    expect(
      parseOrchestratorDecision(
        {
          decision: 'execute_task',
          agentId: 'a',
          instruction: 'Do it',
          timeout: 50,
          title: 'Task',
        },
        agents,
      ),
    ).toEqual({
      type: 'exec_async_task',
      agentId: 'a',
      instruction: 'Do it',
      timeout: 50,
      title: 'Task',
    });
    expect(
      parseOrchestratorDecision(
        {
          decision: 'execute_tasks',
          tasks: [
            { agentId: 'a', instruction: 'One' },
            { agentId: 'b', instruction: 'Two', timeout: 10, title: 'T2' },
          ],
        },
        agents,
      ),
    ).toEqual({
      type: 'batch_exec_async_tasks',
      tasks: [
        { agentId: 'a', instruction: 'One' },
        { agentId: 'b', instruction: 'Two', timeout: 10, title: 'T2' },
      ],
    });
    expect(parseOrchestratorDecision({ decision: 'finish' }, agents)).toEqual({
      type: 'finish',
      reason: 'supervisor_finished',
    });
    expect(
      parseOrchestratorDecision({ decision: 'finish', reason: 'done', content: 'All set' }, agents),
    ).toEqual({ type: 'finish', reason: 'done', content: 'All set' });
  });

  it('rejects malformed decisions', () => {
    expect(() => parseOrchestratorDecision({ decision: 'unknown' }, agents)).toThrow(
      'Unknown orchestrator decision "unknown"',
    );
    expect(() => parseOrchestratorDecision({ decision: 'speak', agentId: 'x' }, agents)).toThrow(
      'Unknown orchestrator agent "x"',
    );
    expect(() =>
      parseOrchestratorDecision({ decision: 'broadcast', agentIds: [] }, agents),
    ).toThrow('broadcast requires non-empty "agentIds"');
    expect(() =>
      parseOrchestratorDecision({ decision: 'execute_tasks', tasks: [] }, agents),
    ).toThrow('execute_tasks requires non-empty "tasks"');
  });
});
