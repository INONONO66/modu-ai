import { describe, expect, test } from 'bun:test';
import { AiproModelUnavailableError } from '../src/errors.ts';
import {
  AiproModelCatalog,
  type InstitutionModels,
  type ModelLoader,
} from '../src/model-catalog.ts';
import { institutionSchema, modelId } from '../src/types.ts';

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

const fixtures: Readonly<Record<string, InstitutionModels>> = {
  'alpha.han.kr': {
    institution: alpha,
    defaultModel: modelId('model-a'),
    models: [modelId('model-a'), modelId('shared-model')],
  },
  'beta.han.kr': {
    institution: beta,
    defaultModel: modelId('model-b'),
    models: [modelId('model-b'), modelId('shared-model')],
  },
};

const loader: ModelLoader = async (institution) => {
  const fixture = fixtures[institution.host];
  if (!fixture) throw new Error(`fixture missing: ${institution.host}`);
  return fixture;
};

describe('AiproModelCatalog', () => {
  test('기관별 모델을 합쳐 각 모델의 실제 후보 수를 계산한다', async () => {
    const catalog = new AiproModelCatalog({ institutions: [alpha, beta], loader });

    const discovery = await catalog.list();

    expect(
      discovery.models.map((model) => ({
        id: String(model.id),
        hosts: model.institutions.map((institution) => institution.host),
      })),
    ).toEqual([
      { id: 'model-a', hosts: ['alpha.han.kr'] },
      { id: 'model-b', hosts: ['beta.han.kr'] },
      { id: 'shared-model', hosts: ['alpha.han.kr', 'beta.han.kr'] },
    ]);
  });

  test('요청 모델을 지원하는 기관만 후보로 반환한다', async () => {
    const catalog = new AiproModelCatalog({ institutions: [alpha, beta], loader });

    const candidates = await catalog.candidates(modelId('model-b'));

    expect(candidates.map((institution) => institution.host)).toEqual(['beta.han.kr']);
  });

  test('어느 기관도 지원하지 않는 모델은 명시적인 오류로 거부한다', async () => {
    const catalog = new AiproModelCatalog({ institutions: [alpha, beta], loader });

    const result = catalog.candidates(modelId('missing-model'));

    await expect(result).rejects.toBeInstanceOf(AiproModelUnavailableError);
  });
});
