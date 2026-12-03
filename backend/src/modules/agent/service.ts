import { createChatModel } from '../../integrations/ai/model';
import {
  runAgent,
  streamAgent,
  type AgentEvent,
  type AgentMessage,
  type AgentRuntimeConfig,
} from '../../integrations/ai/agent';
import { ApiError } from '../../common/errors';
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
}

function modelFor(agent: AgentRecord) {
  return createChatModel(agent.provider, agent.model, agent.modelParameters ?? {});
}

function runtimeConfig(agent: AgentRecord): AgentRuntimeConfig {
  return {
    instructions: agent.instructions,
    tools: agent.tools ?? [],
    recursionLimit: agent.recursionLimit ?? undefined,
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
): Promise<{ content: string; steps: number }> {
  const agent = await requireAgent(agentId, authorId);
  const result = await runAgent(modelFor(agent), runtimeConfig(agent), {
    input: request.input,
    history: request.history ?? [],
  });
  return { content: result.content, steps: result.steps };
}

export async function* streamTurn(
  agentId: string,
  authorId: string,
  request: TurnRequest,
): AsyncGenerator<AgentEvent> {
  const agent = await requireAgent(agentId, authorId);
  yield* streamAgent(modelFor(agent), runtimeConfig(agent), {
    input: request.input,
    history: request.history ?? [],
  });
}
