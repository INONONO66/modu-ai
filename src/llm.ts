import type { TokenUsage } from './types.ts';

export type ChatRole = 'system' | 'developer' | 'user' | 'assistant';

export type ChatMessage = {
  readonly role: ChatRole;
  readonly content: string;
};

export type CompletionInput = {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly target?: string;
  readonly signal?: AbortSignal;
};

export type ModelInfo = {
  readonly id: string;
  readonly ownedBy: string;
  readonly targets: number;
};

export type ProviderCompletion = {
  readonly model: string;
  readonly text: string;
  readonly target: string;
  readonly targetName: string;
  readonly attempts: number;
  readonly usage: TokenUsage | null;
  readonly suggestedQuestions: readonly string[];
};

export type Completion = ProviderCompletion & {
  readonly provider: string;
};

export interface LlmProvider {
  readonly id: string;
  listModels(signal?: AbortSignal): Promise<readonly ModelInfo[]>;
  complete(input: CompletionInput): Promise<ProviderCompletion>;
}
