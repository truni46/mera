export interface SuccessEnvelope<T> {
  success: true;
  data: T;
  message?: string;
  timestamp: string;
}

export interface ErrorEnvelope {
  success: false;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

/** Wraps a successful payload in the public REST envelope. */
export function ok<T>(data: T, message?: string): SuccessEnvelope<T> {
  const body: SuccessEnvelope<T> = { success: true, data, timestamp: new Date().toISOString() };
  if (message !== undefined) body.message = message;
  return body;
}

/** The DELETE body: `{ deleted, id }`. */
export function deleted(id: string): { deleted: true; id: string } {
  return { deleted: true, id };
}

export function errorBody(
  code: string,
  message: string,
  details?: unknown,
  requestId?: string,
): ErrorEnvelope {
  const body: ErrorEnvelope = { success: false, code, message };
  if (details !== undefined) body.details = details;
  if (requestId !== undefined) body.requestId = requestId;
  return body;
}
