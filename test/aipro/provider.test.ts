import { describe, expect, test } from 'bun:test';
import type { Institution } from '../../src/aipro/institutions.ts';
import { ModelCatalog, type ModelLoader } from '../../src/aipro/models.ts';
import { AiproProvider, type AiproProviderOptions } from '../../src/aipro/provider.ts';
import type { SseEvent } from '../../src/aipro/sse.ts';
import { LlmRouteError } from '../../src/core/errors.ts';
import type { ProviderStream } from '../../src/core/types.ts';

const alpha: Institution = {
  host: 'alpha.han.kr',
  name: '알파시청',
  botId: '11111111-1111-4111-8111-111111111111',
};
const beta: Institution = {
  host: 'beta.han.kr',
  name: '베타구청',
  botId: '22222222-2222-4222-8222-222222222222',
};

const answer = (text: string): readonly unknown[] => [
  { content: text, done: false, description: 'main_content' },
  { content: '', done: true, description: 'search_done' },
];

const modelLoader: ModelLoader = async (institution) => ({
  institution,
  defaultModel: null,
  models: [institution === alpha ? 'model-a' : 'model-b'],
});

type Call = {
  readonly host: string;
  readonly body: Readonly<Record<string, unknown>>;
};

const providerWith = (
  replies: Readonly<Record<string, readonly unknown[]>> = {},
  options: AiproProviderOptions = {},
) => {
  const calls: Call[] = [];
  const provider = new AiproProvider({
    institutions: [alpha, beta],
    models: new ModelCatalog({ institutions: [alpha, beta], loader: modelLoader }),
    loadConfig: async (institution) => ({
      dbName: 'db',
      settings: { search_default_model: `${institution.host}-default` },
    }),
    search: async (institution, body) => {
      calls.push({ host: institution.host, body });
      const reply = replies[institution.host] ?? answer(`${institution.name} 응답`);
      return (async function* (): AsyncGenerator<SseEvent> {
        for (const data of reply) yield { event: 'message', data };
      })();
    },
    balancer: { initialCursor: 0, attemptsPerTarget: 1, baseDelayMs: 0 },
    ...options,
  });
  return { provider, calls };
};

const textOf = async (stream: ProviderStream): Promise<string> => {
  let text = '';
  for await (const chunk of stream.chunks) if (chunk.type === 'text') text += chunk.text;
  return text;
};

const question = [{ role: 'user', content: '질문' }] as const;

describe('AiproProvider', () => {
  test('요청 모델을 지원하지 않는 기관은 후보에서 제외한다', async () => {
    const { provider, calls } = providerWith();

    const stream = await provider.stream({ model: 'model-b', messages: question });

    expect(stream.target).toEqual({ id: 'beta.han.kr', name: '베타구청' });
    expect(stream.model).toBe('model-b');
    expect(calls.map((call) => [call.host, call.body['model_name']])).toEqual([
      ['beta.han.kr', 'model-b'],
    ]);
  });

  test('auto는 기관 기본 모델로 답하며 모델 목록을 조회하지 않는다', async () => {
    const { provider, calls } = providerWith(
      {},
      {
        models: new ModelCatalog({
          institutions: [alpha, beta],
          loader: async () => {
            throw new Error('auto route must not load the model catalog');
          },
        }),
      },
    );

    const stream = await provider.stream({ model: 'auto', messages: question });

    expect(stream.model).toBe('alpha.han.kr-default');
    expect(calls[0]?.body['model_name']).toBe('alpha.han.kr-default');
    expect(await textOf(stream)).toBe('알파시청 응답');
  });

  test('답변 없이 끝난 기관은 실패로 보고 다음 기관으로 넘어간다', async () => {
    const { provider } = providerWith({
      'alpha.han.kr': [{ content: '', done: true, description: 'search_done' }],
    });

    const stream = await provider.stream({ model: 'auto', messages: question });

    expect(stream.target.id).toBe('beta.han.kr');
    expect(stream.attempts).toBe(2);
    expect(await textOf(stream)).toBe('베타구청 응답');
  });

  test('system 메시지와 고정 방문자 ID를 상류 요청에 그대로 싣는다', async () => {
    const { provider, calls } = providerWith(
      {},
      { visitorId: { kind: 'stable', value: 'fixed-visitor' } },
    );

    await provider.stream({
      model: 'auto',
      messages: [{ role: 'system', content: '영어로 답해' }, ...question],
    });

    expect(calls[0]?.body).toMatchObject({
      user_inst: '영어로 답해',
      query: '질문',
      mb_id: 'fixed-visitor',
    });
  });

  test('기관 이름 일부로 대상을 좁히고 없는 기관은 target_not_found로 거부한다', async () => {
    const { provider } = providerWith();

    const stream = await provider.stream({ model: 'auto', target: '베타', messages: question });
    const missing = provider.stream({ model: 'auto', target: '감마', messages: question });

    expect(stream.target.id).toBe('beta.han.kr');
    await expect(missing).rejects.toBeInstanceOf(LlmRouteError);
    await expect(missing).rejects.toMatchObject({ code: 'target_not_found' });
  });
});
