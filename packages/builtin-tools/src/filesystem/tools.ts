import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ToolSourceError } from '@mera/tools';
import type { ToolDefinition } from '@mera/tools';
import { escapeRegExp, globToRegExp } from './glob';
import { resolveSafePath, toRelativePath } from './sandbox';

export interface FilesystemToolsOptions {
  rootDir: string;
  maxReadBytes?: number;
  maxWriteBytes?: number;
  maxGrepMatches?: number;
  maxListEntries?: number;
}

export const DEFAULT_MAX_READ_BYTES = 262_144;
export const DEFAULT_MAX_WRITE_BYTES = 1_048_576;
export const DEFAULT_MAX_GREP_MATCHES = 200;
export const DEFAULT_MAX_LIST_ENTRIES = 500;

function positiveLimit(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value <= 0) {
    throw new ToolSourceError('validation', `${name} must be a positive number.`);
  }
  return Math.floor(value);
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string') {
    throw new ToolSourceError('validation', `"${key}" is required and must be a string.`);
  }
  return value;
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new ToolSourceError('validation', `"${key}" must be a string.`);
  }
  return value;
}

function optionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ToolSourceError('validation', `"${key}" must be a number.`);
  }
  return value;
}

function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new ToolSourceError('validation', `"${key}" must be a boolean.`);
  }
  return value;
}

function mapFsError(error: unknown, inputPath: string): ToolSourceError {
  if (error instanceof ToolSourceError) return error;
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOENT') return new ToolSourceError('not_found', `Path not found: ${inputPath}`);
  if (code === 'EACCES' || code === 'EPERM') {
    return new ToolSourceError('authorization', `Permission denied: ${inputPath}`);
  }
  if (code === 'EISDIR' || code === 'ENOTDIR' || code === 'EEXIST' || code === 'ENOTEMPTY') {
    return new ToolSourceError('validation', `Invalid path: ${inputPath}`);
  }
  console.error('[builtin-tools] filesystem operation failed', code ?? 'unknown');
  return new ToolSourceError('unknown', `Filesystem operation failed for ${inputPath}.`);
}

function compareNames(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

async function statOrThrow(target: string, inputPath: string) {
  try {
    return await fs.stat(target);
  } catch (error: unknown) {
    throw mapFsError(error, inputPath);
  }
}

async function readFileCapped(
  filePath: string,
  maxReadBytes: number,
): Promise<{ text: string; size: number; truncated: boolean }> {
  const handle = await fs.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    const length = Math.min(stat.size, maxReadBytes);
    const buffer = Buffer.alloc(length);
    if (length > 0) {
      await handle.read(buffer, 0, length, 0);
    }
    return {
      text: buffer.toString('utf8'),
      size: stat.size,
      truncated: stat.size > maxReadBytes,
    };
  } finally {
    await handle.close();
  }
}

async function writeFileAtomic(target: string, content: string): Promise<void> {
  const directory = path.dirname(target);
  const tempPath = path.join(
    directory,
    `.${path.basename(target)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await fs.writeFile(tempPath, content, { encoding: 'utf8', flag: 'wx' });
    await fs.rename(tempPath, target);
  } catch (error: unknown) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch (cleanupError: unknown) {
      console.error('[builtin-tools] failed to remove temporary file', cleanupError);
    }
    throw error;
  }
}

function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function createUnifiedDiff(relativePath: string, oldText: string, newText: string): string {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');

  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const removed = oldLines.slice(prefix, oldLines.length - suffix);
  const added = newLines.slice(prefix, newLines.length - suffix);
  const oldStart = removed.length === 0 ? prefix : prefix + 1;
  const newStart = added.length === 0 ? prefix : prefix + 1;

  return [
    `--- a/${relativePath}`,
    `+++ b/${relativePath}`,
    `@@ -${oldStart},${removed.length} +${newStart},${added.length} @@`,
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ].join('\n');
}

function countOccurrences(haystack: string, needle: string): number {
  if (needle === '') return 0;
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

export function createFilesystemTools(options: FilesystemToolsOptions): ToolDefinition[] {
  const rootDir = path.resolve(options.rootDir);
  const maxReadBytes = positiveLimit(options.maxReadBytes, DEFAULT_MAX_READ_BYTES, 'maxReadBytes');
  const maxWriteBytes = positiveLimit(options.maxWriteBytes, DEFAULT_MAX_WRITE_BYTES, 'maxWriteBytes');
  const maxGrepMatches = positiveLimit(
    options.maxGrepMatches,
    DEFAULT_MAX_GREP_MATCHES,
    'maxGrepMatches',
  );
  const maxListEntries = positiveLimit(
    options.maxListEntries,
    DEFAULT_MAX_LIST_ENTRIES,
    'maxListEntries',
  );

  const listFiles: ToolDefinition = {
    name: 'list_files',
    description:
      'List files and directories under the workspace root. Directories come first, paths are relative to the workspace root, and files include their size in bytes.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Directory or file path relative to the workspace root. Defaults to ".".',
        },
        depth: {
          type: 'integer',
          minimum: 1,
          description: 'Maximum directory depth to traverse. Defaults to 2.',
        },
        includeHidden: {
          type: 'boolean',
          description: 'Include entries whose names start with a dot. Defaults to false.',
        },
      },
      additionalProperties: false,
    },
    execute: async (args) => {
      const inputPath = optionalString(args, 'path') ?? '.';
      const depthRaw = optionalNumber(args, 'depth') ?? 2;
      if (depthRaw < 1) {
        throw new ToolSourceError('validation', '"depth" must be at least 1.');
      }
      const maxDepth = Math.floor(depthRaw);
      const includeHidden = optionalBoolean(args, 'includeHidden') ?? false;

      const target = await resolveSafePath(rootDir, inputPath);
      const targetStat = await statOrThrow(target, inputPath);

      if (!targetStat.isDirectory()) {
        const relative = toRelativePath(rootDir, target);
        return `${relative} (${targetStat.size} bytes)`;
      }

      const lines: string[] = [];

      const walk = async (directory: string, remainingDepth: number): Promise<void> => {
        let entries;
        try {
          entries = await fs.readdir(directory, { withFileTypes: true });
        } catch (error: unknown) {
          throw mapFsError(error, inputPath);
        }

        const decorated = entries
          .filter((entry) => includeHidden || !entry.name.startsWith('.'))
          .map((entry) => ({
            name: entry.name,
            isDir: entry.isDirectory(),
            isSymlink: entry.isSymbolicLink(),
          }))
          .sort((a, b) => {
            if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
            return compareNames(a.name, b.name);
          });

        for (const entry of decorated) {
          if (lines.length >= maxListEntries) {
            return;
          }

          const fullPath = path.join(directory, entry.name);
          const relative = toRelativePath(rootDir, fullPath);

          if (entry.isDir) {
            lines.push(`${relative}/`);
            if (remainingDepth > 1) {
              await walk(fullPath, remainingDepth - 1);
            }
            continue;
          }

          if (entry.isSymlink) {
            let linkTarget = '';
            try {
              linkTarget = await fs.readlink(fullPath);
            } catch (error: unknown) {
              console.error('[builtin-tools] failed to read symbolic link', error);
            }
            lines.push(`${relative} -> ${linkTarget} (symlink)`);
            continue;
          }

          try {
            const stat = await fs.lstat(fullPath);
            lines.push(`${relative} (${stat.size} bytes)`);
          } catch (error: unknown) {
            console.error('[builtin-tools] failed to stat listed entry', error);
            lines.push(`${relative} (0 bytes)`);
          }
        }
      };

      await walk(target, maxDepth);
      return lines.join('\n');
    },
  };

  const globFiles: ToolDefinition = {
    name: 'glob_files',
    description:
      'Find files and directories whose paths match a glob pattern. Supports **, *, ?, and {a,b}. Returns sorted paths relative to the workspace root.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Glob pattern matched against paths relative to the search directory.',
        },
        path: {
          type: 'string',
          description: 'Directory to search, relative to the workspace root. Defaults to ".".',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          description: 'Maximum number of paths to return. Defaults to the list entry limit.',
        },
      },
      required: ['pattern'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const pattern = requireString(args, 'pattern');
      if (pattern.trim() === '') {
        throw new ToolSourceError('validation', '"pattern" must not be empty.');
      }
      const inputPath = optionalString(args, 'path') ?? '.';
      const limitRaw = optionalNumber(args, 'limit');
      if (limitRaw !== undefined && limitRaw < 1) {
        throw new ToolSourceError('validation', '"limit" must be at least 1.');
      }
      const limit = limitRaw === undefined ? maxListEntries : Math.floor(limitRaw);

      const baseDirectory = await resolveSafePath(rootDir, inputPath);
      const baseStat = await statOrThrow(baseDirectory, inputPath);
      if (!baseStat.isDirectory()) {
        throw new ToolSourceError('validation', `Path is not a directory: ${inputPath}`);
      }

      const matcher = globToRegExp(pattern);
      const matches: string[] = [];

      const walk = async (directory: string): Promise<void> => {
        let entries;
        try {
          entries = await fs.readdir(directory, { withFileTypes: true });
        } catch (error: unknown) {
          throw mapFsError(error, inputPath);
        }
        entries.sort((a, b) => compareNames(a.name, b.name));

        for (const entry of entries) {
          if (entry.name === '.git' || entry.name === 'node_modules') continue;
          if (entry.isSymbolicLink()) continue;

          const fullPath = path.join(directory, entry.name);
          const relativeFromBase = path.relative(baseDirectory, fullPath).split(path.sep).join('/');
          if (matcher.test(relativeFromBase)) {
            matches.push(toRelativePath(rootDir, fullPath));
          }
          if (entry.isDirectory()) {
            await walk(fullPath);
          }
        }
      };

      await walk(baseDirectory);
      matches.sort(compareNames);
      return matches.slice(0, limit).join('\n');
    },
  };

  const grepFiles: ToolDefinition = {
    name: 'grep_files',
    description:
      'Search file contents for a literal string or regular expression. Returns matching lines as "relative:line: text" with optional context lines. Skips .git, node_modules, binary files and files larger than the read limit.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Text or regular expression to search for.',
        },
        path: {
          type: 'string',
          description: 'Directory or file to search, relative to the workspace root. Defaults to ".".',
        },
        glob: {
          type: 'string',
          description: 'Optional glob filter for file paths relative to the search directory.',
        },
        regex: {
          type: 'boolean',
          description: 'Treat pattern as a regular expression. Defaults to false.',
        },
        caseSensitive: {
          type: 'boolean',
          description: 'Use case-sensitive matching. Defaults to true.',
        },
        contextLines: {
          type: 'integer',
          minimum: 0,
          description: 'Number of context lines to include around each match. Defaults to 0.',
        },
        maxMatches: {
          type: 'integer',
          minimum: 1,
          description: 'Maximum number of matching lines to return.',
        },
      },
      required: ['pattern'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const pattern = requireString(args, 'pattern');
      if (pattern === '') {
        throw new ToolSourceError('validation', '"pattern" must not be empty.');
      }
      const inputPath = optionalString(args, 'path') ?? '.';
      const globPattern = optionalString(args, 'glob');
      const useRegex = optionalBoolean(args, 'regex') ?? false;
      const caseSensitive = optionalBoolean(args, 'caseSensitive') ?? true;
      const contextRaw = optionalNumber(args, 'contextLines') ?? 0;
      if (contextRaw < 0) {
        throw new ToolSourceError('validation', '"contextLines" must not be negative.');
      }
      const contextLines = Math.floor(contextRaw);
      const maxMatchesRaw = optionalNumber(args, 'maxMatches');
      if (maxMatchesRaw !== undefined && maxMatchesRaw < 1) {
        throw new ToolSourceError('validation', '"maxMatches" must be at least 1.');
      }
      let remaining = Math.min(
        maxMatchesRaw === undefined ? maxGrepMatches : Math.floor(maxMatchesRaw),
        maxGrepMatches,
      );

      let lineRegex: RegExp;
      try {
        lineRegex = new RegExp(useRegex ? pattern : escapeRegExp(pattern), caseSensitive ? '' : 'i');
      } catch {
        throw new ToolSourceError('validation', 'Invalid regular expression pattern.');
      }

      const globRegex = globPattern !== undefined ? globToRegExp(globPattern) : undefined;
      const target = await resolveSafePath(rootDir, inputPath);
      const targetStat = await statOrThrow(target, inputPath);
      const baseDirectory = targetStat.isDirectory() ? target : path.dirname(target);
      const outputLines: string[] = [];

      const searchFile = async (filePath: string): Promise<void> => {
        if (remaining <= 0) return;
        let stat;
        try {
          stat = await fs.lstat(filePath);
        } catch (error: unknown) {
          console.error('[builtin-tools] failed to inspect file during grep', error);
          return;
        }
        if (!stat.isFile()) return;
        if (stat.size > maxReadBytes) return;

        let buffer: Buffer;
        try {
          buffer = await fs.readFile(filePath);
        } catch (error: unknown) {
          console.error('[builtin-tools] failed to read file during grep', error);
          return;
        }
        if (buffer.includes(0)) return;

        const lines = splitLines(buffer.toString('utf8'));
        if (lines.length === 0) return;

        const matchIndices: number[] = [];
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index] ?? '';
          if (lineRegex.test(line)) {
            matchIndices.push(index);
            remaining -= 1;
            if (remaining <= 0) break;
          }
        }
        if (matchIndices.length === 0) return;

        const relative = toRelativePath(rootDir, filePath);
        const ranges: Array<{ start: number; end: number }> = [];
        for (const index of matchIndices) {
          const start = Math.max(0, index - contextLines);
          const end = Math.min(lines.length - 1, index + contextLines);
          const last = ranges[ranges.length - 1];
          if (last !== undefined && start <= last.end + 1) {
            last.end = Math.max(last.end, end);
          } else {
            ranges.push({ start, end });
          }
        }

        for (const range of ranges) {
          for (let index = range.start; index <= range.end; index += 1) {
            const lineNumber = index + 1;
            const text = lines[index] ?? '';
            outputLines.push(`${relative}:${lineNumber}: ${text}`);
          }
        }
      };

      const searchDirectory = async (directory: string): Promise<void> => {
        if (remaining <= 0) return;
        let entries;
        try {
          entries = await fs.readdir(directory, { withFileTypes: true });
        } catch (error: unknown) {
          throw mapFsError(error, inputPath);
        }
        entries.sort((a, b) => compareNames(a.name, b.name));

        for (const entry of entries) {
          if (remaining <= 0) return;
          if (entry.name === '.git' || entry.name === 'node_modules') continue;
          if (entry.isSymbolicLink()) continue;

          const fullPath = path.join(directory, entry.name);
          if (entry.isDirectory()) {
            await searchDirectory(fullPath);
            continue;
          }
          if (!entry.isFile()) continue;

          const relativeFromBase = path
            .relative(baseDirectory, fullPath)
            .split(path.sep)
            .join('/');
          if (globRegex !== undefined && !globRegex.test(relativeFromBase)) continue;
          await searchFile(fullPath);
        }
      };

      if (targetStat.isDirectory()) {
        await searchDirectory(target);
      } else {
        const relativeFromBase = path.basename(target);
        if (globRegex === undefined || globRegex.test(relativeFromBase)) {
          await searchFile(target);
        }
      }

      return outputLines.join('\n');
    },
  };

  const readFile: ToolDefinition = {
    name: 'read_file',
    description:
      'Read a UTF-8 text file from the workspace with line numbers ("1: ..."). Supports optional line ranges and notes truncation when the file exceeds the read limit.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the workspace root.',
        },
        startLine: {
          type: 'integer',
          minimum: 1,
          description: 'First line to return (1-based).',
        },
        endLine: {
          type: 'integer',
          minimum: 1,
          description: 'Last line to return (1-based, inclusive).',
        },
      },
      required: ['path'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const inputPath = requireString(args, 'path');
      const startLineRaw = optionalNumber(args, 'startLine');
      const endLineRaw = optionalNumber(args, 'endLine');
      if (startLineRaw !== undefined && startLineRaw < 1) {
        throw new ToolSourceError('validation', '"startLine" must be at least 1.');
      }
      if (endLineRaw !== undefined && endLineRaw < 1) {
        throw new ToolSourceError('validation', '"endLine" must be at least 1.');
      }
      const startLine = startLineRaw === undefined ? 1 : Math.floor(startLineRaw);
      const endLine = endLineRaw === undefined ? undefined : Math.floor(endLineRaw);
      if (endLine !== undefined && endLine < startLine) {
        throw new ToolSourceError('validation', '"endLine" must be greater than or equal to "startLine".');
      }

      const filePath = await resolveSafePath(rootDir, inputPath);
      const stat = await statOrThrow(filePath, inputPath);
      if (!stat.isFile()) {
        throw new ToolSourceError('validation', `Path is not a file: ${inputPath}`);
      }

      let result: { text: string; size: number; truncated: boolean };
      try {
        result = await readFileCapped(filePath, maxReadBytes);
      } catch (error: unknown) {
        throw mapFsError(error, inputPath);
      }

      const lines = splitLines(result.text);
      const lastLine = endLine === undefined ? lines.length : Math.min(endLine, lines.length);
      const selected: string[] = [];
      if (startLine <= lines.length) {
        for (let lineNumber = startLine; lineNumber <= lastLine; lineNumber += 1) {
          selected.push(`${lineNumber}: ${lines[lineNumber - 1] ?? ''}`);
        }
      }

      let output = selected.join('\n');
      if (result.truncated) {
        const note = `[truncated: showing first ${maxReadBytes} of ${result.size} bytes]`;
        output = output === '' ? note : `${output}\n${note}`;
      }
      return output;
    },
  };

  const writeFile: ToolDefinition = {
    name: 'write_file',
    description:
      'Write UTF-8 text to a file inside the workspace. Creates parent directories by default and writes atomically via a temporary file.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the workspace root.',
        },
        content: {
          type: 'string',
          description: 'Full file contents to write.',
        },
        createDirs: {
          type: 'boolean',
          description: 'Create missing parent directories. Defaults to true.',
        },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const inputPath = requireString(args, 'path');
      const content = args.content;
      if (typeof content !== 'string') {
        throw new ToolSourceError('validation', '"content" is required and must be a string.');
      }
      const createDirs = optionalBoolean(args, 'createDirs') ?? true;
      const byteLength = Buffer.byteLength(content, 'utf8');
      if (byteLength > maxWriteBytes) {
        throw new ToolSourceError(
          'validation',
          `Content exceeds the maximum write size of ${maxWriteBytes} bytes.`,
        );
      }

      const target = await resolveSafePath(rootDir, inputPath);
      try {
        const existing = await fs.lstat(target);
        if (existing.isDirectory()) {
          throw new ToolSourceError('validation', `Path is a directory: ${inputPath}`);
        }
      } catch (error: unknown) {
        if (error instanceof ToolSourceError) throw error;
        const code = (error as NodeJS.ErrnoException | undefined)?.code;
        if (code !== 'ENOENT') throw mapFsError(error, inputPath);
      }

      const parent = path.dirname(target);
      if (createDirs) {
        try {
          await fs.mkdir(parent, { recursive: true });
        } catch (error: unknown) {
          throw mapFsError(error, inputPath);
        }
      } else {
        let parentStat;
        try {
          parentStat = await fs.stat(parent);
        } catch (error: unknown) {
          throw mapFsError(error, inputPath);
        }
        if (!parentStat.isDirectory()) {
          throw new ToolSourceError('validation', `Parent path is not a directory: ${inputPath}`);
        }
      }

      try {
        await writeFileAtomic(target, content);
      } catch (error: unknown) {
        throw mapFsError(error, inputPath);
      }

      return `Wrote ${byteLength} bytes to ${toRelativePath(rootDir, target)}`;
    },
  };

  const editFile: ToolDefinition = {
    name: 'edit_file',
    description:
      'Replace an exact string in a UTF-8 file. The oldString must match exactly once unless replaceAll is true. Preserves the file line endings and returns a unified diff summary.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the workspace root.',
        },
        oldString: {
          type: 'string',
          description: 'Exact text to replace.',
        },
        newString: {
          type: 'string',
          description: 'Replacement text.',
        },
        replaceAll: {
          type: 'boolean',
          description: 'Replace every occurrence instead of requiring a unique match. Defaults to false.',
        },
      },
      required: ['path', 'oldString', 'newString'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const inputPath = requireString(args, 'path');
      const oldString = requireString(args, 'oldString');
      const newString = requireString(args, 'newString');
      const replaceAll = optionalBoolean(args, 'replaceAll') ?? false;
      if (oldString === '') {
        throw new ToolSourceError('validation', '"oldString" must not be empty.');
      }

      const target = await resolveSafePath(rootDir, inputPath);
      const stat = await statOrThrow(target, inputPath);
      if (!stat.isFile()) {
        throw new ToolSourceError('validation', `Path is not a file: ${inputPath}`);
      }
      if (stat.size > maxReadBytes) {
        throw new ToolSourceError(
          'validation',
          `File exceeds the maximum read size of ${maxReadBytes} bytes.`,
        );
      }

      let content: string;
      try {
        content = await fs.readFile(target, 'utf8');
      } catch (error: unknown) {
        throw mapFsError(error, inputPath);
      }

      const eol = content.includes('\r\n') ? '\r\n' : '\n';
      const normalizedContent = content.replace(/\r\n/g, '\n');
      const normalizedOld = oldString.replace(/\r\n/g, '\n');
      const normalizedNew = newString.replace(/\r\n/g, '\n');

      const occurrences = countOccurrences(normalizedContent, normalizedOld);
      if (occurrences === 0) {
        throw new ToolSourceError('validation', 'oldString was not found in the file.');
      }
      if (occurrences > 1 && !replaceAll) {
        throw new ToolSourceError(
          'validation',
          `oldString matched ${occurrences} times; provide more context or set replaceAll to true.`,
        );
      }

      let updatedNormalized: string;
      if (replaceAll) {
        updatedNormalized = normalizedContent.split(normalizedOld).join(normalizedNew);
      } else {
        const matchIndex = normalizedContent.indexOf(normalizedOld);
        updatedNormalized =
          normalizedContent.slice(0, matchIndex) +
          normalizedNew +
          normalizedContent.slice(matchIndex + normalizedOld.length);
      }

      if (updatedNormalized === normalizedContent) {
        return `No changes made to ${toRelativePath(rootDir, target)}.`;
      }

      const updated = eol === '\r\n' ? updatedNormalized.replace(/\n/g, '\r\n') : updatedNormalized;
      const byteLength = Buffer.byteLength(updated, 'utf8');
      if (byteLength > maxWriteBytes) {
        throw new ToolSourceError(
          'validation',
          `Resulting file exceeds the maximum write size of ${maxWriteBytes} bytes.`,
        );
      }

      try {
        await writeFileAtomic(target, updated);
      } catch (error: unknown) {
        throw mapFsError(error, inputPath);
      }

      return createUnifiedDiff(toRelativePath(rootDir, target), normalizedContent, updatedNormalized);
    },
  };

  const deleteFile: ToolDefinition = {
    name: 'delete_file',
    description: 'Delete a single file inside the workspace. Directories cannot be deleted.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the workspace root.',
        },
      },
      required: ['path'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const inputPath = requireString(args, 'path');
      const target = await resolveSafePath(rootDir, inputPath);
      let stat;
      try {
        stat = await fs.lstat(target);
      } catch (error: unknown) {
        throw mapFsError(error, inputPath);
      }
      if (stat.isDirectory()) {
        throw new ToolSourceError('validation', 'delete_file can only delete files, not directories.');
      }
      try {
        await fs.unlink(target);
      } catch (error: unknown) {
        throw mapFsError(error, inputPath);
      }
      return `Deleted ${toRelativePath(rootDir, target)}`;
    },
  };

  return [listFiles, globFiles, grepFiles, readFile, writeFile, editFile, deleteFile];
}
