import { randomUUID } from 'node:crypto';
import {
  AgentRuntime,
  PrimaryAgent,
  createChatState,
  createRuntimeContext,
  lastAssistantMessage,
  textFromMessage,
} from '@mera/agent-runtime';
import type {
  AgentEvent,
  AgentLoopResult,
  AgentMessage,
  AgentModelConfig,
  AgentRuntimeHost,
  KnowledgeSource,
  ReasoningEffort,
  StreamTransport,
  TokenUsage,
  ToolCallRecord,
  ToolRegistry,
} from '@mera/agent-runtime';
import { logger } from '@mera/config';
import type { Database } from '@mera/db';
import { context as otelContext, startAgentSpan } from '@mera/observability';
import { modelRuntimeFor } from '../../services/aiProvider';
import { createModelRuntimeLlmTransport } from './llm';
import { estimateCostUsd } from './telemetry';
import { createServerToolTransport, defaultServerToolRegistry } from './tools';

const DEFAULT_RECURSION_LIMIT = 25;

/** Runtime event plus the optional citations attached to the final `done` frame. */
export type ServerAgentEvent = AgentEvent & { sources?: KnowledgeSource[] };

export interface ServerAgentOptions {
  db: Database;
  userId: string;
  provider: string;
  model: string;
  modelParameters?: Record<string, unknown> | null;
  instructions?: string | null;
  knowledgeContext?: string;
  memoryContext?: string;
  agentId?: string;
  conversationId?: string;
  registry?: ToolRegistry;
  /** Names of the tools granted from the registry; defaults to none. */
  tools?: readonly string[];
  recursionLimit?: number;
}

export interface ServerAgentRequest {
  input: string;
  history?: AgentMessage[];
}

export interface ServerAgentResult {
  content: string;
  steps: number;
  toolCalls: ToolCallRecord[];
}

interface PreparedAgentTurn {
  runtime: AgentRuntime;
  state: ReturnType<typeof createChatState>;
  agentSpan: ReturnType<typeof startAgentSpan>;
  tools: readonly { name: string }[];
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') list.push(item);
  }
  return list;
}

function toReasoningEffort(value: unknown): ReasoningEffort | undefined {
  return value === 'minimal' || value === 'low' || value === 'medium' || value === 'high'
    ? value
    : undefined;
}

function toModelConfig(options: ServerAgentOptions): AgentModelConfig {
  const parameters = options.modelParameters ?? {};
  const config: AgentModelConfig = { model: options.model, provider: options.provider };
  if (typeof parameters.temperature === 'number') config.temperature = parameters.temperature;
  if (typeof parameters.maxTokens === 'number') config.maxTokens = parameters.maxTokens;
  if (typeof parameters.topP === 'number') config.topP = parameters.topP;
  if (typeof parameters.thinkingBudget === 'number') {
    config.thinkingBudget = parameters.thinkingBudget;
  }
  const reasoningEffort = toReasoningEffort(parameters.reasoningEffort);
  if (reasoningEffort !== undefined) config.reasoningEffort = reasoningEffort;
  const stop = stringList(parameters.stop);
  if (stop !== undefined && stop.length > 0) config.stop = stop;
  return config;
}

async function prepareAgentTurn(
  options: ServerAgentOptions,
  request: ServerAgentRequest,
  stream?: StreamTransport,
): Promise<PreparedAgentTurn> {
  const modelRuntime = await modelRuntimeFor(options.db, options.userId, options.provider);
  const registry = options.registry ?? defaultServerToolRegistry;
  const granted = registry.resolve(options.tools ?? []);
  const modelConfig = toModelConfig(options);
  const agentSpan = startAgentSpan({
    ...(options.agentId === undefined ? {} : { agentId: options.agentId }),
    ...(options.conversationId === undefined ? {} : { conversationId: options.conversationId }),
    model: options.model,
    provider: options.provider,
  });
  const agent = new PrimaryAgent({
    tools: granted,
    modelConfig,
    calculateCost: (usage: TokenUsage, config?: AgentModelConfig) =>
      estimateCostUsd(
        config?.provider ?? options.provider,
        config?.model ?? options.model,
        usage,
      ),
  });
  const host: AgentRuntimeHost = {
    operation: {
      operationId: randomUUID(),
      ...(options.conversationId === undefined ? {} : { conversationId: options.conversationId }),
    },
    transports: {
      llm: createModelRuntimeLlmTransport({
        runtime: modelRuntime,
        model: options.model,
        provider: options.provider,
        ...(options.agentId === undefined ? {} : { agentId: options.agentId }),
        ...(options.conversationId === undefined ? {} : { conversationId: options.conversationId }),
        parentContext: agentSpan.context,
      }),
      tools: createServerToolTransport(registry, {
        ...(options.agentId === undefined ? {} : { agentId: options.agentId }),
        ...(options.conversationId === undefined ? {} : { conversationId: options.conversationId }),
        parentContext: agentSpan.context,
      }),
      ...(stream === undefined ? {} : { stream }),
    },
  };
  const state = createChatState({
    input: request.input,
    history: request.history ?? [],
    instructions: options.instructions ?? null,
    tools: granted,
    ...(options.knowledgeContext === undefined ? {} : { knowledgeContext: options.knowledgeContext }),
    ...(options.memoryContext === undefined ? {} : { memoryContext: options.memoryContext }),
    origin: {
      ...(options.agentId === undefined ? {} : { agentId: options.agentId }),
      ...(options.conversationId === undefined ? {} : { conversationId: options.conversationId }),
    },
  });
  const runtime = new AgentRuntime(agent, host, {
    maxSteps: options.recursionLimit ?? DEFAULT_RECURSION_LIMIT,
  });
  return { runtime, state, agentSpan, tools: granted };
}

function loopError(result: AgentLoopResult): Error {
  return result.error instanceof Error ? result.error : new Error('Agent run failed');
}

interface EventQueue {
  publish(event: AgentEvent): void;
  close(error?: unknown): void;
  drain(): AsyncGenerator<AgentEvent>;
}

function createEventQueue(): EventQueue {
  const buffer: AgentEvent[] = [];
  let waiter: (() => void) | undefined;
  let closed = false;
  let hasFailure = false;
  let failure: unknown;

  const wake = (): void => {
    const resolve = waiter;
    waiter = undefined;
    resolve?.();
  };

  return {
    publish(event: AgentEvent): void {
      buffer.push(event);
      wake();
    },
    close(error?: unknown): void {
      closed = true;
      if (error !== undefined) {
        hasFailure = true;
        failure = error;
      }
      wake();
    },
    async *drain(): AsyncGenerator<AgentEvent> {
      for (;;) {
        while (buffer.length > 0) {
          const event = buffer.shift();
          if (event !== undefined) yield event;
        }
        if (closed) {
          if (hasFailure) throw failure;
          return;
        }
        await new Promise<void>((resolve) => {
          waiter = resolve;
        });
      }
    },
  };
}

export async function runAgent(
  options: ServerAgentOptions,
  request: ServerAgentRequest,
): Promise<ServerAgentResult> {
  const prepared = await prepareAgentTurn(options, request);
  try {
    const result = await otelContext.with(prepared.agentSpan.context, () =>
      prepared.runtime.run(prepared.state, createRuntimeContext()),
    );
    if (result.stopReason === 'error') throw loopError(result);

    const toolCalls = result.state.toolCalls;
    prepared.agentSpan.setSteps(result.steps);
    prepared.agentSpan.end({ steps: result.steps, toolCalls: toolCalls.length });
    logger.info(
      { steps: result.steps, tools: prepared.tools.map((tool) => tool.name) },
      'agent turn finished',
    );
    return {
      content: textFromMessage(lastAssistantMessage(result.state.messages)),
      steps: result.steps,
      toolCalls,
    };
  } catch (error) {
    prepared.agentSpan.fail(error);
    throw error;
  }
}

export async function* streamAgent(
  options: ServerAgentOptions,
  request: ServerAgentRequest,
): AsyncGenerator<ServerAgentEvent> {
  const queue = createEventQueue();
  const prepared = await prepareAgentTurn(options, request, {
    publish: (event) => queue.publish(event),
  });
  let hasFailure = false;
  let failure: unknown;

  const execute = async (): Promise<void> => {
    try {
      const result = await otelContext.with(prepared.agentSpan.context, () =>
        prepared.runtime.run(prepared.state, createRuntimeContext()),
      );
      if (result.stopReason === 'error') {
        failure = loopError(result);
        hasFailure = true;
        prepared.agentSpan.fail(result.error ?? failure);
        logger.error({ err: result.error, steps: result.steps }, 'agent turn failed');
      } else {
        prepared.agentSpan.setSteps(result.steps);
        prepared.agentSpan.end({
          steps: result.steps,
          toolCalls: result.state.toolCalls.length,
        });
        logger.info(
          { steps: result.steps, tools: prepared.tools.map((tool) => tool.name) },
          'agent turn streamed',
        );
      }
    } catch (error) {
      failure = error;
      hasFailure = true;
      prepared.agentSpan.fail(error);
      logger.error({ err: error }, 'agent turn stream failed');
    } finally {
      if (hasFailure) queue.close(failure);
      else queue.close();
    }
  };

  const runPromise = execute();
  let completed = false;
  try {
    for await (const event of queue.drain()) {
      yield event;
    }
    completed = true;
  } finally {
    if (!completed) prepared.runtime.interrupt('aborted');
    await runPromise;
  }
}
