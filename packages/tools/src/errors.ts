export type ToolErrorCode =
  | 'authorization'
  | 'connection'
  | 'timeout'
  | 'validation'
  | 'ssrf'
  | 'disabled'
  | 'runtime_unavailable'
  | 'rate_limit'
  | 'not_found'
  | 'unknown';

const RETRYABLE_CODES: ReadonlySet<ToolErrorCode> = new Set([
  'connection',
  'timeout',
  'rate_limit',
]);

/** Typed, user-safe error raised by tool sources. Message must not contain secrets. */
export class ToolSourceError extends Error {
  readonly code: ToolErrorCode;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ToolErrorCode,
    message: string,
    options: { retryable?: boolean; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = 'ToolSourceError';
    this.code = code;
    this.retryable = options.retryable ?? RETRYABLE_CODES.has(code);
    if (options.details !== undefined) this.details = options.details;
  }
}

export function isToolSourceError(error: unknown): error is ToolSourceError {
  return error instanceof ToolSourceError;
}

/** Converts any thrown value into a safe error tool result. */
export function errorToToolResult(error: unknown): {
  output: string;
  error: true;
  retryable: boolean;
} {
  if (error instanceof ToolSourceError) {
    return { output: `Error (${error.code}): ${error.message}`, error: true, retryable: error.retryable };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { output: `Error: ${message}`, error: true, retryable: false };
}
