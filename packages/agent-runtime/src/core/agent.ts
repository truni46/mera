import type { AgentTask, AgentTaskResult } from '../task';
import type { StepContext } from './context';
import type { LLMResponseFormat, LLMToolChoice, LLMToolDefinition, ReasoningEffort } from './llm';
import type { AgentState } from './state';
import type { TokenUsage } from './usage';

export interface AgentModelConfig {
  maxTokens?: number;
  model?: string;
  provider?: string;
  reasoningEffort?: ReasoningEffort;
  responseFormat?: LLMResponseFormat;
  stop?: string[];
  temperature?: number;
  thinkingBudget?: number;
  toolChoice?: LLMToolChoice;
  topP?: number;
}

/** What the agent sees when deciding the next task. */
export interface AgentDecisionInput {
  state: AgentState;
  previous?: AgentTaskResult;
  stepContext: StepContext;
}

/**
 * The agent is the brain: it owns the policy and returns one task at a time.
 * It performs no IO and never touches the host transports.
 */
export interface Agent {
  readonly name?: string;
  readonly tools?: readonly LLMToolDefinition[];
  /** Tool list for the current state; may include tools activated mid-turn. */
  toolsFor?(state: AgentState): readonly LLMToolDefinition[] | undefined;
  readonly modelConfig?: AgentModelConfig;
  readonly calculateCost?: (
    usage: TokenUsage,
    modelConfig?: AgentModelConfig,
  ) => number | undefined;
  next(input: AgentDecisionInput): AgentTask;
}
