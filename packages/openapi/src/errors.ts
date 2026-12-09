/** Stable error codes; only ever added to, never renamed (see docs/conventions.md). */
export const REST_ERROR = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type RestErrorCode = (typeof REST_ERROR)[keyof typeof REST_ERROR];

const STATUS: Record<RestErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 422,
  INTERNAL_ERROR: 500,
};

/** A handled REST error; the app maps it to the error envelope and its status. */
export class RestError extends Error {
  readonly code: RestErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: RestErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'RestError';
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}
