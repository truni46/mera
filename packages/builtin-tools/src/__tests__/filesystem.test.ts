import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ToolSourceError } from '@mera/tools';
import { createFilesystemTools } from '../index';
import type { ToolDefinition } from '../index';

let workspace = '';
let rootDir = '';

function toolMap(definitions: ToolDefinition[]): Map<string, ToolDefinition> {
  return new Map(definitions.map((definition) => [definition.name, definition]));
}

async function call(
  name: string,
  args: Record<string, unknown>,
  definitions: Map<string, ToolDefinition> = toolMap(createFilesystemTools({ rootDir })),
): Promise<string> {
  const tool = definitions.get(name);
  if (tool === undefined) throw new Error(`Missing tool: ${name}`);
  const result = await tool.execute(args);
  return typeof result === 'string' ? result : result.output;
}

async function expectToolError(
  promise: Promise<unknown>,
  code: string,
  messagePart?: string,
): Promise<void> {
  try {
    await promise;
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(ToolSourceError);
    if (!(error instanceof ToolSourceError)) return;
    expect(error.code).toBe(code);
    if (messagePart !== undefined) expect(error.message).toContain(messagePart);
    return;
  }
  throw new Error('Expected the tool call to reject.');
}

async function seedFiles(): Promise<void> {
  await fs.mkdir(path.join(rootDir, 'src', 'nested'), { recursive: true });
  await fs.mkdir(path.join(rootDir, 'node_modules', 'pkg'), { recursive: true });
  await fs.writeFile(path.join(rootDir, 'hello.txt'), 'line1\nline2\nline3\n', 'utf8');
  await fs.writeFile(path.join(rootDir, 'grep.txt'), 'Alpha\nbeta needle\ngamma\nneedle again\n', 'utf8');
  await fs.writeFile(path.join(rootDir, '.hidden.txt'), 'hidden\n', 'utf8');
  await fs.writeFile(path.join(rootDir, 'README.md'), '# readme\n', 'utf8');
  await fs.writeFile(path.join(rootDir, 'src', 'a.ts'), 'export const a = 1;\n', 'utf8');
  await fs.writeFile(path.join(rootDir, 'src', 'nested', 'b.ts'), 'export const b = 2;\n', 'utf8');
  await fs.writeFile(path.join(rootDir, 'src', 'util.js'), 'export const u = 0;\n', 'utf8');
  await fs.writeFile(
    path.join(rootDir, 'node_modules', 'pkg', 'index.ts'),
    'needle inside node_modules\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(rootDir, 'binary.bin'),
    Buffer.from([110, 101, 101, 100, 108, 101, 0, 110, 101, 101, 100, 108, 101]),
  );
}

beforeAll(async () => {
  workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'mera-fs-'));
  rootDir = path.join(workspace, 'root');
  await fs.mkdir(rootDir, { recursive: true });
  await fs.writeFile(path.join(workspace, 'outside.txt'), 'outside secret\n', 'utf8');
});

beforeEach(async () => {
  await fs.rm(rootDir, { recursive: true, force: true });
  await fs.mkdir(rootDir, { recursive: true });
  await seedFiles();
});

afterAll(async () => {
  await fs.rm(workspace, { recursive: true, force: true });
});

describe('filesystem read tools', () => {
  it('reads files with line numbers and optional line ranges', async () => {
    const full = await call('read_file', { path: 'hello.txt' });
    expect(full).toBe('1: line1\n2: line2\n3: line3');

    const range = await call('read_file', { path: 'hello.txt', startLine: 2, endLine: 3 });
    expect(range).toBe('2: line2\n3: line3');
  });

  it('lists entries with directories first, relative paths and sizes', async () => {
    const output = await call('list_files', { path: '.', depth: 1 });
    expect(output).toContain('src/');
    expect(output).toContain('hello.txt (18 bytes)');
    expect(output).not.toContain('.hidden.txt');
    expect(output.indexOf('src/')).toBeLessThan(output.indexOf('README.md'));

    const withHidden = await call('list_files', { path: '.', depth: 1, includeHidden: true });
    expect(withHidden).toContain('.hidden.txt');
  });

  it('caps list entries at maxListEntries', async () => {
    const definitions = toolMap(createFilesystemTools({ rootDir, maxListEntries: 2 }));
    const output = await call('list_files', { path: '.', depth: 1 }, definitions);
    expect(output.split('\n')).toHaveLength(2);
  });

  it('creates the root lazily when it does not exist yet', async () => {
    const lazyRoot = path.join(workspace, 'lazy-root');
    const definitions = toolMap(createFilesystemTools({ rootDir: lazyRoot }));
    expect(await call('list_files', {}, definitions)).toBe('');
    const stat = await fs.stat(lazyRoot);
    expect(stat.isDirectory()).toBe(true);
  });

  it('matches glob patterns including **, ?, and braces', async () => {
    const output = await call('glob_files', { pattern: '**/*.ts' });
    expect(output.split('\n')).toEqual(['src/a.ts', 'src/nested/b.ts']);

    const brace = await call('glob_files', { pattern: 'src/*.{ts,js}' });
    expect(brace.split('\n')).toEqual(['src/a.ts', 'src/util.js']);

    const question = await call('glob_files', { pattern: 'src/?.ts' });
    expect(question).toBe('src/a.ts');

    const limited = await call('glob_files', { pattern: '**/*.ts', limit: 1 });
    expect(limited).toBe('src/a.ts');
  });

  it('greps files, supports regex/case/context and skips binary/node_modules', async () => {
    const matches = await call('grep_files', { pattern: 'needle' });
    expect(matches).toBe('grep.txt:2: beta needle\ngrep.txt:4: needle again');

    const caseMiss = await call('grep_files', { pattern: 'alpha' });
    expect(caseMiss).toBe('');
    const caseInsensitive = await call('grep_files', { pattern: 'alpha', caseSensitive: false });
    expect(caseInsensitive).toBe('grep.txt:1: Alpha');

    const regex = await call('grep_files', { pattern: 'ne+dle', regex: true, glob: 'grep.txt' });
    expect(regex.split('\n')).toHaveLength(2);

    const context = await call('grep_files', { pattern: 'beta needle', contextLines: 1 });
    expect(context).toContain('grep.txt:1: Alpha');
    expect(context).toContain('grep.txt:2: beta needle');
    expect(context).toContain('grep.txt:3: gamma');
  });

  it('caps grep matches and skips files over the read limit', async () => {
    const definitions = toolMap(createFilesystemTools({ rootDir, maxGrepMatches: 1 }));
    const capped = await call('grep_files', { pattern: 'needle' }, definitions);
    expect(capped).toBe('grep.txt:2: beta needle');

    const smallRead = toolMap(
      createFilesystemTools({ rootDir, maxReadBytes: 5, maxWriteBytes: 10 }),
    );
    expect(await call('grep_files', { pattern: 'needle' }, smallRead)).toBe('');
  });

  it('notes truncation when a file exceeds maxReadBytes', async () => {
    const definitions = toolMap(createFilesystemTools({ rootDir, maxReadBytes: 5 }));
    const output = await call('read_file', { path: 'hello.txt' }, definitions);
    expect(output).toContain('1: line1');
    expect(output).toContain('[truncated: showing first 5 of 18 bytes]');
  });
});

describe('filesystem sandbox', () => {
  it('rejects traversal and absolute paths', async () => {
    const defs = toolMap(createFilesystemTools({ rootDir }));
    await expectToolError(call('read_file', { path: '../outside.txt' }, defs), 'validation');
    await expectToolError(
      call('read_file', { path: path.join(rootDir, 'hello.txt') }, defs),
      'validation',
    );
    await expectToolError(call('list_files', { path: '..' }, defs), 'validation');
    await expectToolError(call('glob_files', { pattern: '**', path: '..' }, defs), 'validation');
    await expectToolError(call('write_file', { path: '../escape.txt', content: 'x' }, defs), 'validation');
    await expectToolError(call('delete_file', { path: '../outside.txt' }, defs), 'validation');

    const outside = await fs.readFile(path.join(workspace, 'outside.txt'), 'utf8');
    expect(outside).toBe('outside secret\n');
    await expect(fs.access(path.join(workspace, 'escape.txt'))).rejects.toThrow();
  });

  it('blocks symlink escapes when the platform allows creating symlinks', async () => {
    const defs = toolMap(createFilesystemTools({ rootDir }));
    const linkPath = path.join(rootDir, 'escape-link.txt');
    try {
      await fs.symlink(path.join(workspace, 'outside.txt'), linkPath, 'file');
    } catch (error: unknown) {
      const code = (error as NodeJS.ErrnoException).code;
      if (process.platform === 'win32' && (code === 'EPERM' || code === 'EACCES')) {
        return;
      }
      throw error;
    }

    await expectToolError(call('read_file', { path: 'escape-link.txt' }, defs), 'validation');
    await expectToolError(
      call('write_file', { path: 'escape-link.txt', content: 'changed' }, defs),
      'validation',
    );
    const outside = await fs.readFile(path.join(workspace, 'outside.txt'), 'utf8');
    expect(outside).toBe('outside secret\n');
  });
});

describe('filesystem write tools', () => {
  it('writes files atomically and creates parent directories', async () => {
    const defs = toolMap(createFilesystemTools({ rootDir }));
    const result = await call(
      'write_file',
      { path: 'created/nested/out.txt', content: 'hello world' },
      defs,
    );
    expect(result).toContain('created/nested/out.txt');
    expect(await fs.readFile(path.join(rootDir, 'created', 'nested', 'out.txt'), 'utf8')).toBe(
      'hello world',
    );
    const entries = await fs.readdir(path.join(rootDir, 'created', 'nested'));
    expect(entries).toEqual(['out.txt']);

    await expectToolError(
      call('write_file', { path: 'missing/out.txt', content: 'x', createDirs: false }, defs),
      'not_found',
    );
  });

  it('edits unique strings and refuses ambiguous replacements', async () => {
    const defs = toolMap(createFilesystemTools({ rootDir }));
    await fs.writeFile(path.join(rootDir, 'edit.txt'), 'one\ntwo\nthree\n', 'utf8');
    const diff = await call('edit_file', { path: 'edit.txt', oldString: 'two', newString: 'TWO' }, defs);
    expect(diff).toContain('--- a/edit.txt');
    expect(diff).toContain('-two');
    expect(diff).toContain('+TWO');
    expect(await fs.readFile(path.join(rootDir, 'edit.txt'), 'utf8')).toBe('one\nTWO\nthree\n');

    await fs.writeFile(path.join(rootDir, 'dup.txt'), 'x\nx\n', 'utf8');
    await expectToolError(
      call('edit_file', { path: 'dup.txt', oldString: 'x', newString: 'y' }, defs),
      'validation',
    );
    await call('edit_file', { path: 'dup.txt', oldString: 'x', newString: 'y', replaceAll: true }, defs);
    expect(await fs.readFile(path.join(rootDir, 'dup.txt'), 'utf8')).toBe('y\ny\n');

    await expectToolError(
      call('edit_file', { path: 'edit.txt', oldString: 'missing', newString: 'x' }, defs),
      'validation',
    );
  });

  it('preserves CRLF line endings during edits', async () => {
    const defs = toolMap(createFilesystemTools({ rootDir }));
    const file = path.join(rootDir, 'crlf.txt');
    await fs.writeFile(file, 'a\r\nb\r\n', 'utf8');
    await call('edit_file', { path: 'crlf.txt', oldString: 'a\nb', newString: 'A\nB' }, defs);
    expect(await fs.readFile(file, 'utf8')).toBe('A\r\nB\r\n');
  });

  it('enforces the maximum write size', async () => {
    const defs = toolMap(createFilesystemTools({ rootDir, maxWriteBytes: 10 }));
    await expectToolError(
      call('write_file', { path: 'too-big.txt', content: '12345678901' }, defs),
      'validation',
    );
  });

  it('deletes files but not directories', async () => {
    const defs = toolMap(createFilesystemTools({ rootDir }));
    const result = await call('delete_file', { path: 'hello.txt' }, defs);
    expect(result).toContain('hello.txt');
    await expect(fs.access(path.join(rootDir, 'hello.txt'))).rejects.toThrow();

    await expectToolError(call('delete_file', { path: 'src' }, defs), 'validation');
    await expectToolError(call('delete_file', { path: 'missing.txt' }, defs), 'not_found');
  });
});
