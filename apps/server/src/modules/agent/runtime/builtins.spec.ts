import { describe, expect, it } from 'vitest';
import {
  calculatorTool,
  createToolRegistry,
  currentTimeTool,
  defaultToolRegistry,
} from './builtins';

describe('calculator tool', () => {
  const evaluate = (input: string) => calculatorTool.execute({ input });

  it('evaluates arithmetic with precedence and parentheses', async () => {
    expect(await evaluate('2 * (3 + 4)')).toBe('14');
    expect(await evaluate('-3 + 5')).toBe('2');
    expect(await evaluate('2 ^ 10')).toBe('1024');
    expect(await evaluate('7 % 4')).toBe('3');
  });

  it('evaluates functions and constants', async () => {
    expect(await evaluate('sqrt(16)')).toBe('4');
    expect(await evaluate('pow(2, 8)')).toBe('256');
    expect(await evaluate('min(3, 1, 2)')).toBe('1');
    expect(await evaluate('pi')).toBe(String(Math.PI));
  });

  it('answers with a refusal on input it cannot parse', async () => {
    expect(await evaluate('hello world')).toBe("I don't know how to do that.");
    expect(await evaluate('1 +')).toBe("I don't know how to do that.");
    expect(await evaluate('')).toBe("I don't know how to do that.");
  });
});

describe('current time tool', () => {
  it('returns an ISO 8601 timestamp', async () => {
    const value = await currentTimeTool.execute({});
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('default registry', () => {
  it('exposes the built-in tools', () => {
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
