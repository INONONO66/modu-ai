export type ChatRole = 'system' | 'developer' | 'user' | 'assistant';

export type ChatMessage = {
  readonly role: ChatRole;
  readonly content: string;
};

export type CompletionRequest = {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly target?: string | undefined;
  readonly signal?: AbortSignal | undefined;
};

export type Usage = {
  readonly input: number;
  readonly output: number;
};

export type Source = {
  readonly title: string;
  readonly url: string | null;
};

export type CompletionChunk =
  | { readonly type: 'text'; readonly text: string }
  | {
      readonly type: 'end';
      readonly usage: Usage | null;
      readonly sources: readonly Source[];
      readonly suggestedQuestions: readonly string[];
    };

export type Target = {
  readonly id: string;
  readonly name: string;
};

export type ModelInfo = {
  readonly id: string;
  readonly ownedBy: string;
  readonly targets: number;
};

/** A started completion: the target already accepted the request and produced its first token. */
export type ProviderStream = {
  readonly model: string;
  readonly target: Target;
  readonly attempts: number;
  readonly chunks: AsyncIterable<CompletionChunk>;
};

export type CompletionStream = ProviderStream & {
  readonly provider: string;
};

export type Completion = Omit<CompletionStream, 'chunks'> & {
  readonly text: string;
  readonly usage: Usage | null;
  readonly sources: readonly Source[];
  readonly suggestedQuestions: readonly string[];
};

export interface LlmProvider {
  readonly id: string;
  listModels(): Promise<readonly ModelInfo[]>;
  listTargets(query?: string): readonly Target[];
  stream(request: CompletionRequest): Promise<ProviderStream>;
}
