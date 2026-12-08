/**
 * Application error carrying an HTTP status (and optional response headers).
 * Transport layers map it to their own shape (Express `{ detail }`, tRPC
 * `TRPCError`, REST envelope).
 */
export class AppError extends Error {
  readonly status: number;
  readonly headers: Record<string, string> | undefined;

  constructor(status: number, message: string, headers?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.headers = headers;
  }
}
