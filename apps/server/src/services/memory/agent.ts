import { env } from '@mera/config';
import {
  findMemoryById,
  insertMemory,
  insertMemoryOperation,
  listMemoriesByUser,
  softDeleteMemoryById,
  updateMemoryById,
  type Database,
} from '@mera/db';
import { MEMORY_AGENT_SYSTEM_PROMPT } from '@mera/prompts';
import { ToolRegistry } from '@mera/agent-runtime';
import type { AgentEvent, AgentMessage } from '@mera/agent-runtime';
import { streamAgent } from '../../integrations/agent-runtime';
import { getEmbeddingClient } from '../../integrations/ai/embeddings';
import { recallMemories } from './recall';

const LIST_LIMIT = 50;
const RECURSION_LIMIT = 8;

function json(value: unknown): string {
  return JSON.stringify(value);
}

function stringArg(args: Record<string, unknown>, key: string): string | undefined {
  return typeof args[key] === 'string' ? args[key] : undefined;
}

function stringListArg(args: Record<string, unknown>, key: string): string[] | undefined {
  const value = args[key];
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string');
}

/**
 * The tools the Memory Agent may call, bound to one user so a run can only touch
 * that user's memories. Each change is recorded as an `agent` operation.
 */
export function createMemoryToolRegistry(db: Database, userId: string): ToolRegistry {
  const registry = new ToolRegistry();

  registry.register({
    name: 'list_memories',
    description: 'List what you currently remember about the user, newest first.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number', description: 'How many memories to list (max 100).' } },
      additionalProperties: false,
    },
    execute: async (args) => {
      const raw = typeof args.limit === 'number' ? args.limit : LIST_LIMIT;
      const limit = Math.min(Math.max(1, Math.trunc(raw)), 100);
      const rows = await listMemoriesByUser(db, userId, limit);
      return json(
        rows.map((row) => ({
          id: row.id,
          title: row.title,
          summary: row.summary,
          tags: row.tags,
          state: row.state,
        })),
      );
    },
  });

  registry.register({
    name: 'search_memories',
    description: 'Find the memories most relevant to a query.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const query = stringArg(args, 'query') ?? '';
      const memories = await recallMemories(db, userId, query);
      return json(memories.map((memory) => ({ id: memory.id, summary: memory.text })));
    },
  });

  registry.register({
    name: 'create_memory',
    description: 'Save a new memory about the user when they ask you to remember something.',
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One sentence, third person, about the user.' },
        title: { type: 'string' },
        details: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const summary = (stringArg(args, 'summary') ?? '').trim();
      if (summary === '') return 'Error: summary is required';

      const vector = (await getEmbeddingClient().embed([summary]))[0] ?? null;
      const memory = await insertMemory(db, {
        userId,
        title: stringArg(args, 'title') ?? null,
        summary,
        summaryVector: vector,
        details: stringArg(args, 'details') ?? null,
        tags: stringListArg(args, 'tags') ?? [],
        state: 'active',
        capturedAt: new Date(),
      });
      await insertMemoryOperation(db, {
        userId,
        op: 'create',
        actor: 'agent',
        targets: { memoryId: memory.id },
        after: { summary },
        gate: 'agent',
        state: 'applied',
      });
      return json({ id: memory.id, summary });
    },
  });

  registry.register({
    name: 'update_memory',
    description: 'Edit an existing memory (summary, title, details or tags).',
    parameters: {
      type: 'object',
      properties: {
        memoryId: { type: 'string' },
        summary: { type: 'string' },
        title: { type: 'string' },
        details: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['memoryId'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const memoryId = stringArg(args, 'memoryId') ?? '';
      const existing = await findMemoryById(db, memoryId);
      if (existing === null || existing.userId !== userId || existing.isDeleted === true) {
        return 'Error: memory not found';
      }

      const summary = stringArg(args, 'summary')?.trim();
      const vector =
        summary === undefined || summary === ''
          ? null
          : ((await getEmbeddingClient().embed([summary]))[0] ?? null);

      const updated = await updateMemoryById(db, memoryId, {
        ...(summary === undefined ? {} : { summary }),
        ...(vector === null ? {} : { summaryVector: vector }),
        ...(stringArg(args, 'title') === undefined ? {} : { title: stringArg(args, 'title') }),
        ...(stringArg(args, 'details') === undefined ? {} : { details: stringArg(args, 'details') }),
        ...(stringListArg(args, 'tags') === undefined ? {} : { tags: stringListArg(args, 'tags') }),
        userLocked: true,
      });
      await insertMemoryOperation(db, {
        userId,
        op: 'update',
        actor: 'agent',
        targets: { memoryId },
        before: { summary: existing.summary },
        after: { summary: summary ?? existing.summary },
        gate: 'agent',
        state: 'applied',
      });
      return json({ id: memoryId, summary: updated?.summary ?? summary ?? existing.summary });
    },
  });

  registry.register({
    name: 'delete_memory',
    description: 'Forget a memory. Use only when the user clearly asks to forget or delete something.',
    parameters: {
      type: 'object',
      properties: { memoryId: { type: 'string' } },
      required: ['memoryId'],
      additionalProperties: false,
    },
    execute: async (args) => {
      const memoryId = stringArg(args, 'memoryId') ?? '';
      const deleted = await softDeleteMemoryById(db, memoryId, userId);
      if (deleted === null) return 'Error: memory not found';

      await insertMemoryOperation(db, {
        userId,
        op: 'delete',
        actor: 'agent',
        targets: { memoryId },
        gate: 'agent',
        state: 'applied',
      });
      return json({ id: memoryId, deleted: true });
    },
  });

  return registry;
}

export interface MemoryAgentRequest {
  input: string;
  history?: AgentMessage[];
}

/** Streams one Memory Agent turn: the model answers, calling the memory tools as needed. */
export async function* streamMemoryAgent(
  db: Database,
  userId: string,
  request: MemoryAgentRequest,
): AsyncGenerator<AgentEvent> {
  const registry = createMemoryToolRegistry(db, userId);
  for await (const event of streamAgent(
    {
      db,
      userId,
      provider: env.llm.provider,
      model: env.llm.model,
      instructions: MEMORY_AGENT_SYSTEM_PROMPT,
      registry,
      tools: registry.list().map((tool) => tool.name),
      recursionLimit: RECURSION_LIMIT,
      agentId: 'memory-agent',
    },
    { input: request.input, history: request.history ?? [] },
  )) {
    if (event.type === 'approval_required') continue;
    yield event;
  }
}
