import { buildKnowledgeContext } from '@mera/context';
import {
  createAgent as insertAgent,
  deleteAgentById,
  findAgentById,
  listAgentsByAuthor,
  updateAgentById,
  type CreateAgentInput,
  type Database,
  type UpdateAgentInput,
} from '@mera/db';
import type { Agent } from '@mera/types';
import { ApiError } from '../../common/errors';
import {
  runAgent,
  streamAgent,
  type AgentEvent,
  type AgentMessage,
  type AgentRuntimeConfig,
  type KnowledgeSource,
} from '../../modules/agent-runtime';
import { chatModelFor } from '../aiProvider';
import { retrieveKnowledge } from '../knowledge/retrieval';
import { memoryFor } from '../memory';

export type { CreateAgentInput, UpdateAgentInput };

export async function listAgents(db: Database, authorId: string): Promise<Agent[]> {
  return listAgentsByAuthor(db, authorId);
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

function modelFor(db: Database, authorId: string, agent: Agent) {
  return chatModelFor(db, authorId, agent.provider, agent.model, agent.modelParameters ?? {});
}

function runtimeConfig(
  agent: Agent,
  knowledgeContext?: string,
  memoryContext?: string,
): AgentRuntimeConfig {
  return {
    instructions: agent.instructions,
    tools: agent.tools ?? [],
    recursionLimit: agent.recursionLimit ?? undefined,
    knowledgeContext,
    memoryContext,
  };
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
    await modelFor(db, authorId, agent),
    runtimeConfig(agent, context, memoryContext),
    { input: request.input, history: request.history ?? [] },
    { agentId: agent.id, model: agent.model, provider: agent.provider },
  );
  return { content: result.content, steps: result.steps, sources };
}

export async function* streamTurn(
  db: Database,
  agentId: string,
  authorId: string,
  request: TurnRequest,
): AsyncGenerator<AgentEvent> {
  const agent = await requireAgent(db, agentId, authorId);
  const { context, sources } = await knowledgeFor(db, authorId, request);
  const memoryContext = await memoryFor(db, authorId, request.input, {
    agentMemoryEnabled: agent.memoryEnabled ?? null,
  });

  for await (const event of streamAgent(
    await modelFor(db, authorId, agent),
    runtimeConfig(agent, context, memoryContext),
    { input: request.input, history: request.history ?? [] },
    { agentId: agent.id, model: agent.model, provider: agent.provider },
  )) {
    yield event.type === 'done' ? { ...event, sources } : event;
  }
}
