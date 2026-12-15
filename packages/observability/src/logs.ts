import { context, SeverityNumber, TraceFlags, trace, type Logger } from '@opentelemetry/api';

type LogAttributes = Record<string, string | number | boolean | string[]>;
type LogBody = string | number;

const MAX_STRING_LENGTH = 512;
const MAX_DEPTH = 3;

const SKIP_RECORD_KEYS = new Set([
  'level',
  'time',
  'msg',
  'pid',
  'hostname',
  'trace_id',
  'span_id',
]);

/** Keys that may carry credentials, PII or conversation content. */
const SENSITIVE_KEY_PATTERN =
  /^(?:err|error|password|passwd|secret|api[_-]?key|authorization|cookie|set-cookie|credential|private[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?token|bearer|token|email|url|content|prompt|prompts|completion|completions|messages?|input|output|response|request|headers|body|html|text|args|arguments|toolArgs|result)$/i;

const LEVEL_MAP: Record<number, { number: SeverityNumber; text: string }> = {
  10: { number: SeverityNumber.TRACE, text: 'TRACE' },
  20: { number: SeverityNumber.DEBUG, text: 'DEBUG' },
  30: { number: SeverityNumber.INFO, text: 'INFO' },
  40: { number: SeverityNumber.WARN, text: 'WARN' },
  50: { number: SeverityNumber.ERROR, text: 'ERROR' },
  60: { number: SeverityNumber.FATAL, text: 'FATAL' },
};

const LEVEL_NAME_MAP: Record<string, { number: SeverityNumber; text: string }> = {
  trace: LEVEL_MAP[10] as { number: SeverityNumber; text: string },
  debug: LEVEL_MAP[20] as { number: SeverityNumber; text: string },
  info: LEVEL_MAP[30] as { number: SeverityNumber; text: string },
  warn: LEVEL_MAP[40] as { number: SeverityNumber; text: string },
  error: LEVEL_MAP[50] as { number: SeverityNumber; text: string },
  fatal: LEVEL_MAP[60] as { number: SeverityNumber; text: string },
};

type LogAttributeValue = string | number | boolean | string[];

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

function truncate(value: string): string {
  return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
}

function scalarValue(value: unknown): LogAttributeValue | undefined {
  if (typeof value === 'string') return truncate(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  return undefined;
}

function errorAttributes(value: unknown): LogAttributes {
  const record = asRecord(value);
  if (record !== undefined) {
    const attributes: LogAttributes = {};
    const type = record.type ?? record.name;
    if (typeof type === 'string' && type !== '') attributes['error.type'] = truncate(type);
    const code = record.code ?? record.status ?? record.statusCode;
    if (typeof code === 'string') attributes['error.code'] = truncate(code);
    else if (typeof code === 'number' && Number.isFinite(code)) attributes['error.code'] = code;
    return attributes;
  }

  if (value instanceof Error) return { 'error.type': truncate(value.name) };
  return {};
}

function flattenValue(key: string, value: unknown, attributes: LogAttributes, depth: number): void {
  if (value === null || value === undefined) return;

  const scalar = scalarValue(value);
  if (scalar !== undefined) {
    attributes[key] = scalar;
    return;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return;
    const values: string[] = [];
    for (const entry of value.slice(0, 50)) {
      const entryScalar = scalarValue(entry);
      if (entryScalar !== undefined) {
        values.push(String(entryScalar));
        continue;
      }
      if (depth >= MAX_DEPTH) continue;
      const nested = asRecord(entry);
      if (nested !== undefined) {
        values.push(
          JSON.stringify(sanitizeAttributes(nested, depth + 1)).slice(0, MAX_STRING_LENGTH),
        );
      }
    }
    if (values.length > 0) attributes[key] = values;
    return;
  }

  if (depth >= MAX_DEPTH) return;
  const record = asRecord(value);
  if (record === undefined) return;

  for (const [childKey, childValue] of Object.entries(record)) {
    if (SENSITIVE_KEY_PATTERN.test(childKey)) continue;
    flattenValue(`${key}.${childKey}`, childValue, attributes, depth + 1);
  }
}

/**
 * Converts pino fields to metadata-only OTel log attributes. Drops content,
 * PII and credential fields; errors keep only type/code.
 */
export function sanitizeAttributes(record: Record<string, unknown>, depth = 0): LogAttributes {
  const attributes: LogAttributes = {};
  for (const [key, value] of Object.entries(record)) {
    if (SKIP_RECORD_KEYS.has(key)) continue;
    if (key === 'err' || key === 'error') {
      const errorFields = errorAttributes(value);
      for (const [errorKey, errorValue] of Object.entries(errorFields)) {
        if (errorValue !== undefined) attributes[errorKey] = errorValue;
      }
      continue;
    }
    if (SENSITIVE_KEY_PATTERN.test(key)) continue;
    flattenValue(key, value, attributes, depth);
  }
  return attributes;
}

function severityFor(level: unknown): { number: SeverityNumber; text: string } {
  if (typeof level === 'number') return LEVEL_MAP[level] ?? LEVEL_MAP[30]!;
  if (typeof level === 'string') return LEVEL_NAME_MAP[level.toLowerCase()] ?? LEVEL_MAP[30]!;
  return LEVEL_MAP[30]!;
}

function parseHexId(value: unknown, length: number): string | undefined {
  if (typeof value !== 'string' || value.length !== length || !/^[0-9a-f]+$/i.test(value)) {
    return undefined;
  }
  return value.toLowerCase();
}

/** Emits one parsed pino record as an OTel log record. Never logs raw content. */
export function emitPinoLog(logger: Logger, record: Record<string, unknown>): void {
  const severity = severityFor(record.level);
  const attributes = sanitizeAttributes(record);

  let activeContext = context.active();
  const traceId = parseHexId(record.trace_id, 32);
  const spanId = parseHexId(record.span_id, 16);
  if (traceId !== undefined && spanId !== undefined && trace.getSpan(activeContext) === undefined) {
    activeContext = trace.setSpanContext(activeContext, {
      traceId,
      spanId,
      traceFlags: TraceFlags.SAMPLED,
      isRemote: false,
    });
  }

  const timestamp = typeof record.time === 'number' ? new Date(record.time) : new Date();
  const body: LogBody | undefined =
    typeof record.msg === 'string'
      ? record.msg
      : typeof record.msg === 'number'
        ? record.msg
        : undefined;

  logger.emit({
    timestamp,
    severityNumber: severity.number,
    severityText: severity.text,
    ...(body === undefined ? {} : { body }),
    attributes,
    context: activeContext,
  });
}

export function currentTraceContext(): Record<string, string> {
  const span = trace.getActiveSpan();
  if (span === undefined) return {};
  const spanContext = span.spanContext();
  if (spanContext.traceId === '' || spanContext.traceId === '00000000000000000000000000000000') {
    return {};
  }
  return { trace_id: spanContext.traceId, span_id: spanContext.spanId };
}
