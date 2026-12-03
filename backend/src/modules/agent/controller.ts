import type { Request, Response } from 'express';
import { z } from 'zod';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { pathParam } from '../../common/params';
import { createBody, updateBody } from './types';
import {
  createAgent,
  deleteAgent,
  getAgent,
  listAgents,
  runTurn,
  streamTurn,
  updateAgent,
} from './service';

const turnBody = z.object({
  input: z.string().min(1),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant', 'system']),
        content: z.string(),
      }),
    )
    .optional(),
});

export async function list(req: Request, res: Response): Promise<void> {
  res.json(await listAgents(currentUser(req).id));
}

export async function create(req: Request, res: Response): Promise<void> {
  const parsed = createBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, parsed.error.issues[0]?.message ?? 'Invalid payload');
  }
  res.status(201).json(await createAgent(currentUser(req).id, parsed.data));
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const agent = await getAgent(pathParam(req, 'agentId'), currentUser(req).id);
  if (agent === null) {
    throw new ApiError(404, 'Agent not found');
  }
  res.json(agent);
}

export async function patch(req: Request, res: Response): Promise<void> {
  const parsed = updateBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, parsed.error.issues[0]?.message ?? 'Invalid payload');
  }
  const updated = await updateAgent(pathParam(req, 'agentId'), currentUser(req).id, parsed.data);
  if (updated === null) {
    throw new ApiError(404, 'Agent not found');
  }
  res.json(updated);
}

export async function remove(req: Request, res: Response): Promise<void> {
  const deleted = await deleteAgent(pathParam(req, 'agentId'), currentUser(req).id);
  if (!deleted) {
    throw new ApiError(404, 'Agent not found');
  }
  res.status(204).end();
}

export async function run(req: Request, res: Response): Promise<void> {
  const parsed = turnBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, 'Invalid payload');
  }
  const result = await runTurn(pathParam(req, 'agentId'), currentUser(req).id, parsed.data);
  res.json(result);
}

/** Same event shape as the Python chat stream: `data: {"chunk": "..."}` lines. */
export async function stream(req: Request, res: Response): Promise<void> {
  const parsed = turnBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, 'Invalid payload');
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  try {
    let full = '';
    for await (const chunk of streamTurn(
      pathParam(req, 'agentId'),
      currentUser(req).id,
      parsed.data,
    )) {
      full += chunk;
      res.write(`data: ${JSON.stringify({ chunk })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ done: true, fullResponse: full })}\n\n`);
  } catch (error) {
    res.write(`data: ${JSON.stringify({ error: (error as Error).message })}\n\n`);
  } finally {
    res.end();
  }
}
