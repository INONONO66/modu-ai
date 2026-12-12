import { z } from 'zod';
import {
  LlmRouteError,
  UpstreamProtocolError,
  UpstreamUnavailableError,
  describeError,
} from '../core/errors.ts';
import { TtlCache } from '../core/ttl-cache.ts';
import { BROWSER_USER_AGENT, fetchUpstream } from './http.ts';
import type { Institution } from './institutions.ts';

const modelConfigResponseSchema = z.object({
  data: z.object({
    model: z.string(),
    models: z.string(),
  }),
});

export type InstitutionModels = {
  readonly institution: Institution;
  readonly defaultModel: string | null;
  readonly models: readonly string[];
};

export type AvailableModel = {
  readonly id: string;
  readonly institutions: readonly Institution[];
};

export type ModelDiscovery = {
  readonly models: readonly AvailableModel[];
  readonly sources: number;
  readonly failures: readonly string[];
};

export type ModelLoader = (institution: Institution) => Promise<InstitutionModels>;

export const fetchInstitutionModels: ModelLoader = async (institution) => {
  const url = new URL(`https://${institution.host}/ai/search/api/get_ai_model.php`);
  url.searchParams.set('chat_bot_id', institution.botId);
  url.searchParams.set('user_id', 'modu-ai-catalog');

  const response = await fetchUpstream(url, {
    timeoutMs: 15_000,
    headers: { referer: `https://${institution.host}/`, 'user-agent': BROWSER_USER_AGENT },
  });
  const parsed = modelConfigResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new UpstreamProtocolError('기관 모델 설정 형식이 예상과 다릅니다.');
  }

  const models = parsed.data.data.models
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '');
  const defaultModel = parsed.data.data.model.trim();

  return {
    institution,
    defaultModel: defaultModel === '' ? null : defaultModel,
    models: [...new Set(models)],
  };
};

export type ModelCatalogOptions = {
  readonly institutions: readonly Institution[];
  readonly loader?: ModelLoader;
  readonly concurrency?: number;
  readonly ttlMs?: number;
  readonly errorTtlMs?: number;
};

type Discovery = {
  readonly configs: readonly InstitutionModels[];
  readonly failures: readonly string[];
};

export class ModelCatalog {
  readonly #institutions: readonly Institution[];
  readonly #loader: ModelLoader;
  readonly #concurrency: number;
  readonly #cache: TtlCache<string, InstitutionModels>;

  constructor(options: ModelCatalogOptions) {
    this.#institutions = options.institutions;
    this.#loader = options.loader ?? fetchInstitutionModels;
    this.#concurrency = Math.max(1, Math.floor(options.concurrency ?? 8));
    this.#cache = new TtlCache({
      ttlMs: options.ttlMs ?? 10 * 60_000,
      errorTtlMs: options.errorTtlMs ?? 60_000,
    });
  }

  async list(): Promise<ModelDiscovery> {
    const { configs, failures } = await this.#discover(this.#institutions);
    if (configs.length === 0 && failures.length > 0) {
      throw new UpstreamUnavailableError(failures);
    }

    const institutionsByModel = new Map<string, Institution[]>();
    for (const config of configs) {
      for (const id of config.models) {
        const institutions = institutionsByModel.get(id);
        if (institutions) institutions.push(config.institution);
        else institutionsByModel.set(id, [config.institution]);
      }
    }

    const models = [...institutionsByModel]
      .map(([id, institutions]) => ({ id, institutions }))
      .sort((left, right) => left.id.localeCompare(right.id));
    return { models, sources: configs.length, failures };
  }

  async candidates(
    model: string,
    within: readonly Institution[] = this.#institutions,
  ): Promise<readonly Institution[]> {
    const { configs, failures } = await this.#discover(within);
    const candidates = configs
      .filter((config) => config.models.includes(model))
      .map((config) => config.institution);

    if (candidates.length === 0) {
      throw new LlmRouteError(
        'model_not_found',
        `요청한 모델을 제공하는 기관을 찾지 못했습니다: ${model}`,
        failures,
      );
    }
    return candidates;
  }

  async #discover(institutions: readonly Institution[]): Promise<Discovery> {
    const settled: (InstitutionModels | string)[] = [];
    let next = 0;

    const worker = async (): Promise<void> => {
      while (next < institutions.length) {
        const index = next;
        next += 1;
        const institution = institutions[index];
        if (!institution) continue;

        settled[index] = await this.#cache
          .get(institution.host, () => this.#loader(institution))
          .catch((error: unknown) => `${institution.host}: ${describeError(error)}`);
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(this.#concurrency, institutions.length) }, worker),
    );
    return {
      configs: settled.filter((result) => typeof result !== 'string'),
      failures: settled.filter((result) => typeof result === 'string'),
    };
  }
}
