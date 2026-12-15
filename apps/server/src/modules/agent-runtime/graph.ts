import {
  AIMessage,
  type AIMessageChunk,
  type BaseMessage,
  ToolMessage,
} from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { Annotation, END, getWriter, START, StateGraph } from '@langchain/langgraph';
import { logger } from '@mera/config';
import { context as otelContext, startAgentSpan, type ToolSpanContext } from '@mera/observability';
import { defaultToolRegistry } from './builtins';
import { formatAgentMessages } from './messages';
import { buildSystemPrompt } from './prompt';
import {
  createLangChainTelemetryHandler,
  type AgentTelemetryContext,
  type LangChainTelemetryHandler,
} from './telemetry';
import {
  contentToString,
  executeToolCalls,
  toolCallId,
  toOpenAITools,
  type ToolDefinition,
  type ToolRegistry,
} from './tools';
import type { AgentEvent, AgentMessage, ToolCallRecord } from './types';

/** Super-steps a single agent may take before LangGraph stops the run. */
const DEFAULT_RECURSION_LIMIT = 25;

export interface AgentRuntimeConfig {
  instructions?: string | null;
  /** Names of the tools the agent may call; resolved against the registry. */
  tools?: string[];
  recursionLimit?: number;
  registry?: ToolRegistry;
  /** Retrieved knowledge rendered into the system prompt (built by `@mera/context`). */
  knowledgeContext?: string;
  /** Recalled user memories rendered into the system prompt (built by `@mera/context`). */
  memoryContext?: string;
}

export interface AgentRunRequest {
  input: string;
  history?: AgentMessage[];
}

export interface AgentRunResult {
  content: string;
  steps: number;
  toolCalls: ToolCallRecord[];
}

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

function hasToolCalls(message: BaseMessage | undefined): boolean {
  return message instanceof AIMessage && (message.tool_calls?.length ?? 0) > 0;
}

function messageText(message: BaseMessage | undefined): string {
  return typeof message?.text === 'string' ? message.text : '';
}

function reasoningText(chunk: AIMessageChunk): string {
  const reasoning = chunk.additional_kwargs?.reasoning_content;
  return typeof reasoning === 'string' ? reasoning : '';
}

/**
 * The single-agent ReAct loop as a compiled graph: call the model, execute any
 * tool calls it requested, then call the model again until it answers without
 * tools. Nodes report progress through the graph's custom stream, so the same
 * graph serves both the buffered `run` and the streaming `stream` surfaces.
 * Multi-agent will arrive as subgraphs behind the same node shape.
 */
function buildAgentGraph(
  model: BaseChatModel,
  tools: ToolDefinition[],
  registry: ToolRegistry,
  handler: LangChainTelemetryHandler,
  toolContext: ToolSpanContext,
) {
  const bound =
    tools.length > 0 && typeof model.bindTools === 'function'
      ? model.bindTools(toOpenAITools(tools))
      : model;

  return new StateGraph(AgentState)
    .addNode('agent', async (state, config) => {
      const write = getWriter(config);
      const chunks: AIMessageChunk[] = [];

      const stream = await bound.stream(state.messages, { callbacks: [handler] });
      for await (const chunk of stream) {
        chunks.push(chunk);
        const text = messageText(chunk);
        if (text !== '') write?.({ type: 'text', text });
        const reasoning = reasoningText(chunk);
        if (reasoning !== '') write?.({ type: 'reasoning', text: reasoning });
      }

      const reply =
        chunks.length === 0
          ? new AIMessage('')
          : chunks.reduce((accumulated, chunk) => accumulated.concat(chunk));
      const steps = state.steps + 1;
      write?.({ type: 'step', steps });
      return { messages: [reply], steps };
    })
    .addNode('tools', async (state, config) => {
      const write = getWriter(config);
      const last = state.messages.at(-1);
      const calls = last instanceof AIMessage ? (last.tool_calls ?? []) : [];
      const records: ToolCallRecord[] = calls.map((call, index) => ({
        id: toolCallId(call, index),
        name: call.name,
        args: call.args ?? {},
        output: '',
        error: false,
      }));

      for (const record of records) write?.({ type: 'tool_call', call: { ...record } });

      const messages = await executeToolCalls(calls, registry, toolContext);
      messages.forEach((message, index) => {
        const record = records[index];
        if (record === undefined) return;
        record.output = contentToString(message.content);
        record.error = message.status === 'error';
        write?.({ type: 'tool_result', call: { ...record } });
      });

      return { messages };
    })
    .addEdge(START, 'agent')
    .addConditionalEdges(
      'agent',
      (state) => (hasToolCalls(state.messages.at(-1)) ? 'tools' : END),
      ['tools', END],
    )
    .addEdge('tools', 'agent')
    .compile();
}

function collectToolCalls(messages: BaseMessage[]): ToolCallRecord[] {
  const records = new Map<string, ToolCallRecord>();
  const order: string[] = [];

  for (const message of messages) {
    if (message instanceof AIMessage) {
      for (const call of message.tool_calls ?? []) {
        const id = call.id ?? `${call.name}_${order.length}`;
        if (!records.has(id)) {
          records.set(id, { id, name: call.name, args: call.args ?? {}, output: '', error: false });
          order.push(id);
        }
      }
    } else if (message instanceof ToolMessage) {
      const record = records.get(message.tool_call_id);
      if (record !== undefined) {
        record.output = contentToString(message.content);
        record.error = message.status === 'error';
      }
    }
  }

  return order.map((id) => records.get(id) as ToolCallRecord);
}

/** Resolves the granted tools and the graph for a run. */
function prepare(
  model: BaseChatModel,
  config: AgentRuntimeConfig,
  request: AgentRunRequest,
  handler: LangChainTelemetryHandler,
  toolContext: ToolSpanContext,
) {
  const registry = config.registry ?? defaultToolRegistry;
  const tools = registry.resolve(config.tools ?? []);
  const graph = buildAgentGraph(model, tools, registry, handler, toolContext);
  const messages = formatAgentMessages(
    buildSystemPrompt(config.instructions, tools, config.knowledgeContext, config.memoryContext),
    request.history ?? [],
    request.input,
  );
  return { graph, tools, messages };
}

export async function runAgent(
  model: BaseChatModel,
  config: AgentRuntimeConfig,
  request: AgentRunRequest,
  telemetry?: AgentTelemetryContext,
): Promise<AgentRunResult> {
  const agentSpan = startAgentSpan({
    agentId: telemetry?.agentId,
    conversationId: telemetry?.conversationId,
    model: telemetry?.model,
    provider: telemetry?.provider,
  });
  const handler = createLangChainTelemetryHandler({
    ...telemetry,
    parentContext: agentSpan.context,
    stream: true,
  });
  const prepared = prepare(model, config, request, handler, {
    agentId: telemetry?.agentId,
    conversationId: telemetry?.conversationId,
    parentContext: agentSpan.context,
  });

  try {
    const result = await otelContext.with(agentSpan.context, () =>
      prepared.graph.invoke(
        { messages: prepared.messages },
        { recursionLimit: config.recursionLimit ?? DEFAULT_RECURSION_LIMIT },
      ),
    );

    const last = [...result.messages].reverse().find((message) => message instanceof AIMessage);
    const toolCalls = collectToolCalls(result.messages);
    agentSpan.setSteps(result.steps);
    agentSpan.end({ steps: result.steps, toolCalls: toolCalls.length });
    logger.info(
      { steps: result.steps, tools: prepared.tools.map((tool) => tool.name) },
      'agent turn finished',
    );

    return {
      content: messageText(last),
      steps: result.steps,
      toolCalls,
    };
  } catch (error) {
    agentSpan.fail(error);
    throw error;
  }
}

/**
 * Streams a turn as typed events. Text, reasoning, tool calls and step counts
 * are written by the graph nodes to its custom stream, so the events describe
 * the run as it happens rather than a final state.
 */
export async function* streamAgent(
  model: BaseChatModel,
  config: AgentRuntimeConfig,
  request: AgentRunRequest,
  telemetry?: AgentTelemetryContext,
): AsyncGenerator<AgentEvent> {
  const agentSpan = startAgentSpan({
    agentId: telemetry?.agentId,
    conversationId: telemetry?.conversationId,
    model: telemetry?.model,
    provider: telemetry?.provider,
  });
  const handler = createLangChainTelemetryHandler({
    ...telemetry,
    parentContext: agentSpan.context,
    stream: true,
  });
  const prepared = prepare(model, config, request, handler, {
    agentId: telemetry?.agentId,
    conversationId: telemetry?.conversationId,
    parentContext: agentSpan.context,
  });

  let content = '';
  let steps = 0;
  const records = new Map<string, ToolCallRecord>();
  const order: string[] = [];
  let settled = false;

  try {
    const stream = await prepared.graph.stream(
      { messages: prepared.messages },
      {
        streamMode: 'custom',
        recursionLimit: config.recursionLimit ?? DEFAULT_RECURSION_LIMIT,
      },
    );

    for await (const payload of stream) {
      const event = payload as AgentEvent;

      if (event.type === 'text') content += event.text;
      else if (event.type === 'step') steps = event.steps;
      else if (event.type === 'tool_call') {
        records.set(event.call.id, event.call);
        order.push(event.call.id);
      } else if (event.type === 'tool_result') {
        const record = records.get(event.call.id);
        if (record !== undefined) {
          record.output = event.call.output;
          record.error = event.call.error;
        }
      }

      yield event;
    }

    const toolCalls = order.map((id) => records.get(id) as ToolCallRecord);
    agentSpan.setSteps(steps);
    agentSpan.end({ steps, toolCalls: toolCalls.length });
    settled = true;
    logger.info({ steps }, 'agent turn streamed');
    yield {
      type: 'done',
      content,
      steps,
      toolCalls,
    };
  } catch (error) {
    settled = true;
    agentSpan.fail(error);
    throw error;
  } finally {
    if (!settled) agentSpan.fail(new Error('agent stream aborted'));
  }
}
