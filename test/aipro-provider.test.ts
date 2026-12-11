import { describe, expect, test } from 'bun:test';
import { AiproProvider } from '../src/aipro-provider.ts';
import { AiproModelCatalog, type ModelLoader } from '../src/model-catalog.ts';
import { institutionSchema, modelId, type AskResult } from '../src/types.ts';

const alpha = institutionSchema.parse({
  host: 'alpha.han.kr',
  name: '알파시',
  botId: '11111111-1111-4111-8111-111111111111',
});
const beta = institutionSchema.parse({
  host: 'beta.han.kr',
  name: '베타시',
  botId: '22222222-2222-4222-8222-222222222222',
});

const loader: ModelLoader = async (institution) => ({
  institution,
  defaultModel: modelId(institution === alpha ? 'model-a' : 'model-b'),
  models: [modelId(institution === alpha ? 'model-a' : 'model-b')],
});

const answer: AskResult = {
  text: '선택된 기관의 답변',
  suggestedQuestions: [],
  tokens: { input: 10, output: 5 },
  events: [],
};

describe('AiproProvider', () => {
  test('모델을 지원하지 않는 기관은 실제 검색 후보에서 제외한다', async () => {
    const asked: string[] = [];
    const modelCatalog = new AiproModelCatalog({
      institutions: [alpha, beta],
      loader,
    });
    const provider = new AiproProvider({
      institutions: [alpha, beta],
      modelCatalog,
      router: {
        initialCursor: 0,
        attemptsPerInstitution: 1,
        searchFor: () => async (institution) => {
          asked.push(institution.host);
          return answer;
        },
      },
    });

    const result = await provider.complete({
      model: 'model-b',
      messages: [{ role: 'user', content: '질문' }],
    });

    expect(result.target).toBe('beta.han.kr');
    expect(asked).toEqual(['beta.han.kr']);
  });

  test('auto 모델은 기관 설정 모델을 사용하며 모델 목록 조회를 요구하지 않는다', async () => {
    const unavailableLoader: ModelLoader = async () => {
      throw new Error('auto route must not load model catalog');
    };
    const provider = new AiproProvider({
      institutions: [alpha],
      modelCatalog: new AiproModelCatalog({
        institutions: [alpha],
        loader: unavailableLoader,
      }),
      router: {
        initialCursor: 0,
        attemptsPerInstitution: 1,
        searchFor: () => async () => answer,
      },
    });

    const result = await provider.complete({
      model: 'auto',
      messages: [{ role: 'user', content: '질문' }],
    });

    expect(result.model).toBe('auto');
    expect(result.target).toBe('alpha.han.kr');
  });
});
