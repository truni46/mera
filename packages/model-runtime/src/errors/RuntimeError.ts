import { RuntimeErrorType } from './types';

export interface RuntimeErrorContext {
  cause?: unknown;
  /** Truncated upstream body. Never carries credentials. */
  detail?: string;
  provider: string;
  status?: number;
}

/**
 * The single error shape every capability throws. Callers branch on `type`,
 * never on a message string.
 */
export class RuntimeError extends Error {
  readonly detail?: string;
  readonly provider: string;
  readonly status?: number;
  readonly type: RuntimeErrorType;

  constructor(type: RuntimeErrorType, message: string, context: RuntimeErrorContext) {
    super(message, context.cause === undefined ? undefined : { cause: context.cause });
    this.name = 'RuntimeError';
    this.type = type;
    this.provider = context.provider;
    this.status = context.status;
    this.detail = context.detail;
  }

  static create(
    type: RuntimeErrorType,
    message: string,
    context: RuntimeErrorContext,
  ): RuntimeError {
    return new RuntimeError(type, message, context);
  }

  static unsupported(capability: string, provider: string): RuntimeError {
    return new RuntimeError(
      RuntimeErrorType.CapabilityNotSupported,
      `${capability} is not supported by provider "${provider}"`,
      { provider },
    );
  }
}
