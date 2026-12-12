import { describe, expect, test } from 'bun:test';
import type { Institution } from '../../src/aipro/institutions.ts';
import { ModelCatalog, type InstitutionModels, type ModelLoader } from '../../src/aipro/models.ts';
import { LlmRouteError } from '../../src/core/errors.ts';

const alpha: Institution = {
  host: 'alpha.han.kr',
  name: '알파시',
  botId: '11111111-1111-4111-8111-111111111111',
};
const beta: Institution = {
  host: 'beta.han.kr',
  name: '베타시',
  botId: '22222222-2222-4222-8222-222222222222',
};

const fixtures: Readonly<Record<string, InstitutionModels>> = {
  'alpha.han.kr': {
    institution: alpha,
    defaultModel: 'model-a',
    models: ['model-a', 'shared-model'],
  },
  'beta.han.kr': {
    institution: beta,
    defaultModel: 'model-b',
    models: ['model-b', 'shared-model'],
  },
};

const fixtureOf = (institution: Institution): InstitutionModels => {
  const fixture = fixtures[institution.host];
  if (!fixture) throw new Error(`fixture missing: ${institution.host}`);
  return fixture;
};

const loader: ModelLoader = async (institution) => fixtureOf(institution);

const hosts = (institutions: readonly Institution[]): readonly string[] =>
  institutions.map((institution) => institution.host);

describe('ModelCatalog', () => {
  test('기관별 모델을 합쳐 각 모델의 실제 후보 기관을 계산한다', async () => {
    const catalog = new ModelCatalog({ institutions: [alpha, beta], loader });

    const discovery = await catalog.list();

    expect(discovery.models.map((model) => [model.id, hosts(model.institutions)])).toEqual([
      ['model-a', ['alpha.han.kr']],
      ['model-b', ['beta.han.kr']],
      ['shared-model', ['alpha.han.kr', 'beta.han.kr']],
    ]);
  });

  test('요청 모델을 지원하는 기관만 후보로 반환한다', async () => {
    const catalog = new ModelCatalog({ institutions: [alpha, beta], loader });

    expect(hosts(await catalog.candidates('model-b'))).toEqual(['beta.han.kr']);
  });

  test('후보 순서는 응답 도착 순서가 아니라 기관 목록 순서를 따른다', async () => {
    const release = new Map<string, () => void>();
    const catalog = new ModelCatalog({
      institutions: [alpha, beta],
      loader: (institution) =>
        new Promise((resolve) => {
          release.set(institution.host, () => resolve(fixtureOf(institution)));
        }),
    });

    const pending = catalog.candidates('shared-model');
    release.get('beta.han.kr')?.();
    release.get('alpha.han.kr')?.();

    expect(hosts(await pending)).toEqual(['alpha.han.kr', 'beta.han.kr']);
  });

  test('어느 기관도 지원하지 않는 모델은 model_not_found로 거부한다', async () => {
    const catalog = new ModelCatalog({ institutions: [alpha, beta], loader });

    const result = catalog.candidates('missing-model');

    await expect(result).rejects.toBeInstanceOf(LlmRouteError);
    await expect(result).rejects.toMatchObject({ code: 'model_not_found' });
  });
});
