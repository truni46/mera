import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { context as otelContext, trace } from '@opentelemetry/api';
import { InMemoryLogRecordExporter, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';

import { withDbSpan } from '../db';
import { startAgentSpan, startLlmSpan, withToolSpan } from '../gen-ai';
import { startHttpServerSpan } from '../http';
import { initObservability } from '../init';
import type { ObservabilityConfig, ObservabilityHandle } from '../types';

const spanExporter = new InMemorySpanExporter();
const logExporter = new InMemoryLogRecordExporter();
const metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
const metricReader = new PeriodicExportingMetricReader({
  exporter: metricExporter,
  exportIntervalMillis: 60_000,
});

const config: ObservabilityConfig = {
  enabled: true,
  endpoints: {
    logs: 'http://localhost:4318/v1/logs',
    metrics: 'http://localhost:4318/v1/metrics',
    traces: 'http://localhost:4318/v1/traces',
  },
  headers: {},
  sampleRatio: 1,
  service: { environment: 'test', name: 'mera-test', version: '0.0.0' },
  signals: { logs: true, metrics: true, traces: true },
};

let handle: ObservabilityHandle;

function metricNames(): string[] {
  return metricExporter
    .getMetrics()
    .flatMap((resource) => resource.scopeMetrics)
    .flatMap((scope) => scope.metrics)
    .map((metric) => metric.descriptor.name);
}

beforeAll(() => {
  handle = initObservability(config, {
    logRecordProcessors: [new SimpleLogRecordProcessor({ exporter: logExporter })],
    metricReaders: [metricReader],
    spanProcessors: [new SimpleSpanProcessor({ exporter: spanExporter })],
  });
});

afterAll(async () => {
  await handle.shutdown();
});

describe('disabled observability', () => {
  it('returns a no-op handle when telemetry is off', async () => {
    const disabled = initObservability({ ...config, enabled: false });
    expect(disabled.enabled).toBe(false);
    expect(disabled.traceContext()).toEqual({});
    disabled.log({ level: 30, msg: 'ignored' });
    await disabled.shutdown();
  });
});

describe('gen-ai instrumentation', () => {
  it('records LLM metadata, usage, TTFT and throughput without content', async () => {
    const llm = startLlmSpan({
      conversationId: 'conv-1',
      model: 'gpt-4o-mini',
      provider: 'openai',
      stream: true,
    });
    llm.recordFirstToken();
    llm.recordFirstToken();
    llm.end({
      costUsd: 0.00042,
      finishReason: 'stop',
      usage: {
        cachedInputTokens: 5,
        inputTokens: 100,
        outputTokens: 20,
        totalTokens: 120,
      },
    });

    await metricReader.forceFlush();
    const span = spanExporter.getFinishedSpans().find((entry) => entry.name === 'chat gpt-4o-mini');
    expect(span).toBeDefined();
    expect(span?.attributes).toMatchObject({
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': 'openai',
      'gen_ai.request.model': 'gpt-4o-mini',
      'gen_ai.request.stream': true,
      'gen_ai.conversation.id': 'conv-1',
      'langfuse.session.id': 'conv-1',
      'gen_ai.usage.input_tokens': 100,
      'gen_ai.usage.output_tokens': 20,
      'gen_ai.usage.cache_read.input_tokens': 5,
      'gen_ai.response.finish_reasons': ['stop'],
      'mera.llm.cost_usd': 0.00042,
    });
    expect(span?.attributes['gen_ai.response.time_to_first_chunk']).toBeTypeOf('number');
    expect(span?.attributes['mera.llm.tokens_per_second']).toBeTypeOf('number');
    expect(
      Object.keys(span?.attributes ?? {}).some((key) =>
        /prompt|completion|messages|content/i.test(key),
      ),
    ).toBe(false);

    expect(metricNames()).toEqual(
      expect.arrayContaining([
        'gen_ai.client.operation.duration',
        'gen_ai.client.token.usage',
        'mera.llm.cost_usd',
        'mera.llm.time_to_first_token',
        'mera.llm.tokens_per_second',
      ]),
    );
  });

  it('records an agent span and tool span with metadata only', async () => {
    const agent = startAgentSpan({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      model: 'gpt-4o-mini',
      provider: 'openai',
    });
    const result = await withToolSpan(
      'search',
      { agentId: 'agent-1', conversationId: 'conv-1', parentContext: agent.context },
      async () => 'sensitive tool result',
    );
    expect(result).toBe('sensitive tool result');
    await expect(
      withToolSpan('fail_tool', { parentContext: agent.context }, async () => {
        throw new TypeError('secret tool input');
      }),
    ).rejects.toThrow(TypeError);
    agent.setSteps(2);
    agent.end({ steps: 2, toolCalls: 2 });

    const spans = spanExporter.getFinishedSpans();
    const agentSpan = spans.find((entry) => entry.name === 'invoke_agent agent-1');
    expect(agentSpan?.attributes).toMatchObject({
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.id': 'agent-1',
      'gen_ai.conversation.id': 'conv-1',
      'langfuse.session.id': 'conv-1',
      'mera.agent.steps': 2,
      'mera.agent.tool_calls': 2,
    });

    const toolSpan = spans.find((entry) => entry.name === 'execute_tool search');
    expect(toolSpan?.parentSpanContext?.spanId).toBe(agentSpan?.spanContext().spanId);
    expect(toolSpan?.attributes).toMatchObject({
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'search',
      'mera.tool.success': true,
    });
    expect(toolSpan?.attributes).not.toHaveProperty('gen_ai.tool.call.arguments');
    expect(toolSpan?.attributes).not.toHaveProperty('gen_ai.tool.call.result');

    const failedTool = spans.find((entry) => entry.name === 'execute_tool fail_tool');
    expect(failedTool?.attributes).toMatchObject({
      'error.type': 'TypeError',
      'mera.tool.success': false,
    });
    expect(failedTool?.attributes).not.toHaveProperty('error.message');
  });
});

describe('http and db instrumentation', () => {
  it('records HTTP/RPC attributes and status without error messages', async () => {
    const http = startHttpServerSpan({
      method: 'POST',
      path: '/trpc/chat.list',
      requestId: 'req-1',
    });
    http.end({
      attributes: { 'rpc.method': 'list', 'rpc.system': 'trpc' },
      error: new Error('secret body'),
      name: 'POST trpc chat.list',
      route: 'trpc/chat.list',
      status: 404,
    });

    const span = spanExporter
      .getFinishedSpans()
      .find((entry) => entry.name === 'POST trpc chat.list');
    expect(span?.attributes).toMatchObject({
      'http.request.method': 'POST',
      'http.response.status_code': 404,
      'http.route': 'trpc/chat.list',
      'mera.request.id': 'req-1',
      'rpc.method': 'list',
      'rpc.system': 'trpc',
      'error.type': 'Error',
    });
    expect(span?.attributes).not.toHaveProperty('error.message');
  });

  it('wraps DB operations with metadata-only spans', async () => {
    const result = await withDbSpan('select', 'mera', async () => 'ok');
    expect(result).toBe('ok');
    const span = spanExporter.getFinishedSpans().find((entry) => entry.name === 'db.query SELECT');
    expect(span?.attributes).toMatchObject({
      'db.namespace': 'mera',
      'db.operation.name': 'SELECT',
      'db.system': 'postgresql',
    });
    expect(span?.attributes).not.toHaveProperty('db.statement');
  });
});

describe('log bridge', () => {
  it('emits sanitized logs and correlates with the active span', async () => {
    const llm = startLlmSpan({ conversationId: 'conv-1', model: 'gpt-4o-mini' });
    const spanContext = trace.getSpan(llm.context)?.spanContext();
    otelContext.with(llm.context, () => {
      handle.log({
        content: 'private answer',
        conversationId: 'conv-1',
        level: 30,
        msg: 'request handled',
        time: Date.now(),
      });
    });
    llm.end();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const records = logExporter.getFinishedLogRecords();
    const entry = records.find((record) => record.body === 'request handled');
    expect(entry).toBeDefined();
    expect(entry?.attributes).toMatchObject({ conversationId: 'conv-1' });
    expect(entry?.attributes).not.toHaveProperty('content');
    expect(entry?.spanContext?.traceId).toBe(spanContext?.traceId);
    expect(entry?.spanContext?.spanId).toBe(spanContext?.spanId);
  });
});
