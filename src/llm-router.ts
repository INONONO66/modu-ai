import { LlmRouteError } from './errors.ts';
import type { Completion, CompletionInput, LlmProvider, ModelInfo } from './llm.ts';

type LlmRouterOptions = {
  readonly providers: readonly LlmProvider[];
  readonly defaultProvider: string;
  readonly aliases?: Readonly<Record<string, string>>;
};

type ResolvedRoute = {
  readonly provider: LlmProvider;
  readonly model: string;
};

export class LlmRouter {
  readonly #providers: ReadonlyMap<string, LlmProvider>;
  readonly #defaultProvider: string;
  readonly #aliases: ReadonlyMap<string, string>;

  constructor(options: LlmRouterOptions) {
    const providers = new Map(options.providers.map((provider) => [provider.id, provider]));
    if (providers.size !== options.providers.length) {
      throw new LlmRouteError('', '중복된 LLM 프로바이더 ID가 있습니다.');
    }
    if (!providers.has(options.defaultProvider)) {
      throw new LlmRouteError(
        options.defaultProvider,
        `기본 LLM 프로바이더를 찾지 못했습니다: ${options.defaultProvider}`,
      );
    }

    this.#providers = providers;
    this.#defaultProvider = options.defaultProvider;
    this.#aliases = new Map([
      ['auto', `${options.defaultProvider}/auto`],
      ['default', `${options.defaultProvider}/auto`],
      ...Object.entries(options.aliases ?? {}),
    ]);
  }

  async listModels(signal?: AbortSignal): Promise<readonly ModelInfo[]> {
    const models = await Promise.all(
      [...this.#providers.values()].map(async (provider) =>
        (await provider.listModels(signal)).map((model) => ({
          ...model,
          id: `${provider.id}/${model.id}`,
        })),
      ),
    );
    return models.flat().sort((left, right) => left.id.localeCompare(right.id));
  }

  async complete(input: CompletionInput): Promise<Completion> {
    const route = this.#resolve(input.model);
    const result = await route.provider.complete({
      ...input,
      model: route.model,
    });
    return {
      ...result,
      model: `${route.provider.id}/${result.model}`,
      provider: route.provider.id,
    };
  }

  #resolve(requestedModel: string): ResolvedRoute {
    const routedModel = this.#aliases.get(requestedModel) ?? requestedModel;
    const separator = routedModel.indexOf('/');
    const providerId = separator === -1 ? this.#defaultProvider : routedModel.slice(0, separator);
    const model = separator === -1 ? routedModel : routedModel.slice(separator + 1);
    const provider = this.#providers.get(providerId);

    if (!provider || model === '') {
      throw new LlmRouteError(
        requestedModel,
        `요청한 모델 경로를 찾지 못했습니다: ${requestedModel}`,
      );
    }
    return { provider, model };
  }
}
