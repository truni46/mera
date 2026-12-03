import { z } from 'zod';
import type { Agent } from '@shared/types/agent';

export const createBody = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  instructions: z.string().optional(),
  provider: z.string().min(1),
  model: z.string().min(1),
  modelParameters: z.record(z.string(), z.unknown()).optional(),
  tools: z.array(z.string()).optional(),
  accessLevel: z.number().int().optional(),
  recursionLimit: z.number().int().positive().optional(),
});

/** Every field optional; only what the client sends is written. */
export const updateBody = createBody.partial();

export type CreateAgentInput = z.infer<typeof createBody>;
export type UpdateAgentInput = z.infer<typeof updateBody>;

export type AgentRecord = Agent;
