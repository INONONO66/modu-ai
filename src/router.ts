import { AiproClient } from './client.ts';
import { AiproHttpError, AiproUnavailableError } from './errors.ts';
import type { AskInput, Institution, RoutedAnswer, SearchFn } from './types.ts';

export type VisitorIdPolicy =
  | { readonly kind: 'stable'; readonly value: string }
  | { readonly kind: 'rotate'; readonly prefix: string };

export type RoutingStrategy = 'round-robin' | 'fill-first';

export type RouterOptions = {
  readonly candidates: readonly Institution[];
  readonly searchFor?: (visitorId: string) => SearchFn;
  readonly visitorId?: VisitorIdPolicy;
  readonly strategy?: RoutingStrategy;
  readonly attemptsPerInstitution?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly initialCursor?: number;
};

const defaultSearchFor =
  (visitorId: string): SearchFn =>
  (institution, input) =>
    new AiproClient({ institution, visitorId }).ask(input);

const retryable = (error: unknown): boolean => {
  if (error instanceof AiproHttpError) return error.status >= 500 || error.status === 408;
  return error instanceof Error;
};

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export class AiproRouter {
  readonly #candidates: readonly Institution[];
  readonly #searchFor: (visitorId: string) => SearchFn;
  readonly #visitorId: VisitorIdPolicy;
  readonly #strategy: RoutingStrategy;
  readonly #attempts: number;
  readonly #baseDelayMs: number;
  readonly #maxDelayMs: number;
  #cursor: number;

  constructor(options: RouterOptions) {
    if (options.candidates.length === 0) {
      throw new AiproUnavailableError([]);
    }
    this.#candidates = options.candidates;
    this.#searchFor = options.searchFor ?? defaultSearchFor;
    this.#visitorId = options.visitorId ?? { kind: 'rotate', prefix: 'modu-ai' };
    this.#strategy = options.strategy ?? 'round-robin';
    this.#attempts = options.attemptsPerInstitution ?? 2;
    this.#baseDelayMs = options.baseDelayMs ?? 400;
    this.#maxDelayMs = options.maxDelayMs ?? 5_000;
    this.#cursor = options.initialCursor ?? Math.floor(Math.random() * options.candidates.length);
  }

  async ask(input: AskInput): Promise<RoutedAnswer> {
    const failures: string[] = [];
    let attempts = 0;

    for (const institution of this.#ordered()) {
      const search = this.#searchFor(this.#nextVisitorId());

      for (let attempt = 1; attempt <= this.#attempts; attempt += 1) {
        attempts += 1;
        try {
          const result = await search(institution, input);
          return { ...result, institution, attempts };
        } catch (error) {
          if (input.signal?.aborted) throw error;
          failures.push(`${institution.host}: ${describe(error)}`);
          if (!retryable(error)) break;
          if (attempt < this.#attempts) await this.#backoff(attempt);
        }
      }
    }

    throw new AiproUnavailableError(failures);
  }

  #ordered(): readonly Institution[] {
    switch (this.#strategy) {
      case 'fill-first':
        return this.#candidates;
      case 'round-robin': {
        const start = this.#cursor % this.#candidates.length;
        this.#cursor += 1;
        return [...this.#candidates.slice(start), ...this.#candidates.slice(0, start)];
      }
    }
  }

  #nextVisitorId(): string {
    if (this.#visitorId.kind === 'stable') return this.#visitorId.value;
    return `${this.#visitorId.prefix}-${crypto.randomUUID()}`;
  }

  #backoff(attempt: number): Promise<void> {
    const delay = Math.min(this.#baseDelayMs * 2 ** (attempt - 1), this.#maxDelayMs);
    return new Promise((resolve) => setTimeout(resolve, delay));
  }
}
