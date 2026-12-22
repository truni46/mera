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
  AgentState,
  HumanApproveRequest,
  HumanResponse,
  KnowledgeSource,
  ReasoningEffort,
  StreamTransport,
  TokenUsage,
  ToolCallRecord,
  ToolDefinition,
  ToolRegistry,
} from '@mera/agent-runtime';
import { isReasoningEffort } from '@mera/model-runtime';
import { logger } from '@mera/config';
import { createAgentRun, type Database } from '@mera/db';
import { context as otelContext, startAgentSpan } from '@mera/observability';
import { modelRuntimeFor, modelSupportsReasoning } from '../../services/aiProvider';
import { createModelRuntimeLlmTransport } from './llm';
import { estimateCostUsd } from './telemetry';
import { createDefinitionToolTransport, resolveTurnTools } from './tools';

const DEFAULT_RECURSION_LIMIT = 25;
/** How long a parked approval stays resumable. */
export const APPROVAL_RUN_TTL_MS = 10 * 60 * 1000;

/** Extra SSE event emitted after the run parks on a tool approval request. */
export interface ApprovalRequiredEvent {
  type: 'approval_required';
  runId: string;
  calls: { id: string; name: string; args: Record<string, unknown> }[];
  reason?: string;
  expiresAt: string;
}

/** Runtime event plus the optional citations attached to the final `done` frame. */
export type ServerAgentEvent = (AgentEvent | ApprovalRequiredEvent) & {
  sources?: KnowledgeSource[];
};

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
  /** Persisted with a parked approval run so the reply can be parented. */
  parentMessageId?: string | null;
  /** Persisted with a parked approval run for final message metadata. */
  sources?: { filename: string; pageNumber?: number }[];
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

/** Serializable turn options persisted with a parked approval run. */
export interface AgentTurnConfig {
  provider: string;
  model: string;
  modelParameters?: Record<string, unknown> | null;
  instructions?: string | null;
  knowledgeContext?: string;
  memoryContext?: string;
  agentId?: string;
  conversationId?: string;
  tools?: readonly string[];
  recursionLimit?: number;
}

/** Envelope stored in `agentRuns.state`: the full loop state plus how to resume it. */
export interface AgentRunEnvelope {
  agentState: AgentState;
  turn: AgentTurnConfig;
  parentMessageId?: string | null;
  sources?: { filename: string; pageNumber?: number }[];
}

interface PreparedAgentTurn {
  runtime: AgentRuntime;
  state: AgentState;
  agentSpan: ReturnType<typeof startAgentSpan>;
  tools: readonly ToolDefinition[];
  discoverableTools: readonly ToolDefinition[];
  approvalPredicate: (call: { name: string }) => boolean;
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
  return isReasoningEffort(value) ? value : undefined;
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

export function turnConfigFromOptions(options: ServerAgentOptions): AgentTurnConfig {
  return {
    provider: options.provider,
    model: options.model,
    ...(options.modelParameters === undefined ? {} : { modelParameters: options.modelParameters }),
    ...(options.instructions === undefined ? {} : { instructions: options.instructions }),
    ...(options.knowledgeContext === undefined ? {} : { knowledgeContext: options.knowledgeContext }),
    ...(options.memoryContext === undefined ? {} : { memoryContext: options.memoryContext }),
    ...(options.agentId === undefined ? {} : { agentId: options.agentId }),
    ...(options.conversationId === undefined ? {} : { conversationId: options.conversationId }),
    ...(options.tools === undefined ? {} : { tools: options.tools }),
    ...(options.recursionLimit === undefined ? {} : { recursionLimit: options.recursionLimit }),
  };
}

function optionsFromTurnConfig(
  db: Database,
  userId: string,
  turn: AgentTurnConfig,
): ServerAgentOptions {
  return {
    db,
    userId,
    provider: turn.provider,
    model: turn.model,
    ...(turn.modelParameters === undefined ? {} : { modelParameters: turn.modelParameters }),
    ...(turn.instructions === undefined ? {} : { instructions: turn.instructions }),
    ...(turn.knowledgeContext === undefined ? {} : { knowledgeContext: turn.knowledgeContext }),
    ...(turn.memoryContext === undefined ? {} : { memoryContext: turn.memoryContext }),
    ...(turn.agentId === undefined ? {} : { agentId: turn.agentId }),
    ...(turn.conversationId === undefined ? {} : { conversationId: turn.conversationId }),
    ...(turn.tools === undefined ? {} : { tools: turn.tools }),
    ...(turn.recursionLimit === undefined ? {} : { recursionLimit: turn.recursionLimit }),
  };
}

async function prepareToolSurface(
  options: ServerAgentOptions,
  telemetry: { agentId?: string; conversationId?: string },
): Promise<{
  definitions: ToolDefinition[];
  discoverableDefinitions: ToolDefinition[];
  approvalPredicate: (call: { name: string }) => boolean;
  transport: ReturnType<typeof createDefinitionToolTransport>;
}> {
  let definitions: ToolDefinition[];
  let discoverableDefinitions: ToolDefinition[] = [];
  let approvalPredicate: (call: { name: string }) => boolean;
  if (options.registry !== undefined) {
    definitions = options.registry.resolve(options.tools ?? []);
    approvalPredicate = () => false;
  } else {
    const resolved = await resolveTurnTools(
      options.db,
      options.userId,
      options.tools ?? [],
      telemetry,
    );
    definitions = resolved.definitions;
    discoverableDefinitions = resolved.discoverableDefinitions;
    approvalPredicate = resolved.approvalPredicate;
  }
  const transport = createDefinitionToolTransport(
    [...definitions, ...discoverableDefinitions],
    telemetry,
  );
  return { definitions, discoverableDefinitions, approvalPredicate, transport };
}

async function buildPreparedTurn(
  options: ServerAgentOptions,
  input: { request?: ServerAgentRequest; state?: AgentState },
  stream?: StreamTransport,
): Promise<PreparedAgentTurn> {
  const modelRuntime = await modelRuntimeFor(options.db, options.userId, options.provider);
  const telemetry = {
    ...(options.agentId === undefined ? {} : { agentId: options.agentId }),
    ...(options.conversationId === undefined ? {} : { conversationId: options.conversationId }),
  };
  const surface = await prepareToolSurface(options, telemetry);
  const modelConfig = toModelConfig(options);
  // A reasoning effort only reaches the provider when the model supports it.
  if (
    modelConfig.reasoningEffort !== undefined &&
    !(await modelSupportsReasoning(options.db, options.userId, options.provider, options.model))
  ) {
    delete modelConfig.reasoningEffort;
  }
  const agentSpan = startAgentSpan({
    ...telemetry,
    model: options.model,
    provider: options.provider,
  });
  const agent = new PrimaryAgent({
    tools: surface.definitions,
    discoverableTools: surface.discoverableDefinitions,
    modelConfig,
    requireApprovalFor: surface.approvalPredicate,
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
      tools: surface.transport,
      ...(stream === undefined ? {} : { stream }),
    },
  };
  const state =
    input.state ??
    createChatState({
      input: input.request?.input ?? '',
      history: input.request?.history ?? [],
      instructions: options.instructions ?? null,
      tools: surface.definitions,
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
  return {
    runtime,
    state,
    agentSpan,
    tools: surface.definitions,
    discoverableTools: surface.discoverableDefinitions,
    approvalPredicate: surface.approvalPredicate,
  };
}

export async function prepareAgentTurn(
  options: ServerAgentOptions,
  request: ServerAgentRequest,
  stream?: StreamTransport,
): Promise<PreparedAgentTurn> {
  return buildPreparedTurn(options, { request }, stream);
}

function loopError(result: AgentLoopResult): Error {
  return result.error instanceof Error ? result.error : new Error('Agent run failed');
}

interface EventQueue {
  publish(event: ServerAgentEvent): void;
  close(error?: unknown): void;
  drain(): AsyncGenerator<ServerAgentEvent>;
}

function createEventQueue(): EventQueue {
  const buffer: ServerAgentEvent[] = [];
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
    publish(event: ServerAgentEvent): void {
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
    async *drain(): AsyncGenerator<ServerAgentEvent> {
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

async function persistApprovalRun(
  options: ServerAgentOptions,
  state: AgentState,
  request: HumanApproveRequest,
): Promise<{ runId: string; expiresAt: string }> {
  if (options.conversationId === undefined) {
    throw new Error('Approval requests require a conversation id');
  }
  const expiresAt = new Date(Date.now() + APPROVAL_RUN_TTL_MS);
  const envelope: AgentRunEnvelope = {
    agentState: state,
    turn: turnConfigFromOptions(options),
    ...(options.parentMessageId === undefined ? {} : { parentMessageId: options.parentMessageId }),
    ...(options.sources === undefined ? {} : { sources: options.sources }),
  };
  const run = await createAgentRun(options.db, {
    userId: options.userId,
    conversationId: options.conversationId,
    agentId: options.agentId ?? null,
    status: 'waiting_for_human',
    state: envelope as unknown as Record<string, unknown>,
    pendingRequest: request as unknown as Record<string, unknown>,
    expiresAt,
  });
  return { runId: run.id, expiresAt: expiresAt.toISOString() };
}

function pendingApproval(state: AgentState): HumanApproveRequest | null {
  if (state.status !== 'waiting_for_human') return null;
  const request = state.pendingHumanRequest;
  if (request === undefined || request.kind !== 'approve') return null;
  return request;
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
    if (result.stopReason === 'parked') {
      const error = new Error(
        'This tool call requires approval. Use the streaming chat endpoint to approve or reject it.',
      );
      prepared.agentSpan.fail(error);
      throw error;
    }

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
      } else if (result.stopReason === 'parked') {
        const request = pendingApproval(result.state);
        if (request !== null && options.conversationId !== undefined) {
          const parked = await persistApprovalRun(options, result.state, request);
          prepared.agentSpan.setSteps(result.steps);
          prepared.agentSpan.end({ steps: result.steps, toolCalls: result.state.toolCalls.length });
          queue.publish({
            type: 'approval_required',
            runId: parked.runId,
            calls: request.calls.map((call) => ({
              id: call.id,
              name: call.name,
              args: call.args,
            })),
            ...(request.reason === undefined ? {} : { reason: request.reason }),
            expiresAt: parked.expiresAt,
          });
          logger.info(
            { runId: parked.runId, steps: result.steps, calls: request.calls.length },
            'agent turn parked for approval',
          );
        } else {
          prepared.agentSpan.setSteps(result.steps);
          prepared.agentSpan.end({
            steps: result.steps,
            toolCalls: result.state.toolCalls.length,
          });
        }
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

export interface ResumedAgentOutcome {
  result: AgentLoopResult;
  state: AgentState;
}

/**
 * Rebuilds the runtime host from a persisted turn config + state and resumes
 * the parked run with the user's approval decision. The caller owns persisting
 * a follow-up parked state (if the model requests another approval).
 */
export async function resumeAgentTurn(
  db: Database,
  userId: string,
  turn: AgentTurnConfig,
  state: AgentState,
  response: HumanResponse,
): Promise<ResumedAgentOutcome> {
  const options = optionsFromTurnConfig(db, userId, turn);
  const prepared = await buildPreparedTurn(options, { state });
  try {
    const result = await otelContext.with(prepared.agentSpan.context, () =>
      prepared.runtime.resume(state, response),
    );
    if (result.stopReason === 'error') {
      prepared.agentSpan.fail(result.error ?? new Error('Agent resume failed'));
      throw loopError(result);
    }
    prepared.agentSpan.setSteps(result.steps);
    prepared.agentSpan.end({
      steps: result.steps,
      toolCalls: result.state.toolCalls.length,
    });
    return { result, state: result.state };
  } catch (error) {
    prepared.agentSpan.fail(error);
    throw error;
  }
}

export { persistApprovalRun, pendingApproval };
