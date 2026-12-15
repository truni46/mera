import { describe, expect, it } from 'vitest';
import { logs, SeverityNumber } from '@opentelemetry/api';
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs';

import { emitPinoLog, sanitizeAttributes } from '../logs';

describe('sanitizeAttributes', () => {
  it('keeps operational metadata and drops content, PII and credentials', () => {
    const attributes = sanitizeAttributes({
      apiKey: 'sk-secret',
      authorization: 'Bearer secret',
      content: 'user prompt',
      conversationId: 'conv-1',
      email: 'user@example.com',
      headers: { 'x-api-key': 'secret' },
      input: 'question',
      messages: [{ role: 'user', content: 'hello' }],
      model: 'gpt-4o-mini',
      output: 'answer',
      prompt: 'system prompt',
      provider: 'openai',
      requestId: 'req-1',
      steps: 2,
      url: 'https://example.com/reset?token=secret',
      userId: 'user-1',
    });

    expect(attributes).toMatchObject({
      conversationId: 'conv-1',
      model: 'gpt-4o-mini',
      provider: 'openai',
      requestId: 'req-1',
      steps: 2,
      userId: 'user-1',
    });
    for (const dropped of [
      'apiKey',
      'authorization',
      'content',
      'email',
      'headers',
      'input',
      'messages',
      'output',
      'prompt',
      'url',
    ]) {
      expect(attributes).not.toHaveProperty(dropped);
    }
  });

  it('reduces errors to type and code without messages or stacks', () => {
    const attributes = sanitizeAttributes({
      err: {
        code: 'ECONNRESET',
        message: 'provider echoed secret prompt',
        stack: 'Error: ...',
        type: 'RuntimeError',
      },
    });

    expect(attributes).toEqual({
      'error.code': 'ECONNRESET',
      'error.type': 'RuntimeError',
    });
  });

  it('flattens safe nested metadata', () => {
    const attributes = sanitizeAttributes({
      usage: { inputTokens: 10, outputTokens: 5, prompt: 'hidden' },
    });

    expect(attributes).toEqual({
      'usage.inputTokens': 10,
      'usage.outputTokens': 5,
    });
  });
});

describe('emitPinoLog', () => {
  it('emits severity, body and trace correlation from a parsed pino line', async () => {
    const exporter = new InMemoryLogRecordExporter();
    const provider = new LoggerProvider({
      processors: [new SimpleLogRecordProcessor({ exporter })],
    });
    const logger = provider.getLogger('test');
    const traceId = '0123456789abcdef0123456789abcdef';
    const spanId = '0123456789abcdef';

    emitPinoLog(logger, {
      level: 50,
      msg: 'chat turn failed',
      prompt: 'must not leave this process',
      time: 1_700_000_000_000,
      trace_id: traceId,
      span_id: spanId,
      trace_test: 'keep',
    });

    await provider.forceFlush();
    const records = exporter.getFinishedLogRecords();
    expect(records).toHaveLength(1);
    const record = records[0]!;
    expect(record.severityNumber).toBe(SeverityNumber.ERROR);
    expect(record.severityText).toBe('ERROR');
    expect(record.body).toBe('chat turn failed');
    expect(record.spanContext).toMatchObject({ spanId, traceId });
    expect(record.attributes).toMatchObject({ trace_test: 'keep' });
    expect(record.attributes).not.toHaveProperty('prompt');

    await provider.shutdown();
  });

  it('uses the active OTel context when present', async () => {
    const exporter = new InMemoryLogRecordExporter();
    const provider = new LoggerProvider({
      processors: [new SimpleLogRecordProcessor({ exporter })],
    });
    logs.setGlobalLoggerProvider(provider);
    const logger = logs.getLogger('test');

    emitPinoLog(logger, { level: 30, msg: 'hello', time: Date.now() });
    await provider.forceFlush();

    const record = exporter.getFinishedLogRecords()[0]!;
    expect(record.body).toBe('hello');
    expect(record.severityNumber).toBe(SeverityNumber.INFO);

    await provider.shutdown();
  });
});
