import { catalog } from './catalog.ts';
import { AiproProtocolError, LlmRouteError } from './errors.ts';
import type { CompletionInput, LlmProvider, ModelInfo, ProviderCompletion } from './llm.ts';
import { AiproModelCatalog } from './model-catalog.ts';
import { AiproRouter, type RouterOptions } from './router.ts';
import { modelId, type Institution, type ModelId } from './types.ts';

type ProviderRouterOptions = Omit<RouterOptions, 'candidates'>;

type AiproProviderOptions = {
  readonly institutions?: readonly Institution[];
  readonly modelCatalog?: AiproModelCatalog;
  readonly router?: ProviderRouterOptions;
};

const queryFromMessages = (input: CompletionInput): string => {
  if (input.messages.length === 1 && input.messages[0]?.role === 'user') {
    return input.messages[0].content;
  }
  return input.messages.map((message) => `[${message.role}]\n${message.content}`).join('\n\n');
};

export class AiproProvider implements LlmProvider {
  readonly id = 'aipro';
  readonly #institutions: readonly Institution[];
  readonly #modelCatalog: AiproModelCatalog;
  readonly #routerOptions: ProviderRouterOptions;
  readonly #routers = new Map<string, AiproRouter>();

  constructor(options: AiproProviderOptions = {}) {
    this.#institutions = options.institutions ?? catalog;
    this.#modelCatalog =
      options.modelCatalog ?? new AiproModelCatalog({ institutions: this.#institutions });
    this.#routerOptions = options.router ?? {};
  }

  async listModels(signal?: AbortSignal): Promise<readonly ModelInfo[]> {
    const discovery = await this.#modelCatalog.list(signal);
    return [
      { id: 'auto', ownedBy: this.id, targets: this.#institutions.length },
      ...discovery.models.map((model) => ({
        id: model.id,
        ownedBy: this.id,
        targets: model.institutions.length,
      })),
    ];
  }

  async complete(input: CompletionInput): Promise<ProviderCompletion> {
    if (input.messages.length === 0) {
      throw new AiproProtocolError('대화 메시지는 하나 이상이어야 합니다.');
    }

    const scopedInstitutions = this.#scope(input.target);
    const selectedModel = input.model === 'auto' ? undefined : modelId(input.model);
    const candidates =
      selectedModel === undefined
        ? scopedInstitutions
        : await this.#modelCatalog.candidates(selectedModel, scopedInstitutions, input.signal);
    const router = this.#routerFor(input.target, selectedModel, candidates);
    const result = await router.ask({
      query: queryFromMessages(input),
      ...(selectedModel ? { model: selectedModel } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    });

    return {
      model: selectedModel ?? 'auto',
      text: result.text,
      target: result.institution.host,
      targetName: result.institution.name,
      attempts: result.attempts,
      usage: result.tokens,
      suggestedQuestions: result.suggestedQuestions,
    };
  }

  #scope(target: string | undefined): readonly Institution[] {
    if (target === undefined) return this.#institutions;

    const found = this.#institutions.find(
      (institution) => institution.host === target || institution.host.split('.')[0] === target,
    );
    if (!found) {
      throw new LlmRouteError(target, `카탈로그에 없는 기관입니다: ${target}`);
    }
    return [found];
  }

  #routerFor(
    target: string | undefined,
    selectedModel: ModelId | undefined,
    candidates: readonly Institution[],
  ): AiproRouter {
    const key = `${target ?? '*'}|${selectedModel ?? 'auto'}`;
    const cached = this.#routers.get(key);
    if (cached) return cached;

    const router = new AiproRouter({
      ...this.#routerOptions,
      candidates,
    });
    this.#routers.set(key, router);
    return router;
  }
}
