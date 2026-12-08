import type { ToolDefinition } from './tools';
import { ToolRegistry } from './tools';

/**
 * A small arithmetic evaluator for the calculator tool. It is intentionally
 * dependency-free: `mathjs` costs a heavy module load for an expression this
 * covers, and a hand-written parser keeps the surface auditable.
 */
const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log,
  pow: Math.pow,
  min: Math.min,
  max: Math.max,
};

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

type Token = { kind: 'number' | 'ident' | 'operator' | 'paren'; value: string };

const TOKEN_PATTERN = /\s*(\d+\.?\d*|\.\d+|[a-zA-Z_][a-zA-Z0-9_]*|[+\-*/%^(),])/g;

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let cursor = 0;
  TOKEN_PATTERN.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TOKEN_PATTERN.exec(input)) !== null) {
    cursor = TOKEN_PATTERN.lastIndex;
    const value = match[1];
    if (value === undefined) continue;
    if (/^[\d.]/.test(value)) tokens.push({ kind: 'number', value });
    else if (/^[a-zA-Z_]/.test(value)) tokens.push({ kind: 'ident', value });
    else if (value === '(' || value === ')' || value === ',') tokens.push({ kind: 'paren', value });
    else tokens.push({ kind: 'operator', value });
  }

  if (input.slice(cursor).trim() !== '') {
    throw new Error(`unexpected input at "${input.slice(cursor).trim()}"`);
  }
  return tokens;
}

function evaluate(input: string): number {
  const tokens = tokenize(input);
  let position = 0;

  const peek = (): Token | undefined => tokens[position];
  const take = (): Token => {
    const token = tokens[position++];
    if (token === undefined) throw new Error('unexpected end of expression');
    return token;
  };

  function expression(): number {
    let value = term();
    for (;;) {
      const token = peek();
      if (token?.kind === 'operator' && (token.value === '+' || token.value === '-')) {
        take();
        const right = term();
        value = token.value === '+' ? value + right : value - right;
      } else {
        return value;
      }
    }
  }

  function term(): number {
    let value = power();
    for (;;) {
      const token = peek();
      if (token?.kind === 'operator' && ['*', '/', '%'].includes(token.value)) {
        take();
        const right = power();
        if (token.value === '*') value *= right;
        else if (token.value === '/') value /= right;
        else value %= right;
      } else {
        return value;
      }
    }
  }

  function power(): number {
    const base = unary();
    const token = peek();
    if (token?.kind === 'operator' && token.value === '^') {
      take();
      return base ** power();
    }
    return base;
  }

  function unary(): number {
    const token = peek();
    if (token?.kind === 'operator' && (token.value === '-' || token.value === '+')) {
      take();
      const value = unary();
      return token.value === '-' ? -value : value;
    }
    return primary();
  }

  function primary(): number {
    const token = take();

    if (token.kind === 'number') return Number(token.value);

    if (token.kind === 'paren' && token.value === '(') {
      const value = expression();
      const close = take();
      if (close.kind !== 'paren' || close.value !== ')') throw new Error('expected ")"');
      return value;
    }

    if (token.kind === 'ident') {
      const next = peek();
      if (next?.kind === 'paren' && next.value === '(') {
        take();
        const args: number[] = [];
        if (!(peek()?.kind === 'paren' && peek()?.value === ')')) {
          args.push(expression());
          while (peek()?.kind === 'paren' && peek()?.value === ',') {
            take();
            args.push(expression());
          }
        }
        const close = take();
        if (close.kind !== 'paren' || close.value !== ')') throw new Error('expected ")"');
        const fn = FUNCTIONS[token.value];
        if (fn === undefined) throw new Error(`unknown function "${token.value}"`);
        return fn(...args);
      }
      const constant = CONSTANTS[token.value];
      if (constant === undefined) throw new Error(`unknown name "${token.value}"`);
      return constant;
    }

    throw new Error(`unexpected token "${token.value}"`);
  }

  const result = expression();
  if (position !== tokens.length) throw new Error('unexpected trailing input');
  return result;
}

export const calculatorTool: ToolDefinition = {
  name: 'calculator',
  description:
    'Evaluate a mathematical expression. Use it for arithmetic and simple functions (sqrt, abs, round, floor, ceil, sin, cos, tan, log, ln, pow, min, max) rather than computing in your head.',
  parameters: {
    type: 'object',
    properties: {
      input: {
        type: 'string',
        description: 'A mathematical expression, for example "2 * (3 + 4)" or "sqrt(16)".',
      },
    },
    required: ['input'],
    additionalProperties: false,
  },
  execute: async (args) => {
    const input = typeof args.input === 'string' ? args.input : '';
    if (input.trim() === '') return "I don't know how to do that.";
    try {
      return String(evaluate(input));
    } catch {
      return "I don't know how to do that.";
    }
  },
};

export const currentTimeTool: ToolDefinition = {
  name: 'current_time',
  description: 'Get the current date and time in UTC as an ISO 8601 timestamp.',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
  execute: async () => new Date().toISOString(),
};

/** The tools every agent can be granted. */
export function createToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(calculatorTool);
  registry.register(currentTimeTool);
  return registry;
}

export const defaultToolRegistry = createToolRegistry();
