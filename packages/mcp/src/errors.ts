import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ToolSourceError, isToolSourceError } from '@mera/tools';
import type { ToolErrorCode } from '@mera/tools';

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : '';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** True when the server rejected the MCP session id (HTTP 404/400 or session message). */
export function isStaleSessionError(error: unknown): boolean {
  if (isToolSourceError(error)) {
    return error.code === 'not_found' || error.code === 'connection';
  }
  if (error instanceof StreamableHTTPError) {
    return error.code === 404 || error.code === 400;
  }
  const message = errorMessage(error).toLowerCase();
  return (
    message.includes('session not found') ||
    message.includes('session expired') ||
    message.includes('invalid session') ||
    message.includes('missing session')
  );
}

/** Maps SDK/transport errors to a typed, secret-free ToolSourceError. */
export function toMcpError(error: unknown, operation: string): ToolSourceError {
  if (isToolSourceError(error)) return error;
  const name = errorName(error);
  const message = errorMessage(error);
  const lower = message.toLowerCase();

  const statusCode =
    error instanceof StreamableHTTPError && typeof error.code === 'number'
      ? error.code
      : parseStatusCode(lower);

  if (name === 'UnauthorizedError' || statusCode === 401 || statusCode === 403) {
    return new ToolSourceError(
      'authorization',
      `MCP server rejected the authorization during ${operation}.`,
      { retryable: false, ...(statusCode === undefined ? {} : { details: { status: statusCode } }) },
    );
  }
  if (statusCode === 429 || lower.includes('rate limit')) {
    return new ToolSourceError('rate_limit', `MCP server rate-limited ${operation}.`, {
      ...(statusCode === undefined ? {} : { details: { status: statusCode } }),
    });
  }
  if (name === 'AbortError' || name === 'TimeoutError' || lower.includes('timed out')) {
    return new ToolSourceError('timeout', `MCP server timed out during ${operation}.`);
  }
  if (name === 'McpError') {
    if (lower.includes('method not found') || lower.includes('not found')) {
      return new ToolSourceError('not_found', `MCP ${operation} failed: ${message.slice(0, 200)}`, {
        retryable: false,
      });
    }
    return new ToolSourceError('connection', `MCP ${operation} failed: ${message.slice(0, 200)}`);
  }
  return new ToolSourceError('connection', `MCP ${operation} failed: ${message.slice(0, 200)}`);
}

function parseStatusCode(lowerMessage: string): number | undefined {
  const match = /(?:http|status)\s*(?:error\s*)?(\d{3})/.exec(lowerMessage);
  if (!match) return undefined;
  const status = Number(match[1]);
  return Number.isFinite(status) ? status : undefined;
}

export function isAuthError(error: unknown): boolean {
  return isToolSourceError(error) && error.code === 'authorization';
}

export type McpErrorCode = ToolErrorCode;
