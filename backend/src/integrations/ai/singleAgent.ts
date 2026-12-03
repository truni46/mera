import { AIMessage, HumanMessage, SystemMessage, type BaseMessage } from '@langchain/core/messages';
import { END, START, StateGraph, Annotation } from '@langchain/langgraph';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { logger } from '../../config/logger';

export interface AgentTurnInput {
  instructions?: string | null;
  history: { role: 'user' | 'assistant' | 'system'; content: string }[];
  input: string;
}

export interface AgentTurnOutput {
  content: string;
  steps: number;
}

const TurnState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (current, update) => current.concat(update),
    default: () => [],
  }),
  steps: Annotation<number>({
    reducer: (_current, update) => update,
    default: () => 0,
  }),
});

function toMessages(input: AgentTurnInput): BaseMessage[] {
  const messages: BaseMessage[] = [];
  if (input.instructions) messages.push(new SystemMessage(input.instructions));
  for (const turn of input.history) {
    if (turn.role === 'assistant') messages.push(new AIMessage(turn.content));
    else if (turn.role === 'system') messages.push(new SystemMessage(turn.content));
    else messages.push(new HumanMessage(turn.content));
  }
  messages.push(new HumanMessage(input.input));
  return messages;
}

/**
 * A single-agent turn: one model call over the instructions plus the
 * conversation so far. Multi-agent will arrive as subgraphs behind the same
 * `invoke`/`stream` surface, which is why this is a compiled graph rather than
 * a bare model call.
 */
export function buildSingleAgentGraph(model: BaseChatModel) {
  return new StateGraph(TurnState)
    .addNode('respond', async (state) => {
      const reply = await model.invoke(state.messages);
      return { messages: [reply], steps: state.steps + 1 };
    })
    .addEdge(START, 'respond')
    .addEdge('respond', END)
    .compile();
}

export async function runAgentTurn(
  model: BaseChatModel,
  input: AgentTurnInput,
): Promise<AgentTurnOutput> {
  const graph = buildSingleAgentGraph(model);
  const result = await graph.invoke({ messages: toMessages(input) });
  const last = result.messages.at(-1);
  logger.info({ steps: result.steps }, 'agent turn finished');

  return {
    content: typeof last?.text === 'string' ? last.text : '',
    steps: result.steps,
  };
}

/** Streams the model's tokens for a turn, for the SSE endpoint. */
export async function* streamAgentTurn(
  model: BaseChatModel,
  input: AgentTurnInput,
): AsyncGenerator<string> {
  const stream = await model.stream(toMessages(input));
  for await (const chunk of stream) {
    const text = typeof chunk.text === 'string' ? chunk.text : '';
    if (text) yield text;
  }
}
