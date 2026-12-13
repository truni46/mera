import type { TokenUsage } from './common';

export interface DecisionQuestion {
  description?: string;
  options: string[];
  allowMultiple?: boolean;
}

export type DecisionQuestions = Record<string, DecisionQuestion>;

export interface DecidePayload {
  context: string;
  model: string;
  questions: DecisionQuestions;
}

export interface DecideResult {
  /** Question key → chosen option. */
  answers: Record<string, string>;
  usage?: TokenUsage;
}
