import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ToolSourceError } from '@mera/tools';
import type { ToolDescriptor } from '@mera/tools';
import {
  createBuiltinToolSource,
  createFilesystemToolSource,
  FILESYSTEM_WRITE_TOOLS,
} from '../index';
import type { ToolDefinition, ToolSourceContext } from '../index';

const context: ToolSourceContext = { userId: 'user-1' };

const echoTool: ToolDefinition = {
  name: 'echo',
  description: 'Echo text.',
  parameters: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
  },
  execute: (args) => String(args.text),
};

const writeTool: ToolDefinition = {
  name: 'write_thing',
  description: 'Write something.',
  parameters: { type: 'object', properties: {} },
  execute: () => 'written',
};

const failingTool: ToolDefinition = {
  name: 'failing',
  description: 'Always fails.',
  parameters: { type: 'object', properties: {} },
  execute: () => {
    throw new ToolSourceError('validation', 'boom');
  },
};

describe('createBuiltinToolSource', () => {
  it('builds descriptors with builtin wire names and default auto permission', async () => {
    const source = createBuiltinToolSource([echoTool, writeTool], {
      permissions: { write_thing: 'needs_approval' },
      descriptors: { write_thing: { displayName: 'Write Thing' } },
    });

    expect(source.kind).toBe('builtin');
    expect(source.id).toBe('builtin');

    const descriptors = await source.listTools(context);
    expect(descriptors.map((descriptor) => descriptor.name)).toEqual(['echo', 'write_thing']);

    const echo = descriptors[0] as ToolDescriptor;
    expect(echo).toMatchObject({
      name: 'echo',
      source: 'builtin',
      sourceId: 'builtin',
      originalName: 'echo',
      permission: 'auto',
    });
    const write = descriptors[1] as ToolDescriptor;
    expect(write).toMatchObject({
      name: 'write_thing',
      source: 'builtin',
      sourceId: 'builtin',
      originalName: 'write_thing',
      permission: 'needs_approval',
      displayName: 'Write Thing',
    });
  });

  it('supports a custom source id without prefixing builtin wire names', async () => {
    const source = createBuiltinToolSource([echoTool], { id: 'custom' });
    expect(source.id).toBe('custom');
    const [descriptor] = await source.listTools(context);
    expect(descriptor?.name).toBe('echo');
    expect(descriptor?.sourceId).toBe('custom');
  });

  it('executes definitions and propagates errors', async () => {
    const source = createBuiltinToolSource([echoTool, failingTool]);
    const descriptors = await source.listTools(context);
    const echo = descriptors.find((descriptor) => descriptor.name === 'echo');
    const failing = descriptors.find((descriptor) => descriptor.name === 'failing');
    if (echo === undefined || failing === undefined) throw new Error('descriptors missing');

    expect(await source.execute(echo, { text: 'hi' }, context)).toBe('hi');
    await expect(source.execute(failing, {}, context)).rejects.toBeInstanceOf(ToolSourceError);
    await expect(
      source.execute({ ...echo, name: 'missing', originalName: 'missing' }, {}, context),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('createFilesystemToolSource', () => {
  let workspace = '';
  let rootDir = '';

  beforeAll(async () => {
    workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'mera-fs-source-'));
    rootDir = path.join(workspace, 'root');
  });

  afterAll(async () => {
    await fs.rm(workspace, { recursive: true, force: true });
  });

  it('exposes read tools as auto and write tools as needs_approval', async () => {
    const source = createFilesystemToolSource({ rootDir });
    expect(source.kind).toBe('builtin');
    expect(source.id).toBe('builtin');
    expect([...FILESYSTEM_WRITE_TOOLS].sort()).toEqual(['delete_file', 'edit_file', 'write_file']);

    const descriptors = await source.listTools(context);
    const byName = new Map(descriptors.map((descriptor) => [descriptor.name, descriptor]));
    expect([...byName.keys()].sort()).toEqual([
      'delete_file',
      'edit_file',
      'glob_files',
      'grep_files',
      'list_files',
      'read_file',
      'write_file',
    ]);
    for (const name of ['list_files', 'glob_files', 'grep_files', 'read_file']) {
      expect(byName.get(name)?.permission).toBe('auto');
    }
    for (const name of FILESYSTEM_WRITE_TOOLS) {
      expect(byName.get(name)?.permission).toBe('needs_approval');
      expect(byName.get(name)?.sourceId).toBe('builtin');
      expect(byName.get(name)?.originalName).toBe(name);
    }

    const writeDescriptor = byName.get('write_file');
    if (writeDescriptor === undefined) throw new Error('write_file descriptor missing');
    await source.execute(
      writeDescriptor,
      { path: 'nested/hello.txt', content: 'hi' },
      context,
    );
    const readDescriptor = byName.get('read_file');
    if (readDescriptor === undefined) throw new Error('read_file descriptor missing');
    expect(await source.execute(readDescriptor, { path: 'nested/hello.txt' }, context)).toBe(
      '1: hi',
    );
  });
});
