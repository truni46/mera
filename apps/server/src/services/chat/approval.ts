import {
  findAgentRunById,
  insertMessage,
  updateAgentRunById,
  type AgentRunRow,
  type Database,
} from '@mera/db';
import {
  lastAssistantMessage,
  textFromMessage,
  type AgentState,
  type HumanApproveRequest,
} from '@mera/agent-runtime';
import type { AssistantActivity, ThoughtActivity } from '@mera/types';
import { logger } from '@mera/config';
import { ApiError } from '../../common/errors';
import {
  APPROVAL_RUN_TTL_MS,
  pendingApproval,
  resumeAgentTurn,
  type AgentRunEnvelope,
  type ApprovalRequiredEvent,
} from '../../integrations/agent-runtime';
import { maybeExtractMemory } from '../memory';
import { AssistantActivityCollector } from './activity';

export interface ApprovalPrompt {
  runId: string;
  calls: ApprovalRequiredEvent['calls'];
  reason?: string;
  expiresAt: string;
}

export interface ResolveApprovalInput {
  runId: string;
  approved: boolean;
  reason?: string;
}

export type ApprovalResolution =
  | { status: 'completed'; content: string; activities: AssistantActivity[] }
  | { status: 'approval_required'; approval: ApprovalPrompt };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEnvelope(row: AgentRunRow): AgentRunEnvelope {
  const state = row.state;
  if (!isRecord(state) || !isRecord(state.agentState) || !isRecord(state.turn)) {
    throw new ApiError(500, 'Stored approval state is invalid');
  }
  const turn = state.turn as Record<string, unknown>;
  if (typeof turn.provider !== 'string' || typeof turn.model !== 'string') {
    throw new ApiError(500, 'Stored approval turn config is invalid');
  }
  return state as unknown as AgentRunEnvelope;
}

function promptFromRequest(runId: string, request: HumanApproveRequest, expiresAt: Date): ApprovalPrompt {
  return {
    runId,
    calls: request.calls.map((call) => ({ id: call.id, name: call.name, args: call.args })),
    ...(request.reason === undefined ? {} : { reason: request.reason }),
    expiresAt: expiresAt.toISOString(),
  };
}

function activitiesFromEvents(
  events: readonly unknown[],
): { activities: AssistantActivity[]; thinking: string; thinkingDuration?: number } {
  const collector = new AssistantActivityCollector();
  for (const event of events) {
    if (!isRecord(event) || typeof event.type !== 'string') continue;
    collector.handle(event as never);
  }
  const activities = collector.snapshot();
  const thoughts = activities.filter(
    (activity): activity is ThoughtActivity => activity.kind === 'thought',
  );
  const thinking = thoughts.map((thought) => thought.text).join('');
  const thinkingDuration =
    thoughts.length === 0
      ? undefined
      : thoughts.reduce((total, thought) => total + (thought.durationMs ?? 0), 0);
  return {
    activities,
    thinking,
    ...(thinkingDuration === undefined ? {} : { thinkingDuration }),
  };
}

/**
 * Applies the user's approval decision to a parked run, resumes the agent loop
 * and persists the outcome. A rejection is fed back to the model as an error
 * tool result so it can recover. Returns either the final reply or the next
 * approval request when the model wants another gated tool.
 */
export async function resolveApproval(
  db: Database,
  userId: string,
  input: ResolveApprovalInput,
): Promise<ApprovalResolution> {
  const run = await findAgentRunById(db, input.runId, userId);
  if (run === null) throw new ApiError(404, 'Approval request not found');
  if (run.status !== 'waiting_for_human') {
    throw new ApiError(409, 'This approval request is no longer pending');
  }
  if (run.expiresAt.getTime() < Date.now()) {
    await updateAgentRunById(db, run.id, userId, { status: 'expired' });
    throw new ApiError(409, 'This approval request has expired. Send your message again.');
  }

  const envelope = parseEnvelope(run);
  const response = input.approved
    ? ({ kind: 'approve', approved: true } as const)
    : ({
        kind: 'approve',
        approved: false,
        reason: input.reason?.trim() || 'Tool call rejected by user',
      } as const);

  let state: AgentState;
  let events: readonly unknown[];
  try {
    const outcome = await resumeAgentTurn(
      db,
      userId,
      envelope.turn,
      envelope.agentState,
      response,
    );
    state = outcome.result.state;
    events = outcome.result.events;
  } catch (error) {
    await updateAgentRunById(db, run.id, userId, { status: 'failed' }).catch((updateError: unknown) => {
      logger.error({ err: updateError, runId: run.id }, 'failed to mark agent run failed');
    });
    logger.error({ err: error, runId: run.id }, 'failed to resume parked agent run');
    throw error;
  }

  const nextRequest = pendingApproval(state);
  if (nextRequest !== null) {
    const expiresAt = new Date(Date.now() + APPROVAL_RUN_TTL_MS);
    const nextEnvelope: AgentRunEnvelope = { ...envelope, agentState: state };
    await updateAgentRunById(db, run.id, userId, {
      status: 'waiting_for_human',
      state: nextEnvelope as unknown as Record<string, unknown>,
      pendingRequest: nextRequest as unknown as Record<string, unknown>,
      expiresAt,
    });
    return {
      status: 'approval_required',
      approval: promptFromRequest(run.id, nextRequest, expiresAt),
    };
  }

  const content = textFromMessage(lastAssistantMessage(state.messages));
  const { activities, thinking, thinkingDuration } = activitiesFromEvents(events);

  await insertMessage(db, {
    userId,
    conversationId: run.conversationId,
    role: 'assistant',
    content,
    model: envelope.turn.model,
    parentId: envelope.parentMessageId ?? null,
    metadata: {
      ...(thinking === '' ? {} : { thinking }),
      ...(thinkingDuration === undefined ? {} : { thinkingDuration }),
      ...(activities.length === 0 ? {} : { activities }),
      ...(envelope.sources === undefined ? {} : { sources: envelope.sources }),
    },
  });
  await updateAgentRunById(db, run.id, userId, {
    status: 'completed',
    state: { ...envelope, agentState: state } as unknown as Record<string, unknown>,
    pendingRequest: null,
  });
  void maybeExtractMemory(db, userId, run.conversationId);
  return { status: 'completed', content, activities };
}
