import {
  LlmRequestError,
  UpstreamHttpError,
  UpstreamProtocolError,
  UpstreamUnavailableError,
  describeError,
} from './errors.ts';

export type Strategy = 'round-robin' | 'fill-first';

export type BalancerOptions = {
  readonly strategy?: Strategy;
  readonly attemptsPerTarget?: number;
  readonly maxTargets?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly cooldownMs?: number;
  readonly rateLimitCooldownMs?: number;
  readonly initialCursor?: number;
  readonly now?: () => number;
};

export type Routed<T, V> = {
  readonly target: T;
  readonly value: V;
  readonly attempts: number;
};

type Verdict = {
  readonly retrySameTarget: boolean;
  readonly cooldownMs: number | null;
};

const sleep = (ms: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

export class Balancer<T> {
  readonly #keyOf: (target: T) => string;
  readonly #strategy: Strategy;
  readonly #attemptsPerTarget: number;
  readonly #maxTargets: number;
  readonly #baseDelayMs: number;
  readonly #maxDelayMs: number;
  readonly #cooldownMs: number;
  readonly #rateLimitCooldownMs: number;
  readonly #initialCursor: number | undefined;
  readonly #now: () => number;
  readonly #cursors = new Map<string, number>();
  readonly #coolingUntil = new Map<string, number>();

  constructor(keyOf: (target: T) => string, options: BalancerOptions = {}) {
    this.#keyOf = keyOf;
    this.#strategy = options.strategy ?? 'round-robin';
    this.#attemptsPerTarget = Math.max(1, options.attemptsPerTarget ?? 2);
    this.#maxTargets = Math.max(1, options.maxTargets ?? 6);
    this.#baseDelayMs = options.baseDelayMs ?? 400;
    this.#maxDelayMs = options.maxDelayMs ?? 5_000;
    this.#cooldownMs = options.cooldownMs ?? 30_000;
    this.#rateLimitCooldownMs = options.rateLimitCooldownMs ?? 60_000;
    this.#initialCursor = options.initialCursor;
    this.#now = options.now ?? Date.now;
  }

  async run<V>(
    lane: string,
    targets: readonly T[],
    attempt: (target: T) => Promise<V>,
    signal?: AbortSignal,
  ): Promise<Routed<T, V>> {
    const failures: string[] = [];
    let attempts = 0;

    for (const target of this.#order(lane, targets)) {
      const key = this.#keyOf(target);

      for (let round = 1; round <= this.#attemptsPerTarget; round += 1) {
        attempts += 1;
        try {
          const value = await attempt(target);
          this.#coolingUntil.delete(key);
          return { target, value, attempts };
        } catch (error) {
          if (signal?.aborted || error instanceof LlmRequestError) throw error;
          failures.push(`${key}: ${describeError(error)}`);

          const verdict = this.#judge(error);
          if (verdict.retrySameTarget && round < this.#attemptsPerTarget) {
            await sleep(this.#backoff(round), signal);
            continue;
          }
          if (verdict.cooldownMs !== null) {
            this.#coolingUntil.set(key, this.#now() + verdict.cooldownMs);
          }
          break;
        }
      }
    }

    throw new UpstreamUnavailableError(failures);
  }

  #order(lane: string, targets: readonly T[]): readonly T[] {
    const rotated = this.#strategy === 'round-robin' ? this.#rotate(lane, targets) : targets;
    const now = this.#now();
    const until = (target: T): number => this.#coolingUntil.get(this.#keyOf(target)) ?? 0;
    const ready = rotated.filter((target) => until(target) <= now);
    const cooling = rotated
      .filter((target) => until(target) > now)
      .sort((left, right) => until(left) - until(right));
    return [...ready, ...cooling].slice(0, this.#maxTargets);
  }

  #rotate(lane: string, targets: readonly T[]): readonly T[] {
    if (targets.length === 0) return targets;
    const cursor =
      this.#cursors.get(lane) ?? this.#initialCursor ?? Math.floor(Math.random() * targets.length);
    this.#cursors.set(lane, cursor + 1);
    const start = cursor % targets.length;
    return [...targets.slice(start), ...targets.slice(0, start)];
  }

  #judge(error: unknown): Verdict {
    if (error instanceof UpstreamHttpError) {
      if (error.status === 429) {
        return {
          retrySameTarget: false,
          cooldownMs: error.retryAfterMs ?? this.#rateLimitCooldownMs,
        };
      }
      const transient = error.status >= 500 || error.status === 408;
      return { retrySameTarget: transient, cooldownMs: this.#cooldownMs };
    }
    if (error instanceof UpstreamProtocolError) {
      return { retrySameTarget: false, cooldownMs: null };
    }
    return { retrySameTarget: true, cooldownMs: this.#cooldownMs };
  }

  #backoff(round: number): number {
    return Math.min(this.#baseDelayMs * 2 ** (round - 1), this.#maxDelayMs);
  }
}
