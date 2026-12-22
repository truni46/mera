import { and, eq, lt } from 'drizzle-orm';

import type { Database } from '../client';
import { agentRuns, type NewAgentRun } from '../schemas/agentRun';

export type AgentRunRow = typeof agentRuns.$inferSelect;

export interface AgentRunUpdates {
  status?: AgentRunRow['status'];
  state?: AgentRunRow['state'];
  pendingRequest?: AgentRunRow['pendingRequest'];
  expiresAt?: AgentRunRow['expiresAt'];
}

export async function createAgentRun(
  db: Database,
  values: NewAgentRun,
): Promise<AgentRunRow> {
  const rows = await db.insert(agentRuns).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('agent run insert returned no row');
  return row;
}

export async function findAgentRunById(
  db: Database,
  id: string,
  userId: string,
): Promise<AgentRunRow | null> {
  const rows = await db
    .select()
    .from(agentRuns)
    .where(and(eq(agentRuns.id, id), eq(agentRuns.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateAgentRunById(
  db: Database,
  id: string,
  userId: string,
  patch: Partial<AgentRunUpdates>,
): Promise<AgentRunRow | null> {
  const rows = await db
    .update(agentRuns)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(agentRuns.id, id), eq(agentRuns.userId, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteExpiredAgentRuns(db: Database): Promise<number> {
  const rows = await db
    .delete(agentRuns)
    .where(lt(agentRuns.expiresAt, new Date()))
    .returning({ id: agentRuns.id });
  return rows.length;
}
