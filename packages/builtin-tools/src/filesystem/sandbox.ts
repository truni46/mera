import * as fs from 'node:fs/promises';
import type { Stats } from 'node:fs';
import * as path from 'node:path';
import { ToolSourceError } from '@mera/tools';

const MAX_SYMLINK_DEPTH = 40;

/** True when `target` is the root itself or lives below it. */
export function isWithinRoot(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  if (relative === '') return true;
  if (path.isAbsolute(relative)) return false;
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !relative.startsWith('../');
}

/**
 * Resolves a path through the nearest existing ancestor, following symlinks
 * manually so broken links are still checked instead of silently allowed.
 * Returns null when nothing along the path exists (not even a drive root).
 */
async function resolveRealPath(target: string, depth = 0): Promise<string | null> {
  if (depth > MAX_SYMLINK_DEPTH) {
    throw new ToolSourceError('validation', 'Too many symbolic links in path.');
  }

  let current = target;
  const suffix: string[] = [];

  for (;;) {
    let stat: Stats | null = null;
    try {
      stat = await fs.lstat(current);
    } catch (error: unknown) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        throw new ToolSourceError('validation', 'Unable to resolve path safely.');
      }
    }

    if (stat !== null) {
      if (stat.isSymbolicLink()) {
        let link: string;
        try {
          link = await fs.readlink(current);
        } catch (error: unknown) {
          console.error('[builtin-tools] failed to read symbolic link', current, error);
          throw new ToolSourceError('validation', 'Unable to resolve symbolic link safely.');
        }
        const linkTarget = path.resolve(path.dirname(current), link);
        const realTarget = await resolveRealPath(linkTarget, depth + 1);
        if (realTarget === null) return null;
        return suffix.length === 0
          ? realTarget
          : path.join(realTarget, ...[...suffix].reverse());
      }

      try {
        const real = await fs.realpath(current);
        return suffix.length === 0 ? real : path.join(real, ...[...suffix].reverse());
      } catch {
        // The entry vanished or is inaccessible; walk up and verify the ancestor instead.
      }
    }

    const parent = path.dirname(current);
    if (parent === current) return null;
    suffix.push(path.basename(current));
    current = parent;
  }
}

/**
 * Ensures the sandbox root exists and resolves `input` to an absolute path
 * inside it. Absolute paths, traversal escapes and symlink escapes are rejected.
 */
export async function resolveSafePath(rootDir: string, input: string): Promise<string> {
  if (typeof input !== 'string') {
    throw new ToolSourceError('validation', 'Path must be a string.');
  }
  if (input.includes('\0')) {
    throw new ToolSourceError('validation', 'Path contains invalid characters.');
  }
  if (path.isAbsolute(input)) {
    throw new ToolSourceError('validation', 'Path must be relative to the workspace root.');
  }

  const root = path.resolve(rootDir);
  try {
    await fs.mkdir(root, { recursive: true });
  } catch (error: unknown) {
    console.error('[builtin-tools] failed to create workspace root', error);
    throw new ToolSourceError('validation', 'Workspace root is not available.');
  }

  const realRoot = await fs.realpath(root);
  const candidate = path.resolve(root, input === '' ? '.' : input);
  if (!isWithinRoot(root, candidate)) {
    throw new ToolSourceError('validation', 'Path is outside the workspace root.');
  }

  const realTarget = await resolveRealPath(candidate);
  if (realTarget !== null && !isWithinRoot(realRoot, realTarget)) {
    throw new ToolSourceError('validation', 'Path escapes the workspace root through a symbolic link.');
  }

  return candidate;
}

/** Formats an absolute path as a forward-slash path relative to the workspace root. */
export function toRelativePath(rootDir: string, absolutePath: string): string {
  const relative = path.relative(path.resolve(rootDir), absolutePath);
  if (relative === '') return '.';
  return relative.split(path.sep).join('/');
}
