import { describe, expect, test } from 'bun:test';
import { TtlCache } from '../../src/core/ttl-cache.ts';

describe('TtlCache', () => {
  test('같은 키의 동시 요청은 한 번만 불러오고 만료 후 다시 불러온다', async () => {
    let now = 0;
    let loads = 0;
    const cache = new TtlCache<string, number>({ ttlMs: 100, now: () => now });
    const load = async (): Promise<number> => {
      loads += 1;
      return loads;
    };

    const together = await Promise.all([cache.get('key', load), cache.get('key', load)]);
    now = 101;
    const reloaded = await cache.get('key', load);

    expect(together).toEqual([1, 1]);
    expect(reloaded).toBe(2);
  });

  test('실패는 errorTtlMs 동안만 기억한다', async () => {
    let now = 0;
    let loads = 0;
    const cache = new TtlCache<string, number>({ ttlMs: 1_000, errorTtlMs: 50, now: () => now });
    const failing = async (): Promise<number> => {
      loads += 1;
      throw new Error('기관 응답 없음');
    };

    await expect(cache.get('key', failing)).rejects.toThrow('기관 응답 없음');
    await expect(cache.get('key', failing)).rejects.toThrow('기관 응답 없음');
    now = 51;
    const recovered = await cache.get('key', async () => 7);

    expect(loads).toBe(1);
    expect(recovered).toBe(7);
  });
});
