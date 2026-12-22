/** Escapes regex special characters in a literal string. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitBraceAlternatives(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of inner) {
    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

function translateGlob(pattern: string): string {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === undefined) continue;

    if (char === '*') {
      let end = index;
      while (pattern[end] === '*') end += 1;
      const isGlobstar = end - index >= 2;
      if (isGlobstar) {
        if (pattern[end] === '/') {
          source += '(?:.*/)?';
          index = end;
        } else {
          source += '.*';
          index = end - 1;
        }
      } else {
        source += '[^/]*';
      }
      continue;
    }

    if (char === '?') {
      source += '[^/]';
      continue;
    }

    if (char === '{') {
      const close = pattern.indexOf('}', index + 1);
      if (close === -1) {
        source += '\\{';
        continue;
      }
      const inner = pattern.slice(index + 1, close);
      const alternatives = splitBraceAlternatives(inner).map((part) => translateGlob(part));
      source += `(?:${alternatives.join('|')})`;
      index = close;
      continue;
    }

    if ('+|()^$.[]\\'.includes(char)) {
      source += `\\${char}`;
    } else {
      source += char;
    }
  }
  return source;
}

/**
 * Compiles a glob pattern supporting `**`, `*`, `?` and `{a,b}` into a regular
 * expression matched against forward-slash relative paths.
 */
export function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
  return new RegExp(`^${translateGlob(normalized)}$`);
}
