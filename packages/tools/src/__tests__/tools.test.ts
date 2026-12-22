import { describe, expect, it } from 'vitest';
import {
  buildWireName,
  defaultPermissionForCategory,
  errorToToolResult,
  hashedSegment,
  parseWireName,
  ToolRegistry,
  ToolSourceError,
} from '../index';
import type { ToolDefinition } from '../index';

describe('wire naming', () => {
  it('builds and parses deterministic wire names', () => {
    const name = buildWireName('google-workspace', 'calendar_create_event');
    expect(name).toBe('google-workspace____calendar_create_event');
    expect(parseWireName(name)).toEqual({
      sourceSegment: 'google-workspace',
      toolSegment: 'calendar_create_event',
    });
  });

  it('hashes invalid or over-long segments', () => {
    const long = 'a'.repeat(41);
    expect(buildWireName('bad source', long)).toBe(
      `${hashedSegment('bad source')}____${hashedSegment(long)}`,
    );
    expect(buildWireName('1starts', 'ok')).toBe(`${hashedSegment('1starts')}____ok`);
  });

  it('returns null for names without a separator', () => {
    expect(parseWireName('calculator')).toBeNull();
  });
});

describe('permissions', () => {
  it('auto-runs reads and asks for writes/deletes', () => {
    expect(defaultPermissionForCategory('read')).toBe('auto');
    expect(defaultPermissionForCategory('write')).toBe('needs_approval');
    expect(defaultPermissionForCategory('delete')).toBe('needs_approval');
  });
});

describe('ToolRegistry', () => {
  const tool = (name: string): ToolDefinition => ({
    name,
    description: name,
    parameters: { type: 'object', properties: {} },
    execute: () => name,
  });

  it('resolves only granted names', () => {
    const registry = new ToolRegistry();
    registry.register(tool('a'));
    registry.register(tool('b'));
    expect(registry.resolve(['a', 'missing']).map((item) => item.name)).toEqual(['a']);
  });

  it('rejects duplicate registration', () => {
    const registry = new ToolRegistry();
    registry.register(tool('a'));
    expect(() => registry.register(tool('a'))).toThrow('Tool already registered: a');
  });
});

describe('ToolSourceError', () => {
  it('maps errors to safe results with retryability', () => {
    expect(errorToToolResult(new ToolSourceError('timeout', 'slow', { retryable: false }))).toEqual({
      output: 'Error (timeout): slow',
      error: true,
      retryable: false,
    });
    expect(errorToToolResult(new Error('boom'))).toEqual({
      output: 'Error: boom',
      error: true,
      retryable: false,
    });
  });
});
