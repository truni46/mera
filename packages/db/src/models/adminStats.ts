import { gte, sql } from 'drizzle-orm';

import type { Database } from '../client';
import { agents } from '../schemas/agent';
import { agentRuns } from '../schemas/agentRun';
import { connectors, connectorTools } from '../schemas/connector';
import { conversations } from '../schemas/conversation';
import { documents, files, knowledgeBases } from '../schemas/file';
import { marketplaceServers } from '../schemas/marketplace';
import { messages } from '../schemas/message';
import { users } from '../schemas/user';

export interface AdminOverviewData {
  users: { total: number; last7Days: number };
  conversations: { total: number; totalTokens: number; totalCost: number };
  messages: { total: number; byRole: { role: string; count: number }[] };
  documents: { total: number; files: number; knowledgeBases: number };
  agents: number;
  connectors: { total: number; tools: number; byStatus: { status: string; count: number }[] };
  agentRuns: { total: number; byStatus: { status: string; count: number }[] };
  marketplace: { total: number };
  dailyMessages: { day: string; count: number }[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getAdminOverviewData(db: Database): Promise<AdminOverviewData> {
  const since = new Date(Date.now() - 13 * DAY_MS);
  since.setHours(0, 0, 0, 0);

  const [
    userRows,
    conversationRows,
    messageRows,
    roleRows,
    documentRows,
    fileRows,
    knowledgeBaseRows,
    agentRows,
    connectorRows,
    connectorStatusRows,
    toolRows,
    agentRunRows,
    agentRunStatusRows,
    marketplaceRows,
    dailyRows,
  ] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        last7Days: sql<number>`(count(*) filter (where ${users.createdAt} >= now() - interval '7 days'))::int`,
      })
      .from(users),
    db
      .select({
        total: sql<number>`count(*)::int`,
        totalTokens: sql<string>`coalesce(sum(${conversations.totalTokens}), 0)::bigint`,
        totalCost: sql<string>`coalesce(sum(${conversations.totalCost}), 0)::text`,
      })
      .from(conversations),
    db.select({ total: sql<number>`count(*)::int` }).from(messages),
    db
      .select({ role: messages.role, count: sql<number>`count(*)::int` })
      .from(messages)
      .groupBy(messages.role),
    db.select({ total: sql<number>`count(*)::int` }).from(documents),
    db.select({ total: sql<number>`count(*)::int` }).from(files),
    db.select({ total: sql<number>`count(*)::int` }).from(knowledgeBases),
    db.select({ total: sql<number>`count(*)::int` }).from(agents),
    db.select({ total: sql<number>`count(*)::int` }).from(connectors),
    db
      .select({ status: connectors.status, count: sql<number>`count(*)::int` })
      .from(connectors)
      .groupBy(connectors.status),
    db.select({ total: sql<number>`count(*)::int` }).from(connectorTools),
    db.select({ total: sql<number>`count(*)::int` }).from(agentRuns),
    db
      .select({ status: agentRuns.status, count: sql<number>`count(*)::int` })
      .from(agentRuns)
      .groupBy(agentRuns.status),
    db.select({ total: sql<number>`count(*)::int` }).from(marketplaceServers),
    db
      .select({
        day: sql<string>`to_char(${messages.createdAt}, 'YYYY-MM-DD')`,
        count: sql<number>`count(*)::int`,
      })
      .from(messages)
      .where(gte(messages.createdAt, since))
      .groupBy(sql`to_char(${messages.createdAt}, 'YYYY-MM-DD')`)
      .orderBy(sql`to_char(${messages.createdAt}, 'YYYY-MM-DD')`),
  ]);

  const first = <T>(rows: T[]): T | undefined => rows[0];
  const conversation = first(conversationRows);

  return {
    users: {
      total: first(userRows)?.total ?? 0,
      last7Days: first(userRows)?.last7Days ?? 0,
    },
    conversations: {
      total: conversation?.total ?? 0,
      totalTokens: Number(conversation?.totalTokens ?? 0),
      totalCost: Number(conversation?.totalCost ?? 0),
    },
    messages: {
      total: first(messageRows)?.total ?? 0,
      byRole: roleRows.map((row) => ({ role: row.role, count: row.count })),
    },
    documents: {
      total: first(documentRows)?.total ?? 0,
      files: first(fileRows)?.total ?? 0,
      knowledgeBases: first(knowledgeBaseRows)?.total ?? 0,
    },
    agents: first(agentRows)?.total ?? 0,
    connectors: {
      total: first(connectorRows)?.total ?? 0,
      tools: first(toolRows)?.total ?? 0,
      byStatus: connectorStatusRows.map((row) => ({ status: row.status, count: row.count })),
    },
    agentRuns: {
      total: first(agentRunRows)?.total ?? 0,
      byStatus: agentRunStatusRows.map((row) => ({ status: row.status, count: row.count })),
    },
    marketplace: { total: first(marketplaceRows)?.total ?? 0 },
    dailyMessages: dailyRows.map((row) => ({ day: row.day, count: row.count })),
  };
}
