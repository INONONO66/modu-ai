import { describe, expect, test } from 'bun:test';
import { AiproHttpError, AiproProtocolError, AiproUnavailableError } from '../src/errors.ts';
import { AiproRouter } from '../src/router.ts';
import { institutionSchema, type AskResult, type Institution } from '../src/types.ts';

const first = institutionSchema.parse({
  host: 'alpha.han.kr',
  name: '알파시',
  botId: '11111111-1111-4111-8111-111111111111',
});
const second = institutionSchema.parse({
  host: 'beta.han.kr',
  name: '베타시',
  botId: '22222222-2222-4222-8222-222222222222',
});

const answer = (text: string): AskResult => ({
  text,
  suggestedQuestions: [],
  tokens: null,
  events: [],
});

const routerFor = (
  movement: Map<string, readonly unknown[]>,
  options: { readonly attempts?: number } = {},
): AiproRouter => {
  const remaining = new Map(movement);
  return new AiproRouter({
    candidates: [first, second],
    attemptsPerInstitution: options.attempts ?? 2,
    baseDelayMs: 0,
    initialCursor: 0,
    searchFor: () => async (institution: Institution) => {
      const queue = remaining.get(institution.host) ?? [];
      const next = queue[0];
      remaining.set(institution.host, queue.slice(1));
      if (next instanceof Error) throw next;
      return answer(`${institution.name} 응답`);
    },
  });
};

describe('AiproRouter', () => {
  test('첫 기관이 계속 실패하면 다음 기관에서 답한다', async () => {
    const router = routerFor(
      new Map<string, readonly unknown[]>([
        ['alpha.han.kr', [new AiproHttpError(502, ''), new AiproHttpError(503, '')]],
        ['beta.han.kr', [answer('베타시 응답')]],
      ]),
    );

    const result = await router.ask({ query: '질문' });

    expect(result.institution.host).toBe('beta.han.kr');
    expect(result.attempts).toBe(3);
    expect(result.text).toBe('베타시 응답');
  });

  test('재시도해도 되는 오류는 같은 기관에서 다시 시도한다', async () => {
    const seen: string[] = [];
    const router = new AiproRouter({
      candidates: [first],
      attemptsPerInstitution: 3,
      baseDelayMs: 0,
      initialCursor: 0,
      searchFor: () => async (institution) => {
        seen.push(institution.host);
        if (seen.length < 3) throw new AiproHttpError(500, '');
        return answer('세 번째에 성공');
      },
    });

    const result = await router.ask({ query: '질문' });

    expect(result.attempts).toBe(3);
    expect(seen).toEqual(['alpha.han.kr', 'alpha.han.kr', 'alpha.han.kr']);
  });

  test('다시 시도해도 소용없는 오류는 즉시 다음 기관으로 넘어간다', async () => {
    const router = routerFor(
      new Map<string, readonly unknown[]>([
        ['alpha.han.kr', [new AiproHttpError(404, ''), answer('쓰이면 안 되는 응답')]],
        ['beta.han.kr', [answer('베타시 응답')]],
      ]),
    );

    const result = await router.ask({ query: '질문' });

    expect(result.institution.host).toBe('beta.han.kr');
    expect(result.attempts).toBe(2);
  });

  test('답변이 비어 있는 응답도 실패로 보고 다음 기관으로 넘어간다', async () => {
    const router = routerFor(
      new Map<string, readonly unknown[]>([
        [
          'alpha.han.kr',
          [new AiproProtocolError('답변 없음'), new AiproProtocolError('답변 없음')],
        ],
        ['beta.han.kr', [answer('베타시 응답')]],
      ]),
    );

    const result = await router.ask({ query: '질문' });

    expect(result.institution.host).toBe('beta.han.kr');
  });

  test('모든 기관이 실패하면 시도 내역을 담아 던진다', async () => {
    const router = new AiproRouter({
      candidates: [first, second],
      attemptsPerInstitution: 1,
      baseDelayMs: 0,
      initialCursor: 0,
      searchFor: () => async () => {
        throw new AiproHttpError(503, '');
      },
    });

    const failure = router.ask({ query: '질문' });

    await expect(failure).rejects.toBeInstanceOf(AiproUnavailableError);
    await expect(failure).rejects.toMatchObject({
      failures: [
        'alpha.han.kr: AI 검색 서버가 HTTP 503로 응답했습니다.',
        'beta.han.kr: AI 검색 서버가 HTTP 503로 응답했습니다.',
      ],
    });
  });

  test('매 요청마다 시작 기관을 바꾼다', async () => {
    const asked: string[] = [];
    const router = new AiproRouter({
      candidates: [first, second],
      attemptsPerInstitution: 1,
      baseDelayMs: 0,
      initialCursor: 0,
      searchFor: () => async (institution) => {
        asked.push(institution.host);
        return answer(`${institution.name} 응답`);
      },
    });

    await router.ask({ query: '첫 질문' });
    await router.ask({ query: '둘째 질문' });

    expect(asked).toEqual(['alpha.han.kr', 'beta.han.kr']);
  });

  test('fill-first 전략은 매 요청에서 첫 기관부터 시작한다', async () => {
    const asked: string[] = [];
    const router = new AiproRouter({
      candidates: [first, second],
      strategy: 'fill-first',
      attemptsPerInstitution: 1,
      searchFor: () => async (institution) => {
        asked.push(institution.host);
        return answer(`${institution.name} 응답`);
      },
    });

    await router.ask({ query: '첫 질문' });
    await router.ask({ query: '둘째 질문' });

    expect(asked).toEqual(['alpha.han.kr', 'alpha.han.kr']);
  });

  test('고정 식별자를 쓰면 매 요청에 같은 방문자 ID를 보낸다', async () => {
    const visitors: string[] = [];
    const router = new AiproRouter({
      candidates: [first],
      visitorId: { kind: 'stable', value: 'fixed-visitor' },
      searchFor: (visitorId) => async () => {
        visitors.push(visitorId);
        return answer('응답');
      },
    });

    await router.ask({ query: '첫 질문' });
    await router.ask({ query: '둘째 질문' });

    expect(visitors).toEqual(['fixed-visitor', 'fixed-visitor']);
  });

  test('회전 정책이면 요청마다 새 방문자 ID를 만든다', async () => {
    const visitors: string[] = [];
    const router = new AiproRouter({
      candidates: [first],
      visitorId: { kind: 'rotate', prefix: 'modu-ai' },
      searchFor: (visitorId) => async () => {
        visitors.push(visitorId);
        return answer('응답');
      },
    });

    await router.ask({ query: '첫 질문' });
    await router.ask({ query: '둘째 질문' });

    expect(visitors).toHaveLength(2);
    expect(visitors[0]).toStartWith('modu-ai-');
    expect(visitors[0]).not.toBe(visitors[1]);
  });
});
