import { describe, expect, test } from 'bun:test';
import { LlmRouteError } from '../../src/core/errors.ts';
import { LlmRouter } from '../../src/core/router.ts';
import type {
  CompletionChunk,
  LlmProvider,
  ModelInfo,
  ProviderStream,
  Target,
} from '../../src/core/types.ts';

async function* chunksOf(chunks: readonly CompletionChunk[]): AsyncGenerator<CompletionChunk> {
  yield* chunks;
}

class FixedProvider implements LlmProvider {
  readonly id: string;
  readonly #model: string;

  constructor(id: string, model: string) {
    this.id = id;
    this.#model = model;
  }

  async listModels(): Promise<readonly ModelInfo[]> {
    return [{ id: this.#model, ownedBy: this.id, targets: 1 }];
  }

  listTargets(): readonly Target[] {
    return [{ id: `${this.id}.example`, name: this.id }];
  }

  async stream(): Promise<ProviderStream> {
    return {
      model: this.#model,
      target: { id: `${this.id}.example`, name: this.id },
      attempts: 1,
      chunks: chunksOf([
        { type: 'text', text: `${this.id} ` },
        { type: 'text', text: '응답' },
        {
          type: 'end',
          usage: { input: 3, output: 2 },
          sources: [{ title: '안내 페이지', url: null }],
          suggestedQuestions: [],
        },
      ]),
    };
  }
}

const router = new LlmRouter({
  providers: [new FixedProvider('alpha', 'model-a'), new FixedProvider('beta', 'model-b')],
  defaultProvider: 'alpha',
  aliases: { smart: 'beta/model-b' },
});

describe('LlmRouter', () => {
  test('별칭이 가리키는 프로바이더로 보내고 스트림을 완성 응답으로 모은다', async () => {
    const result = await router.complete({
      model: 'smart',
      messages: [{ role: 'user', content: '질문' }],
    });

    expect(result).toEqual({
      provider: 'beta',
      model: 'beta/model-b',
      target: { id: 'beta.example', name: 'beta' },
      attempts: 1,
      text: 'beta 응답',
      usage: { input: 3, output: 2 },
      sources: [{ title: '안내 페이지', url: null }],
      suggestedQuestions: [],
    });
  });

  test('모델 목록과 대상 목록에 프로바이더를 붙여 충돌을 막는다', async () => {
    const models = await router.listModels();

    expect(models.map((model) => model.id)).toEqual(['alpha/model-a', 'beta/model-b']);
    expect(router.listTargets()).toEqual([
      { id: 'alpha.example', name: 'alpha', provider: 'alpha' },
      { id: 'beta.example', name: 'beta', provider: 'beta' },
    ]);
  });

  test('등록되지 않은 프로바이더 경로는 model_not_found로 거부한다', async () => {
    const result = router.complete({
      model: 'missing/model-a',
      messages: [{ role: 'user', content: '질문' }],
    });

    await expect(result).rejects.toBeInstanceOf(LlmRouteError);
    await expect(result).rejects.toMatchObject({ code: 'model_not_found' });
  });
});
