import { LlmRouteError } from './errors.ts';
import type {
  Completion,
  CompletionChunk,
  CompletionRequest,
  CompletionStream,
  LlmProvider,
  ModelInfo,
  Target,
} from './types.ts';

export type LlmRouterOptions = {
  readonly providers: readonly LlmProvider[];
  readonly defaultProvider: string;
  readonly aliases?: Readonly<Record<string, string>> | undefined;
};

export type RoutedTarget = Target & {
  readonly provider: string;
};

type Route = {
  readonly provider: LlmProvider;
  readonly model: string;
};

type EndChunk = Extract<CompletionChunk, { readonly type: 'end' }>;

const collect = async (stream: CompletionStream): Promise<Completion> => {
  let text = '';
  let end: EndChunk | undefined;
  for await (const chunk of stream.chunks) {
    if (chunk.type === 'text') text += chunk.text;
    else end = chunk;
  }
  return {
    provider: stream.provider,
    model: stream.model,
    target: stream.target,
    attempts: stream.attempts,
    text,
    usage: end?.usage ?? null,
    sources: end?.sources ?? [],
    suggestedQuestions: end?.suggestedQuestions ?? [],
  };
};

export class LlmRouter {
  readonly #providers: ReadonlyMap<string, LlmProvider>;
  readonly #defaultProvider: string;
  readonly #aliases: ReadonlyMap<string, string>;

  constructor(options: LlmRouterOptions) {
    const providers = new Map(options.providers.map((provider) => [provider.id, provider]));
    if (providers.size !== options.providers.length) {
      throw new Error('중복된 LLM 프로바이더 ID가 있습니다.');
    }
    if (!providers.has(options.defaultProvider)) {
      throw new Error(`기본 LLM 프로바이더를 찾지 못했습니다: ${options.defaultProvider}`);
    }

    this.#providers = providers;
    this.#defaultProvider = options.defaultProvider;
    this.#aliases = new Map([
      ['auto', `${options.defaultProvider}/auto`],
      ['default', `${options.defaultProvider}/auto`],
      ...Object.entries(options.aliases ?? {}),
    ]);
  }

  async listModels(): Promise<readonly ModelInfo[]> {
    const models = await Promise.all(
      [...this.#providers.values()].map(async (provider) =>
        (await provider.listModels()).map((model) => ({
          ...model,
          id: `${provider.id}/${model.id}`,
        })),
      ),
    );
    return models.flat().sort((left, right) => left.id.localeCompare(right.id));
  }

  listTargets(query?: string): readonly RoutedTarget[] {
    return [...this.#providers.values()].flatMap((provider) =>
      provider.listTargets(query).map((target) => ({ ...target, provider: provider.id })),
    );
  }

  async stream(request: CompletionRequest): Promise<CompletionStream> {
    const route = this.#resolve(request.model);
    const stream = await route.provider.stream({ ...request, model: route.model });
    return {
      ...stream,
      provider: route.provider.id,
      model: `${route.provider.id}/${stream.model}`,
    };
  }

  async complete(request: CompletionRequest): Promise<Completion> {
    return collect(await this.stream(request));
  }

  #resolve(requestedModel: string): Route {
    const routedModel = this.#aliases.get(requestedModel) ?? requestedModel;
    const separator = routedModel.indexOf('/');
    const providerId = separator === -1 ? this.#defaultProvider : routedModel.slice(0, separator);
    const model = separator === -1 ? routedModel : routedModel.slice(separator + 1);
    const provider = this.#providers.get(providerId);

    if (!provider || model === '') {
      throw new LlmRouteError(
        'model_not_found',
        `요청한 모델 경로를 찾지 못했습니다: ${requestedModel}`,
      );
    }
    return { provider, model };
  }
}
