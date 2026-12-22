import { and, asc, desc, eq, or } from 'drizzle-orm';
import type { Agent } from '@mera/types';
import type { Database } from '../client';
import { agents } from '../schemas';

export type AgentRow = typeof agents.$inferSelect;

export interface CreateAgentInput {
  name: string;
  description?: string;
  instructions?: string;
  provider: string;
  model: string;
  modelParameters?: Record<string, unknown>;
  tools?: string[];
  visibility?: 'private' | 'public';
  accessLevel?: number;
  recursionLimit?: number;
  memoryEnabled?: boolean;
}

export type UpdateAgentInput = Partial<CreateAgentInput>;

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

/** Reads the per-agent memory toggle out of `chatConfig`, or null when unset. */
function chatConfigMemory(chatConfig: unknown): boolean | null {
  if (chatConfig === null || typeof chatConfig !== 'object') return null;
  const value = (chatConfig as Record<string, unknown>).memoryEnabled;
  return typeof value === 'boolean' ? value : null;
}

/**
 * The agent domain maps onto the canonical `agents` table (schemas/agent.ts):
 * `systemRole` holds the instructions, `params` the model parameters, `plugins`
 * the tool ids, and `metadata` the access level and recursion limit. `userId` is
 * the author.
 */
function toWire(row: AgentRow): Agent {
  const metadata = (row.metadata as Record<string, unknown> | null) ?? {};
  return {
    id: row.id,
    name: row.name ?? row.title ?? '',
    description: row.description,
    instructions: row.systemRole,
    provider: row.provider ?? '',
    model: row.model ?? '',
    modelParameters: (row.params as Record<string, unknown> | null) ?? null,
    tools: Array.isArray(row.plugins) ? (row.plugins as string[]) : null,
    visibility: row.visibility,
    accessLevel: asNumber(metadata.accessLevel),
    recursionLimit: asNumber(metadata.recursionLimit),
    memoryEnabled: chatConfigMemory(row.chatConfig),
    authorId: row.userId,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function toColumns(input: CreateAgentInput) {
  return {
    name: input.name,
    title: input.name,
    description: input.description ?? null,
    provider: input.provider,
    model: input.model,
    systemRole: input.instructions ?? null,
    params: input.modelParameters ?? {},
    plugins: input.tools ?? [],
    visibility: input.visibility ?? 'private',
    metadata: {
      accessLevel: input.accessLevel ?? 0,
      recursionLimit: input.recursionLimit ?? null,
    },
    chatConfig: input.memoryEnabled === undefined ? null : { memoryEnabled: input.memoryEnabled },
  };
}

export async function createAgent(
  db: Database,
  authorId: string,
  input: CreateAgentInput,
): Promise<Agent> {
  const rows = await db
    .insert(agents)
    .values({ userId: authorId, ...toColumns(input) })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('agent insert returned no row');
  return toWire(row);
}

export async function listAgentsByAuthor(db: Database, authorId: string): Promise<Agent[]> {
  const rows = await db
    .select()
    .from(agents)
    .where(eq(agents.userId, authorId))
    .orderBy(desc(agents.updatedAt));
  return rows.map(toWire);
}

/** Agents visible to a user: their own plus deployment-shared (`public`) agents. */
export async function listAgentsForUser(db: Database, userId: string): Promise<Agent[]> {
  const rows = await db
    .select()
    .from(agents)
    .where(or(eq(agents.userId, userId), eq(agents.visibility, 'public')))
    .orderBy(desc(agents.updatedAt));
  return rows.map(toWire);
}

/** Deployment-shared agents managed from the admin console, oldest first. */
export async function listPublicAgents(db: Database): Promise<Agent[]> {
  const rows = await db
    .select()
    .from(agents)
    .where(eq(agents.visibility, 'public'))
    .orderBy(asc(agents.createdAt));
  return rows.map(toWire);
}

export async function findPublicAgentById(db: Database, id: string): Promise<Agent | null> {
  const rows = await db
    .select()
    .from(agents)
    .where(and(eq(agents.id, id), eq(agents.visibility, 'public')))
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

export async function findAgentById(
  db: Database,
  id: string,
  userId: string,
): Promise<Agent | null> {
  const rows = await db
    .select()
    .from(agents)
    .where(
      and(eq(agents.id, id), or(eq(agents.userId, userId), eq(agents.visibility, 'public'))),
    )
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

/** Writes only the fields the caller provided. */
export async function updateAgentById(
  db: Database,
  id: string,
  authorId: string,
  input: UpdateAgentInput,
): Promise<Agent | null> {
  const patch: Partial<typeof agents.$inferInsert> = { updatedAt: new Date() };

  if (input.name !== undefined) {
    patch.name = input.name;
    patch.title = input.name;
  }
  if (input.description !== undefined) patch.description = input.description;
  if (input.provider !== undefined) patch.provider = input.provider;
  if (input.model !== undefined) patch.model = input.model;
  if (input.instructions !== undefined) patch.systemRole = input.instructions;
  if (input.modelParameters !== undefined) patch.params = input.modelParameters;
  if (input.tools !== undefined) patch.plugins = input.tools;
  if (input.visibility !== undefined) patch.visibility = input.visibility;

  if (
    input.accessLevel !== undefined ||
    input.recursionLimit !== undefined ||
    input.memoryEnabled !== undefined
  ) {
    const rows = await db
      .select({ metadata: agents.metadata, chatConfig: agents.chatConfig })
      .from(agents)
      .where(and(eq(agents.id, id), eq(agents.userId, authorId)))
      .limit(1);

    if (input.accessLevel !== undefined || input.recursionLimit !== undefined) {
      const current = (rows[0]?.metadata as Record<string, unknown> | null) ?? {};
      patch.metadata = {
        ...current,
        ...(input.accessLevel === undefined ? {} : { accessLevel: input.accessLevel }),
        ...(input.recursionLimit === undefined ? {} : { recursionLimit: input.recursionLimit }),
      };
    }

    if (input.memoryEnabled !== undefined) {
      const current = (rows[0]?.chatConfig as Record<string, unknown> | null) ?? {};
      patch.chatConfig = { ...current, memoryEnabled: input.memoryEnabled };
    }
  }

  const rows = await db
    .update(agents)
    .set(patch)
    .where(and(eq(agents.id, id), eq(agents.userId, authorId)))
    .returning();

  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

export async function deleteAgentById(
  db: Database,
  id: string,
  authorId: string,
): Promise<boolean> {
  const rows = await db
    .delete(agents)
    .where(and(eq(agents.id, id), eq(agents.userId, authorId)))
    .returning({ id: agents.id });
  return rows.length > 0;
}
