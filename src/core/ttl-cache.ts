type Entry<V> = {
  readonly value: Promise<V>;
  expiresAt: number;
};

export type TtlCacheOptions = {
  readonly ttlMs: number;
  readonly errorTtlMs?: number;
  readonly now?: () => number;
};

export class TtlCache<K, V> {
  readonly #entries = new Map<K, Entry<V>>();
  readonly #ttlMs: number;
  readonly #errorTtlMs: number;
  readonly #now: () => number;

  constructor(options: TtlCacheOptions) {
    this.#ttlMs = options.ttlMs;
    this.#errorTtlMs = options.errorTtlMs ?? 0;
    this.#now = options.now ?? Date.now;
  }

  get(key: K, load: () => Promise<V>): Promise<V> {
    const cached = this.#entries.get(key);
    if (cached && cached.expiresAt > this.#now()) return cached.value;

    const entry: Entry<V> = { value: load(), expiresAt: Number.POSITIVE_INFINITY };
    this.#entries.set(key, entry);
    entry.value.then(
      () => {
        entry.expiresAt = this.#now() + this.#ttlMs;
      },
      () => {
        entry.expiresAt = this.#now() + this.#errorTtlMs;
      },
    );
    return entry.value;
  }
}
