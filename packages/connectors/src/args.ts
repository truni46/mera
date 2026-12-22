import { ToolSourceError } from '@mera/tools';

/** Creates a non-retryable validation error for bad tool arguments. */
export function validationError(message: string): ToolSourceError {
  return new ToolSourceError('validation', message, { retryable: false });
}

export function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw validationError(`"${key}" is required and must be a non-empty string.`);
  }
  return value;
}

export function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw validationError(`"${key}" must be a string.`);
  }
  return value;
}

export function optionalNonEmptyString(
  args: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = optionalString(args, key);
  if (value === undefined) return undefined;
  if (value.trim() === '') throw validationError(`"${key}" must not be empty.`);
  return value;
}

export function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') throw validationError(`"${key}" must be a boolean.`);
  return value;
}

export function optionalInteger(
  args: Record<string, unknown>,
  key: string,
  bounds: { min?: number; max?: number } = {},
): number | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw validationError(`"${key}" must be an integer.`);
  }
  if (bounds.min !== undefined && value < bounds.min) {
    throw validationError(`"${key}" must be at least ${bounds.min}.`);
  }
  if (bounds.max !== undefined && value > bounds.max) {
    throw validationError(`"${key}" must be at most ${bounds.max}.`);
  }
  return value;
}

/** Accepts a string, a string array, or a comma-separated string. */
export function optionalStringList(
  args: Record<string, unknown>,
  key: string,
): string[] | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const items = value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== '');
    return items;
  }
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (const item of value) {
      if (typeof item !== 'string') {
        throw validationError(`"${key}" must be a string or an array of strings.`);
      }
      if (item.trim() !== '') items.push(item.trim());
    }
    return items;
  }
  throw validationError(`"${key}" must be a string or an array of strings.`);
}

export function requireStringList(args: Record<string, unknown>, key: string): string[] {
  const items = optionalStringList(args, key);
  if (items === undefined || items.length === 0) {
    throw validationError(`"${key}" is required and must contain at least one string.`);
  }
  return items;
}

/** Accepts either a single string or an array of strings as recipients. */
export function requireStringOrList(args: Record<string, unknown>, key: string): string[] {
  const items = requireStringList(args, key);
  return items;
}

export function isRecordValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function requireRecord(
  args: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  const value = args[key];
  if (!isRecordValue(value) || Object.keys(value).length === 0) {
    throw validationError(`"${key}" is required and must be a non-empty object.`);
  }
  return value;
}

export function optionalRecord(
  args: Record<string, unknown>,
  key: string,
): Record<string, unknown> | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (!isRecordValue(value)) throw validationError(`"${key}" must be an object.`);
  return value;
}

const RFC3339_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

/** Validates an IANA time zone name used for timezone-aware tools. */
export function validateTimeZone(value: string, field: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
  } catch {
    throw validationError(
      `"${field}" must be a valid IANA time zone, for example "America/New_York".`,
    );
  }
  return value;
}

/** Validates an RFC3339 timestamp that includes an explicit offset. */
export function validateRfc3339(value: string, field: string): string {
  if (!RFC3339_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
    throw validationError(
      `"${field}" must be an RFC3339 timestamp with an offset, for example "2026-01-15T09:00:00Z".`,
    );
  }
  return value;
}

export function requireTimeZone(args: Record<string, unknown>, key = 'timeZone'): string {
  return validateTimeZone(requireString(args, key), key);
}

export function requireRfc3339(args: Record<string, unknown>, key: string): string {
  return validateRfc3339(requireString(args, key), key);
}

export function optionalRfc3339(args: Record<string, unknown>, key: string): string | undefined {
  const value = optionalString(args, key);
  if (value === undefined) return undefined;
  return validateRfc3339(value, key);
}
