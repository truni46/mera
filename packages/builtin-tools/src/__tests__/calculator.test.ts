import { describe, expect, it } from 'vitest';
import { calculatorTool } from '../index';

const evaluate = (input: string) => calculatorTool.execute({ input });

describe('calculator tool', () => {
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
