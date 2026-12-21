import type {
  AgentEvent,
  AgentRuntimeHost,
  LLMCallOptions,
  LLMRequest,
  LLMStreamEvent,
  LLMTrace,
  LLMTraceInput,
  ToolCall,
  ToolRunContext,
  ToolRunResult,
  ToolTransport,
} from '../index';

export type ScriptedStep =
  | {
      text?: string;
      reasoning?: string;
      usage?: { inputTokens: number; outputTokens: number; totalTokens: number };
      finishReason?: string | null;
      toolCalls?: { id?: string; name: string; args: Record<string, unknown> }[];
    }
  | Error
  | ((request: LLMRequest, options?: LLMCallOptions) => AsyncIterable<LLMStreamEvent>);

export class ScriptedLLM {
  readonly requests: LLMRequest[] = [];
  retryPolicy?: AgentRuntimeHost['transports']['llm']['retryPolicy'];
  createTrace?: AgentRuntimeHost['transports']['llm']['createTrace'];
  private index = 0;

  constructor(private readonly script: ScriptedStep[]) {}

  async *stream(request: LLMRequest, _options?: LLMCallOptions): AsyncIterable<LLMStreamEvent> {
    this.requests.push(request);
    const step = this.script[Math.min(this.index, this.script.length - 1)];
    this.index += 1;
    if (step instanceof Error) throw step;
    if (typeof step === 'function') {
      yield* step(request, _options);
      return;
    }
    if (step?.reasoning) yield { type: 'reasoning', data: step.reasoning };
    if (step?.text) yield { type: 'text', data: step.text };
    if (step?.toolCalls !== undefined && step.toolCalls.length > 0) {
      yield {
        type: 'tool_calls',
        data: step.toolCalls.map((call, index) => ({
          arguments: JSON.stringify(call.args),
          id: call.id ?? `call_${index}`,
          index,
          name: call.name,
        })),
      };
    }
    if (step?.usage !== undefined) yield { type: 'usage', data: step.usage };
    yield { type: 'stop', data: step?.finishReason ?? 'stop' };
  }
}

export class RecordingTools implements ToolTransport {
  readonly calls: ToolCall[] = [];
  retryPolicy?: ToolTransport['retryPolicy'];

  constructor(
    private readonly handler: (
      call: ToolCall,
      context: ToolRunContext,
    ) => Promise<ToolRunResult> | ToolRunResult = (call) => ({
      output: `echo:${String(call.args.value ?? '')}`,
      error: false,
    }),
  ) {}

  async run(call: ToolCall, context: ToolRunContext): Promise<ToolRunResult> {
    this.calls.push(call);
    return this.handler(call, context);
  }
}

export interface RecordedTrace {
  input: LLMTraceInput;
  runs: number;
  firstChunk: number;
  results: unknown[];
  closed: number;
  lastError: unknown;
}

export function createRecordingLLM(input: {
  script: ScriptedStep[];
  trace?: boolean;
  retryPolicy?: AgentRuntimeHost['transports']['llm']['retryPolicy'];
}): { llm: ScriptedLLM; traces: RecordedTrace[] } {
  const llm = new ScriptedLLM(input.script);
  if (input.retryPolicy !== undefined) llm.retryPolicy = input.retryPolicy;
  const traces: RecordedTrace[] = [];
  if (input.trace === true) {
    llm.createTrace = (traceInput: LLMTraceInput): LLMTrace => {
      const record: RecordedTrace = {
        input: traceInput,
        runs: 0,
        firstChunk: 0,
        results: [],
        closed: 0,
        lastError: undefined,
      };
      traces.push(record);
      return {
        run: async (task) => {
          record.runs += 1;
          return task();
        },
        onFirstChunk: () => {
          record.firstChunk += 1;
        },
        recordResult: (output) => {
          record.results.push(output);
        },
        close: (error) => {
          record.closed += 1;
          record.lastError = error;
        },
      };
    };
  }
  return { llm, traces };
}

export function createHost(
  overrides: Partial<AgentRuntimeHost['transports']> = {},
  extra: Partial<AgentRuntimeHost> = {},
): { host: AgentRuntimeHost; published: AgentEvent[] } {
  const published: AgentEvent[] = [];
  const llm = overrides.llm;
  if (llm === undefined) throw new Error('createHost requires an llm transport');
  const host: AgentRuntimeHost = {
    operation: { operationId: 'op-1', conversationId: 'conv-1' },
    transports: {
      ...overrides,
      llm,
      stream: overrides.stream ?? { publish: (event) => void published.push(event) },
    },
    ...extra,
  };
  return { host, published };
}

export function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
