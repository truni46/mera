import { env } from '@mera/config';
import {
  createAgent,
  deleteAgentById,
  findPublicAgentById,
  listPublicAgents,
  updateAgentById,
  type CreateAgentInput,
  type Database,
  type UpdateAgentInput,
} from '@mera/db';
import type { Agent } from '@mera/types';
import { ApiError } from '../../common/errors';
import { createServerBuiltinSource } from '../../integrations/agent-runtime/tools';
import { listConnectorCatalog, listConnectorToolCatalog } from '../connector';

export const DEFAULT_PERSONAL_AGENT_NAME = 'Personal Agent';
export const DEFAULT_PERSONAL_AGENT_DESCRIPTION =
  'Your deployment-wide personal assistant with access to built-in and connected tools.';
export const DEFAULT_PERSONAL_AGENT_INSTRUCTIONS =
  'You are the Personal Agent for this Mera deployment. Be concise, accurate and helpful. Use the available tools when they help complete the user request, and never claim an action succeeded unless the tool result confirms it. When connected tools are discoverable, use search_tools and activate_tools to find the right one.';
export const DEFAULT_PERSONAL_AGENT_TOOLS = ['calculator', 'current_time', 'search_tools'];

export interface AdminAgentToolOption {
  key: string;
  label: string;
  description: string;
  category?: string;
  permission?: string;
}

export interface AdminAgentToolGroup {
  id: string;
  label: string;
  kind: 'builtin' | 'connector';
  tools: AdminAgentToolOption[];
}

export interface AdminAgentToolCatalog {
  groups: AdminAgentToolGroup[];
}

export interface AdminAgentView {
  id: string;
  name: string;
  description: string | null;
  instructions: string | null;
  tools: string[];
  provider: string;
  model: string;
  authorId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AdminAgentInput {
  name: string;
  description?: string;
  instructions?: string;
  tools?: string[];
}

function toAdminView(agent: Agent): AdminAgentView {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description ?? null,
    instructions: agent.instructions ?? null,
    tools: agent.tools ?? [],
    provider: agent.provider,
    model: agent.model,
    authorId: agent.authorId ?? null,
    createdAt: agent.createdAt ?? null,
    updatedAt: agent.updatedAt ?? null,
  };
}

function normalizeTools(tools: readonly string[] | undefined): string[] {
  const result: string[] = [];
  for (const tool of tools ?? []) {
    const trimmed = tool.trim();
    if (trimmed !== '' && !result.includes(trimmed)) result.push(trimmed);
  }
  return result;
}

/** Seeds the first shared agent as Personal Agent when no public agent exists yet. */
async function ensureDefaultPersonalAgent(db: Database, ownerId: string): Promise<Agent[]> {
  const existing = await listPublicAgents(db);
  if (existing.length > 0) return existing;
  const created = await createAgent(db, ownerId, {
    name: DEFAULT_PERSONAL_AGENT_NAME,
    description: DEFAULT_PERSONAL_AGENT_DESCRIPTION,
    instructions: DEFAULT_PERSONAL_AGENT_INSTRUCTIONS,
    provider: env.llm.provider,
    model: env.llm.model,
    tools: [...DEFAULT_PERSONAL_AGENT_TOOLS],
    visibility: 'public',
  });
  return [created];
}

export async function listAdminAgents(db: Database, ownerId: string): Promise<AdminAgentView[]> {
  const agents = await ensureDefaultPersonalAgent(db, ownerId);
  return agents.map(toAdminView);
}

export async function listAdminAgentToolOptions(db: Database): Promise<AdminAgentToolCatalog> {
  const groups: AdminAgentToolGroup[] = [];

  const builtinSource = createServerBuiltinSource('__admin__');
  const builtinTools = await builtinSource.listTools({ userId: '__admin__' });
  groups.push({
    id: 'builtin',
    label: 'Built-in tools',
    kind: 'builtin',
    tools: builtinTools.map((tool) => ({
      key: tool.originalName,
      label: tool.displayName ?? tool.originalName,
      description: tool.description,
      permission: tool.permission,
    })),
  });

  const catalog = listConnectorCatalog();
  const connectorTools = await listConnectorToolCatalog(db);
  const byIdentifier = new Map<string, AdminAgentToolOption[]>();
  for (const row of connectorTools) {
    const list = byIdentifier.get(row.identifier) ?? [];
    list.push({
      key: `connector:${row.identifier}:${row.toolName}`,
      label: row.displayName ?? row.toolName,
      description: row.description,
      category: row.category,
      permission: row.permission,
    });
    byIdentifier.set(row.identifier, list);
  }
  for (const [identifier, tools] of byIdentifier) {
    const entry = catalog.find((item) => item.id === identifier);
    groups.push({
      id: `connector:${identifier}`,
      label: entry?.title ?? identifier,
      kind: 'connector',
      tools,
    });
  }

  return { groups };
}

export async function createAdminAgent(
  db: Database,
  ownerId: string,
  input: AdminAgentInput,
): Promise<AdminAgentView> {
  const name = input.name.trim();
  if (name === '') throw new ApiError(400, 'Agent name is required');
  const values: CreateAgentInput = {
    name,
    description: input.description?.trim() ?? '',
    instructions: input.instructions ?? '',
    provider: env.llm.provider,
    model: env.llm.model,
    tools: normalizeTools(input.tools),
    visibility: 'public',
  };
  const created = await createAgent(db, ownerId, values);
  return toAdminView(created);
}

export async function updateAdminAgent(
  db: Database,
  agentId: string,
  input: Partial<AdminAgentInput>,
): Promise<AdminAgentView> {
  const existing = await findPublicAgentById(db, agentId);
  if (existing === null) throw new ApiError(404, 'Agent not found');
  const ownerId = existing.authorId;
  if (ownerId === null || ownerId === undefined || ownerId === '') {
    throw new ApiError(500, 'Agent has no owner');
  }
  const patch: UpdateAgentInput = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name === '') throw new ApiError(400, 'Agent name is required');
    patch.name = name;
  }
  if (input.description !== undefined) patch.description = input.description.trim();
  if (input.instructions !== undefined) patch.instructions = input.instructions;
  if (input.tools !== undefined) patch.tools = normalizeTools(input.tools);
  const updated = await updateAgentById(db, agentId, ownerId, patch);
  if (updated === null) throw new ApiError(404, 'Agent not found');
  return toAdminView(updated);
}

export async function deleteAdminAgent(db: Database, agentId: string): Promise<boolean> {
  const existing = await findPublicAgentById(db, agentId);
  if (existing === null) throw new ApiError(404, 'Agent not found');
  const ownerId = existing.authorId;
  if (ownerId === null || ownerId === undefined || ownerId === '') {
    throw new ApiError(500, 'Agent has no owner');
  }
  return deleteAgentById(db, agentId, ownerId);
}
