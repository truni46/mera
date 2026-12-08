import { buildKnowledgeContext } from '@mera/context';
import { createChatModel } from '../../integrations/ai/model';
import {
  runAgent,
  streamAgent,
  type AgentEvent,
  type AgentMessage,
  type AgentRuntimeConfig,
  type KnowledgeSource,
} from './runtime';
import { ApiError } from '../../common/errors';
import { db } from '../../db/client';
import { retrieveKnowledge } from '../../services/knowledge/retrieval';
import * as repository from './repository';
import type { AgentRecord, CreateAgentInput, UpdateAgentInput } from './types';

export async function listAgents(authorId: string): Promise<AgentRecord[]> {
  return repository.listByAuthor(authorId);
}

export async function getAgent(agentId: string, authorId: string): Promise<AgentRecord | null> {
  return repository.findById(agentId, authorId);
}

export async function createAgent(authorId: string, input: CreateAgentInput): Promise<AgentRecord> {
  return repository.create(authorId, input);
}

export async function updateAgent(
  agentId: string,
  authorId: string,
  input: UpdateAgentInput,
): Promise<AgentRecord | null> {
  return repository.update(agentId, authorId, input);
}

export async function deleteAgent(agentId: string, authorId: string): Promise<boolean> {
  return repository.remove(agentId, authorId);
}

export interface TurnRequest {
  input: string;
  history?: AgentMessage[];
  /** Documents to ground the turn in; when set, their chunks are retrieved and injected. */
  documentIds?: string[];
}

function modelFor(agent: AgentRecord) {
  return createChatModel(agent.provider, agent.model, agent.modelParameters ?? {});
}

function runtimeConfig(agent: AgentRecord, knowledgeContext?: string): AgentRuntimeConfig {
  return {
    instructions: agent.instructions,
    tools: agent.tools ?? [],
    recursionLimit: agent.recursionLimit ?? undefined,
    knowledgeContext,
  };
}

/** Retrieves the attached documents' chunks and renders them for the system prompt. */
async function knowledgeFor(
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

async function requireAgent(agentId: string, authorId: string): Promise<AgentRecord> {
  const agent = await getAgent(agentId, authorId);
  if (agent === null) {
    throw new ApiError(404, 'Agent not found');
  }
  return agent;
}

export async function runTurn(
  agentId: string,
  authorId: string,
  request: TurnRequest,
): Promise<{ content: string; steps: number; sources: KnowledgeSource[] }> {
  const agent = await requireAgent(agentId, authorId);
  const { context, sources } = await knowledgeFor(authorId, request);
  const result = await runAgent(modelFor(agent), runtimeConfig(agent, context), {
    input: request.input,
    history: request.history ?? [],
  });
  return { content: result.content, steps: result.steps, sources };
}

export async function* streamTurn(
  agentId: string,
  authorId: string,
  request: TurnRequest,
): AsyncGenerator<AgentEvent> {
  const agent = await requireAgent(agentId, authorId);
  const { context, sources } = await knowledgeFor(authorId, request);

  for await (const event of streamAgent(modelFor(agent), runtimeConfig(agent, context), {
    input: request.input,
    history: request.history ?? [],
  })) {
    yield event.type === 'done' ? { ...event, sources } : event;
  }
}
