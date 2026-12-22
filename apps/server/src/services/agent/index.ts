import { buildKnowledgeContext } from '@mera/context';
import {
  createAgent as insertAgent,
  deleteAgentById,
  findAgentById,
  listAgentsForUser,
  updateAgentById,
  type CreateAgentInput,
  type Database,
  type UpdateAgentInput,
} from '@mera/db';
import type { Agent } from '@mera/types';
import type { AgentMessage, KnowledgeSource } from '@mera/agent-runtime';
import { ApiError } from '../../common/errors';
import { runAgent, streamAgent } from '../../integrations/agent-runtime';
import type { ServerAgentEvent } from '../../integrations/agent-runtime';
import { retrieveKnowledge } from '../knowledge/retrieval';
import { memoryFor } from '../memory';

export type { CreateAgentInput, UpdateAgentInput };

/** Lists the caller's agents plus admin-managed shared (`public`) agents. */
export async function listAgents(db: Database, authorId: string): Promise<Agent[]> {
  return listAgentsForUser(db, authorId);
}

export async function getAgent(
  db: Database,
  agentId: string,
  authorId: string,
): Promise<Agent | null> {
  return findAgentById(db, agentId, authorId);
}

export async function createAgent(
  db: Database,
  authorId: string,
  input: CreateAgentInput,
): Promise<Agent> {
  return insertAgent(db, authorId, input);
}

export async function updateAgent(
  db: Database,
  agentId: string,
  authorId: string,
  input: UpdateAgentInput,
): Promise<Agent | null> {
  return updateAgentById(db, agentId, authorId, input);
}

export async function deleteAgent(
  db: Database,
  agentId: string,
  authorId: string,
): Promise<boolean> {
  return deleteAgentById(db, agentId, authorId);
}

export interface TurnRequest {
  input: string;
  history?: AgentMessage[];
  /** Documents to ground the turn in; when set, their chunks are retrieved and injected. */
  documentIds?: string[];
}

/** Retrieves the attached documents' chunks and renders them for the system prompt. */
async function knowledgeFor(
  db: Database,
  userId: string,
  request: TurnRequest,
): Promise<{ context?: string; sources: KnowledgeSource[] }> {
  if (request.documentIds === undefined || request.documentIds.length === 0) {
    return { sources: [] };
  }

  const chunks = await retrieveKnowledge(db, userId, request.input, {
    documentIds: request.documentIds,
  });
  if (chunks.length === 0) return { sources: [] };

  return {
    context: buildKnowledgeContext(chunks),
    sources: chunks.map((chunk) => ({
      filename: chunk.filename,
      pageIndex: chunk.pageIndex,
      score: chunk.score,
    })),
  };
}

async function requireAgent(db: Database, agentId: string, authorId: string): Promise<Agent> {
  const agent = await getAgent(db, agentId, authorId);
  if (agent === null) {
    throw new ApiError(404, 'Agent not found');
  }
  return agent;
}

export async function runTurn(
  db: Database,
  agentId: string,
  authorId: string,
  request: TurnRequest,
): Promise<{ content: string; steps: number; sources: KnowledgeSource[] }> {
  const agent = await requireAgent(db, agentId, authorId);
  const { context, sources } = await knowledgeFor(db, authorId, request);
  const memoryContext = await memoryFor(db, authorId, request.input, {
    agentMemoryEnabled: agent.memoryEnabled ?? null,
  });
  const result = await runAgent(
    {
      db,
      userId: authorId,
      provider: agent.provider,
      model: agent.model,
      modelParameters: agent.modelParameters ?? {},
      instructions: agent.instructions,
      tools: agent.tools ?? [],
      recursionLimit: agent.recursionLimit ?? undefined,
      knowledgeContext: context,
      memoryContext,
      agentId: agent.id,
    },
    { input: request.input, history: request.history ?? [] },
  );
  return { content: result.content, steps: result.steps, sources };
}

export async function* streamTurn(
  db: Database,
  agentId: string,
  authorId: string,
  request: TurnRequest,
): AsyncGenerator<ServerAgentEvent> {
  const agent = await requireAgent(db, agentId, authorId);
  const { context, sources } = await knowledgeFor(db, authorId, request);
  const memoryContext = await memoryFor(db, authorId, request.input, {
    agentMemoryEnabled: agent.memoryEnabled ?? null,
  });

  for await (const event of streamAgent(
    {
      db,
      userId: authorId,
      provider: agent.provider,
      model: agent.model,
      modelParameters: agent.modelParameters ?? {},
      instructions: agent.instructions,
      tools: agent.tools ?? [],
      recursionLimit: agent.recursionLimit ?? undefined,
      knowledgeContext: context,
      memoryContext,
      agentId: agent.id,
    },
    { input: request.input, history: request.history ?? [] },
  )) {
    yield event.type === 'done' ? { ...event, sources } : event;
  }
}
