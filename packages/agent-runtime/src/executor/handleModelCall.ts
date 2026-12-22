import type { AgentModelConfig } from '../core/agent';
import type { LLMRequest, LLMToolCallChunk, LLMToolDefinition } from '../core/llm';
import { buildAssistantMessage, parseToolArguments } from '../core/messages';
import type { ToolCall } from '../core/message';
import type { ContextBuildResult, LLMTrace } from '../core/ports';
import type { TokenUsage } from '../core/usage';
import { addUsage } from '../core/usage';
import type { Executor, ExecutorContext } from './types';

const MAX_COMPRESSION_ATTEMPTS = 2;

interface PendingToolCall {
  arguments: string;
  extraContent?: Record<string, unknown>;
  id: string;
  name: string;
}

interface AttemptResult {
  finishReason: string | null;
  reasoning: string;
  text: string;
  toolCalls: ToolCall[];
  usage?: TokenUsage;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const error = new Error(typeof reason === 'string' ? reason : 'aborted');
  error.name = 'AbortError';
  return error;
}

function agentToolsFor(ctx: ExecutorContext): readonly LLMToolDefinition[] | undefined {
  return ctx.agent.toolsFor?.(ctx.state) ?? ctx.agent.tools;
}

function defaultContext(ctx: ExecutorContext): ContextBuildResult {
  const tools = agentToolsFor(ctx);
  return {
    messages: ctx.state.messages,
    ...(tools === undefined ? {} : { tools: [...tools] }),
    ...(ctx.agent.modelConfig === undefined ? {} : { modelConfig: ctx.agent.modelConfig }),
  };
}

function buildRequest(built: ContextBuildResult, fallback: AgentModelConfig = {}): LLMRequest {
  const modelConfig = built.modelConfig ?? fallback;
  const tools = built.tools;
  const request: LLMRequest = {
    messages: built.messages,
    ...(tools !== undefined && tools.length > 0 ? { tools } : {}),
    ...(modelConfig.model === undefined ? {} : { model: modelConfig.model }),
    ...(modelConfig.provider === undefined ? {} : { provider: modelConfig.provider }),
    ...(modelConfig.temperature === undefined ? {} : { temperature: modelConfig.temperature }),
    ...(modelConfig.maxTokens === undefined ? {} : { maxTokens: modelConfig.maxTokens }),
    ...(modelConfig.topP === undefined ? {} : { topP: modelConfig.topP }),
    ...(modelConfig.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: modelConfig.reasoningEffort }),
    ...(modelConfig.thinkingBudget === undefined
      ? {}
      : { thinkingBudget: modelConfig.thinkingBudget }),
    ...(modelConfig.stop === undefined ? {} : { stop: modelConfig.stop }),
  };
  const toolChoice = built.toolChoice ?? modelConfig.toolChoice;
  if (toolChoice !== undefined) request.toolChoice = toolChoice;
  const responseFormat = built.responseFormat ?? modelConfig.responseFormat;
  if (responseFormat !== undefined) request.responseFormat = responseFormat;
  return request;
}

function accumulateToolCalls(
  chunks: readonly LLMToolCallChunk[],
  map: Map<number, PendingToolCall>,
): void {
  for (const chunk of chunks) {
    const current = map.get(chunk.index) ?? { arguments: '', id: '', name: '' };
    if (chunk.id !== undefined && chunk.id !== '') current.id = chunk.id;
    if (chunk.name !== undefined && chunk.name !== '') current.name = chunk.name;
    if (chunk.arguments !== undefined) current.arguments += chunk.arguments;
    if (chunk.extraContent !== undefined) {
      current.extraContent = { ...current.extraContent, ...chunk.extraContent };
    }
    map.set(chunk.index, current);
  }
}

function finalizeToolCalls(map: Map<number, PendingToolCall>): ToolCall[] {
  return [...map.entries()]
    .sort(([left], [right]) => left - right)
    .filter(([, value]) => value.name !== '')
    .map(([index, value]) => ({
      id: value.id === '' ? `call_${index}` : value.id,
      name: value.name,
      args: parseToolArguments(value.arguments),
      ...(value.extraContent === undefined ? {} : { extraContent: value.extraContent }),
    }));
}

export const handleModelCall: Executor = async (task, ctx) => {
  if (task.type !== 'handle_model_call') {
    throw new Error(`handleModelCall received unexpected task "${task.type}"`);
  }

  const built = ctx.host.transports.context
    ? await ctx.host.transports.context.build({
        agent: ctx.agent,
        state: ctx.state,
        stepContext: ctx.stepContext,
      })
    : defaultContext(ctx);

  let messages = built.messages;
  let usage = ctx.state.usage;
  let cost = ctx.state.cost;
  let compressionCount = ctx.state.compressionCount;
  const compression = ctx.host.transports.compression;
  if (
    built.needsCompression === true &&
    compression !== undefined &&
    compressionCount < MAX_COMPRESSION_ATTEMPTS
  ) {
    try {
      const compressed = await compression.compress({
        state: ctx.state,
        stepContext: ctx.stepContext,
      });
      messages = compressed.messages;
      usage = addUsage(usage, compressed.usage);
      const compressionCost =
        compressed.usage === undefined
          ? undefined
          : ctx.agent.calculateCost?.(compressed.usage, built.modelConfig ?? ctx.agent.modelConfig);
      if (compressionCost !== undefined) cost += compressionCost;
      compressionCount += 1;
      await ctx.emit({ type: 'compression_complete', messageCount: compressed.messages.length });
    } catch (error) {
      compressionCount += 1;
      await ctx.emit({ type: 'compression_error', message: errorMessage(error) });
    }
  }

  const modelConfig = built.modelConfig ?? ctx.agent.modelConfig;
  const tools = built.tools ?? agentToolsFor(ctx);
  const request = buildRequest(
    { ...built, messages, ...(tools === undefined ? {} : { tools: [...tools] }) },
    modelConfig,
  );
  const llm = ctx.host.transports.llm;
  const trace: LLMTrace | undefined = llm.createTrace?.({
    operationId: ctx.host.operation.operationId,
    ...(ctx.host.operation.conversationId === undefined
      ? {}
      : { conversationId: ctx.host.operation.conversationId }),
    stepIndex: ctx.stepContext.step,
    ...(modelConfig?.model === undefined ? {} : { model: modelConfig.model }),
    ...(modelConfig?.provider === undefined ? {} : { provider: modelConfig.provider }),
  });

  await ctx.emit({
    type: 'llm_start',
    step: ctx.stepContext.step,
    ...(modelConfig?.model === undefined ? {} : { model: modelConfig.model }),
    ...(modelConfig?.provider === undefined ? {} : { provider: modelConfig.provider }),
  });

  const maxAttempts = Math.max(1, llm.retryPolicy?.maxAttempts ?? 1);
  let attempts = 0;
  let anyChunk = false;
  let attemptResult: AttemptResult | undefined;
  let lastError: unknown;

  const runAttempt = async (): Promise<void> => {
    const signal = ctx.stepContext.signal;
    const throwIfAborted = (): void => {
      if (signal?.aborted === true) throw abortError(signal);
    };
    throwIfAborted();
    ctx.recordLlmAttempt();
    attempts += 1;
    let text = '';
    let reasoning = '';
    let finishReason: string | null = null;
    let attemptUsage: TokenUsage | undefined;
    const toolChunkMap = new Map<number, PendingToolCall>();

    const stream = llm.stream(request, {
      operationId: ctx.host.operation.operationId,
      stepIndex: ctx.stepContext.step,
      ...(signal === undefined ? {} : { signal }),
    });

    for await (const event of stream) {
      throwIfAborted();
      switch (event.type) {
        case 'text':
          if (event.data === '') break;
          if (!anyChunk) {
            anyChunk = true;
            trace?.onFirstChunk();
          }
          text += event.data;
          await ctx.emit({ type: 'text', text: event.data });
          break;
        case 'reasoning':
          if (event.data === '') break;
          if (!anyChunk) {
            anyChunk = true;
            trace?.onFirstChunk();
          }
          reasoning += event.data;
          await ctx.emit({ type: 'reasoning', text: event.data });
          break;
        case 'tool_calls':
          accumulateToolCalls(event.data, toolChunkMap);
          break;
        case 'usage':
          attemptUsage = event.data;
          break;
        case 'stop':
          finishReason = event.data;
          break;
      }
    }
    throwIfAborted();

    attemptResult = {
      finishReason,
      reasoning,
      text,
      toolCalls: finalizeToolCalls(toolChunkMap),
      ...(attemptUsage === undefined ? {} : { usage: attemptUsage }),
    };
  };

  let closed = false;
  const closeTrace = async (error?: unknown): Promise<void> => {
    if (closed || trace === undefined) return;
    closed = true;
    await trace.close(error);
  };

  try {
    while (attempts < maxAttempts) {
      if (attempts > 0) {
        await ctx.emit({ type: 'stream_retry', attempt: attempts + 1, maxAttempts });
      }
      try {
        if (trace !== undefined) await trace.run(runAttempt);
        else await runAttempt();
        lastError = undefined;
        break;
      } catch (error) {
        lastError = error;
        const canRetry =
          !anyChunk &&
          ctx.stepContext.signal?.aborted !== true &&
          attempts < maxAttempts &&
          (await (llm.retryPolicy?.shouldRetry?.(error, attempts) ?? true));
        if (!canRetry) break;
        await llm.retryPolicy?.waitForRetry?.(attempts, error);
      }
    }

    if (lastError !== undefined || attemptResult === undefined) {
      throw lastError ?? new Error('LLM stream produced no result');
    }

    const result = attemptResult;
    const assistant = buildAssistantMessage({
      text: result.text,
      reasoning: result.reasoning,
      toolCalls: result.toolCalls,
    });
    const attemptCost =
      result.usage === undefined ? undefined : ctx.agent.calculateCost?.(result.usage, modelConfig);
    const nextState = {
      messages: [...messages, assistant],
      usage: addUsage(usage, result.usage),
      cost: cost + (attemptCost ?? 0),
      compressionCount,
    };

    await trace?.recordResult?.({
      usage: result.usage,
      finishReason: result.finishReason,
      toolCallCount: result.toolCalls.length,
    });
    await closeTrace();
    await ctx.emit({
      type: 'llm_result',
      message: assistant,
      ...(result.usage === undefined ? {} : { usage: result.usage }),
      finishReason: result.finishReason,
    });

    return {
      state: nextState,
      result: {
        type: 'model_call',
        message: assistant,
        ...(result.usage === undefined ? {} : { usage: result.usage }),
        finishReason: result.finishReason,
      },
    };
  } catch (error) {
    await closeTrace(error);
    throw error;
  }
};
