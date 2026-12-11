import ky from 'ky';
import { z } from 'zod';
import {
  AiproHttpError,
  AiproModelUnavailableError,
  AiproProtocolError,
  AiproUnavailableError,
} from './errors.ts';
import { secureFetch } from './tls.ts';
import { modelId, type Institution, type ModelId } from './types.ts';

const modelConfigResponseSchema = z.object({
  data: z.object({
    model: z.string(),
    models: z.string(),
  }),
});

export type InstitutionModels = {
  readonly institution: Institution;
  readonly defaultModel: ModelId | null;
  readonly models: readonly ModelId[];
};

export type AvailableModel = {
  readonly id: ModelId;
  readonly institutions: readonly Institution[];
};

export type ModelDiscovery = {
  readonly models: readonly AvailableModel[];
  readonly sources: number;
  readonly failures: readonly string[];
};

export type ModelLoader = (
  institution: Institution,
  signal?: AbortSignal,
) => Promise<InstitutionModels>;

const modelHttp = ky.create({
  fetch: secureFetch,
  retry: 0,
  timeout: 15_000,
  throwHttpErrors: false,
});

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const loadInstitutionModels: ModelLoader = async (institution, signal) => {
  const url = new URL(`https://${institution.host}/ai/search/api/get_ai_model.php`);
  url.searchParams.set('chat_bot_id', institution.botId);
  url.searchParams.set('user_id', 'modu-ai-catalog');

  const response = await modelHttp.get(url, {
    ...(signal ? { signal } : {}),
    headers: {
      referer: `https://${institution.host}/`,
      'user-agent': 'Mozilla/5.0',
    },
  });
  if (!response.ok) {
    throw new AiproHttpError(response.status, await response.text());
  }

  const parsed = modelConfigResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new AiproProtocolError('기관 모델 설정 형식이 예상과 다릅니다.');
  }

  const ids = parsed.data.data.models
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '')
    .map(modelId);
  const defaultValue = parsed.data.data.model.trim();

  return {
    institution,
    defaultModel: defaultValue === '' ? null : modelId(defaultValue),
    models: [...new Map(ids.map((id) => [id, id])).values()],
  };
};

type ModelCatalogOptions = {
  readonly institutions: readonly Institution[];
  readonly loader?: ModelLoader;
  readonly concurrency?: number;
};

export class AiproModelCatalog {
  readonly #institutions: readonly Institution[];
  readonly #loader: ModelLoader;
  readonly #concurrency: number;
  readonly #cache = new Map<string, InstitutionModels>();

  constructor(options: ModelCatalogOptions) {
    this.#institutions = options.institutions;
    this.#loader = options.loader ?? loadInstitutionModels;
    this.#concurrency = Math.max(1, Math.floor(options.concurrency ?? 8));
  }

  async list(signal?: AbortSignal): Promise<ModelDiscovery> {
    const discovery = await this.#discover(this.#institutions, signal);
    if (discovery.configs.length === 0 && discovery.failures.length > 0) {
      throw new AiproUnavailableError(discovery.failures);
    }
    const institutionsByModel = new Map<ModelId, Institution[]>();

    for (const config of discovery.configs) {
      for (const id of config.models) {
        const institutions = institutionsByModel.get(id) ?? [];
        institutions.push(config.institution);
        institutionsByModel.set(id, institutions);
      }
    }

    const models = [...institutionsByModel.entries()]
      .map(([id, institutions]) => ({ id, institutions }))
      .sort((left, right) => left.id.localeCompare(right.id));

    return {
      models,
      sources: discovery.configs.length,
      failures: discovery.failures,
    };
  }

  async candidates(
    id: ModelId,
    institutions: readonly Institution[] = this.#institutions,
    signal?: AbortSignal,
  ): Promise<readonly Institution[]> {
    const discovery = await this.#discover(institutions, signal);
    const candidates = discovery.configs
      .filter((config) => config.models.includes(id))
      .map((config) => config.institution);

    if (candidates.length === 0) {
      throw new AiproModelUnavailableError(id, discovery.failures);
    }
    return candidates;
  }

  async #discover(
    institutions: readonly Institution[],
    signal?: AbortSignal,
  ): Promise<{
    readonly configs: readonly InstitutionModels[];
    readonly failures: readonly string[];
  }> {
    const configs: InstitutionModels[] = [];
    const failures: string[] = [];
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < institutions.length) {
        const index = cursor;
        cursor += 1;
        const institution = institutions[index];
        if (!institution) continue;

        try {
          const config = await this.#load(institution, signal);
          configs.push(config);
        } catch (error) {
          if (signal?.aborted) throw error;
          failures.push(`${institution.host}: ${describe(error)}`);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(this.#concurrency, institutions.length) }, worker),
    );
    return { configs, failures };
  }

  async #load(institution: Institution, signal?: AbortSignal): Promise<InstitutionModels> {
    const cached = this.#cache.get(institution.host);
    if (cached) return cached;

    const config = await this.#loader(institution, signal);
    this.#cache.set(institution.host, config);
    return config;
  }
}
