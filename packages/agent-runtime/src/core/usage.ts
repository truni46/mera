/** Per-call token usage reported by a model. */
export interface TokenUsage {
  cachedInputTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  totalTokens?: number;
}

/** Token usage aggregated across every model call in a turn. */
export interface AgentUsage {
  cachedInputTokens: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  requests: number;
  totalTokens: number;
}

export function createUsageTotal(): AgentUsage {
  return {
    cachedInputTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    requests: 0,
    totalTokens: 0,
  };
}

export function addUsage(total: AgentUsage, usage?: TokenUsage): AgentUsage {
  const inputTokens = usage?.inputTokens ?? 0;
  const outputTokens = usage?.outputTokens ?? 0;
  return {
    cachedInputTokens: total.cachedInputTokens + (usage?.cachedInputTokens ?? 0),
    inputTokens: total.inputTokens + inputTokens,
    outputTokens: total.outputTokens + outputTokens,
    reasoningTokens: total.reasoningTokens + (usage?.reasoningTokens ?? 0),
    requests: total.requests + 1,
    totalTokens: total.totalTokens + (usage?.totalTokens ?? inputTokens + outputTokens),
  };
}
