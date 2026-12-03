import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { agents } from './model';
import type { AgentRow } from './model';
import type { AgentRecord, CreateAgentInput, UpdateAgentInput } from './types';

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function toWire(row: AgentRow): AgentRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    provider: row.provider,
    model: row.model,
    modelParameters: (row.modelParameters as Record<string, unknown> | null) ?? null,
    tools: row.tools,
    accessLevel: row.accessLevel,
    recursionLimit: row.recursionLimit,
    authorId: row.authorId,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export async function create(authorId: string, input: CreateAgentInput): Promise<AgentRecord> {
  const rows = await db
    .insert(agents)
    .values({
      authorId,
      name: input.name,
      description: input.description ?? null,
      instructions: input.instructions ?? null,
      provider: input.provider,
      model: input.model,
      modelParameters: input.modelParameters ?? {},
      tools: input.tools ?? [],
      accessLevel: input.accessLevel ?? 0,
      recursionLimit: input.recursionLimit ?? null,
    })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('agent insert returned no row');
  return toWire(row);
}

export async function listByAuthor(authorId: string): Promise<AgentRecord[]> {
  const rows = await db
    .select()
    .from(agents)
    .where(eq(agents.authorId, authorId))
    .orderBy(desc(agents.updatedAt));
  return rows.map(toWire);
}

export async function findById(id: string, authorId: string): Promise<AgentRecord | null> {
  const rows = await db
    .select()
    .from(agents)
    .where(and(eq(agents.id, id), eq(agents.authorId, authorId)))
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

export async function update(
  id: string,
  authorId: string,
  input: UpdateAgentInput,
): Promise<AgentRecord | null> {
  const rows = await db
    .update(agents)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(agents.id, id), eq(agents.authorId, authorId)))
    .returning();

  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

export async function remove(id: string, authorId: string): Promise<boolean> {
  const rows = await db
    .delete(agents)
    .where(and(eq(agents.id, id), eq(agents.authorId, authorId)))
    .returning({ id: agents.id });
  return rows.length > 0;
}
