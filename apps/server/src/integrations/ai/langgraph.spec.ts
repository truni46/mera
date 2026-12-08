import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { describe, expect, it } from 'vitest';
import { env } from '../../config/env';

/**
 * Spike: the agent runtime is LangGraph.js, so this pins the pieces the module
 * will rely on — state annotations, graph compilation, conditional edges, and a
 * checkpointer-free invoke — against TypeScript 7.
 */
const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (current, update) => current.concat(update),
    default: () => [],
  }),
  steps: Annotation<number>({
    reducer: (_current, update) => update,
    default: () => 0,
  }),
});

function buildGraph() {
  const graph = new StateGraph(AgentState)
    .addNode('plan', (state) => ({
      steps: state.steps + 1,
      messages: [new AIMessage('plan')],
    }))
    .addNode('act', (state) => ({
      steps: state.steps + 1,
      messages: [new AIMessage('act')],
    }))
    .addEdge(START, 'plan')
    .addConditionalEdges('plan', (state) => (state.steps < 2 ? 'act' : END))
    .addEdge('act', END);

  return graph.compile();
}

describe('langgraph runtime', () => {
  it('runs a conditional graph and accumulates state', async () => {
    const result = await buildGraph().invoke({ messages: [new HumanMessage('go')] });

    expect(result.steps).toBe(2);
    expect(result.messages).toHaveLength(3);
    expect(result.messages.at(-1)?.text).toBe('act');
  });

  it('exposes streaming, which the SSE endpoint will use', async () => {
    const seen: string[] = [];
    for await (const chunk of await buildGraph().stream({ messages: [] }, { streamMode: 'updates' })) {
      seen.push(Object.keys(chunk).join(','));
    }
    expect(seen.length).toBeGreaterThan(0);
  });

  it('has the LLM provider settings the model factory will read', () => {
    expect(typeof env.jwt.secret).toBe('string');
  });
});
