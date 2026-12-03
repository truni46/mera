import { createChatModel } from '../../integrations/ai/model';
import { runAgentTurn, streamAgentTurn } from '../../integrations/ai/singleAgent';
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
  history?: { role: 'user' | 'assistant' | 'system'; content: string }[];
}

function modelFor(agent: AgentRecord) {
  return createChatModel(agent.provider, agent.model, agent.modelParameters ?? {});
}

export async function runTurn(
  agentId: string,
  authorId: string,
  request: TurnRequest,
): Promise<{ content: string; steps: number }> {
  const agent = await getAgent(agentId, authorId);
  if (agent === null) {
    throw new ApiError(404, 'Agent not found');
  }

  return runAgentTurn(modelFor(agent), {
    instructions: agent.instructions,
    history: request.history ?? [],
    input: request.input,
  });
}

export async function* streamTurn(
  agentId: string,
  authorId: string,
  request: TurnRequest,
): AsyncGenerator<string> {
  const agent = await getAgent(agentId, authorId);
  if (agent === null) {
    throw new ApiError(404, 'Agent not found');
  }

  yield* streamAgentTurn(modelFor(agent), {
    instructions: agent.instructions,
    history: request.history ?? [],
    input: request.input,
  });
}
