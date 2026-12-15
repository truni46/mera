import { pino } from 'pino';
import type { DestinationStream } from 'pino';

/** One parsed pino JSON log line, handed to the optional observability sink. */
export type LogRecord = Record<string, unknown>;

type LogSink = (record: LogRecord) => void;
type TraceContextProvider = () => Record<string, string>;

let logSink: LogSink | undefined;
let traceContextProvider: TraceContextProvider | undefined;

/**
 * Registers the optional structured log sink (e.g. the OTel Logs bridge).
 * Kept as a hook so `@mera/config` does not depend on the observability package.
 */
export function setLogSink(sink: LogSink | undefined): void {
  logSink = sink;
}

/** Adds trace/span fields to every log line while a span is active. */
export function setTraceContextProvider(provider: TraceContextProvider | undefined): void {
  traceContextProvider = provider;
}

const level = process.env.LOG_LEVEL ?? 'info';
const knownLevels = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace']);
const streamLevel = (knownLevels.has(level) ? level : 'fatal') as
  'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';

const tap: DestinationStream = {
  write(line: string): void {
    if (logSink === undefined) return;
    try {
      const parsed: unknown = JSON.parse(line);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        logSink(parsed as LogRecord);
      }
    } catch {
      // Malformed lines never break application logging.
    }
  },
};

const stdout = pino.destination({ dest: 1, sync: false });
const destinations = pino.multistream([
  { level: streamLevel, stream: stdout },
  { level: streamLevel, stream: tap },
]);

/** Structured logger shared by every server/package consumer. */
export const logger = pino(
  {
    level,
    base: undefined,
    mixin: () => traceContextProvider?.() ?? {},
  },
  destinations,
);
