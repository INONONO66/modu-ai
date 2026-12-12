import { Balancer, type BalancerOptions } from '../core/balancer.ts';
import { LlmRouteError, UpstreamProtocolError } from '../core/errors.ts';
import { TtlCache } from '../core/ttl-cache.ts';
import type {
  CompletionChunk,
  CompletionRequest,
  LlmProvider,
  ModelInfo,
  ProviderStream,
  Target,
} from '../core/types.ts';
import { toChunks } from './events.ts';
import { fetchUpstream } from './http.ts';
import {
  institutions as allInstitutions,
  selectInstitutions,
  type Institution,
} from './institutions.ts';
import { ModelCatalog } from './models.ts';
import { fetchInstanceConfig, type ConfigLoader, type InstanceConfig } from './page-config.ts';
import { defaultModelOf, promptFrom, searchBody, type Prompt } from './request.ts';
import { parseSse, type SseEvent } from './sse.ts';

const SEARCH_URL = 'https://api-aipro.chatbaram.com/v1/aisearch/aisearch/search';

export type SearchTransport = (
  institution: Institution,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
) => Promise<AsyncIterable<SseEvent>>;

export const searchUpstream: SearchTransport = async (institution, body, signal) => {
  const response = await fetchUpstream(SEARCH_URL, {
    method: 'POST',
    timeoutMs: 180_000,
    signal,
    headers: {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      origin: `https://${institution.host}`,
      referer: `https://${institution.host}/`,
    },
    body: JSON.stringify(body),
  });
  if (!response.body) {
    throw new UpstreamProtocolError('AI 검색 서버가 빈 응답 스트림을 반환했습니다.');
  }
  return parseSse(response.body);
};

export type VisitorIdPolicy =
  | { readonly kind: 'stable'; readonly value: string }
  | { readonly kind: 'rotate'; readonly prefix: string };

export type AiproProviderOptions = {
  readonly institutions?: readonly Institution[];
  readonly models?: ModelCatalog;
  readonly loadConfig?: ConfigLoader;
  readonly search?: SearchTransport;
  readonly visitorId?: VisitorIdPolicy;
  readonly balancer?: BalancerOptions;
};

type Opened = {
  readonly model: string;
  readonly chunks: AsyncIterable<CompletionChunk>;
};

async function* resume(
  first: CompletionChunk,
  rest: AsyncGenerator<CompletionChunk>,
): AsyncGenerator<CompletionChunk> {
  try {
    yield first;
    yield* rest;
  } finally {
    await rest.return(undefined);
  }
}

const targetOf = (institution: Institution): Target => ({
  id: institution.host,
  name: institution.name,
});

export class AiproProvider implements LlmProvider {
  readonly id = 'aipro';
  readonly #institutions: readonly Institution[];
  readonly #models: ModelCatalog;
  readonly #loadConfig: ConfigLoader;
  readonly #configs = new TtlCache<string, InstanceConfig>({ ttlMs: 10 * 60_000 });
  readonly #search: SearchTransport;
  readonly #visitorId: VisitorIdPolicy;
  readonly #balancer: Balancer<Institution>;

  constructor(options: AiproProviderOptions = {}) {
    this.#institutions = options.institutions ?? allInstitutions;
    this.#models = options.models ?? new ModelCatalog({ institutions: this.#institutions });
    this.#loadConfig = options.loadConfig ?? fetchInstanceConfig;
    this.#search = options.search ?? searchUpstream;
    this.#visitorId = options.visitorId ?? { kind: 'rotate', prefix: 'modu-ai' };
    this.#balancer = new Balancer((institution) => institution.host, options.balancer);
  }

  async listModels(): Promise<readonly ModelInfo[]> {
    const discovery = await this.#models.list();
    return [
      { id: 'auto', ownedBy: this.id, targets: this.#institutions.length },
      ...discovery.models.map((model) => ({
        id: model.id,
        ownedBy: this.id,
        targets: model.institutions.length,
      })),
    ];
  }

  listTargets(query?: string): readonly Target[] {
    const matches =
      query === undefined ? this.#institutions : selectInstitutions(query, this.#institutions);
    return matches.map(targetOf);
  }

  async stream(request: CompletionRequest): Promise<ProviderStream> {
    const prompt = promptFrom(request.messages);
    const scope = this.#scope(request.target);
    const requested = request.model === 'auto' ? null : request.model;
    const candidates = requested === null ? scope : await this.#models.candidates(requested, scope);

    const { target, value, attempts } = await this.#balancer.run(
      `${request.target ?? '*'}|${request.model}`,
      candidates,
      (institution) => this.#open(institution, prompt, requested, request.signal),
      request.signal,
    );
    return { model: value.model, target: targetOf(target), attempts, chunks: value.chunks };
  }

  #scope(selector: string | undefined): readonly Institution[] {
    if (selector === undefined) return this.#institutions;
    const scope = selectInstitutions(selector, this.#institutions);
    if (scope.length === 0) {
      throw new LlmRouteError('target_not_found', `카탈로그에 없는 기관입니다: ${selector}`);
    }
    return scope;
  }

  async #open(
    institution: Institution,
    prompt: Prompt,
    requested: string | null,
    signal: AbortSignal | undefined,
  ): Promise<Opened> {
    const config = await this.#configs.get(institution.host, () => this.#loadConfig(institution));
    const model = requested ?? defaultModelOf(config);
    if (model === null) {
      throw new UpstreamProtocolError('기관에 기본 모델이 설정되어 있지 않습니다.');
    }

    const body = searchBody({
      institution,
      config,
      prompt,
      model,
      visitorId: this.#nextVisitorId(),
    });
    const chunks = toChunks(await this.#search(institution, body, signal));
    const first = await chunks.next();
    if (first.done) {
      throw new UpstreamProtocolError('AI 검색 응답에 답변이 없습니다.');
    }
    return { model, chunks: resume(first.value, chunks) };
  }

  #nextVisitorId(): string {
    if (this.#visitorId.kind === 'stable') return this.#visitorId.value;
    return `${this.#visitorId.prefix}-${crypto.randomUUID()}`;
  }
}
