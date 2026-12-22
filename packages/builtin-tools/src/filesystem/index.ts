import { createBuiltinToolSource } from '../source';
import { createFilesystemTools } from './tools';
import type { FilesystemToolsOptions } from './tools';
import type { ToolPermission, ToolSource } from '@mera/tools';

export const FILESYSTEM_WRITE_TOOLS: ReadonlySet<string> = new Set([
  'write_file',
  'edit_file',
  'delete_file',
]);

export { createFilesystemTools } from './tools';
export type { FilesystemToolsOptions } from './tools';
export { isWithinRoot, resolveSafePath, toRelativePath } from './sandbox';
export { escapeRegExp, globToRegExp } from './glob';

/** Builds the filesystem ToolSource with write tools gated behind approval. */
export function createFilesystemToolSource(options: FilesystemToolsOptions): ToolSource {
  const permissions: Record<string, ToolPermission> = {};
  for (const name of FILESYSTEM_WRITE_TOOLS) {
    permissions[name] = 'needs_approval';
  }
  return createBuiltinToolSource(createFilesystemTools(options), {
    id: 'builtin',
    permissions,
  });
}
