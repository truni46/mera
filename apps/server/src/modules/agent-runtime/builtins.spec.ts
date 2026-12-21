import { describe, expect, it } from 'vitest';
import { calculatorTool, createToolRegistry, currentTimeTool, defaultToolRegistry } from './builtins';

describe('current time tool', () => {
  it('returns an ISO 8601 timestamp', async () => {
    const value = await currentTimeTool.execute({});
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('default registry', () => {
  it('exposes the built-in tools', () => {
    expect(calculatorTool.name).toBe('calculator');
    expect(
      defaultToolRegistry
        .list()
        .map((tool) => tool.name)
        .sort(),
    ).toEqual(['calculator', 'current_time']);
  });

  it('builds an independent registry each call', () => {
    const first = createToolRegistry();
    const second = createToolRegistry();
    expect(first).not.toBe(second);
    expect(first.list()).toHaveLength(2);
  });
});
