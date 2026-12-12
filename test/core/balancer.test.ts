import { describe, expect, test } from 'bun:test';
import { Balancer, type BalancerOptions } from '../../src/core/balancer.ts';
import {
  UpstreamHttpError,
  UpstreamProtocolError,
  UpstreamUnavailableError,
} from '../../src/core/errors.ts';

const balancer = (options: BalancerOptions = {}): Balancer<string> =>
  new Balancer<string>((target) => target, { initialCursor: 0, baseDelayMs: 0, ...options });

const scripted = (script: Readonly<Record<string, readonly Error[]>> = {}) => {
  const calls: string[] = [];
  const remaining = new Map(Object.entries(script));
  const attempt = async (target: string): Promise<string> => {
    calls.push(target);
    const [next, ...rest] = remaining.get(target) ?? [];
    remaining.set(target, rest);
    if (next) throw next;
    return `${target} 응답`;
  };
  return { calls, attempt };
};

describe('Balancer', () => {
  test('일시 오류는 같은 대상에서 재시도한 뒤 다음 대상으로 넘어간다', async () => {
    const { calls, attempt } = scripted({
      a: [new UpstreamHttpError(502, ''), new UpstreamHttpError(503, '')],
    });

    const result = await balancer().run('lane', ['a', 'b'], attempt);

    expect(result).toEqual({ target: 'b', value: 'b 응답', attempts: 3 });
    expect(calls).toEqual(['a', 'a', 'b']);
  });

  test('재시도해도 소용없는 오류는 곧바로 다음 대상으로 넘어간다', async () => {
    const notFound = scripted({ a: [new UpstreamHttpError(404, '')] });
    const empty = scripted({ a: [new UpstreamProtocolError('답변 없음')] });

    await balancer().run('lane', ['a', 'b'], notFound.attempt);
    await balancer().run('lane', ['a', 'b'], empty.attempt);

    expect(notFound.calls).toEqual(['a', 'b']);
    expect(empty.calls).toEqual(['a', 'b']);
  });

  test('모든 대상이 실패하면 시도 내역을 담아 던진다', async () => {
    const { attempt } = scripted({
      a: [new UpstreamHttpError(503, '')],
      b: [new UpstreamHttpError(503, '')],
    });

    const failure = balancer({ attemptsPerTarget: 1 }).run('lane', ['a', 'b'], attempt);

    await expect(failure).rejects.toBeInstanceOf(UpstreamUnavailableError);
    await expect(failure).rejects.toMatchObject({
      failures: [
        'a: 상류 서버가 HTTP 503로 응답했습니다.',
        'b: 상류 서버가 HTTP 503로 응답했습니다.',
      ],
    });
  });

  test('round-robin은 레인마다 시작 대상을 바꾸고 fill-first는 첫 대상부터 시작한다', async () => {
    const roundRobin = balancer();
    const fillFirst = balancer({ strategy: 'fill-first' });
    const picked: string[] = [];

    for (const lane of ['x', 'x', 'y']) {
      picked.push((await roundRobin.run(lane, ['a', 'b'], scripted().attempt)).target);
    }
    for (const lane of ['x', 'x']) {
      picked.push((await fillFirst.run(lane, ['a', 'b'], scripted().attempt)).target);
    }

    expect(picked).toEqual(['a', 'b', 'a', 'a', 'a']);
  });

  test('429를 받은 대상은 쿨다운 동안 뒤로 밀리고 만료되면 돌아온다', async () => {
    let now = 0;
    const shared = balancer({ strategy: 'fill-first', now: () => now });
    const limited = scripted({ a: [new UpstreamHttpError(429, '', 10_000)] });
    const cooling = scripted();
    const recovered = scripted();

    await shared.run('lane', ['a', 'b'], limited.attempt);
    await shared.run('lane', ['a', 'b'], cooling.attempt);
    now = 10_001;
    await shared.run('lane', ['a', 'b'], recovered.attempt);

    expect(limited.calls).toEqual(['a', 'b']);
    expect(cooling.calls).toEqual(['b']);
    expect(recovered.calls).toEqual(['a']);
  });

  test('한 요청에서 maxTargets개 대상까지만 시도한다', async () => {
    const { calls, attempt } = scripted({
      a: [new UpstreamHttpError(404, '')],
      b: [new UpstreamHttpError(404, '')],
    });

    const failure = balancer({ maxTargets: 2 }).run('lane', ['a', 'b', 'c'], attempt);

    await expect(failure).rejects.toBeInstanceOf(UpstreamUnavailableError);
    expect(calls).toEqual(['a', 'b']);
  });

  test('요청이 취소되면 다른 대상을 시도하지 않고 그대로 던진다', async () => {
    const controller = new AbortController();
    const calls: string[] = [];
    const cancelled = new DOMException('취소', 'AbortError');

    const failure = balancer().run(
      'lane',
      ['a', 'b'],
      async (target) => {
        calls.push(target);
        controller.abort();
        throw cancelled;
      },
      controller.signal,
    );

    await expect(failure).rejects.toBe(cancelled);
    expect(calls).toEqual(['a']);
  });
});
